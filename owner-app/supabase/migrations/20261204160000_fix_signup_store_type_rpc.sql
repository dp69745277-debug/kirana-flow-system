-- ============================================================================
-- VyaparFlow: Fix Signup store_type Persistence (Enum + Finalize RPC)
-- Safe, idempotent migration (run in Supabase SQL Editor).
-- ============================================================================

-- 1. Ensure store_type enum supports all 4 business types (+ hybrid alias safely)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'store_type'
  ) THEN
    EXECUTE 'ALTER TYPE public.store_type ADD VALUE IF NOT EXISTS ''mandi''';
    EXECUTE 'ALTER TYPE public.store_type ADD VALUE IF NOT EXISTS ''hybrid''';
  END IF;
END $$;

-- Ensure enabled_modules exists cleanly
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS enabled_modules jsonb NOT NULL DEFAULT '{"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true}'::jsonb;

-- 2. Atomic RPC called right after owner auth signup to guarantee exact selected store_type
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
  v_lang text;
  v_store_id uuid;
  v_is_wholesale boolean;
  v_flags jsonb;
  v_modules jsonb;
  v_updated public.stores%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF v_raw_type NOT IN ('retail', 'wholesale', 'mix', 'hybrid', 'mandi') THEN
    RAISE EXCEPTION 'Invalid store_type: "%"', coalesce(p_store_type, '');
  END IF;

  -- Map 'hybrid' -> 'mix' unless DB expects 'mix'; both work identically across app
  v_clean_type := CASE WHEN v_raw_type = 'hybrid' THEN 'mix' ELSE v_raw_type END;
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

  v_modules := jsonb_build_object(
    'billing', true,
    'khata', true,
    'godown', true,
    'truck_dispatch', (v_clean_type = 'mandi'),
    'customer_catalog', (v_clean_type <> 'retail'),
    'voice_order', true
  ) || coalesce(p_enabled_modules, '{}'::jsonb);

  -- Enforce strict layer default: non-Mandi never enables truck_dispatch
  IF v_clean_type <> 'mandi' THEN
    v_modules := jsonb_set(v_modules, '{truck_dispatch}', 'false'::jsonb, true);
  END IF;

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

REVOKE ALL ON FUNCTION public.finalize_owner_signup(text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.finalize_owner_signup(text, jsonb, text) TO authenticated;
