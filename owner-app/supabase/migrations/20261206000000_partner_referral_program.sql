-- ============================================================================
-- Phase 2: Partner / Affiliate Referral Portal, Commissions & Payouts
-- Safe, idempotent migration (PostgreSQL 17 / Supabase).
-- Preserves all Phase 1 features, delete RPCs, and existing store records.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extend platform_settings with Global Partner Commission Defaults
-- ----------------------------------------------------------------------------
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS default_partner_commission_type text NOT NULL DEFAULT 'percent'
    CHECK (default_partner_commission_type IN ('percent', 'flat')),
  ADD COLUMN IF NOT EXISTS default_partner_commission_value numeric NOT NULL DEFAULT 20,
  ADD COLUMN IF NOT EXISTS referral_buyer_discount_pct numeric NOT NULL DEFAULT 0;

-- ----------------------------------------------------------------------------
-- 2. Create public.partners table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  phone text NOT NULL UNIQUE,
  email text,
  upi_id text,
  referral_code text NOT NULL UNIQUE,
  commission_type text CHECK (commission_type IS NULL OR commission_type IN ('percent', 'flat')),
  commission_value numeric CHECK (commission_value IS NULL OR commission_value >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Normalize phone & referral_code + protect admin-only fields on self-updates
CREATE OR REPLACE FUNCTION public.partner_before_write_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_digits text;
  v_code text;
BEGIN
  v_digits := regexp_replace(coalesce(NEW.phone, ''), '\D', '', 'g');
  IF length(v_digits) > 10 THEN
    v_digits := right(v_digits, 10);
  END IF;
  IF length(v_digits) <> 10 THEN
    RAISE EXCEPTION 'Partner phone must be a valid 10-digit mobile number';
  END IF;
  NEW.phone := v_digits;

  IF NEW.email IS NOT NULL THEN
    NEW.email := nullif(lower(trim(NEW.email)), '');
  END IF;

  v_code := upper(regexp_replace(coalesce(NEW.referral_code, ''), '[^A-Za-z0-9_-]', '', 'g'));
  IF v_code = '' THEN
    v_code := 'PARTNER' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  END IF;
  NEW.referral_code := v_code;

  -- Prevent a non-admin partner from editing their own commission rates or active state
  IF TG_OP = 'UPDATE'
     AND auth.uid() IS NOT NULL
     AND current_setting('role', true) <> 'service_role'
     AND NOT public.is_platform_admin()
  THEN
    NEW.commission_type := OLD.commission_type;
    NEW.commission_value := OLD.commission_value;
    NEW.is_active := OLD.is_active;
    NEW.auth_user_id := OLD.auth_user_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_partner_before_write_guard ON public.partners;
CREATE TRIGGER trg_partner_before_write_guard
  BEFORE INSERT OR UPDATE ON public.partners
  FOR EACH ROW
  EXECUTE FUNCTION public.partner_before_write_guard();

-- ----------------------------------------------------------------------------
-- 3. Extend public.stores with Referral Tracking Columns
-- ----------------------------------------------------------------------------
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS referred_by_partner_id uuid REFERENCES public.partners(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS referral_code_used text;

CREATE INDEX IF NOT EXISTS idx_stores_referred_by_partner_id
  ON public.stores(referred_by_partner_id)
  WHERE referred_by_partner_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 4. Create public.partner_commissions table (idempotent on saas_payment_id)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.partner_commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.partners(id) ON DELETE CASCADE,
  store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL,
  store_name_snapshot text,
  saas_payment_id text NOT NULL UNIQUE,
  order_amount numeric NOT NULL DEFAULT 0,
  commission_amount numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'paid')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_partner_commissions_partner_id
  ON public.partner_commissions(partner_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Create public.partner_payouts table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.partner_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES public.partners(id) ON DELETE CASCADE,
  amount numeric NOT NULL CHECK (amount > 0),
  upi_id text NOT NULL,
  transaction_ref text,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'paid', 'rejected')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_partner_payouts_partner_id
  ON public.partner_payouts(partner_id, requested_at DESC);

-- ----------------------------------------------------------------------------
-- 6. Partner Security Helpers & Strict RLS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_current_partner(p_partner_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.partners p
    WHERE p.id = p_partner_id
      AND p.auth_user_id = auth.uid()
      AND coalesce(p.is_active, true) = true
  );
$$;

CREATE OR REPLACE FUNCTION public.get_partner_available_balance(p_partner_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT greatest(
    0,
    coalesce(
      (
        SELECT sum(pc.commission_amount)
        FROM public.partner_commissions pc
        WHERE pc.partner_id = p_partner_id
          AND pc.status IN ('approved', 'paid')
      ),
      0
    )
    -
    coalesce(
      (
        SELECT sum(pp.amount)
        FROM public.partner_payouts pp
        WHERE pp.partner_id = p_partner_id
          AND pp.status IN ('requested', 'paid')
      ),
      0
    )
  );
$$;

REVOKE ALL ON FUNCTION public.is_current_partner(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_partner_available_balance(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_current_partner(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_partner_available_balance(uuid) TO authenticated;

-- RLS: partners
ALTER TABLE public.partners ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.partners FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.partners TO authenticated;

DROP POLICY IF EXISTS "partners_select_own_or_admin" ON public.partners;
CREATE POLICY "partners_select_own_or_admin"
  ON public.partners
  FOR SELECT
  TO authenticated
  USING (auth_user_id = auth.uid() OR public.is_platform_admin());

DROP POLICY IF EXISTS "partners_insert_self_or_admin" ON public.partners;
CREATE POLICY "partners_insert_self_or_admin"
  ON public.partners
  FOR INSERT
  TO authenticated
  WITH CHECK (auth_user_id = auth.uid() OR public.is_platform_admin());

DROP POLICY IF EXISTS "partners_update_own_or_admin" ON public.partners;
CREATE POLICY "partners_update_own_or_admin"
  ON public.partners
  FOR UPDATE
  TO authenticated
  USING (auth_user_id = auth.uid() OR public.is_platform_admin())
  WITH CHECK (auth_user_id = auth.uid() OR public.is_platform_admin());

DROP POLICY IF EXISTS "partners_delete_admin_only" ON public.partners;
CREATE POLICY "partners_delete_admin_only"
  ON public.partners
  FOR DELETE
  TO authenticated
  USING (public.is_platform_admin());

-- RLS: partner_commissions
ALTER TABLE public.partner_commissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.partner_commissions FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.partner_commissions TO authenticated;

DROP POLICY IF EXISTS "partner_commissions_select_own_or_admin" ON public.partner_commissions;
CREATE POLICY "partner_commissions_select_own_or_admin"
  ON public.partner_commissions
  FOR SELECT
  TO authenticated
  USING (public.is_current_partner(partner_id) OR public.is_platform_admin());

DROP POLICY IF EXISTS "partner_commissions_admin_write" ON public.partner_commissions;
CREATE POLICY "partner_commissions_admin_write"
  ON public.partner_commissions
  FOR ALL
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- RLS: partner_payouts
ALTER TABLE public.partner_payouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.partner_payouts FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.partner_payouts TO authenticated;

DROP POLICY IF EXISTS "partner_payouts_select_own_or_admin" ON public.partner_payouts;
CREATE POLICY "partner_payouts_select_own_or_admin"
  ON public.partner_payouts
  FOR SELECT
  TO authenticated
  USING (public.is_current_partner(partner_id) OR public.is_platform_admin());

DROP POLICY IF EXISTS "partner_payouts_insert_own_balance_checked" ON public.partner_payouts;
CREATE POLICY "partner_payouts_insert_own_balance_checked"
  ON public.partner_payouts
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      public.is_current_partner(partner_id)
      AND status = 'requested'
      AND amount > 0
      AND amount <= public.get_partner_available_balance(partner_id)
      AND length(trim(coalesce(upi_id, ''))) >= 3
    )
    OR public.is_platform_admin()
  );

DROP POLICY IF EXISTS "partner_payouts_admin_update_delete" ON public.partner_payouts;
CREATE POLICY "partner_payouts_admin_update_delete"
  ON public.partner_payouts
  FOR UPDATE
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS "partner_payouts_admin_delete" ON public.partner_payouts;
CREATE POLICY "partner_payouts_admin_delete"
  ON public.partner_payouts
  FOR DELETE
  TO authenticated
  USING (public.is_platform_admin());

-- ----------------------------------------------------------------------------
-- 7. Safe RPCs for Referral Lookup, Store Linking, Partner Referrals & Auth
-- ----------------------------------------------------------------------------

-- Validate referral code publicly during Owner Signup without exposing sensitive partner data
CREATE OR REPLACE FUNCTION public.validate_referral_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text := upper(trim(coalesce(p_code, '')));
  v_partner public.partners%ROWTYPE;
  v_discount_pct numeric := 0;
BEGIN
  IF v_clean = '' THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'Empty referral code');
  END IF;

  SELECT * INTO v_partner
  FROM public.partners p
  WHERE upper(trim(p.referral_code)) = v_clean
    AND coalesce(p.is_active, true) = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'Referral code not found or inactive');
  END IF;

  SELECT coalesce(ps.referral_buyer_discount_pct, 0) INTO v_discount_pct
  FROM public.platform_settings ps
  ORDER BY ps.updated_at DESC NULLS LAST
  LIMIT 1;

  RETURN jsonb_build_object(
    'valid', true,
    'partner_id', v_partner.id,
    'partner_name', v_partner.name,
    'referral_code', v_partner.referral_code,
    'discount_pct', coalesce(v_discount_pct, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.validate_referral_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_referral_code(text) TO anon, authenticated;

-- Attach referral to the caller's newly created store cleanly
CREATE OR REPLACE FUNCTION public.link_store_referral(p_referral_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text := upper(trim(coalesce(p_referral_code, '')));
  v_store_id uuid;
  v_partner public.partners%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('linked', false, 'reason', 'Authentication required');
  END IF;

  IF v_clean = '' THEN
    RETURN jsonb_build_object('linked', false, 'reason', 'No referral code provided');
  END IF;

  SELECT su.store_id INTO v_store_id
  FROM public.store_users su
  WHERE su.auth_user_id = v_uid
    AND lower(su.role::text) = 'owner'
  ORDER BY su.created_at DESC
  LIMIT 1;

  IF v_store_id IS NULL THEN
    RETURN jsonb_build_object('linked', false, 'reason', 'Store not found');
  END IF;

  SELECT * INTO v_partner
  FROM public.partners p
  WHERE upper(trim(p.referral_code)) = v_clean
    AND coalesce(p.is_active, true) = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('linked', false, 'reason', 'Invalid referral code');
  END IF;

  UPDATE public.stores
  SET referred_by_partner_id = v_partner.id,
      referral_code_used = v_partner.referral_code
  WHERE id = v_store_id
    AND referred_by_partner_id IS NULL;

  RETURN jsonb_build_object(
    'linked', true,
    'store_id', v_store_id,
    'partner_id', v_partner.id,
    'referral_code', v_partner.referral_code
  );
END;
$$;

REVOKE ALL ON FUNCTION public.link_store_referral(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.link_store_referral(text) TO authenticated;

-- Partner App: safely list referred stores + commission earned without exposing private store fields
CREATE OR REPLACE FUNCTION public.get_partner_referred_stores()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  WITH my_partner AS (
    SELECT id
    FROM public.partners
    WHERE auth_user_id = auth.uid()
      AND coalesce(is_active, true) = true
    LIMIT 1
  ),
  comm_totals AS (
    SELECT store_id, coalesce(sum(commission_amount), 0) AS earned
    FROM public.partner_commissions
    WHERE partner_id = (SELECT id FROM my_partner)
      AND store_id IS NOT NULL
    GROUP BY store_id
  )
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'shop_name', s.shop_name,
        'store_type', s.store_type,
        'subscription_status', s.subscription_status,
        'is_active', s.is_active,
        'trial_ends_at', s.trial_ends_at,
        'subscription_ends_at', s.subscription_ends_at,
        'created_at', s.created_at,
        'commission_earned', coalesce(ct.earned, 0)
      )
      ORDER BY s.created_at DESC
    ),
    '[]'::jsonb
  )
  FROM public.stores s
  LEFT JOIN comm_totals ct ON ct.store_id = s.id
  WHERE s.referred_by_partner_id = (SELECT id FROM my_partner);
$$;

REVOKE ALL ON FUNCTION public.get_partner_referred_stores() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_partner_referred_stores() TO authenticated;

-- Expose global partner defaults safely for Partner Portal fallback display
CREATE OR REPLACE FUNCTION public.get_partner_program_defaults()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (
      SELECT jsonb_build_object(
        'default_partner_commission_type', coalesce(ps.default_partner_commission_type, 'percent'),
        'default_partner_commission_value', coalesce(ps.default_partner_commission_value, 20),
        'referral_buyer_discount_pct', coalesce(ps.referral_buyer_discount_pct, 0)
      )
      FROM public.platform_settings ps
      ORDER BY ps.updated_at DESC NULLS LAST
      LIMIT 1
    ),
    jsonb_build_object(
      'default_partner_commission_type', 'percent',
      'default_partner_commission_value', 20,
      'referral_buyer_discount_pct', 0
    )
  );
$$;

REVOKE ALL ON FUNCTION public.get_partner_program_defaults() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_partner_program_defaults() TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 8. Extend check_user_exists & reset_user_password_with_otp with 'partner' scope
-- Preserves all existing 'auth' | 'owner' | 'admin' | 'customer' | 'all' behavior.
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
  v_derived_partner_email text;
  v_match boolean := false;
BEGIN
  IF length(v_phone) > 10 THEN
    v_phone := right(v_phone, 10);
  END IF;

  IF v_phone <> '' THEN
    v_derived_email := v_phone || '@kirana.app';
    v_derived_partner_email := v_phone || '@partner.kirana.app';
  END IF;

  IF v_phone = '' AND v_email IS NULL THEN
    RETURN false;
  END IF;

  -- Scoped Partner check (partners + partner auth handles)
  IF v_scope = 'partner' THEN
    IF EXISTS (
      SELECT 1
      FROM public.partners p
      WHERE (v_email IS NOT NULL AND lower(coalesce(p.email, '')) = v_email)
         OR (v_phone <> '' AND regexp_replace(coalesce(p.phone, ''), '\D', '', 'g') IN (v_phone, '91' || v_phone))
    ) THEN
      RETURN true;
    END IF;
    IF EXISTS (
      SELECT 1
      FROM auth.users u
      WHERE (v_email IS NOT NULL AND lower(coalesce(u.email, '')) = v_email)
         OR (v_derived_partner_email IS NOT NULL AND lower(coalesce(u.email, '')) = v_derived_partner_email)
    ) THEN
      RETURN true;
    END IF;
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

  -- Default Owner/Auth checks
  IF v_phone <> '' AND EXISTS (
    SELECT 1
    FROM public.stores s
    WHERE regexp_replace(coalesce(s.phone, ''), '\D', '', 'g') IN (v_phone, '91' || v_phone)
  ) THEN
    RETURN true;
  END IF;

  IF v_phone <> '' AND EXISTS (
    SELECT 1
    FROM public.store_users su
    WHERE regexp_replace(coalesce(su.phone, ''), '\D', '', 'g') IN (v_phone, '91' || v_phone)
  ) THEN
    RETURN true;
  END IF;

  IF to_regclass('public.platform_admins') IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    WHERE (v_email IS NOT NULL AND lower(coalesce(pa.email, '')) = v_email)
       OR (v_derived_email IS NOT NULL AND lower(coalesce(pa.email, '')) = v_derived_email)
       OR (v_phone <> '' AND regexp_replace(coalesce(pa.phone, ''), '\D', '', 'g') IN (v_phone, '91' || v_phone))
  ) THEN
    RETURN true;
  END IF;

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
  v_derived_partner_email text;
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
    v_derived_partner_email := v_digits || '@partner.kirana.app';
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
