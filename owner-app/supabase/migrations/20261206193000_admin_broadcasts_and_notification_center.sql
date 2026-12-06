-- ============================================================================
-- Unified Single-Bell Notification Center & Admin Broadcasts
-- Safe, idempotent migration (PostgreSQL 17 / Supabase).
-- Preserves all existing tables, Cashfree webhooks, promos, partners,
-- mandi connections, and delete RPCs.
-- ============================================================================

-- 1. Ensure notifications table exists with category support
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid REFERENCES public.stores(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.wholesale_customers(id) ON DELETE CASCADE,
  recipient_role text NOT NULL DEFAULT 'owner' CHECK (recipient_role IN ('owner', 'staff', 'customer', 'admin')),
  category text NOT NULL DEFAULT 'order' CHECK (category IN ('stock', 'payment', 'order', 'broadcast')),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  type text NOT NULL DEFAULT 'info',
  entity_id uuid,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'order';

DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%category%'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.notifications
    ADD CONSTRAINT notifications_category_check
    CHECK (category IN ('stock', 'payment', 'order', 'broadcast'));
END $$;

CREATE INDEX IF NOT EXISTS idx_notifications_store_unread
  ON public.notifications(store_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_customer_unread
  ON public.notifications(customer_id, is_read, created_at DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.notifications FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE ON public.notifications TO authenticated;

DROP POLICY IF EXISTS "member_select_notifications" ON public.notifications;
CREATE POLICY "member_select_notifications" ON public.notifications
  FOR SELECT TO authenticated
  USING (
    (store_id IS NOT NULL AND public.is_store_member(store_id))
    OR public.is_platform_admin()
  );

DROP POLICY IF EXISTS "member_insert_notifications" ON public.notifications;
CREATE POLICY "member_insert_notifications" ON public.notifications
  FOR INSERT TO authenticated
  WITH CHECK (
    (store_id IS NOT NULL AND public.is_store_member(store_id))
    OR public.is_platform_admin()
  );

DROP POLICY IF EXISTS "member_update_notifications" ON public.notifications;
CREATE POLICY "member_update_notifications" ON public.notifications
  FOR UPDATE TO authenticated
  USING (
    (store_id IS NOT NULL AND public.is_store_member(store_id))
    OR public.is_platform_admin()
  )
  WITH CHECK (
    (store_id IS NOT NULL AND public.is_store_member(store_id))
    OR public.is_platform_admin()
  );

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

-- 2. public.admin_broadcasts + public.broadcast_reads
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_broadcasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  message text NOT NULL,
  target_audience text NOT NULL CHECK (
    target_audience IN ('all', 'owner_all', 'retail', 'wholesale', 'hybrid', 'mandi', 'customer', 'partner')
  ),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'important', 'urgent')),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.broadcast_reads (
  broadcast_id uuid NOT NULL REFERENCES public.admin_broadcasts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (broadcast_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_admin_broadcasts_created
  ON public.admin_broadcasts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_broadcasts_audience_created
  ON public.admin_broadcasts(target_audience, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_broadcast_reads_user
  ON public.broadcast_reads(user_id, read_at DESC);

ALTER TABLE public.admin_broadcasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.broadcast_reads ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.admin_broadcasts FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON public.admin_broadcasts TO authenticated;

REVOKE ALL ON public.broadcast_reads FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.broadcast_reads TO authenticated;

DROP POLICY IF EXISTS "admin_broadcasts_admin_all" ON public.admin_broadcasts;
CREATE POLICY "admin_broadcasts_admin_all" ON public.admin_broadcasts
  FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS "admin_broadcasts_authenticated_select" ON public.admin_broadcasts;
CREATE POLICY "admin_broadcasts_authenticated_select" ON public.admin_broadcasts
  FOR SELECT TO authenticated
  USING (
    public.is_platform_admin()
    OR (
      target_audience IN ('all', 'partner')
      AND EXISTS (
        SELECT 1
        FROM public.partners p
        WHERE p.auth_user_id = (select auth.uid())
          AND p.is_active = true
      )
    )
    OR EXISTS (
      SELECT 1
      FROM public.store_users su
      JOIN public.stores s ON s.id = su.store_id
      WHERE su.auth_user_id = (select auth.uid())
        AND su.is_active = true
        AND (
          admin_broadcasts.target_audience IN ('all', 'owner_all')
          OR admin_broadcasts.target_audience = CASE
            WHEN lower(s.store_type::text) = 'mix' THEN 'hybrid'
            ELSE lower(s.store_type::text)
          END
        )
    )
  );

DROP POLICY IF EXISTS "broadcast_reads_own_all" ON public.broadcast_reads;
CREATE POLICY "broadcast_reads_own_all" ON public.broadcast_reads
  FOR ALL TO authenticated
  USING (user_id = (select auth.uid()) OR public.is_platform_admin())
  WITH CHECK (user_id = (select auth.uid()));

-- 3. Customer App verified broadcast RPCs (works cleanly for anon buyer portal)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_customer_broadcasts(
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
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', ab.id,
        'title', ab.title,
        'message', ab.message,
        'target_audience', ab.target_audience,
        'priority', ab.priority,
        'created_at', ab.created_at,
        'is_read', (br.broadcast_id IS NOT NULL),
        'read_at', br.read_at
      )
      ORDER BY ab.created_at DESC
    ),
    '[]'::jsonb
  )
  FROM public.admin_broadcasts ab
  LEFT JOIN public.broadcast_reads br
    ON br.broadcast_id = ab.id
   AND br.user_id = p_customer_id
  WHERE ab.target_audience IN ('all', 'customer')
    AND EXISTS (
      SELECT 1
      FROM public.wholesale_customers wc
      WHERE wc.id = p_customer_id
        AND wc.store_id = p_store_id
        AND wc.phone = p_phone
        AND wc.is_active = true
    );
$$;

REVOKE ALL ON FUNCTION public.get_customer_broadcasts(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_customer_broadcasts(uuid, uuid, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.mark_customer_broadcasts_read(
  p_store_id uuid,
  p_customer_id uuid,
  p_phone text,
  p_broadcast_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer := 0;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.wholesale_customers wc
    WHERE wc.id = p_customer_id
      AND wc.store_id = p_store_id
      AND wc.phone = p_phone
      AND wc.is_active = true
  ) THEN
    RETURN 0;
  END IF;

  INSERT INTO public.broadcast_reads (broadcast_id, user_id)
  SELECT ab.id, p_customer_id
  FROM public.admin_broadcasts ab
  WHERE ab.target_audience IN ('all', 'customer')
    AND (p_broadcast_id IS NULL OR ab.id = p_broadcast_id)
  ON CONFLICT (broadcast_id, user_id) DO NOTHING;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_customer_broadcasts_read(uuid, uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_customer_broadcasts_read(uuid, uuid, text, uuid) TO anon, authenticated;

-- 4. Enable Realtime replication cleanly
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_broadcasts;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

NOTIFY pgrst, 'reload schema';
