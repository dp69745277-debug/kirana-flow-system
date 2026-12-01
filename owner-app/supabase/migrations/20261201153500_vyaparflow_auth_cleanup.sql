-- ============================================================================
-- VyaparFlow: Auth Hygiene, Duplicate Check & Complete Store/Staff Deletion
-- Safe, idempotent migration (run in Supabase SQL Editor).
-- ============================================================================

-- 1. Instant Duplicate Account Check RPC (checks auth.users, store_users, stores)
-- Callable during Signup Step 1 / OTP check by anon & authenticated users.
CREATE OR REPLACE FUNCTION public.check_user_exists(
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_email text := lower(nullif(trim(coalesce(p_email, '')), ''));
  v_derived_email text;
BEGIN
  IF length(v_phone) > 10 THEN
    v_phone := right(v_phone, 10);
  END IF;

  IF v_phone <> '' THEN
    v_derived_email := v_phone || '@kirana.app';
  END IF;

  -- Check public.stores
  IF v_phone <> '' AND EXISTS (
    SELECT 1 FROM public.stores s WHERE s.phone = v_phone
  ) THEN
    RETURN true;
  END IF;

  -- Check public.store_users
  IF v_phone <> '' AND EXISTS (
    SELECT 1 FROM public.store_users su WHERE su.phone = v_phone
  ) THEN
    RETURN true;
  END IF;

  -- Check auth.users by email (explicit or phone-derived) or phone
  IF EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE (v_email IS NOT NULL AND lower(u.email) = v_email)
       OR (v_derived_email IS NOT NULL AND lower(u.email) = v_derived_email)
       OR (
         v_phone <> ''
         AND regexp_replace(coalesce(u.phone, ''), '\D', '', 'g') IN (v_phone, '91' || v_phone)
       )
  ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.check_user_exists(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_user_exists(text, text) TO anon, authenticated;

-- 2. Ensure foreign keys allow safe cascading cleanup when removing stores/users
DO $$
BEGIN
  -- Ensure truck_dispatches, cash_handovers, notifications, push_tokens cascade on store delete
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'truck_dispatches') THEN
    ALTER TABLE public.truck_dispatches DROP CONSTRAINT IF EXISTS truck_dispatches_store_id_fkey;
    ALTER TABLE public.truck_dispatches
      ADD CONSTRAINT truck_dispatches_store_id_fkey
      FOREIGN KEY (store_id) REFERENCES public.stores(id) ON DELETE CASCADE;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'cash_handovers') THEN
    ALTER TABLE public.cash_handovers DROP CONSTRAINT IF EXISTS cash_handovers_store_id_fkey;
    ALTER TABLE public.cash_handovers
      ADD CONSTRAINT cash_handovers_store_id_fkey
      FOREIGN KEY (store_id) REFERENCES public.stores(id) ON DELETE CASCADE;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'notifications') THEN
    ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_store_id_fkey;
    ALTER TABLE public.notifications
      ADD CONSTRAINT notifications_store_id_fkey
      FOREIGN KEY (store_id) REFERENCES public.stores(id) ON DELETE CASCADE;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'push_tokens') THEN
    ALTER TABLE public.push_tokens DROP CONSTRAINT IF EXISTS push_tokens_store_id_fkey;
    ALTER TABLE public.push_tokens
      ADD CONSTRAINT push_tokens_store_id_fkey
      FOREIGN KEY (store_id) REFERENCES public.stores(id) ON DELETE CASCADE;
  END IF;
END $$;

