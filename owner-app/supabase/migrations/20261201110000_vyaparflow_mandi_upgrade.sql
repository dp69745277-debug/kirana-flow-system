-- ============================================================================
-- VyaparFlow: Multi-Role B2B Mandi-to-Customer Upgrade Migration
-- Safe, modular, idempotent PostgreSQL + Supabase RLS migration.
-- Preserves all existing Kirana Retail / Wholesale / Mix tables & data.
-- ============================================================================

-- 1. Extend store_type enum with 4th type: 'mandi' (Mandi / Pedhi Owner)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = 'store_type'
  ) THEN
    EXECUTE 'ALTER TYPE public.store_type ADD VALUE IF NOT EXISTS ''mandi''';
  END IF;
END $$;

-- 2. Platform Admins & Super Admin helper functions
CREATE TABLE IF NOT EXISTS public.platform_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  name text NOT NULL DEFAULT 'Admin',
  role text NOT NULL DEFAULT 'admin' CHECK (role IN ('super_admin', 'admin', 'support')),
  is_super_admin boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_admins
  ADD COLUMN IF NOT EXISTS is_super_admin boolean NOT NULL DEFAULT false;

UPDATE public.platform_admins
SET is_super_admin = true
WHERE role = 'super_admin' AND is_super_admin IS DISTINCT FROM true;

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    WHERE pa.auth_user_id = auth.uid()
      AND coalesce(pa.is_active, true) = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    WHERE pa.auth_user_id = auth.uid()
      AND coalesce(pa.is_active, true) = true
      AND (pa.role = 'super_admin' OR coalesce(pa.is_super_admin, false) = true)
  );
$$;

REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;

-- 3. Dynamic White-Label Branding: platform_settings (Super Admin controlled)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_name text NOT NULL DEFAULT 'VyaparFlow',
  app_name text NOT NULL DEFAULT 'VyaparFlow',
  tagline text NOT NULL DEFAULT 'Smart Mandi & Wholesale Trade Platform',
  logo_url text,
  primary_color text NOT NULL DEFAULT '#0F766E',
  accent_color text NOT NULL DEFAULT '#D97706',
  support_phone text,
  support_whatsapp text,
  default_trial_days integer NOT NULL DEFAULT 14,
  default_monthly_price numeric NOT NULL DEFAULT 499,
  default_yearly_price numeric NOT NULL DEFAULT 4999,
  gateway_provider text NOT NULL DEFAULT 'manual_upi',
  gateway_enabled boolean NOT NULL DEFAULT false,
  gateway_mode text NOT NULL DEFAULT 'test',
  gateway_base_url text,
  gateway_merchant_id text,
  gateway_api_key text,
  gateway_api_secret text,
  gateway_webhook_secret text,
  admin_upi_id text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS app_name text NOT NULL DEFAULT 'VyaparFlow',
  ADD COLUMN IF NOT EXISTS tagline text NOT NULL DEFAULT 'Smart Mandi & Wholesale Trade Platform',
  ADD COLUMN IF NOT EXISTS logo_url text,
  ADD COLUMN IF NOT EXISTS primary_color text NOT NULL DEFAULT '#0F766E',
  ADD COLUMN IF NOT EXISTS accent_color text NOT NULL DEFAULT '#D97706',
  ADD COLUMN IF NOT EXISTS support_whatsapp text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Backfill empty app_name / colors or seed default row if empty
UPDATE public.platform_settings
SET
  app_name = coalesce(nullif(trim(app_name), ''), nullif(trim(brand_name), ''), 'VyaparFlow'),
  tagline = coalesce(nullif(trim(tagline), ''), 'Smart Mandi & Wholesale Trade Platform'),
  primary_color = coalesce(nullif(trim(primary_color), ''), '#0F766E'),
  accent_color = coalesce(nullif(trim(accent_color), ''), '#D97706');

INSERT INTO public.platform_settings (
  brand_name, app_name, tagline, primary_color, accent_color
)
SELECT
  'VyaparFlow',
  'VyaparFlow',
  'Smart Mandi & Wholesale Trade Platform',
  '#0F766E',
  '#D97706'
