-- ============================================================================
-- Buyer Mandi Workspace, Truck Dispatches & Cash Handover OTPs Migration
-- Safe, idempotent, zero-DROP migration for PostgreSQL 17 / Supabase.
-- Ensures truck_dispatches, cash_handovers, audit_logs columns, and all
-- Buyer/Mandi/Driver RPCs (including get_buyer_mandi_workspace) are active.
-- ============================================================================

-- 1. Ensure audit_logs supports both legacy and extended audit fields
-- ----------------------------------------------------------------------------
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS actor_id uuid,
  ADD COLUMN IF NOT EXISTS old_value jsonb,
  ADD COLUMN IF NOT EXISTS new_value jsonb;

-- 2. Truck Dispatch Tracker (public.truck_dispatches)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.truck_dispatches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  customer_id uuid REFERENCES public.wholesale_customers(id) ON DELETE SET NULL,
  customer_name text NOT NULL,
  customer_phone text,
  driver_name text NOT NULL DEFAULT '',
  driver_phone text,
  vehicle_number text,
  bora_count integer NOT NULL DEFAULT 0 CHECK (bora_count >= 0),
  weight_kg numeric(12,2) NOT NULL DEFAULT 0 CHECK (weight_kg >= 0),
  bhada_per_bora numeric(12,2) NOT NULL DEFAULT 0 CHECK (bhada_per_bora >= 0),
  total_bhada numeric(12,2) NOT NULL DEFAULT 0 CHECK (total_bhada >= 0),
  load_photo_url text,
  status text NOT NULL DEFAULT 'packed' CHECK (status IN ('packed', 'loaded', 'on_the_way', 'delivered')),
  live_location_url text,
  driver_token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  loaded_at timestamptz,
  dispatched_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_truck_dispatches_store ON public.truck_dispatches(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_truck_dispatches_order ON public.truck_dispatches(order_id);
CREATE INDEX IF NOT EXISTS idx_truck_dispatches_customer ON public.truck_dispatches(customer_id);
CREATE INDEX IF NOT EXISTS idx_truck_dispatches_token ON public.truck_dispatches(driver_token);

CREATE OR REPLACE FUNCTION public.touch_truck_dispatch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.total_bhada = 0 AND NEW.bora_count > 0 AND NEW.bhada_per_bora > 0 THEN
    NEW.total_bhada := round((NEW.bora_count * NEW.bhada_per_bora)::numeric, 2);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_touch_truck_dispatch
  BEFORE INSERT OR UPDATE ON public.truck_dispatches
  FOR EACH ROW EXECUTE FUNCTION public.touch_truck_dispatch_updated_at();

ALTER TABLE public.truck_dispatches ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.truck_dispatches FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.truck_dispatches TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='truck_dispatches' AND policyname='member_select_dispatches') THEN
    CREATE POLICY "member_select_dispatches" ON public.truck_dispatches
      FOR SELECT TO authenticated
      USING (public.is_store_member(store_id) OR public.is_super_admin());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='truck_dispatches' AND policyname='member_insert_dispatches') THEN
    CREATE POLICY "member_insert_dispatches" ON public.truck_dispatches
      FOR INSERT TO authenticated
      WITH CHECK (public.is_store_member(store_id) OR public.is_super_admin());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='truck_dispatches' AND policyname='member_update_dispatches') THEN
    CREATE POLICY "member_update_dispatches" ON public.truck_dispatches
      FOR UPDATE TO authenticated
      USING (public.is_store_member(store_id) OR public.is_super_admin())
      WITH CHECK (public.is_store_member(store_id) OR public.is_super_admin());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='truck_dispatches' AND policyname='owner_delete_dispatches') THEN
    CREATE POLICY "owner_delete_dispatches" ON public.truck_dispatches
      FOR DELETE TO authenticated
      USING (public.is_store_owner(store_id) OR public.is_super_admin());
  END IF;
END $$;

