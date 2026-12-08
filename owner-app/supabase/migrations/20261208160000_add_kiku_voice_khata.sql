ALTER TABLE public.khata_transactions
  ADD COLUMN IF NOT EXISTS entry_source text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'verified',
  ADD COLUMN IF NOT EXISTS voice_transcript text,
  ADD COLUMN IF NOT EXISTS created_by_name text;

ALTER TABLE public.khata_transactions
  DROP CONSTRAINT IF EXISTS khata_transactions_review_status_check;
ALTER TABLE public.khata_transactions
  ADD CONSTRAINT khata_transactions_review_status_check
  CHECK (review_status IN ('pending_review', 'verified', 'voided'));

CREATE INDEX IF NOT EXISTS idx_khata_kiku_voice_dedup
  ON public.khata_transactions (store_id, customer_id, amount, type, created_at DESC)
  WHERE entry_source = 'kiku_voice';

CREATE OR REPLACE FUNCTION public.add_kiku_voice_entry(
  p_store_id uuid,
  p_customer_id uuid,
  p_amount numeric,
  p_type text,
  p_transcript text,
  p_actor_name text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.store_users%ROWTYPE;
  v_customer public.wholesale_customers%ROWTYPE;
  v_existing_id uuid;
  v_entry_id uuid;
  v_actor_label text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_store_member(p_store_id) THEN
    RAISE EXCEPTION 'You are not an active member of this store';
  END IF;

  SELECT * INTO v_actor
  FROM public.store_users
  WHERE store_id = p_store_id AND auth_user_id = auth.uid() AND is_active = true
  ORDER BY (role = 'owner') DESC, created_at ASC
  LIMIT 1;

  IF v_actor.id IS NULL THEN
    RAISE EXCEPTION 'Active store user could not be resolved';
  END IF;
  IF v_actor.role <> 'owner' AND COALESCE((v_actor.permissions ->> 'can_view_khata')::boolean, false) = false THEN
    RAISE EXCEPTION 'Khata access is required to record a voice entry';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 100000000 THEN
    RAISE EXCEPTION 'Enter a valid Khata amount';
  END IF;
  IF p_type NOT IN ('debit_manual', 'credit_payment') THEN
    RAISE EXCEPTION 'Voice Khata type must be debit_manual or credit_payment';
  END IF;
  IF length(trim(COALESCE(p_transcript, ''))) = 0 THEN
    RAISE EXCEPTION 'Voice transcript is required';
  END IF;

  SELECT * INTO v_customer
  FROM public.wholesale_customers
  WHERE id = p_customer_id AND store_id = p_store_id AND is_active = true
  FOR UPDATE;
  IF v_customer.id IS NULL THEN
    RAISE EXCEPTION 'Active Khata customer was not found in this store';
  END IF;

  -- Serialize identical commands from nearby owner/staff devices before checking the window.
  PERFORM pg_advisory_xact_lock(
    hashtext(p_store_id::text),
    hashtext(p_customer_id::text || ':' || p_amount::text || ':' || p_type)
  );
  SELECT id INTO v_existing_id
  FROM public.khata_transactions
  WHERE store_id = p_store_id
    AND customer_id = p_customer_id
    AND amount = p_amount
    AND type = p_type::public.khata_tx_type
    AND entry_source = 'kiku_voice'
    AND review_status <> 'voided'
    AND created_at >= now() - interval '15 seconds'
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    RETURN jsonb_build_object('duplicate_skipped', true, 'entry_id', v_existing_id);
  END IF;

  v_actor_label := CASE WHEN v_actor.role = 'owner' THEN 'Owner · ' ELSE 'Staff · ' END || v_actor.name;
  INSERT INTO public.khata_transactions (
    store_id, customer_id, type, amount, balance_after, performed_by_user_id,
    notes, entry_source, review_status, voice_transcript, created_by_name
  ) VALUES (
    p_store_id, p_customer_id, p_type::public.khata_tx_type, p_amount,
    v_customer.current_khata_balance, v_actor.id, 'Voice draft awaiting review',
    'kiku_voice', 'pending_review', trim(p_transcript), v_actor_label
  ) RETURNING id INTO v_entry_id;

  RETURN jsonb_build_object('duplicate_skipped', false, 'entry_id', v_entry_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.review_kiku_voice_entry(
  p_entry_id uuid,
  p_amount numeric,
  p_notes text,
  p_confirm boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_entry public.khata_transactions%ROWTYPE;
  v_actor public.store_users%ROWTYPE;
  v_customer public.wholesale_customers%ROWTYPE;
  v_new_balance numeric;
BEGIN
  SELECT * INTO v_entry
  FROM public.khata_transactions
  WHERE id = p_entry_id AND entry_source = 'kiku_voice'
  FOR UPDATE;
  IF v_entry.id IS NULL THEN RAISE EXCEPTION 'Voice Khata draft was not found'; END IF;
  IF auth.uid() IS NULL OR NOT public.is_store_member(v_entry.store_id) THEN
    RAISE EXCEPTION 'You are not an active member of this store';
  END IF;

  SELECT * INTO v_actor
  FROM public.store_users
  WHERE store_id = v_entry.store_id AND auth_user_id = auth.uid() AND is_active = true
  ORDER BY (role = 'owner') DESC, created_at ASC
  LIMIT 1;
  IF v_actor.id IS NULL OR (v_actor.role <> 'owner' AND COALESCE((v_actor.permissions ->> 'can_view_khata')::boolean, false) = false) THEN
    RAISE EXCEPTION 'Khata access is required to review this entry';
  END IF;
  IF v_entry.review_status <> 'pending_review' THEN
    RETURN jsonb_build_object('already_reviewed', true, 'entry_id', v_entry.id, 'review_status', v_entry.review_status);
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 100000000 THEN
    RAISE EXCEPTION 'Enter a valid Khata amount';
  END IF;

  SELECT * INTO v_customer
  FROM public.wholesale_customers
  WHERE id = v_entry.customer_id AND store_id = v_entry.store_id
  FOR UPDATE;
  IF v_customer.id IS NULL THEN RAISE EXCEPTION 'Khata customer was not found'; END IF;

  IF p_confirm THEN
    v_new_balance := CASE WHEN v_entry.type = 'credit_payment'
      THEN v_customer.current_khata_balance - p_amount
      ELSE v_customer.current_khata_balance + p_amount
    END;
    UPDATE public.wholesale_customers
    SET current_khata_balance = v_new_balance
    WHERE id = v_customer.id;
    UPDATE public.khata_transactions
    SET amount = p_amount,
        notes = NULLIF(trim(COALESCE(p_notes, '')), ''),
        balance_after = v_new_balance,
        review_status = 'verified',
        performed_by_user_id = v_actor.id
    WHERE id = v_entry.id;
    RETURN jsonb_build_object('confirmed', true, 'entry_id', v_entry.id, 'balance_after', v_new_balance);
  END IF;

  UPDATE public.khata_transactions
  SET amount = p_amount,
      notes = NULLIF(trim(COALESCE(p_notes, '')), '')
  WHERE id = v_entry.id;
  RETURN jsonb_build_object('confirmed', false, 'entry_id', v_entry.id, 'review_status', 'pending_review');
END;
$$;

CREATE OR REPLACE FUNCTION public.undo_kiku_voice_entry(p_entry_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_entry public.khata_transactions%ROWTYPE;
BEGIN
  SELECT * INTO v_entry
  FROM public.khata_transactions
  WHERE id = p_entry_id AND entry_source = 'kiku_voice'
  FOR UPDATE;
  IF v_entry.id IS NULL THEN RAISE EXCEPTION 'Voice Khata entry was not found'; END IF;
  IF auth.uid() IS NULL OR NOT public.is_store_member(v_entry.store_id) THEN
    RAISE EXCEPTION 'You are not an active member of this store';
  END IF;
  IF v_entry.review_status <> 'pending_review' OR v_entry.created_at < now() - interval '5 seconds' THEN
    RAISE EXCEPTION 'This voice entry can no longer be undone';
  END IF;
  UPDATE public.khata_transactions SET review_status = 'voided' WHERE id = v_entry.id;
  RETURN jsonb_build_object('undone', true, 'entry_id', v_entry.id);
END;
$$;

REVOKE ALL ON FUNCTION public.add_kiku_voice_entry(uuid, uuid, numeric, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_kiku_voice_entry(uuid, numeric, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.undo_kiku_voice_entry(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_kiku_voice_entry(uuid, uuid, numeric, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_kiku_voice_entry(uuid, numeric, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.undo_kiku_voice_entry(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
