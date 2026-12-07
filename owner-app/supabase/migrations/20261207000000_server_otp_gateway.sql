-- ============================================================================
-- Server-Side OTP Verification & Gateway Configuration Migration
-- Safe, idempotent migration (PostgreSQL 17 / Supabase).
-- Adds otp_verifications table, platform_settings OTP provider columns,
-- strict RLS protection (no browser read/write on secrets/OTPs), and
-- server-side verified OTP enforcement on password reset.
-- ============================================================================

-- 0. Ensure platform_admins.is_active exists for admin Forgot Password checks
-- ----------------------------------------------------------------------------
ALTER TABLE public.platform_admins
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

-- 1. Extend public.platform_settings with OTP Gateway Config Columns
-- ----------------------------------------------------------------------------
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS otp_provider text NOT NULL DEFAULT 'dev',
  ADD COLUMN IF NOT EXISTS otp_gateway_url text,
  ADD COLUMN IF NOT EXISTS otp_gateway_api_key text;

UPDATE public.platform_settings
SET otp_provider = 'dev'
WHERE otp_provider IS NULL
   OR otp_provider NOT IN ('dev', 'sms_gateway', 'whatsapp_cloud');

DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.platform_settings'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%otp_provider%'
  LOOP
    EXECUTE format('ALTER TABLE public.platform_settings DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.platform_settings
    ADD CONSTRAINT platform_settings_otp_provider_check
    CHECK (otp_provider IN ('dev', 'sms_gateway', 'whatsapp_cloud'));
END $$;

-- 2. Lock down public.platform_settings RLS so secrets are NEVER exposed
--    to anon or non-admin authenticated browsers.
-- ----------------------------------------------------------------------------
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.platform_settings FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.platform_settings TO authenticated;

DROP POLICY IF EXISTS "platform_settings_select_policy" ON public.platform_settings;
DROP POLICY IF EXISTS "platform_settings_modify_policy" ON public.platform_settings;
DROP POLICY IF EXISTS "platform_admin_select" ON public.platform_settings;
DROP POLICY IF EXISTS "super_admin_insert" ON public.platform_settings;
DROP POLICY IF EXISTS "super_admin_update" ON public.platform_settings;
DROP POLICY IF EXISTS "super_admin_delete" ON public.platform_settings;

CREATE POLICY "platform_admin_select" ON public.platform_settings
  FOR SELECT TO authenticated
  USING (public.is_platform_admin());

CREATE POLICY "super_admin_insert" ON public.platform_settings
  FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin());

CREATE POLICY "super_admin_update" ON public.platform_settings
  FOR UPDATE TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

