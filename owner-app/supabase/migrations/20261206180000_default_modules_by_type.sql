-- ============================================================================
-- Move Module Toggles to Super Admin Default Templates
-- Safe, idempotent migration (PostgreSQL 17 / Supabase).
-- Preserves all existing stores, Cashfree webhooks, promos, partners,
-- mandi connections, and delete RPCs.
-- ============================================================================

-- 1. Helper default templates for each business type + Customer App
-- ----------------------------------------------------------------------------
ALTER TABLE public.pricing_plans
  ADD COLUMN IF NOT EXISTS default_modules jsonb;

UPDATE public.pricing_plans
SET default_modules = CASE store_type
  WHEN 'retail' THEN '{"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": false, "voice_order": true}'::jsonb
  WHEN 'wholesale' THEN '{"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true}'::jsonb
  WHEN 'hybrid' THEN '{"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true}'::jsonb
  WHEN 'mandi' THEN '{"billing": true, "khata": true, "godown": true, "truck_dispatch": true, "customer_catalog": true, "voice_order": true}'::jsonb
  ELSE '{"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true}'::jsonb
END
WHERE default_modules IS NULL;

ALTER TABLE public.pricing_plans
  ALTER COLUMN default_modules SET DEFAULT '{"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true}'::jsonb,
  ALTER COLUMN default_modules SET NOT NULL;

-- 2. platform_settings.default_modules + platform_runtime_status mirror
-- ----------------------------------------------------------------------------
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS default_modules jsonb;

UPDATE public.platform_settings
SET default_modules = jsonb_build_object(
  'retail', '{"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": false, "voice_order": true}'::jsonb,
  'wholesale', '{"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true}'::jsonb,
  'hybrid', '{"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true}'::jsonb,
  'mandi', '{"billing": true, "khata": true, "godown": true, "truck_dispatch": true, "customer_catalog": true, "voice_order": true}'::jsonb,
  'customer_app', '{"billing": true, "khata": true, "godown": true, "truck_dispatch": true, "customer_catalog": true, "voice_order": true}'::jsonb
)
WHERE default_modules IS NULL;

