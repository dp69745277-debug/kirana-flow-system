-- ============================================================================
-- Phase 3: Store Access Status Fix (Trial-to-Paid Unlock) + Mandi Store
-- Connections (store_connections & request_store_connection RPCs)
-- Safe, idempotent migration (PostgreSQL 17 / Supabase).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Ensure stores subscription columns & saas_payments owner read access
-- ----------------------------------------------------------------------------
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS plan_name text DEFAULT 'trial',
  ADD COLUMN IF NOT EXISTS subscription_status text DEFAULT 'trial',
  ADD COLUMN IF NOT EXISTS billing_cycle text DEFAULT 'monthly',
  ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz DEFAULT (now() + interval '7 days'),
  ADD COLUMN IF NOT EXISTS subscription_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS custom_plan_price numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS referral_code_used text;

DO $$
BEGIN
  IF to_regclass('public.saas_payments') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_saas_payments_gateway_order_id
      ON public.saas_payments(gateway_order_id)
      WHERE gateway_order_id IS NOT NULL;

    CREATE INDEX IF NOT EXISTS idx_saas_payments_store_status
      ON public.saas_payments(store_id, status, created_at DESC);

    ALTER TABLE public.saas_payments ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "store_owners_select_own_saas_payments" ON public.saas_payments;
    CREATE POLICY "store_owners_select_own_saas_payments"
      ON public.saas_payments
      FOR SELECT
      TO authenticated
      USING (public.is_store_owner(store_id) OR public.is_platform_admin());
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Fix public.get_store_access_status(p_store_id uuid)
-- Critical Rule: if subscription_status = 'active' and
-- (subscription_ends_at IS NULL OR subscription_ends_at > now()),
-- ALWAYS return allowed = true regardless of trial_ends_at.
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_store_access_status(uuid);

