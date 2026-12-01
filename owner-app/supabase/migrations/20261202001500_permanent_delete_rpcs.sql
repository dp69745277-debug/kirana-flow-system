-- ============================================================================
-- VyaparFlow: Direct PostgreSQL SECURITY DEFINER RPCs for Permanent Delete
-- Replaces Edge Functions completely (deletes all domain rows + auth.users)
-- Run in Supabase SQL Editor (creates functions owned by postgres with
-- search_path = public, auth).
-- ============================================================================

-- a) Delete a single Staff member permanently (store_users/staff/profiles + auth.users)
DROP FUNCTION IF EXISTS public.delete_staff_permanently(uuid);

CREATE OR REPLACE FUNCTION public.delete_staff_permanently(p_staff_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller_uid uuid := auth.uid();
  v_store_id uuid;
  v_store_user_id uuid;
  v_auth_user_id uuid;
  v_role text;
  v_is_super_admin boolean := false;
  v_is_owner boolean := false;
  v_other_store_links integer := 0;
  v_in_platform_admins boolean := false;
BEGIN
  IF p_staff_user_id IS NULL THEN
    RAISE EXCEPTION 'p_staff_user_id is required';
  END IF;

  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Locate matching row in public.store_users by either auth_user_id or store_users.id
  SELECT su.id, su.store_id, su.auth_user_id, su.role
  INTO v_store_user_id, v_store_id, v_auth_user_id, v_role
  FROM public.store_users su
  WHERE su.auth_user_id = p_staff_user_id
     OR su.id = p_staff_user_id
  ORDER BY (su.auth_user_id = p_staff_user_id) DESC
  LIMIT 1;

  -- Also check optional public.staff table if present in older/custom schemas
  IF v_store_id IS NULL AND to_regclass('public.staff') IS NOT NULL THEN
    EXECUTE
      'SELECT store_id, coalesce(auth_user_id, id) FROM public.staff WHERE id = $1 OR auth_user_id = $1 LIMIT 1'
    INTO v_store_id, v_auth_user_id
    USING p_staff_user_id;
  END IF;

  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'Staff account not found';
  END IF;

  IF lower(coalesce(v_role, 'staff')) = 'owner' THEN
    RAISE EXCEPTION 'Store owner cannot be removed via delete_staff_permanently';
  END IF;

  -- Check caller authorization: store owner OR super admin
  SELECT public.is_store_owner(v_store_id) INTO v_is_owner;
  SELECT public.is_super_admin() INTO v_is_super_admin;

  IF NOT v_is_super_admin AND to_regclass('public.profiles') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'is_super_admin'
    ) THEN
      EXECUTE 'SELECT coalesce(bool_or(is_super_admin), false) FROM public.profiles WHERE id = $1'
      INTO v_is_super_admin
      USING v_caller_uid;
    END IF;
  END IF;

  IF NOT (v_is_owner OR v_is_super_admin) THEN
    RAISE EXCEPTION 'Unauthorized: Only the Store Owner or Super Admin can permanently delete staff';
  END IF;

  IF v_auth_user_id IS NULL AND v_store_user_id IS NULL THEN
    v_auth_user_id := p_staff_user_id;
  END IF;

  -- Clean permission mappings and store_users row
  IF v_store_user_id IS NOT NULL THEN
    DELETE FROM public.staff_agency_permissions WHERE staff_user_id = v_store_user_id;
    DELETE FROM public.staff_customer_permissions WHERE staff_user_id = v_store_user_id;
    DELETE FROM public.store_users WHERE id = v_store_user_id;
  END IF;

  -- Clean optional public.staff table rows
  IF to_regclass('public.staff') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.staff WHERE id = $1 OR auth_user_id = $1 OR ($2 IS NOT NULL AND auth_user_id = $2)'
    USING p_staff_user_id, v_auth_user_id;
  END IF;

  -- Delete from public.profiles and auth.users only if not shared with another active store or admin
  IF v_auth_user_id IS NOT NULL THEN
    SELECT count(*) INTO v_other_store_links
    FROM public.store_users su
    WHERE su.auth_user_id = v_auth_user_id;

    SELECT EXISTS (
      SELECT 1 FROM public.platform_admins pa WHERE pa.auth_user_id = v_auth_user_id
    ) INTO v_in_platform_admins;

    IF v_other_store_links = 0 AND NOT v_in_platform_admins THEN
      IF to_regclass('public.push_tokens') IS NOT NULL THEN
        DELETE FROM public.push_tokens WHERE user_id = v_auth_user_id;
      END IF;

      IF to_regclass('public.profiles') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.profiles WHERE id = $1' USING v_auth_user_id;
      END IF;

      DELETE FROM auth.users WHERE id = v_auth_user_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'store_id', v_store_id,
    'deleted_staff_id', v_store_user_id,
    'deleted_auth_user_id', v_auth_user_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_staff_permanently(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_staff_permanently(uuid) TO authenticated;

-- b) Delete an entire Store permanently (all tables + linked staff & owner auth.users)
DROP FUNCTION IF EXISTS public.delete_store_permanently(uuid);