ALTER TABLE public.platform_settings
  ALTER COLUMN default_modules SET DEFAULT '{
    "retail": {"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": false, "voice_order": true},
    "wholesale": {"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true},
    "hybrid": {"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true},
    "mandi": {"billing": true, "khata": true, "godown": true, "truck_dispatch": true, "customer_catalog": true, "voice_order": true},
    "customer_app": {"billing": true, "khata": true, "godown": true, "truck_dispatch": true, "customer_catalog": true, "voice_order": true}
  }'::jsonb,
  ALTER COLUMN default_modules SET NOT NULL;

ALTER TABLE public.platform_runtime_status
  ADD COLUMN IF NOT EXISTS default_modules jsonb;

CREATE OR REPLACE FUNCTION public.sync_platform_runtime_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_fallback_defaults jsonb := '{
    "retail": {"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": false, "voice_order": true},
    "wholesale": {"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true},
    "hybrid": {"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true},
    "mandi": {"billing": true, "khata": true, "godown": true, "truck_dispatch": true, "customer_catalog": true, "voice_order": true},
    "customer_app": {"billing": true, "khata": true, "godown": true, "truck_dispatch": true, "customer_catalog": true, "voice_order": true}
  }'::jsonb;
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
    default_modules,
    updated_at
  )
  VALUES (
    'default',
    NEW.id,
    coalesce(nullif(trim(NEW.app_name), ''), nullif(trim(NEW.brand_name), ''), 'VyaparFlow'),
    coalesce(nullif(trim(NEW.tagline), ''), 'Smart B2B & Wholesale Trade Platform'),
    NEW.logo_url,
    coalesce(nullif(trim(NEW.primary_color), ''), '#0F766E'),
    coalesce(nullif(trim(NEW.accent_color), ''), '#D97706'),
    NEW.support_whatsapp,
    NEW.support_phone,
    coalesce(nullif(trim(NEW.support_email), ''), 'support@vyaparflow.in'),
    coalesce(nullif(trim(NEW.office_address), ''), 'Wholesale Market Hub, Office No. 12, Maharashtra, India'),
    coalesce(NEW.maintenance_owner, false),
    coalesce(NEW.maintenance_customer, false),
    coalesce(nullif(trim(NEW.maintenance_message), ''), 'We are upgrading our servers to make your billing & wholesale experience even faster. All your data is 100% safe!'),
    NEW.maintenance_eta,
    coalesce(NEW.default_modules, v_fallback_defaults),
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
    default_modules = EXCLUDED.default_modules,
    updated_at = EXCLUDED.updated_at;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_platform_runtime_status() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_platform_runtime_status ON public.platform_settings;
CREATE TRIGGER trg_sync_platform_runtime_status
  AFTER INSERT OR UPDATE ON public.platform_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_platform_runtime_status();

-- Backfill platform_runtime_status cleanly from latest platform_settings row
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
  default_modules,
  updated_at
)
SELECT
  'default',
  ps.id,
  coalesce(nullif(trim(ps.app_name), ''), nullif(trim(ps.brand_name), ''), 'VyaparFlow'),
  coalesce(nullif(trim(ps.tagline), ''), 'Smart B2B & Wholesale Trade Platform'),
  ps.logo_url,
  coalesce(nullif(trim(ps.primary_color), ''), '#0F766E'),
  coalesce(nullif(trim(ps.accent_color), ''), '#D97706'),
  ps.support_whatsapp,
  ps.support_phone,
  coalesce(nullif(trim(ps.support_email), ''), 'support@vyaparflow.in'),
  coalesce(nullif(trim(ps.office_address), ''), 'Wholesale Market Hub, Office No. 12, Maharashtra, India'),
  coalesce(ps.maintenance_owner, false),
  coalesce(ps.maintenance_customer, false),
  coalesce(nullif(trim(ps.maintenance_message), ''), 'We are upgrading our servers to make your billing & wholesale experience even faster. All your data is 100% safe!'),
  ps.maintenance_eta,
  ps.default_modules,
  coalesce(ps.updated_at, now())
FROM public.platform_settings ps
ORDER BY ps.updated_at DESC NULLS LAST
LIMIT 1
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
  default_modules = EXCLUDED.default_modules,
  updated_at = EXCLUDED.updated_at;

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
        'app_name', coalesce(nullif(trim(to_jsonb(ps)->>'app_name'), ''), nullif(trim(to_jsonb(ps)->>'brand_name'), ''), 'VyaparFlow'),
        'tagline', coalesce(nullif(trim(to_jsonb(ps)->>'tagline'), ''), 'Smart B2B & Wholesale Trade Platform'),
        'logo_url', to_jsonb(ps)->>'logo_url',
        'primary_color', coalesce(nullif(trim(to_jsonb(ps)->>'primary_color'), ''), '#0F766E'),
        'accent_color', coalesce(nullif(trim(to_jsonb(ps)->>'accent_color'), ''), '#D97706'),
        'support_whatsapp', to_jsonb(ps)->>'support_whatsapp',
        'support_phone', to_jsonb(ps)->>'support_phone',
        'support_email', coalesce(nullif(trim(to_jsonb(ps)->>'support_email'), ''), 'support@vyaparflow.in'),
        'office_address', coalesce(nullif(trim(to_jsonb(ps)->>'office_address'), ''), 'Wholesale Market Hub, Office No. 12, Maharashtra, India'),
        'maintenance_owner', coalesce((to_jsonb(ps)->>'maintenance_owner')::boolean, false),
        'maintenance_customer', coalesce((to_jsonb(ps)->>'maintenance_customer')::boolean, false),
        'maintenance_message', coalesce(nullif(trim(to_jsonb(ps)->>'maintenance_message'), ''), 'We are upgrading our servers to make your billing & wholesale experience even faster. All your data is 100% safe!'),
        'maintenance_eta', to_jsonb(ps)->>'maintenance_eta',
        'default_modules', coalesce(ps.default_modules, '{
          "retail": {"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": false, "voice_order": true},
          "wholesale": {"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true},
          "hybrid": {"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true},
          "mandi": {"billing": true, "khata": true, "godown": true, "truck_dispatch": true, "customer_catalog": true, "voice_order": true},
          "customer_app": {"billing": true, "khata": true, "godown": true, "truck_dispatch": true, "customer_catalog": true, "voice_order": true}
        }'::jsonb),
        'updated_at', ps.updated_at
      )
      FROM public.platform_settings ps
      ORDER BY ps.updated_at DESC NULLS LAST
      LIMIT 1
    ),
    jsonb_build_object(
      'id', NULL,
      'app_name', 'VyaparFlow',
      'tagline', 'Smart B2B & Wholesale Trade Platform',
      'logo_url', NULL,
      'primary_color', '#0F766E',
      'accent_color', '#D97706',
      'support_whatsapp', NULL,
      'support_phone', NULL,
      'support_email', 'support@vyaparflow.in',
      'office_address', 'Wholesale Market Hub, Office No. 12, Maharashtra, India',
      'maintenance_owner', false,
      'maintenance_customer', false,
      'maintenance_message', 'We are upgrading our servers to make your billing & wholesale experience even faster. All your data is 100% safe!',
      'maintenance_eta', '30 mins',
      'default_modules', '{
        "retail": {"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": false, "voice_order": true},
        "wholesale": {"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true},
        "hybrid": {"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true},
        "mandi": {"billing": true, "khata": true, "godown": true, "truck_dispatch": true, "customer_catalog": true, "voice_order": true},
        "customer_app": {"billing": true, "khata": true, "godown": true, "truck_dispatch": true, "customer_catalog": true, "voice_order": true}
      }'::jsonb,
      'updated_at', now()
    )
  );
$$;

REVOKE ALL ON FUNCTION public.get_platform_branding() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_platform_branding() TO anon, authenticated;

-- 3. Update finalize_owner_signup RPC so new stores automatically inherit
--    Admin-configured pricing_plans.default_modules / platform_settings.default_modules
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.finalize_owner_signup(text, jsonb, text);

CREATE OR REPLACE FUNCTION public.finalize_owner_signup(
  p_store_type text,
  p_enabled_modules jsonb DEFAULT NULL,
  p_language text DEFAULT 'en'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_raw_type text := lower(trim(coalesce(p_store_type, '')));
  v_clean_type text;
  v_plan_type text;
  v_lang text;
  v_store_id uuid;
  v_is_wholesale boolean;
  v_flags jsonb;
  v_plan_defaults jsonb;
  v_settings_defaults jsonb;
  v_modules jsonb;
  v_updated public.stores%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF v_raw_type NOT IN ('retail', 'wholesale', 'mix', 'hybrid', 'mandi') THEN
    RAISE EXCEPTION 'Invalid store_type: "%"', coalesce(p_store_type, '');
  END IF;

  v_clean_type := CASE WHEN v_raw_type = 'hybrid' THEN 'mix' ELSE v_raw_type END;
  v_plan_type := CASE WHEN v_clean_type = 'mix' THEN 'hybrid' ELSE v_clean_type END;
  v_lang := CASE WHEN lower(trim(coalesce(p_language, 'en'))) IN ('en', 'mr', 'hi', 'hinglish') THEN lower(trim(p_language)) ELSE 'en' END;

  SELECT su.store_id INTO v_store_id
  FROM public.store_users su
  WHERE su.auth_user_id = v_uid
    AND lower(su.role::text) = 'owner'
  ORDER BY su.created_at DESC
  LIMIT 1;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'Owner store record not found for current user';
  END IF;

  SELECT pp.default_modules INTO v_plan_defaults
  FROM public.pricing_plans pp
  WHERE pp.store_type = v_plan_type
  LIMIT 1;

  IF v_plan_defaults IS NULL THEN
    SELECT (ps.default_modules -> v_plan_type) INTO v_settings_defaults
    FROM public.platform_settings ps
    ORDER BY ps.updated_at DESC NULLS LAST
    LIMIT 1;
    v_plan_defaults := v_settings_defaults;
  END IF;

  v_modules := jsonb_build_object(
    'billing', true,
    'khata', true,
    'godown', true,
    'truck_dispatch', (v_clean_type = 'mandi'),
    'customer_catalog', (v_clean_type <> 'retail'),
    'voice_order', true
  )
  || coalesce(v_plan_defaults, '{}'::jsonb)
  || coalesce(p_enabled_modules, '{}'::jsonb);

  IF v_clean_type <> 'mandi' THEN
    v_modules := jsonb_set(v_modules, '{truck_dispatch}', 'false'::jsonb, true);
  END IF;

  v_is_wholesale := v_clean_type IN ('wholesale', 'mix', 'mandi');

  v_flags := jsonb_build_object(
    'retail_module', true,
    'godown_inventory', true,
    'daily_hisaab', true,
    'agencies', true,
    'dead_stock_tracker', true,
    'reports', true,
    'staff_module', true,
    'wholesale_module', v_is_wholesale,
    'wholesale_orders', v_is_wholesale,
    'customer_directory', v_is_wholesale,
    'khata_ledger', v_is_wholesale,
    'whatsapp_reminders', v_is_wholesale,
    'customer_app_accounts', v_is_wholesale,
    'pdf_exports', true,
    'max_staff_limit', 10
  );

  UPDATE public.stores
  SET store_type = v_clean_type::public.store_type,
      feature_flags = coalesce(feature_flags, '{}'::jsonb) || v_flags,
      enabled_modules = v_modules,
      language = v_lang
  WHERE id = v_store_id
  RETURNING * INTO v_updated;

  RETURN to_jsonb(v_updated);
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_owner_signup(text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_owner_signup(text, jsonb, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
