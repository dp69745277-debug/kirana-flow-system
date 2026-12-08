CREATE TABLE IF NOT EXISTS public.buyer_payment_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  mandi_store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.wholesale_customers(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  payment_method text NOT NULL CHECK (payment_method IN ('cash', 'bank')),
  notes text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  requested_by_user_id uuid REFERENCES public.store_users(id) ON DELETE SET NULL,
  reviewed_by_user_id uuid REFERENCES public.store_users(id) ON DELETE SET NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_buyer_payment_requests_mandi_pending
  ON public.buyer_payment_requests(mandi_store_id, status, requested_at DESC);
ALTER TABLE public.buyer_payment_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.buyer_payment_requests FROM PUBLIC, anon;
GRANT SELECT ON public.buyer_payment_requests TO authenticated;
DROP POLICY IF EXISTS buyer_or_mandi_member_read_payment_requests ON public.buyer_payment_requests;
CREATE POLICY buyer_or_mandi_member_read_payment_requests
  ON public.buyer_payment_requests FOR SELECT TO authenticated
  USING (public.is_store_member(buyer_store_id) OR public.is_store_member(mandi_store_id));

CREATE OR REPLACE FUNCTION public.request_buyer_direct_payment(
  p_buyer_store_id uuid,
  p_mandi_store_id uuid,
  p_amount numeric,
  p_payment_method text,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_buyer public.stores%ROWTYPE;
  v_mandi public.stores%ROWTYPE;
  v_customer_id uuid;
  v_actor_id uuid;
  v_request_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_store_member(p_buyer_store_id) THEN
    RAISE EXCEPTION 'Only a connected buyer store member can report this payment';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 100000000 THEN
    RAISE EXCEPTION 'Enter a valid payment amount';
  END IF;
  IF p_payment_method NOT IN ('cash', 'bank') THEN RAISE EXCEPTION 'Choose cash or bank payment'; END IF;
  SELECT * INTO v_buyer FROM public.stores WHERE id = p_buyer_store_id;
  SELECT * INTO v_mandi FROM public.stores WHERE id = p_mandi_store_id;
  IF v_buyer.id IS NULL OR v_mandi.id IS NULL OR lower(v_mandi.store_type::text) <> 'mandi' THEN
    RAISE EXCEPTION 'Connected Distributor was not found';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.store_connections
    WHERE buyer_store_id = p_buyer_store_id AND mandi_store_id = p_mandi_store_id AND status = 'approved'
  ) THEN RAISE EXCEPTION 'An approved Distributor connection is required'; END IF;
  SELECT id INTO v_actor_id FROM public.store_users
  WHERE store_id = p_buyer_store_id AND auth_user_id = auth.uid() AND is_active = true LIMIT 1;
  v_customer_id := public.ensure_b2b_customer_for_connection(p_mandi_store_id, p_buyer_store_id);
  INSERT INTO public.buyer_payment_requests(
    buyer_store_id, mandi_store_id, customer_id, amount, payment_method, notes, requested_by_user_id
  ) VALUES (
    p_buyer_store_id, p_mandi_store_id, v_customer_id, p_amount, p_payment_method,
    NULLIF(left(trim(coalesce(p_notes, '')), 500), ''), v_actor_id
  ) RETURNING id INTO v_request_id;
  INSERT INTO public.notifications(store_id, recipient_role, category, title, body, type, entity_id)
  VALUES (
    p_mandi_store_id, 'owner', 'payment', 'Buyer reported a direct payment',
    format('%s reported %s payment of ₹%s. Review it in Connected Buyers.', v_buyer.shop_name, upper(p_payment_method), to_char(p_amount, 'FM999,999,999,990.00')),
    'action', v_request_id
  );
  RETURN jsonb_build_object('request_id', v_request_id, 'status', 'pending');
END;
$$;

CREATE OR REPLACE FUNCTION public.review_buyer_direct_payment(p_request_id uuid, p_action text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_request public.buyer_payment_requests%ROWTYPE;
  v_buyer public.stores%ROWTYPE;
  v_actor public.store_users%ROWTYPE;
  v_customer public.wholesale_customers%ROWTYPE;
  v_new_balance numeric;
BEGIN
  IF p_action NOT IN ('confirmed', 'rejected') THEN RAISE EXCEPTION 'Choose confirm or reject'; END IF;
  SELECT * INTO v_request FROM public.buyer_payment_requests WHERE id = p_request_id FOR UPDATE;
  IF v_request.id IS NULL THEN RAISE EXCEPTION 'Payment request not found'; END IF;
  IF auth.uid() IS NULL OR NOT public.is_store_owner(v_request.mandi_store_id) THEN
    RAISE EXCEPTION 'Only the connected Distributor owner can review this payment';
  END IF;
  IF v_request.status <> 'pending' THEN
    RETURN jsonb_build_object('already_reviewed', true, 'status', v_request.status);
  END IF;
  SELECT * INTO v_actor FROM public.store_users
  WHERE store_id = v_request.mandi_store_id AND auth_user_id = auth.uid() AND is_active = true AND role = 'owner'
  ORDER BY created_at ASC LIMIT 1;
  SELECT * INTO v_buyer FROM public.stores WHERE id = v_request.buyer_store_id;
  IF p_action = 'confirmed' THEN
    SELECT * INTO v_customer FROM public.wholesale_customers WHERE id = v_request.customer_id AND store_id = v_request.mandi_store_id FOR UPDATE;
    IF v_customer.id IS NULL THEN RAISE EXCEPTION 'Buyer Khata account not found'; END IF;
    v_new_balance := v_customer.current_khata_balance - v_request.amount;
    UPDATE public.wholesale_customers SET current_khata_balance = v_new_balance WHERE id = v_customer.id;
    INSERT INTO public.khata_transactions(
      store_id, customer_id, type, amount, payment_mode, balance_after, performed_by_user_id, notes
    ) VALUES (
      v_request.mandi_store_id, v_customer.id, 'credit_payment', v_request.amount,
      CASE WHEN v_request.payment_method = 'bank' THEN 'Bank Transfer' ELSE 'Cash' END,
      v_new_balance, v_actor.id,
      format('Direct payment confirmed from %s%s', v_buyer.shop_name, CASE WHEN v_request.notes IS NULL THEN '' ELSE ' — ' || v_request.notes END)
    );
  END IF;
  UPDATE public.buyer_payment_requests
  SET status = p_action, reviewed_by_user_id = v_actor.id, reviewed_at = now()
  WHERE id = v_request.id;
  INSERT INTO public.notifications(store_id, recipient_role, category, title, body, type, entity_id)
  VALUES (
    v_request.buyer_store_id, 'owner', 'payment',
    CASE WHEN p_action = 'confirmed' THEN 'Distributor confirmed your payment' ELSE 'Distributor declined your payment report' END,
    format('%s payment of ₹%s was %s by %s.', upper(v_request.payment_method), to_char(v_request.amount, 'FM999,999,999,990.00'), p_action, (SELECT shop_name FROM public.stores WHERE id = v_request.mandi_store_id)),
    'info', v_request.id
  );
  RETURN jsonb_build_object('status', p_action, 'balance_after', v_new_balance, 'request_id', v_request.id);
END;
$$;

REVOKE ALL ON FUNCTION public.request_buyer_direct_payment(uuid, uuid, numeric, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_buyer_direct_payment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_buyer_direct_payment(uuid, uuid, numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_buyer_direct_payment(uuid, text) TO authenticated;
NOTIFY pgrst, 'reload schema';
