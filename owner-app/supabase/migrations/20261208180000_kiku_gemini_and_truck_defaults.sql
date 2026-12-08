ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS gemini_api_key text;

-- Prevent browser roles from selecting credentials (including Gemini) while
-- preserving the public configuration columns used by the Admin interface.
REVOKE SELECT ON TABLE public.platform_settings FROM anon, authenticated;
GRANT SELECT (
  id, brand_name, support_phone, support_whatsapp, default_trial_days,
  default_monthly_price, default_yearly_price, gateway_provider, gateway_enabled,
  gateway_mode, gateway_base_url, gateway_merchant_id, admin_upi_id, updated_at,
  maintenance_owner, maintenance_customer, maintenance_message, maintenance_eta,
  default_partner_commission_type, default_partner_commission_value,
  referral_buyer_discount_pct, app_name, tagline, logo_url, primary_color,
  accent_color, support_email, office_address, default_modules, otp_provider,
  otp_gateway_url
) ON TABLE public.platform_settings TO authenticated;

-- Make Gemini management write-only from the Admin UI and continue mirroring
-- the legacy private secret row used by the purchase-bill scanner.
CREATE OR REPLACE FUNCTION public.admin_get_gemini_key_status()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text;
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only a Super Admin can manage the Gemini API key';
  END IF;
  SELECT gemini_api_key INTO v_key
  FROM public.platform_settings
  WHERE coalesce(gemini_api_key, '') <> ''
  ORDER BY updated_at DESC
  LIMIT 1;
  IF v_key IS NULL THEN
    SELECT gemini_api_key INTO v_key FROM public.platform_secret_settings WHERE id = 1;
  END IF;
  RETURN jsonb_build_object('configured', coalesce(v_key, '') <> '', 'key_hint', CASE WHEN coalesce(v_key, '') <> '' THEN right(v_key, 4) ELSE NULL END);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_save_gemini_api_key(p_api_key text, p_clear boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text := nullif(btrim(p_api_key), '');
  v_settings_id uuid;
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only a Super Admin can manage the Gemini API key';
  END IF;
  IF NOT coalesce(p_clear, false) AND (v_key IS NULL OR length(v_key) < 20 OR length(v_key) > 512) THEN
    RAISE EXCEPTION 'Enter a valid Gemini API key';
  END IF;

  SELECT id INTO v_settings_id FROM public.platform_settings ORDER BY updated_at DESC LIMIT 1;
  IF v_settings_id IS NULL THEN RAISE EXCEPTION 'Platform settings are not initialized'; END IF;
  UPDATE public.platform_settings
  SET gemini_api_key = CASE WHEN coalesce(p_clear, false) THEN NULL ELSE v_key END,
      updated_at = now()
  WHERE id = v_settings_id;

  INSERT INTO public.platform_secret_settings (id, gemini_api_key, updated_by, updated_at)
  VALUES (1, CASE WHEN coalesce(p_clear, false) THEN NULL ELSE v_key END, auth.uid(), now())
  ON CONFLICT (id) DO UPDATE
  SET gemini_api_key = EXCLUDED.gemini_api_key, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at;
  RETURN jsonb_build_object('configured', NOT coalesce(p_clear, false), 'key_hint', CASE WHEN coalesce(p_clear, false) THEN NULL ELSE right(v_key, 4) END);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_gemini_key_status() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_save_gemini_api_key(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_gemini_key_status() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_gemini_api_key(text, boolean) TO authenticated;

-- Dispatch is opt-in for every new plan and default template. Preserve all
-- other Admin-configured module values.
UPDATE public.pricing_plans
SET default_modules = coalesce(default_modules, '{}'::jsonb) || jsonb_build_object(
      'billing', coalesce(default_modules->'billing', 'true'::jsonb),
      'khata', coalesce(default_modules->'khata', 'true'::jsonb),
      'godown', coalesce(default_modules->'godown', 'true'::jsonb),
      'distributors', coalesce(default_modules->'distributors', (store_type <> 'retail')::text::jsonb),
      'suppliers', coalesce(default_modules->'suppliers', 'true'::jsonb),
      'reports', coalesce(default_modules->'reports', 'true'::jsonb),
      'staff', coalesce(default_modules->'staff', 'true'::jsonb),
      'truck_dispatch', 'false'::jsonb,
      'customer_catalog', coalesce(default_modules->'customer_catalog', (store_type <> 'retail')::text::jsonb),
      'voice_order', coalesce(default_modules->'voice_order', 'true'::jsonb),
      'kiku_voice', coalesce(default_modules->'kiku_voice', 'true'::jsonb)
    ),
    updated_at = now();

UPDATE public.platform_settings ps
SET default_modules = (
  SELECT jsonb_object_agg(entry.key, entry.value || jsonb_build_object(
      'billing', coalesce(entry.value->'billing', 'true'::jsonb),
      'khata', coalesce(entry.value->'khata', 'true'::jsonb),
      'godown', coalesce(entry.value->'godown', 'true'::jsonb),
      'distributors', coalesce(entry.value->'distributors', (entry.key <> 'retail')::text::jsonb),
      'suppliers', coalesce(entry.value->'suppliers', 'true'::jsonb),
      'reports', coalesce(entry.value->'reports', 'true'::jsonb),
      'staff', coalesce(entry.value->'staff', 'true'::jsonb),
      'truck_dispatch', 'false'::jsonb,
      'customer_catalog', coalesce(entry.value->'customer_catalog', (entry.key <> 'retail' AND entry.key <> 'customer_app')::text::jsonb),
      'voice_order', coalesce(entry.value->'voice_order', 'true'::jsonb),
      'kiku_voice', coalesce(entry.value->'kiku_voice', 'true'::jsonb)
    ))
  FROM jsonb_each(coalesce(ps.default_modules, '{}'::jsonb)) AS entry(key, value)
), updated_at = now();

ALTER TABLE public.pricing_plans
  ALTER COLUMN default_modules SET DEFAULT '{"billing":true,"khata":true,"godown":true,"distributors":true,"suppliers":true,"reports":true,"staff":true,"truck_dispatch":false,"customer_catalog":true,"voice_order":true,"kiku_voice":true}'::jsonb;

ALTER TABLE public.platform_settings
  ALTER COLUMN default_modules SET DEFAULT '{"retail":{"billing":true,"khata":true,"godown":true,"distributors":false,"suppliers":true,"reports":true,"staff":true,"truck_dispatch":false,"customer_catalog":false,"voice_order":true,"kiku_voice":true},"wholesale":{"billing":true,"khata":true,"godown":true,"distributors":true,"suppliers":true,"reports":true,"staff":true,"truck_dispatch":false,"customer_catalog":true,"voice_order":true,"kiku_voice":true},"hybrid":{"billing":true,"khata":true,"godown":true,"distributors":true,"suppliers":true,"reports":true,"staff":true,"truck_dispatch":false,"customer_catalog":true,"voice_order":true,"kiku_voice":true},"mandi":{"billing":true,"khata":true,"godown":true,"distributors":true,"suppliers":true,"reports":true,"staff":true,"truck_dispatch":false,"customer_catalog":true,"voice_order":true,"kiku_voice":true},"customer_app":{"billing":true,"khata":true,"godown":true,"distributors":false,"suppliers":false,"reports":false,"staff":false,"truck_dispatch":false,"customer_catalog":true,"voice_order":true,"kiku_voice":false}}'::jsonb;

NOTIFY pgrst, 'reload schema';