WHERE NOT EXISTS (SELECT 1 FROM public.platform_settings);

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.platform_settings FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.platform_settings TO authenticated;

DROP POLICY IF EXISTS "platform_admin_select" ON public.platform_settings;
CREATE POLICY "platform_admin_select" ON public.platform_settings
  FOR SELECT TO authenticated
  USING (public.is_platform_admin());

DROP POLICY IF EXISTS "super_admin_insert" ON public.platform_settings;
CREATE POLICY "super_admin_insert" ON public.platform_settings
  FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "super_admin_update" ON public.platform_settings;
CREATE POLICY "super_admin_update" ON public.platform_settings
  FOR UPDATE TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "super_admin_delete" ON public.platform_settings;
CREATE POLICY "super_admin_delete" ON public.platform_settings
  FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- Public safe branding RPC (never exposes gateway API keys or secrets)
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
      'updated_at', now()
    )
  );
$$;

REVOKE ALL ON FUNCTION public.get_platform_branding() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_platform_branding() TO anon, authenticated;

-- 4. Upgrade public.stores: modular enabled_modules + Rich Pedhi Profile
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS enabled_modules jsonb NOT NULL DEFAULT '{"billing": true, "khata": true, "godown": true, "truck_dispatch": true, "customer_catalog": true, "voice_order": true}'::jsonb,
  ADD COLUMN IF NOT EXISTS photo_url text,
  ADD COLUMN IF NOT EXISTS market_yard text,
  ADD COLUMN IF NOT EXISTS gala_number text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS state text,
  ADD COLUMN IF NOT EXISTS maps_url text,
  ADD COLUMN IF NOT EXISTS whatsapp_number text;

UPDATE public.stores
SET enabled_modules = (
  '{"billing": true, "khata": true, "godown": true, "truck_dispatch": true, "customer_catalog": true, "voice_order": true}'::jsonb
  || coalesce(enabled_modules, '{}'::jsonb)
)
WHERE enabled_modules IS NULL
   OR NOT (enabled_modules ?& array['billing', 'khata', 'godown', 'truck_dispatch', 'customer_catalog', 'voice_order']);

-- Allow Super Admin full store management alongside existing owner/member policies
DROP POLICY IF EXISTS "super_admin_manage_stores" ON public.stores;
CREATE POLICY "super_admin_manage_stores" ON public.stores
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- Language preference persistence on wholesale_customers as well
ALTER TABLE public.wholesale_customers
  ADD COLUMN IF NOT EXISTS preferred_language text NOT NULL DEFAULT 'en';

