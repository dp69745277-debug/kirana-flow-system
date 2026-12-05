-- ============================================================================
-- Phase 1: Promo Codes, Applied Promo Tracking & Legal Contact Fields
-- Safe, idempotent migration (PostgreSQL 17 / Supabase).
-- Preserves all existing tables, delete RPCs, and live platform data.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. public.promo_codes
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.promo_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  discount_type text NOT NULL CHECK (discount_type IN ('flat', 'percent')),
  discount_value numeric NOT NULL CHECK (discount_value > 0),
  max_uses integer CHECK (max_uses IS NULL OR max_uses > 0),
  used_count integer NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  expires_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.normalize_promo_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.code := upper(trim(coalesce(NEW.code, '')));
  IF NEW.code = '' THEN
    RAISE EXCEPTION 'Promo code cannot be empty';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalize_promo_code ON public.promo_codes;
CREATE TRIGGER trg_normalize_promo_code
  BEFORE INSERT OR UPDATE ON public.promo_codes
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_promo_code();

ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.promo_codes FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.promo_codes TO authenticated;

DROP POLICY IF EXISTS "promo_codes_read_active_or_admin" ON public.promo_codes;
CREATE POLICY "promo_codes_read_active_or_admin"
  ON public.promo_codes
  FOR SELECT
  TO authenticated
  USING (
    public.is_platform_admin()
    OR (
      is_active = true
      AND (expires_at IS NULL OR expires_at > now())
      AND (max_uses IS NULL OR used_count < max_uses)
    )
  );

DROP POLICY IF EXISTS "promo_codes_admin_write" ON public.promo_codes;
CREATE POLICY "promo_codes_admin_write"
  ON public.promo_codes
  FOR ALL
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- Safe Promo Validation RPC (callable by Store Owners cleanly before checkout)
DROP FUNCTION IF EXISTS public.validate_promo_code(text, numeric);

CREATE OR REPLACE FUNCTION public.validate_promo_code(
  p_code text,
  p_base_amount numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text := upper(trim(coalesce(p_code, '')));
  v_row public.promo_codes%ROWTYPE;
  v_base numeric := coalesce(p_base_amount, 0);
  v_discount numeric := 0;
  v_final numeric := 0;
BEGIN
  IF v_clean = '' THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'Please enter a promo code.');
  END IF;

  SELECT * INTO v_row
  FROM public.promo_codes pc
  WHERE upper(trim(pc.code)) = v_clean
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'Invalid promo code.');
  END IF;

  IF NOT v_row.is_active THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'This promo code is currently inactive.');
  END IF;

  IF v_row.expires_at IS NOT NULL AND v_row.expires_at <= now() THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'This promo code has expired.');
  END IF;

  IF v_row.max_uses IS NOT NULL AND v_row.used_count >= v_row.max_uses THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'This promo code has reached its maximum usage limit.');
  END IF;

  IF p_base_amount IS NOT NULL AND v_base > 0 THEN
    IF v_row.discount_type = 'percent' THEN
      v_discount := round((v_base * least(100, v_row.discount_value)) / 100.0, 2);
    ELSE
      v_discount := round(least(v_base, v_row.discount_value), 2);
    END IF;
    -- Cashfree requires at least ₹1 minimum payable order amount unless explicitly handled
    v_final := greatest(1, round(v_base - v_discount, 2));
    v_discount := round(v_base - v_final, 2);
  END IF;

  RETURN jsonb_build_object(
    'valid', true,
    'id', v_row.id,
    'code', v_row.code,
    'discount_type', v_row.discount_type,
    'discount_value', v_row.discount_value,
    'discount_amount', v_discount,
    'final_amount', v_final
  );
END;
$$;