-- 3. Cash-in-Transit Handover OTP Ledger (public.cash_handovers)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cash_handovers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  dispatch_id uuid REFERENCES public.truck_dispatches(id) ON DELETE SET NULL,
  customer_id uuid NOT NULL REFERENCES public.wholesale_customers(id) ON DELETE CASCADE,
  driver_name text NOT NULL DEFAULT '',
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  otp_code text NOT NULL,
  status text NOT NULL DEFAULT 'given_to_driver' CHECK (status IN ('given_to_driver', 'received_by_owner', 'disputed')),
  notes text,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cash_handovers_store ON public.cash_handovers(store_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cash_handovers_customer ON public.cash_handovers(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cash_handovers_dispatch ON public.cash_handovers(dispatch_id);

ALTER TABLE public.cash_handovers ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.cash_handovers FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cash_handovers TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='cash_handovers' AND policyname='member_select_handovers') THEN
    CREATE POLICY "member_select_handovers" ON public.cash_handovers
      FOR SELECT TO authenticated
      USING (public.is_store_member(store_id) OR public.is_super_admin());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='cash_handovers' AND policyname='member_insert_handovers') THEN
    CREATE POLICY "member_insert_handovers" ON public.cash_handovers
      FOR INSERT TO authenticated
      WITH CHECK (public.is_store_member(store_id) OR public.is_super_admin());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='cash_handovers' AND policyname='member_update_handovers') THEN
    CREATE POLICY "member_update_handovers" ON public.cash_handovers
      FOR UPDATE TO authenticated
      USING (public.is_store_member(store_id) OR public.is_super_admin())
      WITH CHECK (public.is_store_member(store_id) OR public.is_super_admin());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='cash_handovers' AND policyname='owner_delete_handovers') THEN
    CREATE POLICY "owner_delete_handovers" ON public.cash_handovers
      FOR DELETE TO authenticated
      USING (public.is_store_owner(store_id) OR public.is_super_admin());
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.truck_dispatches;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.cash_handovers;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

-- 4. Buyer-Mandi B2B Portal Workspace RPC
-- ----------------------------------------------------------------------------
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
  v_dispatches jsonb := '[]'::jsonb;
  v_handovers jsonb := '[]'::jsonb;
  v_khata jsonb;
BEGIN
  IF NOT (public.is_store_member(p_buyer_store_id) OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.store_connections
    WHERE mandi_store_id = p_mandi_store_id
      AND buyer_store_id = p_buyer_store_id
      AND status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Approved connection with this Distributor not found';
  END IF;

  SELECT * INTO v_mandi FROM public.stores WHERE id = p_mandi_store_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Distributor store not found';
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

  IF to_regclass('public.truck_dispatches') IS NOT NULL THEN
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
  END IF;

  IF to_regclass('public.cash_handovers') IS NOT NULL THEN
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
  END IF;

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
      'store_type', lower(v_mandi.store_type::text),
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

REVOKE ALL ON FUNCTION public.get_buyer_mandi_workspace(uuid, uuid) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_buyer_mandi_workspace(uuid, uuid) TO authenticated;

-- 5. Place B2B Mandi Stock Order RPC
-- ----------------------------------------------------------------------------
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
  IF NOT (public.is_store_member(p_buyer_store_id) OR public.is_super_admin()) THEN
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

  IF NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_items) AS l
    WHERE coalesce((l->>'quantity')::numeric, 0) > 0
  ) THEN
    RAISE EXCEPTION 'Valid positive quantities required';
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
    v_fulfillment::public.fulfillment_type,
    'placed'::public.order_status,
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
      RAISE EXCEPTION 'One or more catalog products are no longer available in this Distributor store';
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

  UPDATE public.orders
  SET subtotal = v_subtotal,
      final_total = v_subtotal,
      updated_at = now()
  WHERE id = v_order_id;

  BEGIN
    INSERT INTO public.notifications (
      store_id,
      customer_id,
      recipient_role,
      category,
      title,
      body,
      type,
      entity_id
    )
    VALUES (
      p_mandi_store_id,
      v_customer_id,
      'owner',
      'order',
      'New B2B Stock Order: ' || v_order_number,
      v_buyer.shop_name || ' (' || v_buyer.store_code || ') placed an order worth ₹' || round(v_subtotal, 0),
      'order',
      v_order_id
    );
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  BEGIN
    INSERT INTO public.audit_logs (
      store_id,
      actor_id,
      action,
      entity_type,
      entity_id,
      metadata,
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
      ),
      jsonb_build_object(
        'order_number', v_order_number,
        'buyer_store_id', p_buyer_store_id,
        'buyer_shop_name', v_buyer.shop_name,
        'total', v_subtotal
      )
    );
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'final_total', v_subtotal
  );
