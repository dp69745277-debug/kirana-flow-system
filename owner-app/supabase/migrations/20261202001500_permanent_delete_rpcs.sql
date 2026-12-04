-- ============================================================================
-- VyaparFlow: Single Verified SQL Script for Supabase SQL Editor
-- Includes:
--   1) public.delete_store_permanently(p_store_id uuid)
--   2) public.delete_staff_permanently(p_staff_user_id uuid)
--   3) public.check_user_exists(p_email text, p_phone text)
-- Safe against optional/missing add-on tables or columns; no Edge Functions.
-- ============================================================================

DROP FUNCTION IF EXISTS public.delete_store_permanently(uuid);
DROP FUNCTION IF EXISTS public.delete_store_cascade(uuid);
DROP FUNCTION IF EXISTS public.delete_staff_permanently(uuid);
DROP FUNCTION IF EXISTS public.check_user_exists(text, text);

-- ----------------------------------------------------------------------------
-- 1) public.delete_store_permanently(p_store_id uuid)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_store_permanently(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller_uid uuid := auth.uid();
  v_caller_email text;
  v_caller_phone text;
  v_caller_app_role text;
  v_caller_is_sa_meta boolean := false;

  v_shop_name text;
  v_store_phone text;
  v_is_owner boolean := false;
  v_is_super_admin boolean := false;

  v_tmp_flag boolean := false;
  v_has_col boolean := false;

  v_auth_ids uuid[] := ARRAY[]::uuid[];
  v_extra_ids uuid[] := ARRAY[]::uuid[];
  v_owner_id uuid;
  v_purge_ids uuid[] := ARRAY[]::uuid[];
  v_deleted_users integer := 0;
BEGIN
  IF p_store_id IS NULL THEN
    RAISE EXCEPTION 'p_store_id is required';
  END IF;

  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT
    lower(nullif(trim(coalesce(u.email, '')), '')),
    regexp_replace(coalesce(u.phone, ''), '\D', '', 'g'),
    lower(coalesce(u.raw_app_meta_data->>'role', '')),
    lower(coalesce(u.raw_app_meta_data->>'is_super_admin', 'false')) IN ('true', '1', 'yes')
  INTO v_caller_email, v_caller_phone, v_caller_app_role, v_caller_is_sa_meta
  FROM auth.users u
  WHERE u.id = v_caller_uid;

  SELECT
    s.shop_name,
    regexp_replace(coalesce(s.phone, ''), '\D', '', 'g')
  INTO v_shop_name, v_store_phone
  FROM public.stores s
  WHERE s.id = p_store_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store not found';
  END IF;

  IF length(v_store_phone) > 10 THEN
    v_store_phone := right(v_store_phone, 10);
  END IF;
  IF length(v_caller_phone) > 10 THEN
    v_caller_phone := right(v_caller_phone, 10);
  END IF;

  -- A. Verify Store Owner via public.store_users (exact schema link table)
  SELECT EXISTS (
    SELECT 1
    FROM public.store_users su
    WHERE su.store_id = p_store_id
      AND su.auth_user_id = v_caller_uid
      AND lower(su.role::text) = 'owner'
      AND coalesce(su.is_active, true) = true
  ) INTO v_is_owner;

  -- Optional legacy/manual stores.owner_id column check (guarded dynamically)
  IF NOT v_is_owner THEN
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'owner_id'
    ) INTO v_has_col;

    IF v_has_col THEN
      EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.stores WHERE id = $1 AND owner_id = $2)'
      INTO v_tmp_flag
      USING p_store_id, v_caller_uid;
      IF coalesce(v_tmp_flag, false) THEN
        v_is_owner := true;
      END IF;
    END IF;
  END IF;

  -- Fallback: caller's verified @kirana.app login phone matches store.phone & is not a staff account
  IF NOT v_is_owner AND v_store_phone <> '' THEN
    IF (
      coalesce(v_caller_email, '') = v_store_phone || '@kirana.app'
      OR coalesce(v_caller_phone, '') = v_store_phone
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.store_users su
      WHERE su.store_id = p_store_id
        AND su.auth_user_id = v_caller_uid
        AND lower(su.role::text) = 'staff'
    ) THEN
      v_is_owner := true;
    END IF;
  END IF;

  -- B. Verify Super Admin via platform_admins, optional profiles, or JWT app_metadata
  IF v_caller_app_role = 'super_admin' OR v_caller_is_sa_meta THEN
    v_is_super_admin := true;
  END IF;

  IF NOT v_is_super_admin AND to_regclass('public.platform_admins') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'platform_admins' AND column_name = 'is_super_admin'
    ) THEN
      EXECUTE
        'SELECT EXISTS (
          SELECT 1
          FROM public.platform_admins pa
          WHERE coalesce(pa.is_active, true) = true
            AND (lower(coalesce(pa.role, '''')) = ''super_admin'' OR coalesce(pa.is_super_admin, false) = true)
            AND (
              pa.auth_user_id = $1
              OR ($2 IS NOT NULL AND lower(coalesce(pa.email, '''')) = $2)
            )
        )'
      INTO v_tmp_flag
      USING v_caller_uid, v_caller_email;
    ELSE
      EXECUTE
        'SELECT EXISTS (
          SELECT 1
          FROM public.platform_admins pa
          WHERE coalesce(pa.is_active, true) = true
            AND lower(coalesce(pa.role, '''')) = ''super_admin''
            AND (
              pa.auth_user_id = $1
              OR ($2 IS NOT NULL AND lower(coalesce(pa.email, '''')) = $2)
            )
        )'
      INTO v_tmp_flag
      USING v_caller_uid, v_caller_email;
    END IF;

    IF coalesce(v_tmp_flag, false) THEN
      v_is_super_admin := true;
    END IF;
  END IF;

  IF NOT v_is_super_admin AND to_regclass('public.profiles') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'is_super_admin'
    ) THEN
      EXECUTE 'SELECT coalesce(bool_or(is_super_admin), false) FROM public.profiles WHERE id = $1'
      INTO v_tmp_flag
      USING v_caller_uid;
      IF coalesce(v_tmp_flag, false) THEN
        v_is_super_admin := true;
      END IF;
    END IF;
  END IF;

  IF NOT (v_is_owner OR v_is_super_admin) THEN
    RAISE EXCEPTION 'Permission denied: only store owner or super admin can delete this store';
  END IF;

  -- C. Collect all owner + staff auth_user_ids linked to this store
  SELECT coalesce(array_agg(DISTINCT su.auth_user_id), ARRAY[]::uuid[])
  INTO v_auth_ids
  FROM public.store_users su
  WHERE su.store_id = p_store_id
    AND su.auth_user_id IS NOT NULL;

  -- Also include auth user matching <store.phone>@kirana.app in case store_users.auth_user_id was null
  IF v_store_phone <> '' THEN
    SELECT coalesce(array_agg(DISTINCT u.id), ARRAY[]::uuid[])
    INTO v_extra_ids
    FROM auth.users u
    WHERE lower(coalesce(u.email, '')) = v_store_phone || '@kirana.app';
    v_auth_ids := v_auth_ids || v_extra_ids;
  END IF;

  -- Optional stores.owner_id
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stores' AND column_name = 'owner_id'
  ) INTO v_has_col;
  IF v_has_col THEN
    EXECUTE 'SELECT owner_id FROM public.stores WHERE id = $1' INTO v_owner_id USING p_store_id;
    IF v_owner_id IS NOT NULL THEN
      v_auth_ids := array_append(v_auth_ids, v_owner_id);
    END IF;
  END IF;

  -- Optional public.staff table users
  IF to_regclass('public.staff') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'staff' AND column_name = 'auth_user_id'
    ) THEN
      EXECUTE 'SELECT coalesce(array_agg(DISTINCT coalesce(auth_user_id, id)), ARRAY[]::uuid[]) FROM public.staff WHERE store_id = $1'
      INTO v_extra_ids
      USING p_store_id;
      v_auth_ids := v_auth_ids || v_extra_ids;
    END IF;
  END IF;

  -- Optional public.profiles table users
  IF to_regclass('public.profiles') IS NOT NULL AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'store_id'
  ) THEN
    EXECUTE 'SELECT coalesce(array_agg(DISTINCT id), ARRAY[]::uuid[]) FROM public.profiles WHERE store_id = $1'
    INTO v_extra_ids
    USING p_store_id;
    v_auth_ids := v_auth_ids || v_extra_ids;
  END IF;

  -- D. Clean optional add-on tables dynamically (only if they exist in DB)
  IF to_regclass('public.cash_handovers') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.cash_handovers WHERE store_id = $1' USING p_store_id;
  END IF;
  IF to_regclass('public.truck_dispatches') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.truck_dispatches WHERE store_id = $1' USING p_store_id;
  END IF;
  IF to_regclass('public.store_connections') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.store_connections WHERE mandi_store_id = $1 OR buyer_store_id = $1' USING p_store_id;
  END IF;
  IF to_regclass('public.notifications') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.notifications WHERE store_id = $1' USING p_store_id;
  END IF;
  IF to_regclass('public.push_tokens') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.push_tokens WHERE store_id = $1' USING p_store_id;
  END IF;
  IF to_regclass('public.payment_transactions') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.payment_transactions WHERE store_id = $1' USING p_store_id;
  END IF;
  IF to_regclass('public.saas_payments') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.saas_payments WHERE store_id = $1' USING p_store_id;
  END IF;
  IF to_regclass('public.store_payment_gateways') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.store_payment_gateways WHERE store_id = $1' USING p_store_id;
  END IF;

  -- Optional linked_buyer_store_id column on wholesale_customers (only if column exists)
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'wholesale_customers' AND column_name = 'linked_buyer_store_id'
  ) THEN
    EXECUTE 'UPDATE public.wholesale_customers SET linked_buyer_store_id = NULL WHERE linked_buyer_store_id = $1'
    USING p_store_id;
  END IF;

  -- E. Delete core schema rows in dependency order (exact verified tables)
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

  IF to_regclass('public.staff') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.staff WHERE store_id = $1' USING p_store_id;
  END IF;

  DELETE FROM public.store_users WHERE store_id = p_store_id;
  DELETE FROM public.stores WHERE id = p_store_id;

  -- F. Purge auth.users for all orphaned owner/staff IDs of this store
  SELECT coalesce(array_agg(DISTINCT uid), ARRAY[]::uuid[])
  INTO v_purge_ids
  FROM unnest(v_auth_ids) AS uid
  WHERE uid IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.store_users su WHERE su.auth_user_id = uid);

  -- Never delete active platform_admins accounts even if tested with a store
  IF array_length(v_purge_ids, 1) > 0 AND to_regclass('public.platform_admins') IS NOT NULL THEN
    EXECUTE
      'SELECT coalesce(array_agg(uid), ARRAY[]::uuid[])
       FROM unnest($1) AS uid
       WHERE NOT EXISTS (
         SELECT 1 FROM public.platform_admins pa
         WHERE pa.auth_user_id = uid AND coalesce(pa.is_active, true) = true
       )'
    INTO v_purge_ids
    USING v_purge_ids;
  END IF;

  IF array_length(v_purge_ids, 1) > 0 THEN
    IF to_regclass('public.push_tokens') IS NOT NULL THEN
      EXECUTE 'DELETE FROM public.push_tokens WHERE user_id = ANY($1)' USING v_purge_ids;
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