CREATE POLICY "super_admin_delete" ON public.platform_settings
  FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- 3. Admin-only non-secret OTP config RPCs (never sends otp_gateway_api_key
--    back to any browser; accepts new secret write-only from Super Admin).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_otp_settings()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row record;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Platform Admin access required';
  END IF;

  SELECT
    ps.id,
    coalesce(ps.otp_provider, 'dev') AS otp_provider,
    ps.otp_gateway_url,
    length(trim(coalesce(ps.otp_gateway_api_key, ''))) > 0 AS has_api_key,
    CASE
      WHEN length(trim(coalesce(ps.otp_gateway_api_key, ''))) > 4
        THEN '••••' || right(trim(ps.otp_gateway_api_key), 4)
      WHEN length(trim(coalesce(ps.otp_gateway_api_key, ''))) > 0
        THEN '••••'
      ELSE NULL
    END AS api_key_hint
  INTO v_row
  FROM public.platform_settings ps
  ORDER BY ps.updated_at DESC NULLS LAST
  LIMIT 1;

  IF v_row IS NULL THEN
    RETURN jsonb_build_object(
      'settings_id', NULL,
      'otp_provider', 'dev',
      'otp_gateway_url', NULL,
      'has_api_key', false,
      'api_key_hint', NULL
    );
  END IF;

  RETURN jsonb_build_object(
    'settings_id', v_row.id,
    'otp_provider', v_row.otp_provider,
    'otp_gateway_url', v_row.otp_gateway_url,
    'has_api_key', v_row.has_api_key,
    'api_key_hint', v_row.api_key_hint
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_otp_settings() FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_otp_settings() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_save_otp_settings(
  p_otp_provider text,
  p_otp_gateway_url text DEFAULT NULL,
  p_otp_gateway_api_key text DEFAULT NULL,
  p_clear_api_key boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_provider text := lower(coalesce(nullif(trim(p_otp_provider), ''), 'dev'));
  v_url text := nullif(trim(coalesce(p_otp_gateway_url, '')), '');
  v_key text := nullif(trim(coalesce(p_otp_gateway_api_key, '')), '');
  v_id uuid;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only Super Admin can update OTP gateway settings';
  END IF;

  IF v_provider NOT IN ('dev', 'sms_gateway', 'whatsapp_cloud') THEN
    RAISE EXCEPTION 'Invalid OTP provider: %', v_provider;
  END IF;

  SELECT id INTO v_id
  FROM public.platform_settings
  ORDER BY updated_at DESC NULLS LAST
  LIMIT 1;

  IF v_id IS NULL THEN
    INSERT INTO public.platform_settings (
      otp_provider,
      otp_gateway_url,
      otp_gateway_api_key,
      updated_at
    )
    VALUES (
      v_provider,
      v_url,
      CASE WHEN p_clear_api_key THEN NULL ELSE v_key END,
      now()
    )
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.platform_settings
    SET
      otp_provider = v_provider,
      otp_gateway_url = v_url,
      otp_gateway_api_key = CASE
        WHEN p_clear_api_key THEN NULL
        WHEN v_key IS NOT NULL THEN v_key
        ELSE otp_gateway_api_key
      END,
      updated_at = now()
    WHERE id = v_id;
  END IF;

  RETURN public.admin_get_otp_settings();
END;
$$;

REVOKE ALL ON FUNCTION public.admin_save_otp_settings(text, text, text, boolean) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_save_otp_settings(text, text, text, boolean) TO authenticated;

-- 4. Create public.otp_verifications (Service Role only, zero direct client access)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.otp_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL,
  otp_hash text NOT NULL,
  purpose text NOT NULL DEFAULT 'login' CHECK (purpose IN ('login', 'signup', 'reset_password')),
  attempts integer NOT NULL DEFAULT 0,
  verified boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_otp_verifications_lookup
  ON public.otp_verifications (phone, purpose, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_otp_verifications_expires
  ON public.otp_verifications (expires_at);

ALTER TABLE public.otp_verifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.otp_verifications FROM anon, authenticated, PUBLIC;
GRANT ALL ON public.otp_verifications TO service_role;

DROP POLICY IF EXISTS "otp_verifications_no_direct_access" ON public.otp_verifications;
CREATE POLICY "otp_verifications_no_direct_access"
  ON public.otp_verifications
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

-- 5. Enforce verified server OTP before completing password reset
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.reset_user_password_with_otp(text, text);
DROP FUNCTION IF EXISTS public.reset_user_password_with_otp(text, text, text);

CREATE OR REPLACE FUNCTION public.reset_user_password_with_otp(
  p_identifier text,
  p_new_password text,
  p_scope text DEFAULT 'all'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_raw text := trim(coalesce(p_identifier, ''));
  v_scope text := lower(coalesce(nullif(trim(p_scope), ''), 'all'));
  v_is_email boolean := position('@' in v_raw) > 0;
  v_email text := CASE WHEN v_is_email THEN lower(v_raw) ELSE NULL END;
  v_digits text := regexp_replace(v_raw, '\D', '', 'g');
  v_email_digits text;
  v_derived_email text;
  v_derived_partner_email text;
  v_hash text;
  v_verified_otp_id uuid;
  v_auth_updated integer := 0;
  v_cust_updated integer := 0;
  v_cnt integer := 0;
BEGIN
  IF v_raw = '' THEN
    RAISE EXCEPTION 'Mobile number or email is required';
  END IF;

  IF length(trim(coalesce(p_new_password, ''))) < 6 THEN
    RAISE EXCEPTION 'Password must be at least 6 characters long';
  END IF;

  IF NOT v_is_email THEN
    IF length(v_digits) > 10 THEN
      v_digits := right(v_digits, 10);
    END IF;
    IF length(v_digits) <> 10 THEN
      RAISE EXCEPTION 'Enter a valid email or 10-digit mobile number';
    END IF;
    v_derived_email := v_digits || '@kirana.app';
    v_derived_partner_email := v_digits || '@partner.kirana.app';
  ELSE
    v_email_digits := CASE
      WHEN split_part(v_email, '@', 1) ~ '^\d{10}$'
        THEN split_part(v_email, '@', 1)
      ELSE NULL
    END;
  END IF;

  -- Require a genuinely server-verified OTP within the last 15 minutes of expiry
  SELECT ov.id INTO v_verified_otp_id
  FROM public.otp_verifications ov
  WHERE ov.purpose = 'reset_password'
    AND ov.verified = true
    AND ov.expires_at >= now() - interval '15 minutes'
    AND (
      (v_email IS NOT NULL AND lower(ov.phone) = v_email)
      OR (v_email_digits IS NOT NULL AND ov.phone = v_email_digits)
      OR (length(v_digits) = 10 AND ov.phone = v_digits)
    )
  ORDER BY ov.created_at DESC
  LIMIT 1;

  IF v_verified_otp_id IS NULL THEN
    RAISE EXCEPTION 'OTP verification required or expired. Please verify your OTP again.';
  END IF;

  IF v_scope IN ('all', 'admin', 'owner', 'partner') THEN
    v_hash := extensions.crypt(p_new_password, extensions.gen_salt('bf'));

    IF v_scope = 'partner' THEN
      UPDATE auth.users u
      SET encrypted_password = v_hash,
          updated_at = now()
      WHERE (
        u.id IN (
          SELECT p.auth_user_id
          FROM public.partners p
          WHERE p.auth_user_id IS NOT NULL
            AND (
              (v_email IS NOT NULL AND lower(coalesce(p.email, '')) = v_email)
              OR (length(v_digits) = 10 AND regexp_replace(coalesce(p.phone, ''), '\D', '', 'g') IN (v_digits, '91' || v_digits))
            )
        )
        OR (v_derived_partner_email IS NOT NULL AND lower(coalesce(u.email, '')) = v_derived_partner_email)
        OR (v_email IS NOT NULL AND lower(coalesce(u.email, '')) = v_email)
      );
      GET DIAGNOSTICS v_cnt = ROW_COUNT;
      v_auth_updated := v_auth_updated + v_cnt;

    ELSIF v_scope = 'admin' THEN
      UPDATE auth.users u
      SET encrypted_password = v_hash,
          updated_at = now()
      WHERE (
        to_regclass('public.platform_admins') IS NOT NULL
        AND (
          u.id IN (
            SELECT pa.auth_user_id
            FROM public.platform_admins pa
            WHERE pa.auth_user_id IS NOT NULL
              AND coalesce(pa.is_active, true) = true
              AND (
                (v_email IS NOT NULL AND lower(coalesce(pa.email, '')) = v_email)
                OR (v_derived_email IS NOT NULL AND lower(coalesce(pa.email, '')) = v_derived_email)
                OR (length(v_digits) = 10 AND regexp_replace(coalesce(pa.phone, ''), '\D', '', 'g') IN (v_digits, '91' || v_digits))
              )
          )
          OR (
            EXISTS (
              SELECT 1
              FROM public.platform_admins pa
              WHERE coalesce(pa.is_active, true) = true
                AND (
                  (v_email IS NOT NULL AND lower(coalesce(pa.email, '')) = v_email)
                  OR (v_derived_email IS NOT NULL AND lower(coalesce(pa.email, '')) = v_derived_email)
                  OR (length(v_digits) = 10 AND regexp_replace(coalesce(pa.phone, ''), '\D', '', 'g') IN (v_digits, '91' || v_digits))
                )
            )
            AND (
              (v_email IS NOT NULL AND lower(coalesce(u.email, '')) = v_email)
              OR (v_derived_email IS NOT NULL AND lower(coalesce(u.email, '')) = v_derived_email)
              OR (length(v_digits) = 10 AND regexp_replace(coalesce(u.phone, ''), '\D', '', 'g') IN (v_digits, '91' || v_digits))
            )
          )
        )
      );
      GET DIAGNOSTICS v_cnt = ROW_COUNT;
      v_auth_updated := v_auth_updated + v_cnt;

    ELSE
      UPDATE auth.users u
      SET encrypted_password = v_hash,
          updated_at = now()
      WHERE (v_email IS NOT NULL AND lower(coalesce(u.email, '')) = v_email)
         OR (v_derived_email IS NOT NULL AND lower(coalesce(u.email, '')) = v_derived_email)
         OR (
           NOT v_is_email
           AND length(v_digits) = 10
           AND regexp_replace(coalesce(u.phone, ''), '\D', '', 'g') IN (v_digits, '91' || v_digits)
         )
         OR (
           NOT v_is_email
           AND length(v_digits) = 10
           AND u.id IN (
             SELECT su.auth_user_id
             FROM public.store_users su
             WHERE su.auth_user_id IS NOT NULL
               AND regexp_replace(coalesce(su.phone, ''), '\D', '', 'g') IN (v_digits, '91' || v_digits)
           )
         );
      GET DIAGNOSTICS v_cnt = ROW_COUNT;
      v_auth_updated := v_auth_updated + v_cnt;
    END IF;
  END IF;

  IF v_scope IN ('all', 'customer')
     AND NOT v_is_email
     AND length(v_digits) = 10
     AND to_regclass('public.wholesale_customers') IS NOT NULL
  THEN
    UPDATE public.wholesale_customers wc
    SET password_digest = p_new_password
    WHERE coalesce(wc.is_active, true) = true
      AND regexp_replace(coalesce(wc.phone, ''), '\D', '', 'g') IN (v_digits, '91' || v_digits);
    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    v_cust_updated := v_cust_updated + v_cnt;
  END IF;

  IF (v_auth_updated + v_cust_updated) = 0 THEN
    RAISE EXCEPTION 'No matching active account found for password reset';
  END IF;

  -- Consume verified OTP so it cannot be replayed
  UPDATE public.otp_verifications
  SET expires_at = now() - interval '1 day'
  WHERE id = v_verified_otp_id;

  RETURN jsonb_build_object(
    'ok', true,
    'auth_updated', v_auth_updated,
    'customer_updated', v_cust_updated
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reset_user_password_with_otp(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reset_user_password_with_otp(text, text, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