END;
$$;

REVOKE ALL ON FUNCTION public.place_b2b_mandi_order(uuid, uuid, jsonb, text, text) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.place_b2b_mandi_order(uuid, uuid, jsonb, text, text) TO authenticated;

-- 6. B2B Cash Handover OTP & Dispatch RPCs
-- ----------------------------------------------------------------------------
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
  IF NOT (public.is_store_member(p_buyer_store_id) OR public.is_super_admin()) THEN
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
    RAISE EXCEPTION 'Approved Distributor connection required';
  END IF;

  SELECT * INTO v_buyer FROM public.stores WHERE id = p_buyer_store_id;
  v_customer_id := public.ensure_b2b_customer_for_connection(p_mandi_store_id, p_buyer_store_id);

  v_otp := lpad((1000 + floor(random() * 9000))::int::text, 4, '0');
  v_driver := coalesce(nullif(trim(p_driver_name), ''), 'Driver');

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

  BEGIN
    INSERT INTO public.notifications (
      store_id,
      customer_id,
      recipient_role,
      category,
      title,
      body,
      type,
      entity_id
    )
    VALUES (
      p_mandi_store_id,
      v_customer_id,
      'owner',
      'payment',
      'Cash Handover OTP Alert: ₹' || round(p_amount::numeric, 0),
      v_buyer.shop_name || ' handed ₹' || round(p_amount::numeric, 0) || ' cash to ' || v_driver || '. Verify with 4-digit OTP.',
      'cash_otp',
      v_handover.id
    );
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  BEGIN
    INSERT INTO public.audit_logs (
      store_id,
      actor_id,
      action,
      entity_type,
      entity_id,
      metadata,
      new_value
    )
    VALUES (
      p_mandi_store_id,
      auth.uid(),
      'b2b_cash_handover_otp_created',
      'cash_handover',
      v_handover.id,
      jsonb_build_object('amount', v_handover.amount, 'driver_name', v_driver, 'buyer_store_id', p_buyer_store_id),
      jsonb_build_object('amount', v_handover.amount, 'driver_name', v_driver, 'buyer_store_id', p_buyer_store_id)
    );
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN row_to_json(v_handover)::jsonb;
END;
$$;