REVOKE ALL ON FUNCTION public.validate_promo_code(text, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_promo_code(text, numeric) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Track applied promo code on public.saas_payments
-- ----------------------------------------------------------------------------
ALTER TABLE public.saas_payments
  ADD COLUMN IF NOT EXISTS applied_promo_code text,
  ADD COLUMN IF NOT EXISTS discount_amount numeric NOT NULL DEFAULT 0;

-- Helper RPC for Edge Functions / Admin to atomically increment promo usage once
CREATE OR REPLACE FUNCTION public.increment_promo_code_usage(p_code text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text := upper(trim(coalesce(p_code, '')));
BEGIN
  IF v_clean = '' THEN
    RETURN;
  END IF;

  UPDATE public.promo_codes
  SET used_count = used_count + 1
  WHERE upper(trim(code)) = v_clean;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_promo_code_usage(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.increment_promo_code_usage(text) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. Contact & Grievance Address fields on platform_settings + runtime sync
-- ----------------------------------------------------------------------------
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS support_email text DEFAULT 'support@vyaparflow.in',
  ADD COLUMN IF NOT EXISTS office_address text DEFAULT 'APMC Market Yard, Office No. 12, Maharashtra, India';

ALTER TABLE public.platform_runtime_status
  ADD COLUMN IF NOT EXISTS support_email text DEFAULT 'support@vyaparflow.in',
  ADD COLUMN IF NOT EXISTS office_address text DEFAULT 'APMC Market Yard, Office No. 12, Maharashtra, India';

CREATE OR REPLACE FUNCTION public.sync_platform_runtime_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.platform_runtime_status (
    id,
    settings_id,
    app_name,
    tagline,
    logo_url,
    primary_color,
    accent_color,
    support_whatsapp,
    support_phone,
    support_email,
    office_address,
    maintenance_owner,
    maintenance_customer,
    maintenance_message,
    maintenance_eta,
    updated_at
  )
  VALUES (
    'default',
    NEW.id,
    coalesce(nullif(trim(NEW.app_name), ''), nullif(trim(NEW.brand_name), ''), 'VyaparFlow'),
    coalesce(nullif(trim(NEW.tagline), ''), 'Smart Mandi & Wholesale Trade Platform'),
    NEW.logo_url,
    coalesce(nullif(trim(NEW.primary_color), ''), '#0F766E'),
    coalesce(nullif(trim(NEW.accent_color), ''), '#D97706'),
    NEW.support_whatsapp,
    NEW.support_phone,
    coalesce(nullif(trim(NEW.support_email), ''), 'support@vyaparflow.in'),
    coalesce(nullif(trim(NEW.office_address), ''), 'APMC Market Yard, Office No. 12, Maharashtra, India'),
    coalesce(NEW.maintenance_owner, false),
    coalesce(NEW.maintenance_customer, false),
    coalesce(nullif(trim(NEW.maintenance_message), ''), 'We are upgrading our servers to make your billing & mandi experience even faster. All your data is 100% safe!'),
    NEW.maintenance_eta,
    coalesce(NEW.updated_at, now())
  )
  ON CONFLICT (id) DO UPDATE SET
    settings_id = EXCLUDED.settings_id,
    app_name = EXCLUDED.app_name,
    tagline = EXCLUDED.tagline,
    logo_url = EXCLUDED.logo_url,
    primary_color = EXCLUDED.primary_color,
    accent_color = EXCLUDED.accent_color,
    support_whatsapp = EXCLUDED.support_whatsapp,
    support_phone = EXCLUDED.support_phone,
    support_email = EXCLUDED.support_email,
    office_address = EXCLUDED.office_address,
    maintenance_owner = EXCLUDED.maintenance_owner,
    maintenance_customer = EXCLUDED.maintenance_customer,
    maintenance_message = EXCLUDED.maintenance_message,
    maintenance_eta = EXCLUDED.maintenance_eta,
    updated_at = EXCLUDED.updated_at;

  RETURN NEW;
END;
$$;

-- Sync runtime mirror row immediately
UPDATE public.platform_runtime_status prs
SET
  support_email = coalesce(nullif(trim(ps.support_email), ''), 'support@vyaparflow.in'),
  office_address = coalesce(nullif(trim(ps.office_address), ''), 'APMC Market Yard, Office No. 12, Maharashtra, India')
FROM public.platform_settings ps
WHERE prs.id = 'default' AND (prs.settings_id = ps.id OR prs.settings_id IS NULL);

CREATE OR REPLACE FUNCTION public.get_platform_branding()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (
      SELECT jsonb_build_object(
        'id', ps.id,
        'app_name', coalesce(nullif(trim(ps.app_name), ''), nullif(trim(ps.brand_name), ''), 'VyaparFlow'),
        'tagline', coalesce(nullif(trim(ps.tagline), ''), 'Smart Mandi & Wholesale Trade Platform'),
        'logo_url', ps.logo_url,
        'primary_color', coalesce(nullif(trim(ps.primary_color), ''), '#0F766E'),
        'accent_color', coalesce(nullif(trim(ps.accent_color), ''), '#D97706'),
        'support_whatsapp', ps.support_whatsapp,
        'support_phone', ps.support_phone,
        'support_email', coalesce(nullif(trim(ps.support_email), ''), 'support@vyaparflow.in'),
        'office_address', coalesce(nullif(trim(ps.office_address), ''), 'APMC Market Yard, Office No. 12, Maharashtra, India'),
        'maintenance_owner', coalesce(ps.maintenance_owner, false),
        'maintenance_customer', coalesce(ps.maintenance_customer, false),
        'maintenance_message', coalesce(nullif(trim(ps.maintenance_message), ''), 'We are upgrading our servers to make your billing & mandi experience even faster. All your data is 100% safe!'),
        'maintenance_eta', ps.maintenance_eta,
        'updated_at', ps.updated_at
      )
      FROM public.platform_settings ps
      ORDER BY ps.updated_at DESC NULLS LAST
      LIMIT 1
    ),
    jsonb_build_object(
      'id', NULL,
      'app_name', 'VyaparFlow',
      'tagline', 'Smart Mandi & Wholesale Trade Platform',
      'logo_url', NULL,
      'primary_color', '#0F766E',
      'accent_color', '#D97706',
      'support_whatsapp', NULL,
      'support_phone', NULL,
      'support_email', 'support@vyaparflow.in',
      'office_address', 'APMC Market Yard, Office No. 12, Maharashtra, India',
      'maintenance_owner', false,
      'maintenance_customer', false,
      'maintenance_message', 'We are upgrading our servers to make your billing & mandi experience even faster. All your data is 100% safe!',
      'maintenance_eta', '30 mins',
      'updated_at', now()
    )
  );
$$;

REVOKE ALL ON FUNCTION public.get_platform_branding() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_platform_branding() TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
