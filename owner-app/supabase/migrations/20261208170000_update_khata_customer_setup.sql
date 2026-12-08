CREATE OR REPLACE FUNCTION public.update_khata_customer_setup(
  p_customer_id uuid,
  p_name text,
  p_shop_name text,
  p_phone text,
  p_address text,
  p_opening_balance numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_customer public.wholesale_customers%ROWTYPE;
  v_actor public.store_users%ROWTYPE;
  v_delta numeric;
  v_balance numeric;
BEGIN
  SELECT * INTO v_customer FROM public.wholesale_customers WHERE id = p_customer_id FOR UPDATE;
  IF v_customer.id IS NULL THEN RAISE EXCEPTION 'Khata customer was not found'; END IF;
  IF auth.uid() IS NULL OR NOT public.is_store_member(v_customer.store_id) THEN
    RAISE EXCEPTION 'You are not an active member of this store';
  END IF;
  SELECT * INTO v_actor FROM public.store_users
  WHERE store_id = v_customer.store_id AND auth_user_id = auth.uid() AND is_active = true
  ORDER BY (role = 'owner') DESC LIMIT 1;
  IF v_actor.id IS NULL OR (v_actor.role <> 'owner' AND COALESCE((v_actor.permissions ->> 'can_view_khata')::boolean, false) = false) THEN
    RAISE EXCEPTION 'Khata access is required to edit this customer';
  END IF;
  IF length(trim(COALESCE(p_name, ''))) = 0 THEN RAISE EXCEPTION 'Customer name is required'; END IF;
  IF length(trim(COALESCE(p_shop_name, ''))) = 0 THEN RAISE EXCEPTION 'Customer shop name is required'; END IF;
  IF p_phone !~ '^\d{10}$' THEN RAISE EXCEPTION 'Phone must be exactly 10 digits'; END IF;
  IF p_opening_balance IS NULL OR p_opening_balance < 0 OR p_opening_balance > 100000000 THEN RAISE EXCEPTION 'Enter a valid opening balance'; END IF;

  v_delta := p_opening_balance - v_customer.current_khata_balance;
  v_balance := p_opening_balance;
  UPDATE public.wholesale_customers
  SET name = trim(p_name),
      shop_name = trim(p_shop_name),
      phone = p_phone,
      address = NULLIF(trim(COALESCE(p_address, '')), ''),
      current_khata_balance = v_balance
  WHERE id = v_customer.id;

  IF v_delta <> 0 THEN
    INSERT INTO public.khata_transactions (
      store_id, customer_id, type, amount, balance_after, performed_by_user_id,
      notes, entry_source, review_status, created_by_name
    ) VALUES (
      v_customer.store_id, v_customer.id,
      CASE WHEN v_delta > 0 THEN 'debit_manual'::public.khata_tx_type ELSE 'credit_payment'::public.khata_tx_type END,
      abs(v_delta), v_balance, v_actor.id,
      'Customer setup balance adjustment', 'customer_setup', 'verified', v_actor.name
    );
  END IF;

  RETURN jsonb_build_object('customer_id', v_customer.id, 'current_khata_balance', v_balance);
END;
$$;

REVOKE ALL ON FUNCTION public.update_khata_customer_setup(uuid, text, text, text, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_khata_customer_setup(uuid, text, text, text, text, numeric) TO authenticated;
NOTIFY pgrst, 'reload schema';
