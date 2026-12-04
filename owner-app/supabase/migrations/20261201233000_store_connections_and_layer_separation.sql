-- ============================================================================
-- VyaparFlow: Layer-by-Layer Store Separation, Two-Way ID Store Connections,
-- Buyer-Mandi B2B Ordering RPCs & Step-1 Duplicate Account Check Fix
-- Safe, idempotent migration (run in Supabase SQL Editor).
-- ============================================================================

-- 1. Strict Store-Type Module Defaults
-- Non-Mandi stores default truck_dispatch = false; Mandi stores default true.
ALTER TABLE public.stores
  ALTER COLUMN enabled_modules
  SET DEFAULT '{"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true}'::jsonb;

UPDATE public.stores
SET enabled_modules = jsonb_set(
  coalesce(
    enabled_modules,
    '{"billing": true, "khata": true, "godown": true, "truck_dispatch": false, "customer_catalog": true, "voice_order": true}'::jsonb
  ),
  '{truck_dispatch}',
  'false'::jsonb,
  true
)
WHERE store_type::text <> 'mandi';

UPDATE public.stores
SET enabled_modules = jsonb_set(
  coalesce(
    enabled_modules,
    '{"billing": true, "khata": true, "godown": true, "truck_dispatch": true, "customer_catalog": true, "voice_order": true}'::jsonb
  ),
  '{truck_dispatch}',
  'true'::jsonb,
  true
)
WHERE store_type::text = 'mandi'
  AND (enabled_modules IS NULL OR NOT (enabled_modules ? 'truck_dispatch'));

-- 2. Two-Way Store ID Connection Table (Mandi <-> Wholesaler / Hybrid)
CREATE TABLE IF NOT EXISTS public.store_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mandi_store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  buyer_store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  initiated_by text NOT NULL CHECK (initiated_by IN ('mandi', 'buyer')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_store_connections_pair UNIQUE (mandi_store_id, buyer_store_id),
  CONSTRAINT chk_store_connections_distinct CHECK (mandi_store_id <> buyer_store_id)
);