REVOKE ALL ON FUNCTION public.create_b2b_cash_handover_otp(uuid, uuid, uuid, text, numeric, text) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_b2b_cash_handover_otp(uuid, uuid, uuid, text, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_driver_dispatch(p_driver_token uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'id', td.id,
    'store_id', td.store_id,
    'order_id', td.order_id,
    'order_number', o.order_number,
    'customer_name', td.customer_name,
    'customer_phone', td.customer_phone,
    'driver_name', td.driver_name,
    'driver_phone', td.driver_phone,
    'vehicle_number', td.vehicle_number,
    'bora_count', td.bora_count,
    'weight_kg', td.weight_kg,
    'bhada_per_bora', td.bhada_per_bora,
    'total_bhada', td.total_bhada,
    'load_photo_url', td.load_photo_url,
    'status', td.status,
    'live_location_url', td.live_location_url,
    'driver_token', td.driver_token,
    'loaded_at', td.loaded_at,
    'dispatched_at', td.dispatched_at,
    'delivered_at', td.delivered_at,
    'created_at', td.created_at,
    'store', jsonb_build_object(
      'shop_name', s.shop_name,
      'owner_name', s.owner_name,
      'market_yard', s.market_yard,
      'gala_number', s.gala_number,
      'city', s.city,
      'state', s.state,
      'phone', s.phone,
      'whatsapp_number', coalesce(nullif(trim(s.whatsapp_number), ''), s.phone),
      'maps_url', s.maps_url,
      'logo_url', s.photo_url
    )
  )
  FROM public.truck_dispatches td
  JOIN public.stores s ON s.id = td.store_id
  LEFT JOIN public.orders o ON o.id = td.order_id
  WHERE td.driver_token = p_driver_token
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_driver_dispatch(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_driver_dispatch(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.update_driver_dispatch(
  p_driver_token uuid,
  p_status text DEFAULT NULL,
  p_load_photo_url text DEFAULT NULL,
  p_live_location_url text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.truck_dispatches%ROWTYPE;
  v_next_status text;
  v_notif_title text;
  v_notif_body text;
BEGIN
  SELECT * INTO v_row
  FROM public.truck_dispatches
  WHERE driver_token = p_driver_token
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid or expired driver dispatch token';
  END IF;

  IF p_status IS NOT NULL AND p_status NOT IN ('packed', 'loaded', 'on_the_way', 'delivered') THEN
    RAISE EXCEPTION 'Invalid dispatch status: %', p_status;
  END IF;

  v_next_status := coalesce(p_status, v_row.status);

  UPDATE public.truck_dispatches
  SET
    status = v_next_status,
    load_photo_url = coalesce(nullif(trim(p_load_photo_url), ''), load_photo_url),
    live_location_url = coalesce(nullif(trim(p_live_location_url), ''), live_location_url),
    loaded_at = CASE WHEN v_next_status IN ('loaded', 'on_the_way', 'delivered') THEN coalesce(loaded_at, now()) ELSE loaded_at END,
    dispatched_at = CASE WHEN v_next_status IN ('on_the_way', 'delivered') THEN coalesce(dispatched_at, now()) ELSE dispatched_at END,
    delivered_at = CASE WHEN v_next_status = 'delivered' THEN coalesce(delivered_at, now()) ELSE delivered_at END,
    updated_at = now()
  WHERE id = v_row.id;

  IF v_next_status = 'delivered' AND v_row.order_id IS NOT NULL THEN
    UPDATE public.orders
    SET status = 'delivered'::public.order_status, updated_at = now()
    WHERE id = v_row.order_id AND status::text <> 'cancelled';
  END IF;

  v_notif_title := CASE v_next_status
    WHEN 'loaded' THEN 'Truck Loaded: ' || coalesce(nullif(v_row.driver_name, ''), 'Driver')
    WHEN 'on_the_way' THEN 'Dispatch On The Way: ' || v_row.customer_name
    WHEN 'delivered' THEN 'Delivery Completed: ' || v_row.customer_name
    ELSE 'Dispatch Updated'
  END;

  v_notif_body := 'Bags: ' || v_row.bora_count || ' · Freight: ₹' || v_row.total_bhada ||
    CASE WHEN p_live_location_url IS NOT NULL AND p_live_location_url <> '' THEN ' · GPS Location shared' ELSE '' END;

  BEGIN
    INSERT INTO public.notifications (store_id, customer_id, recipient_role, category, title, body, type, entity_id)
    VALUES (v_row.store_id, v_row.customer_id, 'owner', 'order', v_notif_title, v_notif_body, 'dispatch', v_row.id);

    IF v_row.customer_id IS NOT NULL THEN
      INSERT INTO public.notifications (store_id, customer_id, recipient_role, category, title, body, type, entity_id)
      VALUES (v_row.store_id, v_row.customer_id, 'customer', 'order', v_notif_title, v_notif_body, 'dispatch', v_row.id);
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN public.get_driver_dispatch(p_driver_token);
END;
$$;

REVOKE ALL ON FUNCTION public.update_driver_dispatch(uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_driver_dispatch(uuid, text, text, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_customer_dispatches(
  p_store_id uuid,
  p_customer_id uuid,
  p_phone text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exists boolean;
  v_dispatches jsonb;
  v_handovers jsonb;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.wholesale_customers wc
    WHERE wc.id = p_customer_id
      AND wc.store_id = p_store_id
      AND wc.phone = p_phone
      AND wc.is_active = true
  ) INTO v_exists;

  IF NOT v_exists THEN
    RETURN jsonb_build_object('dispatches', '[]'::jsonb, 'cash_handovers', '[]'::jsonb);
  END IF;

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
    WHERE td.store_id = p_store_id
      AND (td.customer_id = p_customer_id OR o.customer_id = p_customer_id)
  ) d;

  SELECT coalesce(jsonb_agg(row_to_json(ch) ORDER BY ch.created_at DESC), '[]'::jsonb)
  INTO v_handovers
  FROM public.cash_handovers ch
  WHERE ch.store_id = p_store_id
    AND ch.customer_id = p_customer_id;

  RETURN jsonb_build_object(
    'dispatches', v_dispatches,
    'cash_handovers', v_handovers
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_customer_dispatches(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_customer_dispatches(uuid, uuid, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_cash_handover_otp(
  p_store_id uuid,
  p_customer_id uuid,
  p_phone text,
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
  v_customer public.wholesale_customers%ROWTYPE;
  v_otp text;
  v_handover public.cash_handovers%ROWTYPE;
  v_driver text;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Cash amount must be greater than zero';
  END IF;

  SELECT * INTO v_customer
  FROM public.wholesale_customers wc
  WHERE wc.id = p_customer_id
    AND wc.store_id = p_store_id
    AND wc.phone = p_phone
    AND wc.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer verification failed';
  END IF;

  v_otp := lpad((1000 + floor(random() * 9000))::int::text, 4, '0');
  v_driver := coalesce(nullif(trim(p_driver_name), ''), 'Driver');

  INSERT INTO public.cash_handovers (
    store_id, dispatch_id, customer_id, driver_name, amount, otp_code, status, notes
  )
  VALUES (
    p_store_id, p_dispatch_id, p_customer_id, v_driver, round(p_amount::numeric, 2), v_otp, 'given_to_driver', p_notes
  )
  RETURNING * INTO v_handover;

  BEGIN
    INSERT INTO public.notifications (
      store_id, customer_id, recipient_role, category, title, body, type, entity_id
    )
    VALUES (
      p_store_id, p_customer_id, 'owner', 'payment',
      'Cash Handover OTP Alert: ₹' || round(p_amount::numeric, 0),
      v_customer.shop_name || ' handed ₹' || round(p_amount::numeric, 0) || ' cash to ' || v_driver || '. Verify with 4-digit OTP upon cash receipt.',
      'cash_otp', v_handover.id
    );
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN row_to_json(v_handover)::jsonb;
END;
$$;

REVOKE ALL ON FUNCTION public.create_cash_handover_otp(uuid, uuid, text, uuid, text, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_cash_handover_otp(uuid, uuid, text, uuid, text, numeric, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.confirm_cash_handover_otp(
  p_handover_id uuid,
  p_otp_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_handover public.cash_handovers%ROWTYPE;
  v_customer public.wholesale_customers%ROWTYPE;
  v_store_user_id uuid;
  v_new_balance numeric;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_handover
  FROM public.cash_handovers
  WHERE id = p_handover_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cash handover record not found';
  END IF;

  IF NOT (public.is_store_member(v_handover.store_id) OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Access denied for this store';
  END IF;

  IF v_handover.status = 'received_by_owner' THEN
    RETURN jsonb_build_object('ok', true, 'already_confirmed', true, 'handover', row_to_json(v_handover)::jsonb);
  END IF;

  IF trim(coalesce(p_otp_code, '')) <> v_handover.otp_code THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Invalid 4-digit OTP code');
  END IF;

  SELECT id INTO v_store_user_id
  FROM public.store_users
  WHERE store_id = v_handover.store_id AND auth_user_id = auth.uid()
  LIMIT 1;

  SELECT * INTO v_customer
  FROM public.wholesale_customers
  WHERE id = v_handover.customer_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Wholesale customer not found';
  END IF;

  v_new_balance := GREATEST(0, coalesce(v_customer.current_khata_balance, 0) - coalesce(v_handover.amount, 0));

  UPDATE public.cash_handovers
  SET status = 'received_by_owner', confirmed_at = now()
  WHERE id = v_handover.id
  RETURNING * INTO v_handover;

  INSERT INTO public.khata_transactions (
    store_id, customer_id, type, amount, payment_mode, balance_after, performed_by_user_id, notes
  )
  VALUES (
    v_handover.store_id,
    v_handover.customer_id,
    'credit_payment'::public.khata_tx_type,
    v_handover.amount,
    'cash',
    v_new_balance,
    v_store_user_id,
    'Cash-in-Transit OTP Confirmed (' || v_handover.driver_name || ') • OTP #' || v_handover.otp_code
  );

  UPDATE public.wholesale_customers
  SET current_khata_balance = v_new_balance
  WHERE id = v_handover.customer_id;

  BEGIN
    INSERT INTO public.notifications (
      store_id, customer_id, recipient_role, category, title, body, type, entity_id
    )
    VALUES (
      v_handover.store_id, v_handover.customer_id, 'customer', 'payment',
      'Cash Received & Ledger Credited: ₹' || round(v_handover.amount::numeric, 0),
      'Verified OTP #' || v_handover.otp_code || ' from ' || v_handover.driver_name || '. Remaining Balance: ₹' || round(v_new_balance::numeric, 0),
      'khata', v_handover.id
    );
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  BEGIN
    INSERT INTO public.audit_logs (
      store_id, actor_user_id, actor_id, action, entity_type, entity_id, old_value, new_value, metadata
    )
    VALUES (
      v_handover.store_id, v_store_user_id, auth.uid(),
      'cash_handover_otp_confirmed', 'cash_handover', v_handover.id,
      jsonb_build_object('status', 'given_to_driver', 'khata_balance', v_customer.current_khata_balance),
      jsonb_build_object('status', 'received_by_owner', 'khata_balance', v_new_balance, 'amount', v_handover.amount),
      jsonb_build_object('status', 'received_by_owner', 'amount', v_handover.amount)
    );
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN jsonb_build_object(
    'ok', true,
    'new_khata_balance', v_new_balance,
    'handover', row_to_json(v_handover)::jsonb
  );
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_cash_handover_otp(uuid, text) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirm_cash_handover_otp(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.dispute_cash_handover(
  p_handover_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_handover public.cash_handovers%ROWTYPE;
  v_store_user_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_handover
  FROM public.cash_handovers
  WHERE id = p_handover_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cash handover record not found';
  END IF;

  IF NOT (public.is_store_member(v_handover.store_id) OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Access denied for this store';
  END IF;

  IF v_handover.status = 'received_by_owner' THEN
    RAISE EXCEPTION 'Already confirmed as received';
  END IF;

  SELECT id INTO v_store_user_id
  FROM public.store_users
  WHERE store_id = v_handover.store_id AND auth_user_id = auth.uid()
  LIMIT 1;

  UPDATE public.cash_handovers
  SET
    status = 'disputed',
    notes = coalesce(nullif(trim(p_reason), ''), notes, 'Disputed by Owner')
  WHERE id = v_handover.id
  RETURNING * INTO v_handover;

  BEGIN
    INSERT INTO public.notifications (
      store_id, customer_id, recipient_role, category, title, body, type, entity_id
    )
    VALUES (
      v_handover.store_id, v_handover.customer_id, 'customer', 'payment',
      'Cash Handover Disputed: ₹' || round(v_handover.amount::numeric, 0),
      coalesce(nullif(trim(p_reason), ''), 'Owner flagged cash handover from ' || v_handover.driver_name || ' for review.'),
      'cash_otp', v_handover.id
    );
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  BEGIN
    INSERT INTO public.audit_logs (
      store_id, actor_user_id, actor_id, action, entity_type, entity_id, new_value, metadata
    )
    VALUES (
      v_handover.store_id, v_store_user_id, auth.uid(),
      'cash_handover_disputed', 'cash_handover', v_handover.id,
      jsonb_build_object('status', 'disputed', 'notes', v_handover.notes),
      jsonb_build_object('status', 'disputed', 'notes', v_handover.notes)
    );
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN row_to_json(v_handover)::jsonb;
END;
$$;

REVOKE ALL ON FUNCTION public.dispute_cash_handover(uuid, text) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.dispute_cash_handover(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