CREATE OR REPLACE FUNCTION public.delete_store_permanently(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller_uid uuid := auth.uid();
  v_is_owner boolean := false;
  v_is_super_admin boolean := false;
  v_shop_name text;
  v_auth_ids uuid[] := ARRAY[]::uuid[];
  v_staff_auth_ids uuid[] := ARRAY[]::uuid[];
  v_profile_auth_ids uuid[] := ARRAY[]::uuid[];
  v_purge_ids uuid[] := ARRAY[]::uuid[];
  v_deleted_users integer := 0;
BEGIN
  IF p_store_id IS NULL THEN
    RAISE EXCEPTION 'p_store_id is required';
  END IF;

  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT shop_name INTO v_shop_name FROM public.stores WHERE id = p_store_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store not found';
  END IF;

  -- Verify auth.uid() is Owner of p_store_id OR Super Admin
  SELECT public.is_store_owner(p_store_id) INTO v_is_owner;
  SELECT public.is_super_admin() INTO v_is_super_admin;

  IF NOT v_is_super_admin AND to_regclass('public.profiles') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'is_super_admin'
    ) THEN
      EXECUTE 'SELECT coalesce(bool_or(is_super_admin), false) FROM public.profiles WHERE id = $1'
      INTO v_is_super_admin
      USING v_caller_uid;
    END IF;
  END IF;

  IF NOT (v_is_owner OR v_is_super_admin) THEN
    RAISE EXCEPTION 'Unauthorized: Only the Store Owner or Super Admin can permanently delete this store';
  END IF;

  -- Collect all owner & staff user_ids linked to this store
  SELECT coalesce(array_agg(DISTINCT su.auth_user_id), ARRAY[]::uuid[])
  INTO v_auth_ids
  FROM public.store_users su
  WHERE su.store_id = p_store_id
    AND su.auth_user_id IS NOT NULL;

  IF to_regclass('public.staff') IS NOT NULL THEN
    EXECUTE
      'SELECT coalesce(array_agg(DISTINCT coalesce(auth_user_id, id)), ARRAY[]::uuid[])
       FROM public.staff WHERE store_id = $1'
    INTO v_staff_auth_ids
    USING p_store_id;
  END IF;

  IF to_regclass('public.profiles') IS NOT NULL AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'store_id'
  ) THEN
    EXECUTE 'SELECT coalesce(array_agg(DISTINCT id), ARRAY[]::uuid[]) FROM public.profiles WHERE store_id = $1'
    INTO v_profile_auth_ids
    USING p_store_id;
  END IF;

  -- Delete all store data in safe dependency order
  IF to_regclass('public.cash_handovers') IS NOT NULL THEN
    DELETE FROM public.cash_handovers WHERE store_id = p_store_id;
  END IF;
  IF to_regclass('public.truck_dispatches') IS NOT NULL THEN
    DELETE FROM public.truck_dispatches WHERE store_id = p_store_id;
  END IF;
  IF to_regclass('public.store_connections') IS NOT NULL THEN
    DELETE FROM public.store_connections
    WHERE mandi_store_id = p_store_id OR buyer_store_id = p_store_id;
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

  -- Unlink references from other stores before removing store
  UPDATE public.wholesale_customers
  SET linked_buyer_store_id = NULL
  WHERE linked_buyer_store_id = p_store_id;

  DELETE FROM public.wholesale_customers WHERE store_id = p_store_id;
  DELETE FROM public.inventory_items WHERE store_id = p_store_id;
  DELETE FROM public.categories WHERE store_id = p_store_id;
  DELETE FROM public.agencies WHERE store_id = p_store_id;
  DELETE FROM public.audit_logs WHERE store_id = p_store_id;

  IF to_regclass('public.staff') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.staff WHERE store_id = $1' USING p_store_id;
  END IF;

  DELETE FROM public.store_users WHERE store_id = p_store_id;
  DELETE FROM public.stores WHERE id = p_store_id;

  -- Keep only auth user IDs not linked to any remaining store or active platform_admins
  SELECT coalesce(array_agg(DISTINCT uid), ARRAY[]::uuid[])
  INTO v_purge_ids
  FROM unnest(v_auth_ids || v_staff_auth_ids || v_profile_auth_ids) AS uid
  WHERE uid IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.store_users su WHERE su.auth_user_id = uid)
    AND NOT EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.auth_user_id = uid);

  IF array_length(v_purge_ids, 1) > 0 THEN
    IF to_regclass('public.push_tokens') IS NOT NULL THEN
      DELETE FROM public.push_tokens WHERE user_id = ANY(v_purge_ids);
    END IF;

    IF to_regclass('public.profiles') IS NOT NULL THEN
      EXECUTE 'DELETE FROM public.profiles WHERE id = ANY($1)' USING v_purge_ids;
    END IF;

    DELETE FROM auth.users WHERE id = ANY(v_purge_ids);
    GET DIAGNOSTICS v_deleted_users = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'store_id', p_store_id,
    'shop_name', v_shop_name,
    'deleted_auth_users', v_deleted_users
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_store_permanently(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_store_permanently(uuid) TO authenticated;

-- Keep delete_store_cascade aligned cleanly so any legacy caller routes here too
DROP FUNCTION IF EXISTS public.delete_store_cascade(uuid);

CREATE OR REPLACE FUNCTION public.delete_store_cascade(p_store_id uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT public.delete_store_permanently(p_store_id);
$$;

REVOKE ALL ON FUNCTION public.delete_store_cascade(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_store_cascade(uuid) TO authenticated;
