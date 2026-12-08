-- Signup OTP consumption and reversible demo data lifecycle.
-- This migration only adds opt-in marker columns and narrowly scoped RPCs.

ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS has_cleared_demo boolean NOT NULL DEFAULT false;

ALTER TABLE public.otp_verifications
  ADD COLUMN IF NOT EXISTS consumed_at timestamptz;

ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public.agencies
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public.inventory_items
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public.stock_transactions
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public.wholesale_customers
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public.khata_transactions
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_otp_verifications_unconsumed
  ON public.otp_verifications (phone, purpose, expires_at)
  WHERE verified = true AND consumed_at IS NULL;

CREATE OR REPLACE FUNCTION public.consume_verified_otp(p_phone text, p_purpose text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_purpose NOT IN ('signup', 'login') OR p_phone !~ '^\d{10}$' THEN
    RETURN false;
  END IF;

  SELECT id INTO v_id
  FROM public.otp_verifications
  WHERE phone = p_phone
    AND purpose = p_purpose
    AND verified = true
    AND consumed_at IS NULL
    AND expires_at > now()
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF v_id IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.otp_verifications
  SET consumed_at = now(), verified = false
  WHERE id = v_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_verified_otp(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_verified_otp(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.clear_store_demo_data(p_store_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.store_users su
    WHERE su.store_id = p_store_id
      AND su.auth_user_id = auth.uid()
      AND su.role = 'owner'
      AND su.is_active = true
  ) THEN
    RAISE EXCEPTION 'Only the active store owner can clear demo data';
  END IF;

  DELETE FROM public.order_items oi
  WHERE oi.is_demo = true
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = oi.order_id AND o.store_id = p_store_id AND o.is_demo = true
    );
  DELETE FROM public.orders WHERE store_id = p_store_id AND is_demo = true;
  DELETE FROM public.khata_transactions WHERE store_id = p_store_id AND is_demo = true;
  DELETE FROM public.stock_transactions WHERE store_id = p_store_id AND is_demo = true;
  DELETE FROM public.inventory_items WHERE store_id = p_store_id AND is_demo = true;
  DELETE FROM public.wholesale_customers WHERE store_id = p_store_id AND is_demo = true;
  DELETE FROM public.categories WHERE store_id = p_store_id AND is_demo = true;
  DELETE FROM public.agencies WHERE store_id = p_store_id AND is_demo = true;

  UPDATE public.stores SET has_cleared_demo = true WHERE id = p_store_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.clear_store_demo_data(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_store_demo_data(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