-- ----------------------------------------------------------------------------
-- 2) public.delete_staff_permanently(p_staff_user_id uuid)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_staff_permanently(p_staff_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller_uid uuid := auth.uid();
  v_caller_email text;
  v_caller_app_role text;
  v_caller_is_sa_meta boolean := false;

  v_store_user_id uuid;
  v_store_id uuid;
  v_auth_user_id uuid;
  v_role text;
  v_staff_phone text;
  v_store_phone text;

  v_is_owner boolean := false;
  v_is_super_admin boolean := false;
  v_tmp_flag boolean := false;
  v_other_links integer := 0;
  v_is_admin_acct boolean := false;
BEGIN
  IF p_staff_user_id IS NULL THEN
    RAISE EXCEPTION 'p_staff_user_id is required';
  END IF;

  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT
    lower(nullif(trim(coalesce(u.email, '')), '')),
    lower(coalesce(u.raw_app_meta_data->>'role', '')),
    lower(coalesce(u.raw_app_meta_data->>'is_super_admin', 'false')) IN ('true', '1', 'yes')
  INTO v_caller_email, v_caller_app_role, v_caller_is_sa_meta
  FROM auth.users u
  WHERE u.id = v_caller_uid;

  SELECT su.id, su.store_id, su.auth_user_id, su.role::text, regexp_replace(coalesce(su.phone, ''), '\D', '', 'g')
  INTO v_store_user_id, v_store_id, v_auth_user_id, v_role, v_staff_phone
  FROM public.store_users su
  WHERE su.auth_user_id = p_staff_user_id
     OR su.id = p_staff_user_id
  ORDER BY (su.auth_user_id = p_staff_user_id) DESC
  LIMIT 1;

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

  SELECT regexp_replace(coalesce(phone, ''), '\D', '', 'g')
  INTO v_store_phone
  FROM public.stores
  WHERE id = v_store_id;

  IF length(v_store_phone) > 10 THEN
    v_store_phone := right(v_store_phone, 10);
  END IF;
  IF length(v_staff_phone) > 10 THEN
    v_staff_phone := right(v_staff_phone, 10);
  END IF;

  -- Verify caller is Store Owner of v_store_id OR Super Admin
  SELECT EXISTS (
    SELECT 1
    FROM public.store_users su
    WHERE su.store_id = v_store_id
      AND su.auth_user_id = v_caller_uid
      AND lower(su.role::text) = 'owner'
      AND coalesce(su.is_active, true) = true
  ) INTO v_is_owner;

  IF NOT v_is_owner AND v_store_phone <> '' AND v_caller_email = v_store_phone || '@kirana.app' THEN
    v_is_owner := true;
  END IF;

  IF v_caller_app_role = 'super_admin' OR v_caller_is_sa_meta THEN
    v_is_super_admin := true;
  END IF;

  IF NOT v_is_super_admin AND to_regclass('public.platform_admins') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'platform_admins' AND column_name = 'is_super_admin'
    ) THEN
      EXECUTE
        'SELECT EXISTS (
          SELECT 1
          FROM public.platform_admins pa
          WHERE coalesce(pa.is_active, true) = true
            AND (lower(coalesce(pa.role, '''')) = ''super_admin'' OR coalesce(pa.is_super_admin, false) = true)
            AND (
              pa.auth_user_id = $1
              OR ($2 IS NOT NULL AND lower(coalesce(pa.email, '''')) = $2)
            )
        )'
      INTO v_tmp_flag
      USING v_caller_uid, v_caller_email;
    ELSE
      EXECUTE
        'SELECT EXISTS (
          SELECT 1
          FROM public.platform_admins pa
          WHERE coalesce(pa.is_active, true) = true
            AND lower(coalesce(pa.role, '''')) = ''super_admin''
            AND (
              pa.auth_user_id = $1
              OR ($2 IS NOT NULL AND lower(coalesce(pa.email, '''')) = $2)
            )
        )'
      INTO v_tmp_flag
      USING v_caller_uid, v_caller_email;
    END IF;
    IF coalesce(v_tmp_flag, false) THEN
      v_is_super_admin := true;
    END IF;
  END IF;

  IF NOT (v_is_owner OR v_is_super_admin) THEN
    RAISE EXCEPTION 'Permission denied: only store owner or super admin can delete this staff member';
  END IF;

  -- Resolve auth_user_id fallback if store_users.auth_user_id was null
  IF v_auth_user_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_staff_user_id) THEN
      v_auth_user_id := p_staff_user_id;
    ELSIF coalesce(v_staff_phone, '') <> '' THEN
      SELECT u.id INTO v_auth_user_id
      FROM auth.users u
      WHERE lower(coalesce(u.email, '')) = v_staff_phone || '@kirana.app'
      LIMIT 1;
    END IF;
  END IF;

  -- Delete staff permissions + store_users row + optional staff table row
  IF v_store_user_id IS NOT NULL THEN
    DELETE FROM public.staff_agency_permissions WHERE staff_user_id = v_store_user_id;
    DELETE FROM public.staff_customer_permissions WHERE staff_user_id = v_store_user_id;
    DELETE FROM public.store_users WHERE id = v_store_user_id;
  END IF;

  IF to_regclass('public.staff') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.staff WHERE id = $1 OR auth_user_id = $1 OR ($2 IS NOT NULL AND auth_user_id = $2)'
    USING p_staff_user_id, v_auth_user_id;
  END IF;

  -- Purge auth.users + optional profiles/push_tokens if not linked elsewhere
  IF v_auth_user_id IS NOT NULL THEN
    SELECT count(*) INTO v_other_links
    FROM public.store_users su
    WHERE su.auth_user_id = v_auth_user_id;

    IF to_regclass('public.platform_admins') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.platform_admins WHERE auth_user_id = $1 AND coalesce(is_active, true) = true)'
      INTO v_is_admin_acct
      USING v_auth_user_id;
    END IF;

    IF v_other_links = 0 AND NOT coalesce(v_is_admin_acct, false) THEN
      IF to_regclass('public.push_tokens') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.push_tokens WHERE user_id = $1' USING v_auth_user_id;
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

-- ----------------------------------------------------------------------------
-- 3) public.check_user_exists(p_email text, p_phone text)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_user_exists(
  p_email text DEFAULT NULL,
  p_phone text DEFAULT NULL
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

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.check_user_exists(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_user_exists(text, text) TO anon, authenticated;