CREATE OR REPLACE FUNCTION public.get_store_access_status(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_store public.stores%ROWTYPE;
  v_settings public.platform_settings%ROWTYPE;
  v_plan_price numeric := 499;
  v_norm_type text;
  v_sub_status text;
  v_allowed boolean := false;
  v_reason text := 'trial_expired';
  v_days_left integer := 0;
  v_amount_due numeric := 499;
BEGIN
  IF p_store_id IS NULL THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'not_found',
      'days_left', 0,
      'amount_due', 499,
      'admin_whatsapp', '',
      'admin_phone', '',
      'admin_upi_id', '',
      'gateway_enabled', false,
      'gateway_provider', 'manual_upi'
    );
  END IF;

  IF auth.uid() IS NOT NULL
     AND current_setting('role', true) <> 'service_role'
     AND NOT (public.is_store_member(p_store_id) OR public.is_platform_admin())
  THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_store
  FROM public.stores
  WHERE id = p_store_id;

  SELECT * INTO v_settings
  FROM public.platform_settings
  ORDER BY updated_at DESC NULLS LAST
  LIMIT 1;

  IF NOT FOUND OR v_store.id IS NULL THEN
    RETURN jsonb_build_object(
      'allowed', false,
      'reason', 'not_found',
      'days_left', 0,
      'amount_due', coalesce(v_settings.default_monthly_price, 499),
      'admin_whatsapp', coalesce(v_settings.support_whatsapp, ''),
      'admin_phone', coalesce(v_settings.support_phone, ''),
      'admin_upi_id', coalesce(v_settings.admin_upi_id, ''),
      'gateway_enabled', coalesce(v_settings.gateway_enabled, false),
      'gateway_provider', coalesce(v_settings.gateway_provider, 'manual_upi')
    );
  END IF;

  v_norm_type := lower(trim(coalesce(v_store.store_type::text, 'retail')));
  IF v_norm_type = 'mix' THEN
    v_norm_type := 'hybrid';
  END IF;

  IF to_regclass('public.pricing_plans') IS NOT NULL THEN
    SELECT pp.monthly_price INTO v_plan_price
    FROM public.pricing_plans pp
    WHERE pp.store_type = v_norm_type
    LIMIT 1;
  END IF;

  v_amount_due := coalesce(
    nullif(v_store.custom_plan_price, 0),
    nullif(v_plan_price, 0),
    nullif(v_settings.default_monthly_price, 0),
    499
  );

  v_sub_status := lower(trim(coalesce(v_store.subscription_status, 'trial')));

  IF NOT coalesce(v_store.is_active, true) OR v_sub_status = 'suspended' THEN
    v_allowed := false;
    v_reason := 'suspended';
    v_days_left := 0;

  ELSIF v_sub_status = 'active' THEN
    IF v_store.subscription_ends_at IS NULL OR v_store.subscription_ends_at > now() THEN
      v_allowed := true;
      v_reason := 'active';
      IF v_store.subscription_ends_at IS NULL THEN
        v_days_left := 365;
      ELSE
        v_days_left := greatest(
          1,
          ceil(extract(epoch FROM (v_store.subscription_ends_at - now())) / 86400.0)::integer
        );
      END IF;
    ELSE
      v_allowed := false;
      v_reason := 'trial_expired';
      v_days_left := 0;
    END IF;

  ELSIF v_sub_status = 'trial' AND v_store.trial_ends_at IS NOT NULL AND v_store.trial_ends_at > now() THEN
    v_allowed := true;
    v_reason := 'active';
    v_days_left := greatest(
      1,
      ceil(extract(epoch FROM (v_store.trial_ends_at - now())) / 86400.0)::integer
    );

  ELSE
    v_allowed := false;
    v_reason := 'trial_expired';
    v_days_left := 0;
  END IF;

  RETURN jsonb_build_object(
    'allowed', v_allowed,
    'reason', v_reason,
    'days_left', v_days_left,
    'amount_due', v_amount_due,
    'store_name', v_store.shop_name,
    'store_code', v_store.store_code,
    'plan_name', coalesce(nullif(trim(v_store.plan_name), ''), CASE WHEN v_sub_status = 'active' THEN 'pro' ELSE 'trial' END),
    'subscription_status', v_sub_status,
    'trial_ends_at', v_store.trial_ends_at,
    'subscription_ends_at', v_store.subscription_ends_at,
    'admin_whatsapp', coalesce(v_settings.support_whatsapp, ''),
    'admin_phone', coalesce(v_settings.support_phone, ''),
    'admin_upi_id', coalesce(v_settings.admin_upi_id, ''),
    'gateway_enabled', coalesce(v_settings.gateway_enabled, false),
    'gateway_provider', coalesce(v_settings.gateway_provider, 'manual_upi')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_store_access_status(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_store_access_status(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Mandi <-> Buyer Connections Schema (public.store_connections) & RPCs
-- Accepts BOTH 'mix' and 'hybrid' alongside 'retail' and 'wholesale'.
-- ----------------------------------------------------------------------------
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

CREATE INDEX IF NOT EXISTS idx_store_connections_mandi
  ON public.store_connections(mandi_store_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_store_connections_buyer
  ON public.store_connections(buyer_store_id, status, created_at DESC);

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

ALTER TABLE public.wholesale_customers
  ADD COLUMN IF NOT EXISTS linked_buyer_store_id uuid REFERENCES public.stores(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_wc_mandi_linked_buyer
  ON public.wholesale_customers(store_id, linked_buyer_store_id)
  WHERE linked_buyer_store_id IS NOT NULL;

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
GRANT EXECUTE ON FUNCTION public.ensure_b2b_customer_for_connection(uuid, uuid) TO authenticated;

DROP FUNCTION IF EXISTS public.find_store_by_code(text);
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
    'store_type', lower(s.store_type::text),
    'city', s.city,
    'state', s.state,
    'market_yard', s.market_yard,
    'gala_number', s.gala_number,
    'photo_url', s.photo_url,
    'is_active', s.is_active
  )
  FROM public.stores s
  WHERE upper(trim(s.store_code)) = upper(trim(coalesce(p_store_code, '')))
    AND coalesce(s.is_active, true) = true
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.find_store_by_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_store_by_code(text) TO authenticated;

DROP FUNCTION IF EXISTS public.get_store_connections(uuid);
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
            'store_type', lower(ms.store_type::text),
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
            'store_type', lower(bs.store_type::text),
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

DROP FUNCTION IF EXISTS public.request_store_connection(uuid, text);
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
  v_caller_type text;
  v_target_type text;
  v_mandi_id uuid;
  v_buyer_id uuid;
  v_init text;
  v_existing public.store_connections%ROWTYPE;
  v_result public.store_connections%ROWTYPE;
  v_notif_title text;
  v_notif_body text;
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
    AND coalesce(is_active, true) = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store ID "%" not found or inactive', trim(coalesce(p_target_store_code, ''));
  END IF;

  IF v_target.id = v_caller.id THEN
    RAISE EXCEPTION 'Cannot connect a store to itself';
  END IF;

  v_caller_type := lower(trim(v_caller.store_type::text));
  v_target_type := lower(trim(v_target.store_type::text));

  IF v_caller_type = 'mandi' THEN
    IF v_target_type NOT IN ('retail', 'wholesale', 'mix', 'hybrid') THEN
      RAISE EXCEPTION 'Target Store ID (%) is a % store. Please enter a Retail, Wholesale, or Hybrid Store ID.', v_target.store_code, upper(v_target_type);
    END IF;
    v_mandi_id := v_caller.id;
    v_buyer_id := v_target.id;
    v_init := 'mandi';
  ELSIF v_caller_type IN ('retail', 'wholesale', 'mix', 'hybrid') THEN
    IF v_target_type <> 'mandi' THEN
      RAISE EXCEPTION 'Target Store ID (%) is not a Mandi Pedhi store.', v_target.store_code;
    END IF;
    v_mandi_id := v_target.id;
    v_buyer_id := v_caller.id;
    v_init := 'buyer';
  ELSE
    RAISE EXCEPTION 'Invalid store type (%) for Store ID linking', v_caller_type;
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
      UPDATE public.store_connections
      SET status = 'approved', updated_at = now()
      WHERE id = v_existing.id
      RETURNING * INTO v_result;

      PERFORM public.ensure_b2b_customer_for_connection(v_mandi_id, v_buyer_id);

      BEGIN
        INSERT INTO public.notifications (store_id, recipient_role, title, body, type, entity_id)
        VALUES (
          v_target.id,
          'owner',
          'Store Connection Approved: ' || v_caller.shop_name,
          v_caller.shop_name || ' (' || v_caller.store_code || ') approved the connection.',
          'connection',
          v_result.id
        );
      EXCEPTION WHEN OTHERS THEN NULL;
      END;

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

  v_notif_title := 'New Store Link Request: ' || v_caller.shop_name;
  v_notif_body := v_caller.shop_name || ' (' || v_caller.store_code || ') wants to connect with you.';

  BEGIN
    INSERT INTO public.notifications (store_id, recipient_role, title, body, type, entity_id)
    VALUES (v_target.id, 'owner', v_notif_title, v_notif_body, 'connection', v_result.id);
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN to_jsonb(v_result);
END;
$$;

REVOKE ALL ON FUNCTION public.request_store_connection(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_store_connection(uuid, text) TO authenticated;

DROP FUNCTION IF EXISTS public.respond_store_connection(uuid, uuid, text);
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
  v_next_status := lower(trim(coalesce(p_action, '')));
  IF v_next_status = 'disconnected' THEN
    v_next_status := 'rejected';
  END IF;

  IF v_next_status NOT IN ('approved', 'rejected') THEN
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

  IF v_next_status = 'approved' THEN
    IF (v_conn.initiated_by = 'buyer' AND p_caller_store_id <> v_conn.mandi_store_id)
       OR (v_conn.initiated_by = 'mandi' AND p_caller_store_id <> v_conn.buyer_store_id) THEN
      RAISE EXCEPTION 'Waiting for counterparty approval';
    END IF;
  END IF;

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

  BEGIN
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
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  RETURN to_jsonb(v_conn);
END;
$$;

REVOKE ALL ON FUNCTION public.respond_store_connection(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.respond_store_connection(uuid, uuid, text) TO authenticated;

DROP FUNCTION IF EXISTS public.disconnect_store_connection(uuid, uuid);
CREATE OR REPLACE FUNCTION public.disconnect_store_connection(
  p_caller_store_id uuid,
  p_connection_id uuid
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.respond_store_connection(p_caller_store_id, p_connection_id, 'rejected');
$$;

REVOKE ALL ON FUNCTION public.disconnect_store_connection(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.disconnect_store_connection(uuid, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