CREATE INDEX IF NOT EXISTS idx_store_connections_mandi ON public.store_connections(mandi_store_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_store_connections_buyer ON public.store_connections(buyer_store_id, status, created_at DESC);

ALTER TABLE public.store_connections ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.store_connections FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.store_connections TO authenticated;

DROP POLICY IF EXISTS "linked_stores_select_connections" ON public.store_connections;
CREATE POLICY "linked_stores_select_connections" ON public.store_connections
  FOR SELECT TO authenticated
  USING (
    public.is_store_member(mandi_store_id)
    OR public.is_store_member(buyer_store_id)
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS "linked_stores_insert_connections" ON public.store_connections;
CREATE POLICY "linked_stores_insert_connections" ON public.store_connections
  FOR INSERT TO authenticated
  WITH CHECK (
    (initiated_by = 'mandi' AND public.is_store_member(mandi_store_id))
    OR (initiated_by = 'buyer' AND public.is_store_member(buyer_store_id))
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS "linked_stores_update_connections" ON public.store_connections;
CREATE POLICY "linked_stores_update_connections" ON public.store_connections
  FOR UPDATE TO authenticated
  USING (
    public.is_store_member(mandi_store_id)
    OR public.is_store_member(buyer_store_id)
    OR public.is_super_admin()
  )
  WITH CHECK (
    public.is_store_member(mandi_store_id)
    OR public.is_store_member(buyer_store_id)
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS "linked_stores_delete_connections" ON public.store_connections;
CREATE POLICY "linked_stores_delete_connections" ON public.store_connections
  FOR DELETE TO authenticated
  USING (
    public.is_store_owner(mandi_store_id)
    OR public.is_store_owner(buyer_store_id)
    OR public.is_super_admin()
  );

-- Link column on wholesale_customers so connected B2B buyers seamlessly share Mandi Orders, Dispatch & Khata
ALTER TABLE public.wholesale_customers
  ADD COLUMN IF NOT EXISTS linked_buyer_store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_wc_mandi_linked_buyer
  ON public.wholesale_customers(store_id, linked_buyer_store_id)
  WHERE linked_buyer_store_id IS NOT NULL;

-- 3. Fix Step-1 Duplicate Account Check RPC (checks auth.users, profiles if present, stores, store_users)
DROP FUNCTION IF EXISTS public.check_user_exists(text, text);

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
  v_profiles_has_phone boolean := false;
  v_profiles_has_email boolean := false;
  v_profile_match boolean := false;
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

  -- Check optional public.profiles table safely if present
  IF to_regclass('public.profiles') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'phone'
    ) INTO v_profiles_has_phone;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'email'
    ) INTO v_profiles_has_email;

    IF v_profiles_has_phone AND v_phone <> '' THEN
      EXECUTE
        'SELECT EXISTS (
          SELECT 1 FROM public.profiles
          WHERE regexp_replace(coalesce(phone, ''''), ''\D'', '''', ''g'') IN ($1, ''91'' || $1)
        )'
      INTO v_profile_match
      USING v_phone;
      IF v_profile_match THEN
        RETURN true;
      END IF;
    END IF;

    IF v_profiles_has_email AND (v_email IS NOT NULL OR v_derived_email IS NOT NULL) THEN
      EXECUTE
        'SELECT EXISTS (
          SELECT 1 FROM public.profiles
          WHERE ($1 IS NOT NULL AND lower(email) = $1)
             OR ($2 IS NOT NULL AND lower(email) = $2)
        )'
      INTO v_profile_match
      USING v_email, v_derived_email;
      IF v_profile_match THEN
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

-- 4. Helper: Ensure wholesale_customers ledger row exists in Mandi for approved buyer store
CREATE OR REPLACE FUNCTION public.ensure_b2b_customer_for_connection(
  p_mandi_store_id uuid,
  p_buyer_store_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer_id uuid;
  v_buyer public.stores%ROWTYPE;
BEGIN
  SELECT id INTO v_customer_id
  FROM public.wholesale_customers
  WHERE store_id = p_mandi_store_id
    AND linked_buyer_store_id = p_buyer_store_id
  LIMIT 1;

  IF v_customer_id IS NOT NULL THEN
    UPDATE public.wholesale_customers
    SET is_active = true
    WHERE id = v_customer_id AND is_active = false;
    RETURN v_customer_id;
  END IF;

  SELECT * INTO v_buyer
  FROM public.stores
  WHERE id = p_buyer_store_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Buyer store not found';
  END IF;

  -- Reuse if phone already registered as customer in Mandi
  SELECT id INTO v_customer_id
  FROM public.wholesale_customers
  WHERE store_id = p_mandi_store_id
    AND regexp_replace(coalesce(phone, ''), '\D', '', 'g') = regexp_replace(coalesce(v_buyer.phone, ''), '\D', '', 'g')
  LIMIT 1;

  IF v_customer_id IS NOT NULL THEN
    UPDATE public.wholesale_customers
    SET linked_buyer_store_id = p_buyer_store_id,
        shop_name = coalesce(nullif(trim(shop_name), ''), v_buyer.shop_name),
        name = coalesce(nullif(trim(name), ''), v_buyer.owner_name),
        is_active = true
    WHERE id = v_customer_id;
    RETURN v_customer_id;
  END IF;

  INSERT INTO public.wholesale_customers (
    store_id,
    name,
    shop_name,
    phone,
    address,
    credit_limit,
    current_khata_balance,
    is_active,
    linked_buyer_store_id
  )
  VALUES (
    p_mandi_store_id,
    v_buyer.owner_name,
    v_buyer.shop_name,
    v_buyer.phone,
    coalesce(v_buyer.address, concat_ws(', ', nullif(v_buyer.city, ''), nullif(v_buyer.state, ''))),
    0,
    0,
    true,
    p_buyer_store_id
  )
  RETURNING id INTO v_customer_id;

  RETURN v_customer_id;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_b2b_customer_for_connection(uuid, uuid) FROM PUBLIC;

-- 5. Store Lookup + Connection Workflow RPCs
CREATE OR REPLACE FUNCTION public.find_store_by_code(p_store_code text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'id', s.id,
    'store_code', s.store_code,
    'shop_name', s.shop_name,
    'owner_name', s.owner_name,
    'store_type', s.store_type::text,
    'city', s.city,
    'state', s.state,
    'market_yard', s.market_yard,
    'gala_number', s.gala_number,
    'photo_url', s.photo_url,
    'is_active', s.is_active
  )
  FROM public.stores s
  WHERE upper(trim(s.store_code)) = upper(trim(coalesce(p_store_code, '')))
    AND s.is_active = true
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.find_store_by_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_store_by_code(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_store_connections(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT (public.is_store_member(p_store_id) OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  RETURN (
    SELECT coalesce(jsonb_agg(row_data ORDER BY created_at DESC), '[]'::jsonb)
    FROM (
      SELECT
        sc.created_at,
        jsonb_build_object(
          'id', sc.id,
          'mandi_store_id', sc.mandi_store_id,
          'buyer_store_id', sc.buyer_store_id,
          'initiated_by', sc.initiated_by,
          'status', sc.status,
          'created_at', sc.created_at,
          'updated_at', sc.updated_at,
          'mandi_store', jsonb_build_object(
            'id', ms.id,
            'store_code', ms.store_code,
            'shop_name', ms.shop_name,
            'owner_name', ms.owner_name,
            'store_type', ms.store_type::text,
            'phone', ms.phone,
            'whatsapp_number', coalesce(nullif(trim(ms.whatsapp_number), ''), ms.phone),
            'address', ms.address,
            'market_yard', ms.market_yard,
            'gala_number', ms.gala_number,
            'city', ms.city,
            'state', ms.state,
            'maps_url', ms.maps_url,
            'upi_id', ms.upi_id,
            'gstin', ms.gstin,
            'photo_url', ms.photo_url
          ),
          'buyer_store', jsonb_build_object(
            'id', bs.id,
            'store_code', bs.store_code,
            'shop_name', bs.shop_name,
            'owner_name', bs.owner_name,
            'store_type', bs.store_type::text,
            'phone', bs.phone,
            'whatsapp_number', coalesce(nullif(trim(bs.whatsapp_number), ''), bs.phone),
            'address', bs.address,
            'city', bs.city,
            'state', bs.state,
            'maps_url', bs.maps_url,
            'photo_url', bs.photo_url
          )
        ) AS row_data
      FROM public.store_connections sc
      JOIN public.stores ms ON ms.id = sc.mandi_store_id
      JOIN public.stores bs ON bs.id = sc.buyer_store_id
      WHERE sc.mandi_store_id = p_store_id
         OR sc.buyer_store_id = p_store_id
    ) t
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_store_connections(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_store_connections(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.request_store_connection(
  p_caller_store_id uuid,
  p_target_store_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller public.stores%ROWTYPE;
  v_target public.stores%ROWTYPE;
  v_mandi_id uuid;
  v_buyer_id uuid;
  v_init text;
  v_existing public.store_connections%ROWTYPE;
  v_result public.store_connections%ROWTYPE;
BEGIN
  IF NOT public.is_store_member(p_caller_store_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_caller FROM public.stores WHERE id = p_caller_store_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Caller store not found';
  END IF;

  SELECT * INTO v_target
  FROM public.stores
  WHERE upper(trim(store_code)) = upper(trim(coalesce(p_target_store_code, '')))
    AND is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store ID "%" not found or inactive', trim(coalesce(p_target_store_code, ''));
  END IF;

  IF v_target.id = v_caller.id THEN
    RAISE EXCEPTION 'Cannot connect a store to itself';
  END IF;

  IF v_caller.store_type::text = 'mandi' THEN
    IF v_target.store_type::text NOT IN ('retail', 'wholesale', 'mix') THEN
      RAISE EXCEPTION 'Target Store ID (%) is a % store. Please enter a Retail, Wholesale, or Hybrid Store ID.', v_target.store_code, upper(v_target.store_type::text);
    END IF;
    v_mandi_id := v_caller.id;
    v_buyer_id := v_target.id;
    v_init := 'mandi';
  ELSIF v_caller.store_type::text IN ('retail', 'wholesale', 'mix') THEN
    IF v_target.store_type::text <> 'mandi' THEN
      RAISE EXCEPTION 'Target Store ID (%) is not a Mandi Pedhi store.', v_target.store_code;
    END IF;
    v_mandi_id := v_target.id;
    v_buyer_id := v_caller.id;
    v_init := 'buyer';
  ELSE
    RAISE EXCEPTION 'Invalid store type for Store ID linking';
  END IF;

  SELECT * INTO v_existing
  FROM public.store_connections
  WHERE mandi_store_id = v_mandi_id
    AND buyer_store_id = v_buyer_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.status = 'approved' THEN
      PERFORM public.ensure_b2b_customer_for_connection(v_mandi_id, v_buyer_id);
      RETURN to_jsonb(v_existing);
    ELSIF v_existing.status = 'pending' AND v_existing.initiated_by <> v_init THEN
      -- Counterparty had already invited us: auto-approve!
      UPDATE public.store_connections
      SET status = 'approved', updated_at = now()
      WHERE id = v_existing.id
      RETURNING * INTO v_result;

      PERFORM public.ensure_b2b_customer_for_connection(v_mandi_id, v_buyer_id);

      INSERT INTO public.notifications (store_id, recipient_role, title, body, type, entity_id)
      VALUES (
        v_target.id,
        'owner',
        'Store Connection Approved: ' || v_caller.shop_name,
        v_caller.shop_name || ' (' || v_caller.store_code || ') approved the connection.',
        'connection',
        v_result.id
      );

      RETURN to_jsonb(v_result);
    ELSIF v_existing.status = 'rejected' THEN
      UPDATE public.store_connections
      SET initiated_by = v_init, status = 'pending', updated_at = now()
      WHERE id = v_existing.id
      RETURNING * INTO v_result;
    ELSE
      RETURN to_jsonb(v_existing);
    END IF;
  ELSE
    INSERT INTO public.store_connections (mandi_store_id, buyer_store_id, initiated_by, status)
    VALUES (v_mandi_id, v_buyer_id, v_init, 'pending')
    RETURNING * INTO v_result;
  END IF;

  INSERT INTO public.notifications (store_id, recipient_role, title, body, type, entity_id)
  VALUES (
    v_target.id,
    'owner',
    'New Store Link Request: ' || v_caller.shop_name,
    v_caller.shop_name || ' (' || v_caller.store_code || ') wants to connect with you.',
    'connection',
    v_result.id
  );

  RETURN to_jsonb(v_result);
END;
$$;

REVOKE ALL ON FUNCTION public.request_store_connection(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_store_connection(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.respond_store_connection(
  p_caller_store_id uuid,
  p_connection_id uuid,
  p_action text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conn public.store_connections%ROWTYPE;
  v_caller public.stores%ROWTYPE;
  v_next_status text;
  v_other_store_id uuid;
BEGIN
  IF p_action NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid connection action';
  END IF;

  IF NOT public.is_store_member(p_caller_store_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_conn
  FROM public.store_connections
  WHERE id = p_connection_id
    AND (mandi_store_id = p_caller_store_id OR buyer_store_id = p_caller_store_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Connection not found';
  END IF;

  -- Only the receiving party can approve a pending invite; either party can reject/disconnect
  IF p_action = 'approved' THEN
    IF (v_conn.initiated_by = 'buyer' AND p_caller_store_id <> v_conn.mandi_store_id)
       OR (v_conn.initiated_by = 'mandi' AND p_caller_store_id <> v_conn.buyer_store_id) THEN
      RAISE EXCEPTION 'Waiting for counterparty approval';
    END IF;
  END IF;

  v_next_status := p_action;

  UPDATE public.store_connections
  SET status = v_next_status,
      updated_at = now()
  WHERE id = p_connection_id
  RETURNING * INTO v_conn;

  IF v_next_status = 'approved' THEN
    PERFORM public.ensure_b2b_customer_for_connection(v_conn.mandi_store_id, v_conn.buyer_store_id);
  END IF;

  SELECT * INTO v_caller FROM public.stores WHERE id = p_caller_store_id;
  v_other_store_id := CASE
    WHEN p_caller_store_id = v_conn.mandi_store_id THEN v_conn.buyer_store_id
    ELSE v_conn.mandi_store_id
  END;

  INSERT INTO public.notifications (store_id, recipient_role, title, body, type, entity_id)
  VALUES (
    v_other_store_id,
    'owner',
    CASE WHEN v_next_status = 'approved' THEN 'Store Connected: ' ELSE 'Connection Declined: ' END || coalesce(v_caller.shop_name, ''),
    coalesce(v_caller.shop_name, 'Store') || ' (' || coalesce(v_caller.store_code, '') || ') ' ||
      CASE WHEN v_next_status = 'approved' THEN 'approved your link request.' ELSE 'declined/closed the connection.' END,
    'connection',
    v_conn.id
  );

  RETURN to_jsonb(v_conn);
END;
$$;

REVOKE ALL ON FUNCTION public.respond_store_connection(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.respond_store_connection(uuid, uuid, text) TO authenticated;

-- 6. Buyer-Mandi B2B Portal Workspace, Order Placement & Cash Handover OTP RPCs
CREATE OR REPLACE FUNCTION public.get_buyer_mandi_workspace(
  p_buyer_store_id uuid,
  p_mandi_store_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mandi public.stores%ROWTYPE;
  v_customer_id uuid;
  v_customer jsonb;
  v_categories jsonb;
  v_items jsonb;
  v_orders jsonb;
  v_dispatches jsonb;
  v_handovers jsonb;
  v_khata jsonb;
BEGIN
  IF NOT public.is_store_member(p_buyer_store_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.store_connections
    WHERE mandi_store_id = p_mandi_store_id
      AND buyer_store_id = p_buyer_store_id
      AND status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Approved connection with this Mandi not found';
  END IF;

  SELECT * INTO v_mandi FROM public.stores WHERE id = p_mandi_store_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Mandi store not found';
  END IF;

  v_customer_id := public.ensure_b2b_customer_for_connection(p_mandi_store_id, p_buyer_store_id);

  SELECT row_to_json(c)::jsonb INTO v_customer
  FROM (
    SELECT id, store_id, name, shop_name, phone, credit_limit, current_khata_balance, is_active, created_at
    FROM public.wholesale_customers
    WHERE id = v_customer_id
  ) c;

  SELECT coalesce(jsonb_agg(row_to_json(cat) ORDER BY cat.name), '[]'::jsonb)
  INTO v_categories
  FROM (
    SELECT id, store_id, name, created_at
    FROM public.categories
    WHERE store_id = p_mandi_store_id
  ) cat;

  SELECT coalesce(jsonb_agg(row_to_json(inv) ORDER BY inv.name), '[]'::jsonb)
  INTO v_items
  FROM (
    SELECT
      id, store_id, category_id, name, brand, unit_type, unit_value, metric,
      current_stock, low_stock_threshold, latest_price, wholesale_price, retail_price,
      is_visible_to_customers, created_at
    FROM public.inventory_items
    WHERE store_id = p_mandi_store_id
      AND coalesce(is_visible_to_customers, true) = true
  ) inv;

  SELECT coalesce(jsonb_agg(o_data ORDER BY o_data->>'created_at' DESC), '[]'::jsonb)
  INTO v_orders
  FROM (
    SELECT jsonb_build_object(
      'id', o.id,
      'store_id', o.store_id,
      'customer_id', o.customer_id,
      'order_number', o.order_number,
      'fulfillment_type', o.fulfillment_type,
      'status', o.status,
      'subtotal', o.subtotal,
      'discount_amount', o.discount_amount,
      'final_total', o.final_total,
      'payment_mode', o.payment_mode,
      'paid_amount', o.paid_amount,
      'khata_amount', o.khata_amount,
      'delivery_notes', o.delivery_notes,
      'notes', o.notes,
      'created_at', o.created_at,
      'updated_at', o.updated_at,
      'items', (
        SELECT coalesce(jsonb_agg(row_to_json(oi) ORDER BY oi.created_at), '[]'::jsonb)
        FROM public.order_items oi
        WHERE oi.order_id = o.id
      )
    ) AS o_data
    FROM public.orders o
    WHERE o.store_id = p_mandi_store_id
      AND o.customer_id = v_customer_id
    ORDER BY o.created_at DESC
    LIMIT 60
  ) ord_sub;

  SELECT coalesce(jsonb_agg(row_to_json(d) ORDER BY d.created_at DESC), '[]'::jsonb)
  INTO v_dispatches
  FROM (
    SELECT
      td.id, td.store_id, td.order_id, o.order_number, td.customer_id,
      td.customer_name, td.customer_phone, td.driver_name, td.driver_phone, td.vehicle_number,
      td.bora_count, td.weight_kg, td.bhada_per_bora, td.total_bhada, td.load_photo_url,
      td.status, td.live_location_url, td.loaded_at, td.dispatched_at, td.delivered_at, td.created_at
    FROM public.truck_dispatches td
    LEFT JOIN public.orders o ON o.id = td.order_id
    WHERE td.store_id = p_mandi_store_id
      AND (td.customer_id = v_customer_id OR o.customer_id = v_customer_id)
    ORDER BY td.created_at DESC
    LIMIT 50
  ) d;

  SELECT coalesce(jsonb_agg(row_to_json(ch) ORDER BY ch.created_at DESC), '[]'::jsonb)
  INTO v_handovers
  FROM (
    SELECT id, store_id, dispatch_id, customer_id, driver_name, amount, otp_code, status, notes, confirmed_at, created_at
    FROM public.cash_handovers
    WHERE store_id = p_mandi_store_id
      AND customer_id = v_customer_id
    ORDER BY created_at DESC
    LIMIT 50
  ) ch;

  SELECT coalesce(jsonb_agg(row_to_json(kt) ORDER BY kt.created_at DESC), '[]'::jsonb)
  INTO v_khata
  FROM (
    SELECT id, store_id, customer_id, order_id, type, amount, payment_mode, balance_after, notes, created_at
    FROM public.khata_transactions
    WHERE store_id = p_mandi_store_id
      AND customer_id = v_customer_id
    ORDER BY created_at DESC
    LIMIT 100
  ) kt;

  RETURN jsonb_build_object(
    'mandi_store', jsonb_build_object(
      'id', v_mandi.id,
      'store_code', v_mandi.store_code,
      'shop_name', v_mandi.shop_name,
      'owner_name', v_mandi.owner_name,
      'store_type', v_mandi.store_type::text,
      'phone', v_mandi.phone,
      'whatsapp_number', coalesce(nullif(trim(v_mandi.whatsapp_number), ''), v_mandi.phone),
      'address', v_mandi.address,
      'market_yard', v_mandi.market_yard,
      'gala_number', v_mandi.gala_number,
      'city', v_mandi.city,
      'state', v_mandi.state,
      'maps_url', v_mandi.maps_url,
      'upi_id', v_mandi.upi_id,
      'gstin', v_mandi.gstin,
      'photo_url', v_mandi.photo_url,
      'enabled_modules', v_mandi.enabled_modules
    ),
    'customer_account', v_customer,
    'categories', v_categories,
    'items', v_items,
    'orders', v_orders,
    'dispatches', v_dispatches,
    'cash_handovers', v_handovers,
    'khata_transactions', v_khata
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_buyer_mandi_workspace(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_buyer_mandi_workspace(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.place_b2b_mandi_order(
  p_buyer_store_id uuid,
  p_mandi_store_id uuid,
  p_items jsonb,
  p_fulfillment_type text DEFAULT 'delivery',
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer_id uuid;
  v_buyer public.stores%ROWTYPE;
  v_order_number text;
  v_order_id uuid;
  v_subtotal numeric(12,2) := 0;
  v_line jsonb;
  v_item public.inventory_items%ROWTYPE;
  v_qty numeric;
  v_price numeric;
  v_line_total numeric;
  v_fulfillment text;
BEGIN
  IF NOT public.is_store_member(p_buyer_store_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.store_connections
    WHERE mandi_store_id = p_mandi_store_id
      AND buyer_store_id = p_buyer_store_id
      AND status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Store connection is not approved';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Select at least one product to place an order';
  END IF;

  v_fulfillment := CASE WHEN p_fulfillment_type = 'pickup' THEN 'pickup' ELSE 'delivery' END;
  SELECT * INTO v_buyer FROM public.stores WHERE id = p_buyer_store_id;
  v_customer_id := public.ensure_b2b_customer_for_connection(p_mandi_store_id, p_buyer_store_id);

  BEGIN
    v_order_number := public.next_order_number(p_mandi_store_id);
  EXCEPTION WHEN OTHERS THEN
    v_order_number := 'ORD-' || floor(1000 + random() * 9000)::int::text;
  END;

  IF v_order_number IS NULL OR trim(v_order_number) = '' THEN
    v_order_number := 'ORD-' || floor(1000 + random() * 9000)::int::text;
  END IF;

  INSERT INTO public.orders (
    store_id,
    customer_id,
    order_number,
    fulfillment_type,
    status,
    subtotal,
    discount_amount,
    final_total,
    delivery_notes,
    notes
  )
  VALUES (
    p_mandi_store_id,
    v_customer_id,
    v_order_number,
    v_fulfillment,
    'placed',
    0,
    0,
    0,
    CASE WHEN v_fulfillment = 'delivery' THEN nullif(trim(coalesce(p_notes, '')), '') ELSE NULL END,
    nullif(trim(coalesce(p_notes, '')), '')
  )
  RETURNING id INTO v_order_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := coalesce((v_line->>'quantity')::numeric, 0);
    IF v_qty <= 0 THEN
      CONTINUE;
    END IF;

    SELECT * INTO v_item
    FROM public.inventory_items
    WHERE id = (v_line->>'item_id')::uuid
      AND store_id = p_mandi_store_id
      AND coalesce(is_visible_to_customers, true) = true;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'One or more catalog products are no longer available in this Mandi';
    END IF;

    v_price := coalesce(NULLIF(v_item.wholesale_price, 0), v_item.latest_price, 0);
    v_line_total := round((v_price * v_qty)::numeric, 2);
    v_subtotal := v_subtotal + v_line_total;

    INSERT INTO public.order_items (
      order_id,
      item_id,
      item_name_snapshot,
      quantity,
      original_unit_price,
      final_unit_price,
      line_total
    )
    VALUES (
      v_order_id,
      v_item.id,
      v_item.name,
      v_qty,
      v_price,
      v_price,
      v_line_total
    );
  END LOOP;

  IF v_subtotal <= 0 AND (SELECT count(*) FROM public.order_items WHERE order_id = v_order_id) = 0 THEN
    DELETE FROM public.orders WHERE id = v_order_id;
    RAISE EXCEPTION 'Valid positive quantities required';
  END IF;

  UPDATE public.orders
  SET subtotal = v_subtotal,
      final_total = v_subtotal,
      updated_at = now()
  WHERE id = v_order_id;

  INSERT INTO public.notifications (
    store_id,
    customer_id,
    recipient_role,
    title,
    body,
    type,
    entity_id
  )
  VALUES (
    p_mandi_store_id,
    v_customer_id,
    'owner',
    'New B2B Stock Order: ' || v_order_number,
    v_buyer.shop_name || ' (' || v_buyer.store_code || ') placed an order worth ₹' || round(v_subtotal, 0),
    'order',
    v_order_id
  );

  INSERT INTO public.audit_logs (
    store_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    new_value
  )
  VALUES (
    p_mandi_store_id,
    auth.uid(),
    'b2b_mandi_order_placed',
    'order',
    v_order_id,
    jsonb_build_object(
      'order_number', v_order_number,
      'buyer_store_id', p_buyer_store_id,
      'buyer_shop_name', v_buyer.shop_name,
      'total', v_subtotal
    )
  );

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'final_total', v_subtotal
  );
END;
$$;

REVOKE ALL ON FUNCTION public.place_b2b_mandi_order(uuid, uuid, jsonb, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.place_b2b_mandi_order(uuid, uuid, jsonb, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_b2b_cash_handover_otp(
  p_buyer_store_id uuid,
  p_mandi_store_id uuid,
  p_dispatch_id uuid DEFAULT NULL,
  p_driver_name text DEFAULT '',
  p_amount numeric DEFAULT 0,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer_id uuid;
  v_buyer public.stores%ROWTYPE;
  v_otp text;
  v_driver text;
  v_handover public.cash_handovers%ROWTYPE;
BEGIN
  IF NOT public.is_store_member(p_buyer_store_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Cash amount must be greater than zero';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.store_connections
    WHERE mandi_store_id = p_mandi_store_id
      AND buyer_store_id = p_buyer_store_id
      AND status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Approved Mandi connection required';
  END IF;

  SELECT * INTO v_buyer FROM public.stores WHERE id = p_buyer_store_id;
  v_customer_id := public.ensure_b2b_customer_for_connection(p_mandi_store_id, p_buyer_store_id);

  v_otp := lpad((1000 + floor(random() * 9000))::int::text, 4, '0');
  v_driver := coalesce(nullif(trim(p_driver_name), ''), 'Gadi Driver');

  INSERT INTO public.cash_handovers (
    store_id,
    dispatch_id,
    customer_id,
    driver_name,
    amount,
    otp_code,
    status,
    notes
  )
  VALUES (
    p_mandi_store_id,
    p_dispatch_id,
    v_customer_id,
    v_driver,
    round(p_amount::numeric, 2),
    v_otp,
    'given_to_driver',
    nullif(trim(coalesce(p_notes, '')), '')
  )
  RETURNING * INTO v_handover;

  INSERT INTO public.notifications (
    store_id,
    customer_id,
    recipient_role,
    title,
    body,
    type,
    entity_id
  )
  VALUES (
    p_mandi_store_id,
    v_customer_id,
    'owner',
    'Cash Handover OTP Alert: ₹' || round(p_amount::numeric, 0),
    v_buyer.shop_name || ' handed ₹' || round(p_amount::numeric, 0) || ' cash to ' || v_driver || '. Verify with 4-digit OTP.',
    'cash_otp',
    v_handover.id
  );

  INSERT INTO public.audit_logs (
    store_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    new_value
  )
  VALUES (
    p_mandi_store_id,
    auth.uid(),
    'b2b_cash_handover_otp_created',
    'cash_handover',
    v_handover.id,
    jsonb_build_object('amount', v_handover.amount, 'driver_name', v_driver, 'buyer_store_id', p_buyer_store_id)
  );

  RETURN row_to_json(v_handover)::jsonb;
END;
$$;

REVOKE ALL ON FUNCTION public.create_b2b_cash_handover_otp(uuid, uuid, uuid, text, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_b2b_cash_handover_otp(uuid, uuid, uuid, text, numeric, text) TO authenticated;
