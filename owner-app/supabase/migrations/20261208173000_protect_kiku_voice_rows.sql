DROP POLICY IF EXISTS member_insert ON public.khata_transactions;
CREATE POLICY member_insert
  ON public.khata_transactions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_store_member(store_id)
    AND entry_source IS DISTINCT FROM 'kiku_voice'
  );

DROP POLICY IF EXISTS member_update ON public.khata_transactions;
CREATE POLICY member_update
  ON public.khata_transactions
  FOR UPDATE
  TO authenticated
  USING (
    public.is_store_member(store_id)
    AND entry_source IS DISTINCT FROM 'kiku_voice'
  )
  WITH CHECK (
    public.is_store_member(store_id)
    AND entry_source IS DISTINCT FROM 'kiku_voice'
  );

NOTIFY pgrst, 'reload schema';