CREATE OR REPLACE FUNCTION public.update_customer_language(
  p_store_id uuid,
  p_customer_id uuid,
  p_phone text,
  p_language text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_language NOT IN ('en', 'mr', 'hi', 'hinglish') THEN
    RAISE EXCEPTION 'Unsupported language: %', p_language;
  END IF;

  UPDATE public.wholesale_customers
  SET preferred_language = p_language
  WHERE id = p_customer_id
    AND store_id = p_store_id
    AND phone = p_phone;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.update_customer_language(uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_customer_language(uuid, uuid, text, text) TO anon, authenticated;

-- Public Digital Pedhi Card lookup RPC (safe non-sensitive store profile only)
CREATE OR REPLACE FUNCTION public.get_public_pedhi_card(
  p_store_id uuid DEFAULT NULL,
  p_store_code text DEFAULT NULL
)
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
    'phone', s.phone,
    'whatsapp_number', coalesce(nullif(trim(s.whatsapp_number), ''), s.phone),
    'address', s.address,
    'market_yard', s.market_yard,
    'gala_number', s.gala_number,
    'city', s.city,
    'state', s.state,
    'maps_url', s.maps_url,
    'upi_id', s.upi_id,
    'gstin', s.gstin,
    'photo_url', s.photo_url,
    'store_type', s.store_type::text,
    'is_active', s.is_active,
    'enabled_modules', s.enabled_modules
  )
  FROM public.stores s
  WHERE (p_store_id IS NOT NULL AND s.id = p_store_id)
     OR (p_store_code IS NOT NULL AND upper(s.store_code) = upper(trim(p_store_code)))
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_pedhi_card(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_pedhi_card(uuid, text) TO anon, authenticated;

-- 5. Truck / Gadi Wala Dispatch Tracker (public.truck_dispatches)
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

DROP TRIGGER IF EXISTS trg_touch_truck_dispatch ON public.truck_dispatches;
CREATE TRIGGER trg_touch_truck_dispatch
  BEFORE INSERT OR UPDATE ON public.truck_dispatches
  FOR EACH ROW EXECUTE FUNCTION public.touch_truck_dispatch_updated_at();

ALTER TABLE public.truck_dispatches ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.truck_dispatches FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.truck_dispatches TO authenticated;

DROP POLICY IF EXISTS "member_select_dispatches" ON public.truck_dispatches;
CREATE POLICY "member_select_dispatches" ON public.truck_dispatches
  FOR SELECT TO authenticated
  USING (public.is_store_member(store_id) OR public.is_super_admin());

DROP POLICY IF EXISTS "member_insert_dispatches" ON public.truck_dispatches;
CREATE POLICY "member_insert_dispatches" ON public.truck_dispatches
  FOR INSERT TO authenticated
  WITH CHECK (public.is_store_member(store_id) OR public.is_super_admin());

DROP POLICY IF EXISTS "member_update_dispatches" ON public.truck_dispatches;
CREATE POLICY "member_update_dispatches" ON public.truck_dispatches
  FOR UPDATE TO authenticated
  USING (public.is_store_member(store_id) OR public.is_super_admin())
  WITH CHECK (public.is_store_member(store_id) OR public.is_super_admin());

DROP POLICY IF EXISTS "owner_delete_dispatches" ON public.truck_dispatches;
CREATE POLICY "owner_delete_dispatches" ON public.truck_dispatches
  FOR DELETE TO authenticated
  USING (public.is_store_owner(store_id) OR public.is_super_admin());

-- 6. Cash-in-Transit Handover OTP Ledger (public.cash_handovers)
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

DROP POLICY IF EXISTS "member_select_handovers" ON public.cash_handovers;
CREATE POLICY "member_select_handovers" ON public.cash_handovers
  FOR SELECT TO authenticated
  USING (public.is_store_member(store_id) OR public.is_super_admin());

DROP POLICY IF EXISTS "member_insert_handovers" ON public.cash_handovers;
CREATE POLICY "member_insert_handovers" ON public.cash_handovers
  FOR INSERT TO authenticated
  WITH CHECK (public.is_store_member(store_id) OR public.is_super_admin());

DROP POLICY IF EXISTS "member_update_handovers" ON public.cash_handovers;
CREATE POLICY "member_update_handovers" ON public.cash_handovers
  FOR UPDATE TO authenticated
  USING (public.is_store_member(store_id) OR public.is_super_admin())
  WITH CHECK (public.is_store_member(store_id) OR public.is_super_admin());

DROP POLICY IF EXISTS "owner_delete_handovers" ON public.cash_handovers;
CREATE POLICY "owner_delete_handovers" ON public.cash_handovers
  FOR DELETE TO authenticated
  USING (public.is_store_owner(store_id) OR public.is_super_admin());

-- 7. Notifications & Push Tokens (FCM / Capacitor Ready)
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid REFERENCES public.stores(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.wholesale_customers(id) ON DELETE CASCADE,
  recipient_role text NOT NULL DEFAULT 'owner' CHECK (recipient_role IN ('owner', 'staff', 'customer', 'admin')),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  type text NOT NULL DEFAULT 'info',
  entity_id uuid,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_store_unread ON public.notifications(store_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_customer_unread ON public.notifications(customer_id, is_read, created_at DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.notifications FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE ON public.notifications TO authenticated;

DROP POLICY IF EXISTS "member_select_notifications" ON public.notifications;
CREATE POLICY "member_select_notifications" ON public.notifications
  FOR SELECT TO authenticated
  USING (
    (store_id IS NOT NULL AND public.is_store_member(store_id))
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS "member_insert_notifications" ON public.notifications;
CREATE POLICY "member_insert_notifications" ON public.notifications
  FOR INSERT TO authenticated
  WITH CHECK (
    (store_id IS NOT NULL AND public.is_store_member(store_id))
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS "member_update_notifications" ON public.notifications;
CREATE POLICY "member_update_notifications" ON public.notifications
  FOR UPDATE TO authenticated
  USING (
    (store_id IS NOT NULL AND public.is_store_member(store_id))
    OR public.is_super_admin()
  )
  WITH CHECK (
    (store_id IS NOT NULL AND public.is_store_member(store_id))
    OR public.is_super_admin()
  );

CREATE TABLE IF NOT EXISTS public.push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.wholesale_customers(id) ON DELETE CASCADE,
  platform text NOT NULL DEFAULT 'web' CHECK (platform IN ('web', 'android', 'ios')),
  token text NOT NULL UNIQUE,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.push_tokens FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_tokens TO authenticated;

DROP POLICY IF EXISTS "own_select_push_tokens" ON public.push_tokens;
CREATE POLICY "own_select_push_tokens" ON public.push_tokens
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_super_admin());

DROP POLICY IF EXISTS "own_insert_push_tokens" ON public.push_tokens;
CREATE POLICY "own_insert_push_tokens" ON public.push_tokens
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND (store_id IS NULL OR public.is_store_member(store_id))
  );

DROP POLICY IF EXISTS "own_update_push_tokens" ON public.push_tokens;
CREATE POLICY "own_update_push_tokens" ON public.push_tokens
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "own_delete_push_tokens" ON public.push_tokens;
CREATE POLICY "own_delete_push_tokens" ON public.push_tokens
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- 8. Immutable audit_logs (INSERT + SELECT only, strictly NO UPDATE / DELETE)
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS actor_id uuid,
  ADD COLUMN IF NOT EXISTS old_value jsonb,
  ADD COLUMN IF NOT EXISTS new_value jsonb;

UPDATE public.audit_logs
SET actor_id = actor_user_id
WHERE actor_id IS NULL AND actor_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_store_created ON public.audit_logs(store_id, created_at DESC);

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.audit_logs FROM anon, PUBLIC;
REVOKE UPDATE, DELETE ON public.audit_logs FROM authenticated;
GRANT SELECT, INSERT ON public.audit_logs TO authenticated;

DROP POLICY IF EXISTS "member_select" ON public.audit_logs;
DROP POLICY IF EXISTS "member_select_audit" ON public.audit_logs;
CREATE POLICY "member_select_audit" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_store_member(store_id) OR public.is_super_admin());

DROP POLICY IF EXISTS "member_insert" ON public.audit_logs;
DROP POLICY IF EXISTS "member_insert_audit" ON public.audit_logs;
CREATE POLICY "member_insert_audit" ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_store_member(store_id)
    AND (actor_id IS NULL OR actor_id = auth.uid())
  );

-- 9. Secure RPCs for Zero-Login Driver Lite Page (/driver/:driver_token)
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

  -- Sync linked order status gently when delivered
  IF v_next_status = 'delivered' AND v_row.order_id IS NOT NULL THEN
    UPDATE public.orders
    SET status = 'delivered', delivered_at = coalesce(delivered_at, now())
    WHERE id = v_row.order_id AND status::text <> 'cancelled';
  END IF;

  -- Insert owner & customer notifications
  v_notif_title := CASE v_next_status
    WHEN 'loaded' THEN 'Truck Loaded: ' || coalesce(nullif(v_row.driver_name, ''), 'Driver')
    WHEN 'on_the_way' THEN 'Gadi On The Way: ' || v_row.customer_name
    WHEN 'delivered' THEN 'Delivery Completed: ' || v_row.customer_name
    ELSE 'Dispatch Updated'
  END;

  v_notif_body := 'Bora: ' || v_row.bora_count || ' • Bhada: ₹' || v_row.total_bhada ||
    CASE WHEN p_live_location_url IS NOT NULL AND p_live_location_url <> '' THEN ' • GPS Location shared' ELSE '' END;

  INSERT INTO public.notifications (store_id, customer_id, recipient_role, title, body, type, entity_id)
  VALUES (v_row.store_id, v_row.customer_id, 'owner', v_notif_title, v_notif_body, 'dispatch', v_row.id);

  IF v_row.customer_id IS NOT NULL THEN
    INSERT INTO public.notifications (store_id, customer_id, recipient_role, title, body, type, entity_id)
    VALUES (v_row.store_id, v_row.customer_id, 'customer', v_notif_title, v_notif_body, 'dispatch', v_row.id);
  END IF;

  INSERT INTO public.audit_logs (store_id, actor_id, action, entity_type, entity_id, old_value, new_value)
  VALUES (
    v_row.store_id,
    NULL,
    'driver_dispatch_updated',
    'truck_dispatch',
    v_row.id,
    jsonb_build_object('status', v_row.status, 'load_photo_url', v_row.load_photo_url, 'live_location_url', v_row.live_location_url),
    jsonb_build_object('status', v_next_status, 'load_photo_url', coalesce(p_load_photo_url, v_row.load_photo_url), 'live_location_url', coalesce(p_live_location_url, v_row.live_location_url))
  );

  RETURN public.get_driver_dispatch(p_driver_token);
END;
$$;

REVOKE ALL ON FUNCTION public.update_driver_dispatch(uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_driver_dispatch(uuid, text, text, text) TO anon, authenticated;

-- 10. Secure RPCs for Customer Dispatches, Cash-in-Transit 4-Digit OTP & Notifications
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
      td.id,
      td.store_id,
      td.order_id,
      o.order_number,
      td.customer_id,
      td.customer_name,
      td.customer_phone,
      td.driver_name,
      td.driver_phone,
      td.vehicle_number,
      td.bora_count,
      td.weight_kg,
      td.bhada_per_bora,
      td.total_bhada,
      td.load_photo_url,
      td.status,
      td.live_location_url,
      td.loaded_at,
      td.dispatched_at,
      td.delivered_at,
      td.created_at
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

  -- Generate 4-digit OTP (1000..9999)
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
    p_store_id,
    p_dispatch_id,
    p_customer_id,
    v_driver,
    round(p_amount::numeric, 2),
    v_otp,
    'given_to_driver',
    p_notes
  )
  RETURNING * INTO v_handover;

  -- Instant alert to Mandi Owner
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
    p_store_id,
    p_customer_id,
    'owner',
    'Cash Handover OTP Alert: ₹' || round(p_amount::numeric, 0),
    v_customer.shop_name || ' handed ₹' || round(p_amount::numeric, 0) || ' cash to ' || v_driver || '. Verify with 4-digit OTP upon cash receipt.',
    'cash_otp',
    v_handover.id
  );

  -- Immutable Audit Log
  INSERT INTO public.audit_logs (
    store_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    new_value
  )
  VALUES (
    p_store_id,
    NULL,
    'cash_handover_created',
    'cash_handover',
    v_handover.id,
    jsonb_build_object(
      'customer_id', p_customer_id,
      'driver_name', v_driver,
      'amount', v_handover.amount,
      'dispatch_id', p_dispatch_id,
      'status', v_handover.status
    )
  );

  RETURN row_to_json(v_handover)::jsonb;
END;
$$;

REVOKE ALL ON FUNCTION public.create_cash_handover_otp(uuid, uuid, text, uuid, text, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_cash_handover_otp(uuid, uuid, text, uuid, text, numeric, text) TO anon, authenticated;

-- Owner confirms 4-digit OTP -> automatically credits Khata & updates customer balance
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

  IF NOT public.is_store_member(v_handover.store_id) THEN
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
    store_id,
    customer_id,
    type,
    amount,
    payment_mode,
    balance_after,
    performed_by_user_id,
    notes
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
    v_handover.store_id,
    v_handover.customer_id,
    'customer',
    'Cash Received & Khata Credited: ₹' || round(v_handover.amount::numeric, 0),
    'Owner verified OTP #' || v_handover.otp_code || ' from ' || v_handover.driver_name || '. Remaining Khata: ₹' || round(v_new_balance::numeric, 0),
    'khata',
    v_handover.id
  );

  INSERT INTO public.audit_logs (
    store_id,
    actor_user_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    old_value,
    new_value
  )
  VALUES (
    v_handover.store_id,
    v_store_user_id,
    auth.uid(),
    'cash_handover_otp_confirmed',
    'cash_handover',
    v_handover.id,
    jsonb_build_object('status', 'given_to_driver', 'khata_balance', v_customer.current_khata_balance),
    jsonb_build_object('status', 'received_by_owner', 'khata_balance', v_new_balance, 'amount', v_handover.amount)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'new_khata_balance', v_new_balance,
    'handover', row_to_json(v_handover)::jsonb
  );
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_cash_handover_otp(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirm_cash_handover_otp(uuid, text) TO authenticated;

-- Owner disputes a cash handover entry + logs immutable audit entry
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

  IF NOT public.is_store_member(v_handover.store_id) THEN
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
    notes = coalesce(nullif(trim(p_reason), ''), notes, 'Disputed by Mandi Owner')
  WHERE id = v_handover.id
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
    v_handover.store_id,
    v_handover.customer_id,
    'customer',
    'Cash Handover Disputed: ₹' || round(v_handover.amount::numeric, 0),
    coalesce(nullif(trim(p_reason), ''), 'Mandi owner flagged cash handover from ' || v_handover.driver_name || ' for review.'),
    'cash_otp',
    v_handover.id
  );

  INSERT INTO public.audit_logs (
    store_id,
    actor_user_id,
    actor_id,
    action,
    entity_type,
    entity_id,
    old_value,
    new_value
  )
  VALUES (
    v_handover.store_id,
    v_store_user_id,
    auth.uid(),
    'cash_handover_disputed',
    'cash_handover',
    v_handover.id,
    jsonb_build_object('status', 'given_to_driver'),
    jsonb_build_object('status', 'disputed', 'reason', p_reason)
  );

  RETURN row_to_json(v_handover)::jsonb;
END;
$$;

REVOKE ALL ON FUNCTION public.dispute_cash_handover(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dispute_cash_handover(uuid, text) TO authenticated;

-- Customer notification feed RPCs
CREATE OR REPLACE FUNCTION public.get_customer_notifications(
  p_store_id uuid,
  p_customer_id uuid,
  p_phone text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(jsonb_agg(row_to_json(n) ORDER BY n.created_at DESC), '[]'::jsonb)
  FROM public.notifications n
  WHERE n.store_id = p_store_id
    AND n.customer_id = p_customer_id
    AND n.recipient_role = 'customer'
    AND EXISTS (
      SELECT 1
      FROM public.wholesale_customers wc
      WHERE wc.id = p_customer_id
        AND wc.store_id = p_store_id
        AND wc.phone = p_phone
    );
$$;

REVOKE ALL ON FUNCTION public.get_customer_notifications(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_customer_notifications(uuid, uuid, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.mark_customer_notifications_read(
  p_store_id uuid,
  p_customer_id uuid,
  p_phone text,
  p_notification_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.wholesale_customers wc
    WHERE wc.id = p_customer_id AND wc.store_id = p_store_id AND wc.phone = p_phone
  ) THEN
    RETURN 0;
  END IF;

  UPDATE public.notifications
  SET is_read = true
  WHERE store_id = p_store_id
    AND customer_id = p_customer_id
    AND recipient_role = 'customer'
    AND is_read = false
    AND (p_notification_id IS NULL OR id = p_notification_id);

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_customer_notifications_read(uuid, uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_customer_notifications_read(uuid, uuid, text, uuid) TO anon, authenticated;

-- 11. Supabase Storage Buckets & RLS Policies (pedhi-assets & dispatch-photos)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('pedhi-assets', 'pedhi-assets', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']),
  ('dispatch-photos', 'dispatch-photos', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Storage Policies: pedhi-assets
DROP POLICY IF EXISTS "pedhi_assets_public_read" ON storage.objects;
CREATE POLICY "pedhi_assets_public_read" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'pedhi-assets');

DROP POLICY IF EXISTS "pedhi_assets_auth_insert" ON storage.objects;
CREATE POLICY "pedhi_assets_auth_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'pedhi-assets'
    AND (
      (split_part(name, '/', 1) = 'platform' AND public.is_super_admin())
      OR (
        split_part(name, '/', 1) = 'stores'
        AND split_part(name, '/', 2) ~ '^[0-9a-fA-F-]{36}$'
        AND public.is_store_member(split_part(name, '/', 2)::uuid)
      )
    )
  );

DROP POLICY IF EXISTS "pedhi_assets_auth_update" ON storage.objects;
CREATE POLICY "pedhi_assets_auth_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'pedhi-assets'
    AND (
      (split_part(name, '/', 1) = 'platform' AND public.is_super_admin())
      OR (
        split_part(name, '/', 1) = 'stores'
        AND split_part(name, '/', 2) ~ '^[0-9a-fA-F-]{36}$'
        AND public.is_store_member(split_part(name, '/', 2)::uuid)
      )
    )
  )
  WITH CHECK (
    bucket_id = 'pedhi-assets'
    AND (
      (split_part(name, '/', 1) = 'platform' AND public.is_super_admin())
      OR (
        split_part(name, '/', 1) = 'stores'
        AND split_part(name, '/', 2) ~ '^[0-9a-fA-F-]{36}$'
        AND public.is_store_member(split_part(name, '/', 2)::uuid)
      )
    )
  );

DROP POLICY IF EXISTS "pedhi_assets_auth_delete" ON storage.objects;
CREATE POLICY "pedhi_assets_auth_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'pedhi-assets'
    AND (
      (split_part(name, '/', 1) = 'platform' AND public.is_super_admin())
      OR (
        split_part(name, '/', 1) = 'stores'
        AND split_part(name, '/', 2) ~ '^[0-9a-fA-F-]{36}$'
        AND public.is_store_member(split_part(name, '/', 2)::uuid)
      )
    )
  );

-- SECURITY DEFINER helper so anon driver uploads can verify driver_token without direct table privilege
CREATE OR REPLACE FUNCTION public.is_valid_driver_token(p_token_text text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_token_text ~ '^[0-9a-fA-F-]{36}$' THEN EXISTS (
      SELECT 1 FROM public.truck_dispatches td WHERE td.driver_token = p_token_text::uuid
    )
    ELSE false
  END;
$$;

REVOKE ALL ON FUNCTION public.is_valid_driver_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_valid_driver_token(text) TO anon, authenticated;

-- Storage Policies: dispatch-photos (members OR valid driver_token prefix)
DROP POLICY IF EXISTS "dispatch_photos_public_read" ON storage.objects;
CREATE POLICY "dispatch_photos_public_read" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'dispatch-photos');

DROP POLICY IF EXISTS "dispatch_photos_insert" ON storage.objects;
CREATE POLICY "dispatch_photos_insert" ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    bucket_id = 'dispatch-photos'
    AND (
      (
        auth.uid() IS NOT NULL
        AND split_part(name, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
        AND public.is_store_member(split_part(name, '/', 1)::uuid)
      )
      OR public.is_valid_driver_token(split_part(name, '/', 1))
    )
  );

DROP POLICY IF EXISTS "dispatch_photos_update" ON storage.objects;
CREATE POLICY "dispatch_photos_update" ON storage.objects
  FOR UPDATE TO anon, authenticated
  USING (
    bucket_id = 'dispatch-photos'
    AND (
      (
        auth.uid() IS NOT NULL
        AND split_part(name, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
        AND public.is_store_member(split_part(name, '/', 1)::uuid)
      )
      OR public.is_valid_driver_token(split_part(name, '/', 1))
    )
  )
  WITH CHECK (
    bucket_id = 'dispatch-photos'
    AND (
      (
        auth.uid() IS NOT NULL
        AND split_part(name, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
        AND public.is_store_member(split_part(name, '/', 1)::uuid)
      )
      OR public.is_valid_driver_token(split_part(name, '/', 1))
    )
  );

-- 12. Enable Supabase Realtime safely for live Notification Bell & Dispatch UI
DO $$
DECLARE
  v_table text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY['notifications', 'truck_dispatches', 'cash_handovers']
    LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END $$;