-- 3. Complete Store Cascade Helper RPC (invoked securely by Owner/Super Admin or delete-store-completely Edge Function)
-- Note: Deletes ALL domain rows linked to p_store_id, returning list of linked auth_user_ids for auth.users purge.
CREATE OR REPLACE FUNCTION public.delete_store_cascade(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_uid uuid := auth.uid();
  v_is_allowed boolean := false;
  v_auth_ids uuid[] := ARRAY[]::uuid[];
  v_shop_name text;
BEGIN
  IF p_store_id IS NULL THEN
    RAISE EXCEPTION 'store_id is required';
  END IF;

  -- Authorization check: allow service_role (when called by Edge Function) OR Store Owner OR Super Admin
  IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
    v_is_allowed := true;
  ELSIF v_caller_uid IS NOT NULL THEN
    v_is_allowed := public.is_store_owner(p_store_id) OR public.is_super_admin();
  END IF;

  IF NOT v_is_allowed THEN
    RAISE EXCEPTION 'Only the Store Owner or Super Admin can permanently delete this store';
  END IF;

  SELECT shop_name INTO v_shop_name FROM public.stores WHERE id = p_store_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store not found';
  END IF;

  -- Collect auth_user_ids linked to this store (excluding active platform admins or users linked to other stores)
  SELECT coalesce(array_agg(DISTINCT su.auth_user_id), ARRAY[]::uuid[])
  INTO v_auth_ids
  FROM public.store_users su
  WHERE su.store_id = p_store_id
    AND su.auth_user_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.store_users other
      WHERE other.auth_user_id = su.auth_user_id AND other.store_id <> p_store_id
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.platform_admins pa
      WHERE pa.auth_user_id = su.auth_user_id
    );

  -- Clean tables in safe dependency order (audit_logs allowed here via SECURITY DEFINER owner context)
  IF to_regclass('public.cash_handovers') IS NOT NULL THEN
    DELETE FROM public.cash_handovers WHERE store_id = p_store_id;
  END IF;
  IF to_regclass('public.truck_dispatches') IS NOT NULL THEN
    DELETE FROM public.truck_dispatches WHERE store_id = p_store_id;
  END IF;
  IF to_regclass('public.notifications') IS NOT NULL THEN
    DELETE FROM public.notifications WHERE store_id = p_store_id;
  END IF;
  IF to_regclass('public.push_tokens') IS NOT NULL THEN
    DELETE FROM public.push_tokens WHERE store_id = p_store_id;
  END IF;
  IF to_regclass('public.payment_transactions') IS NOT NULL THEN
    DELETE FROM public.payment_transactions WHERE store_id = p_store_id;
  END IF;
  IF to_regclass('public.saas_payments') IS NOT NULL THEN
    DELETE FROM public.saas_payments WHERE store_id = p_store_id;
  END IF;
  IF to_regclass('public.store_payment_gateways') IS NOT NULL THEN
    DELETE FROM public.store_payment_gateways WHERE store_id = p_store_id;
  END IF;

  DELETE FROM public.staff_agency_permissions
  WHERE staff_user_id IN (SELECT id FROM public.store_users WHERE store_id = p_store_id);
  DELETE FROM public.staff_customer_permissions
  WHERE staff_user_id IN (SELECT id FROM public.store_users WHERE store_id = p_store_id);

  DELETE FROM public.order_items
  WHERE order_id IN (SELECT id FROM public.orders WHERE store_id = p_store_id);
  DELETE FROM public.khata_transactions WHERE store_id = p_store_id;
  DELETE FROM public.orders WHERE store_id = p_store_id;
  DELETE FROM public.stock_transactions WHERE store_id = p_store_id;
  DELETE FROM public.price_alerts WHERE store_id = p_store_id;
  DELETE FROM public.agency_payments WHERE store_id = p_store_id;
  DELETE FROM public.pending_hisaab WHERE store_id = p_store_id;
  DELETE FROM public.daily_hisaab WHERE store_id = p_store_id;
  DELETE FROM public.wholesale_customers WHERE store_id = p_store_id;
  DELETE FROM public.inventory_items WHERE store_id = p_store_id;
  DELETE FROM public.categories WHERE store_id = p_store_id;
  DELETE FROM public.agencies WHERE store_id = p_store_id;
  DELETE FROM public.audit_logs WHERE store_id = p_store_id;
  DELETE FROM public.store_users WHERE store_id = p_store_id;
  DELETE FROM public.stores WHERE id = p_store_id;

  RETURN jsonb_build_object(
    'ok', true,
    'store_id', p_store_id,
    'shop_name', v_shop_name,
    'auth_user_ids', to_jsonb(v_auth_ids)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_store_cascade(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_store_cascade(uuid) TO authenticated, service_role;

-- Keep legacy delete_store_permanently alias aligned cleanly if called directly
CREATE OR REPLACE FUNCTION public.delete_store_permanently(p_store_id uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.delete_store_cascade(p_store_id);
$$;

REVOKE ALL ON FUNCTION public.delete_store_permanently(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_store_permanently(uuid) TO authenticated, service_role;
