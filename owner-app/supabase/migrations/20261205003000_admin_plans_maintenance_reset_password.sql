-- ============================================================================
-- VyaparFlow: Pricing Plans, Live Maintenance Mode & OTP Password Reset
-- Safe, idempotent migration (PostgreSQL 17 / Supabase).
-- Preserves all existing delete RPCs, store_type separation, and table data.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. public.pricing_plans (Store-Type Pricing Tiers managed by Super Admin)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pricing_plans (
  store_type text PRIMARY KEY CHECK (store_type IN ('retail', 'wholesale', 'hybrid', 'mandi')),
  monthly_price numeric NOT NULL DEFAULT 499,
  quarterly_price numeric NOT NULL DEFAULT 1299,
  yearly_price numeric NOT NULL DEFAULT 4999,
  custom_days integer NOT NULL DEFAULT 180,
  custom_price numeric NOT NULL DEFAULT 2499,
  trial_days integer NOT NULL DEFAULT 7,
  plan_tagline text NOT NULL DEFAULT 'All-in-one Smart Trade Plan',
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.pricing_plans (
  store_type, monthly_price, quarterly_price, yearly_price, custom_days, custom_price, trial_days, plan_tagline, is_active
)
VALUES
  ('retail', 299, 799, 2999, 180, 1499, 7, 'Simple Kirana Billing, Stock & Daily Hisaab', true),
  ('wholesale', 499, 1349, 4999, 180, 2499, 7, 'B2B Orders, Buyer Khata Ledger & Mandi Ordering', true),
  ('hybrid', 599, 1599, 5999, 180, 2999, 7, 'Retail Billing + Wholesale Orders & Customer Storefront', true),
  ('mandi', 999, 2699, 9999, 180, 4999, 7, 'Mandi Pedhi, Connected Buyers & Live Truck Dispatch', true)
ON CONFLICT (store_type) DO NOTHING;

ALTER TABLE public.pricing_plans ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.pricing_plans FROM PUBLIC;
GRANT SELECT ON public.pricing_plans TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.pricing_plans TO authenticated;

DROP POLICY IF EXISTS "pricing_plans_public_read" ON public.pricing_plans;
CREATE POLICY "pricing_plans_public_read"
  ON public.pricing_plans
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "pricing_plans_admin_write" ON public.pricing_plans;
CREATE POLICY "pricing_plans_admin_write"
  ON public.pricing_plans
  FOR ALL
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- ----------------------------------------------------------------------------
-- 2. public.platform_settings Maintenance Columns & Gateway Constraints
-- ----------------------------------------------------------------------------
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS maintenance_owner boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS maintenance_customer boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS maintenance_message text NOT NULL DEFAULT 'We are upgrading our servers to make your billing & mandi experience even faster. All your data is 100% safe!',
  ADD COLUMN IF NOT EXISTS maintenance_eta text DEFAULT '30 mins';

DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.platform_settings'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%gateway_provider%'
  LOOP
    EXECUTE format('ALTER TABLE public.platform_settings DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.platform_settings
    ADD CONSTRAINT platform_settings_gateway_provider_check
    CHECK (gateway_provider IN ('manual_upi', 'custom_upi', 'razorpay', 'cashfree'));
END $$;

-- ----------------------------------------------------------------------------
-- 3. public.platform_runtime_status (Safe non-secret Realtime sync mirror)
-- Exposes ONLY branding + maintenance fields to Owner & Customer apps so
-- gateway API secrets in platform_settings remain locked down.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_runtime_status (
  id text PRIMARY KEY DEFAULT 'default',
  settings_id uuid,
  app_name text NOT NULL DEFAULT 'VyaparFlow',
  tagline text NOT NULL DEFAULT 'Smart Mandi & Wholesale Trade Platform',
  logo_url text,
  primary_color text NOT NULL DEFAULT '#0F766E',
  accent_color text NOT NULL DEFAULT '#D97706',
  support_whatsapp text,
  support_phone text,
  maintenance_owner boolean NOT NULL DEFAULT false,
  maintenance_customer boolean NOT NULL DEFAULT false,
  maintenance_message text NOT NULL DEFAULT 'We are upgrading our servers to make your billing & mandi experience even faster. All your data is 100% safe!',
  maintenance_eta text DEFAULT '30 mins',
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_runtime_status ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.platform_runtime_status FROM PUBLIC;
GRANT SELECT ON public.platform_runtime_status TO anon, authenticated;

DROP POLICY IF EXISTS "runtime_status_public_read" ON public.platform_runtime_status;
CREATE POLICY "runtime_status_public_read"
  ON public.platform_runtime_status
  FOR SELECT
  TO anon, authenticated
  USING (true);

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
    maintenance_owner = EXCLUDED.maintenance_owner,
    maintenance_customer = EXCLUDED.maintenance_customer,
    maintenance_message = EXCLUDED.maintenance_message,
    maintenance_eta = EXCLUDED.maintenance_eta,
    updated_at = EXCLUDED.updated_at;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_platform_runtime_status ON public.platform_settings;
CREATE TRIGGER trg_sync_platform_runtime_status
  AFTER INSERT OR UPDATE ON public.platform_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_platform_runtime_status();

-- Backfill runtime mirror immediately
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
  maintenance_owner,
  maintenance_customer,
  maintenance_message,
  maintenance_eta,
  updated_at
)
SELECT
  'default',
  ps.id,
  coalesce(nullif(trim(ps.app_name), ''), nullif(trim(ps.brand_name), ''), 'VyaparFlow'),
  coalesce(nullif(trim(ps.tagline), ''), 'Smart Mandi & Wholesale Trade Platform'),
  ps.logo_url,
  coalesce(nullif(trim(ps.primary_color), ''), '#0F766E'),
  coalesce(nullif(trim(ps.accent_color), ''), '#D97706'),
  ps.support_whatsapp,
  ps.support_phone,
  coalesce(ps.maintenance_owner, false),
  coalesce(ps.maintenance_customer, false),
  coalesce(nullif(trim(ps.maintenance_message), ''), 'We are upgrading our servers to make your billing & mandi experience even faster. All your data is 100% safe!'),
  ps.maintenance_eta,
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
  maintenance_owner = EXCLUDED.maintenance_owner,
  maintenance_customer = EXCLUDED.maintenance_customer,
  maintenance_message = EXCLUDED.maintenance_message,
  maintenance_eta = EXCLUDED.maintenance_eta,
  updated_at = EXCLUDED.updated_at;

INSERT INTO public.platform_runtime_status (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- Enable Supabase Realtime safely for platform_runtime_status & pricing_plans
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.platform_runtime_status;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.pricing_plans;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. Update public.get_platform_branding() to include Maintenance fields
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 5. Enhance public.check_user_exists (Owner Signup + Multi-App Forgot Password)
-- Keeps default 2-arg behavior identical for Owner Signup duplicate prevention,
-- while supporting p_scope ('auth' | 'owner' | 'admin' | 'customer' | 'all').
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.check_user_exists(text, text);
DROP FUNCTION IF EXISTS public.check_user_exists(text, text, text);

CREATE OR REPLACE FUNCTION public.check_user_exists(
  p_email text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_scope text DEFAULT 'auth'
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_scope text := lower(coalesce(nullif(trim(p_scope), ''), 'auth'));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_email text := lower(nullif(trim(coalesce(p_email, '')), ''));
  v_derived_email text;
  v_match boolean := false;
BEGIN
  IF length(v_phone) > 10 THEN
    v_phone := right(v_phone, 10);
  END IF;

  IF v_phone <> '' THEN
    v_derived_email := v_phone || '@kirana.app';
  END IF;

  IF v_phone = '' AND v_email IS NULL THEN
    RETURN false;
  END IF;

  -- Scoped Admin check (platform_admins)
  IF v_scope = 'admin' THEN
    IF to_regclass('public.platform_admins') IS NOT NULL AND EXISTS (
      SELECT 1
      FROM public.platform_admins pa
      WHERE coalesce(pa.is_active, true) = true
        AND (
          (v_email IS NOT NULL AND lower(coalesce(pa.email, '')) = v_email)
          OR (v_derived_email IS NOT NULL AND lower(coalesce(pa.email, '')) = v_derived_email)
          OR (
            v_phone <> ''
            AND regexp_replace(coalesce(pa.phone, ''), '\D', '', 'g') IN (v_phone, '91' || v_phone)
          )
        )
    ) THEN
      RETURN true;
    END IF;
    RETURN false;
  END IF;

  -- Scoped Customer check (wholesale_customers)
  IF v_scope = 'customer' THEN
    IF v_phone <> '' AND to_regclass('public.wholesale_customers') IS NOT NULL AND EXISTS (
      SELECT 1
      FROM public.wholesale_customers wc
      WHERE coalesce(wc.is_active, true) = true
        AND regexp_replace(coalesce(wc.phone, ''), '\D', '', 'g') IN (v_phone, '91' || v_phone)
    ) THEN
      RETURN true;
    END IF;
    RETURN false;
  END IF;

  -- Check public.stores
  IF v_phone <> '' AND EXISTS (
    SELECT 1
    FROM public.stores s
    WHERE regexp_replace(coalesce(s.phone, ''), '\D', '', 'g') IN (v_phone, '91' || v_phone)
  ) THEN
    RETURN true;
  END IF;

  -- Check public.store_users
  IF v_phone <> '' AND EXISTS (
    SELECT 1
    FROM public.store_users su
    WHERE regexp_replace(coalesce(su.phone, ''), '\D', '', 'g') IN (v_phone, '91' || v_phone)
  ) THEN
    RETURN true;
  END IF;

  -- Check public.platform_admins
  IF to_regclass('public.platform_admins') IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    WHERE (v_email IS NOT NULL AND lower(coalesce(pa.email, '')) = v_email)
       OR (v_derived_email IS NOT NULL AND lower(coalesce(pa.email, '')) = v_derived_email)
       OR (v_phone <> '' AND regexp_replace(coalesce(pa.phone, ''), '\D', '', 'g') IN (v_phone, '91' || v_phone))
  ) THEN
    RETURN true;
  END IF;

  -- Check optional public.profiles safely
  IF to_regclass('public.profiles') IS NOT NULL THEN
    IF v_phone <> '' AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'phone'
    ) THEN
      EXECUTE
        'SELECT EXISTS (
          SELECT 1 FROM public.profiles
          WHERE regexp_replace(coalesce(phone, ''''), ''\D'', '''', ''g'') IN ($1, ''91'' || $1)
        )'
      INTO v_match
      USING v_phone;
      IF coalesce(v_match, false) THEN
        RETURN true;
      END IF;
    END IF;

    IF (v_email IS NOT NULL OR v_derived_email IS NOT NULL) AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'email'
    ) THEN
      EXECUTE
        'SELECT EXISTS (
          SELECT 1 FROM public.profiles
          WHERE ($1 IS NOT NULL AND lower(email) = $1)
             OR ($2 IS NOT NULL AND lower(email) = $2)
        )'
      INTO v_match
      USING v_email, v_derived_email;
      IF coalesce(v_match, false) THEN
        RETURN true;
      END IF;
    END IF;
  END IF;

  -- Check auth.users
  IF EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE (v_email IS NOT NULL AND lower(coalesce(u.email, '')) = v_email)
       OR (v_derived_email IS NOT NULL AND lower(coalesce(u.email, '')) = v_derived_email)
       OR (
         v_phone <> ''
         AND regexp_replace(coalesce(u.phone, ''), '\D', '', 'g') IN (v_phone, '91' || v_phone)
       )
  ) THEN
    RETURN true;
  END IF;

  -- Check wholesale_customers when explicitly asking for 'all'
  IF v_scope = 'all' AND v_phone <> '' AND to_regclass('public.wholesale_customers') IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.wholesale_customers wc
    WHERE regexp_replace(coalesce(wc.phone, ''), '\D', '', 'g') IN (v_phone, '91' || v_phone)
  ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.check_user_exists(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_user_exists(text, text, text) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6. public.reset_user_password_with_otp(p_identifier, p_new_password, p_scope)
-- Safely updates auth.users.encrypted_password via pgcrypto crypt+gen_salt('bf')
-- for Owners/Staff/Admins, and updates wholesale_customers.password_digest
-- for Customer Storefront buyers.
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
  v_derived_email text;
  v_hash text;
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
  END IF;

  -- Update auth.users for Admin / Owner / Staff scopes
  IF v_scope IN ('all', 'admin', 'owner') THEN
    v_hash := extensions.crypt(p_new_password, extensions.gen_salt('bf'));

    IF v_scope = 'admin' THEN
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

  -- Update wholesale_customers.password_digest for Customer App accounts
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
