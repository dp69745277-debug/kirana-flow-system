DROP POLICY IF EXISTS anon_read_khata_transactions ON public.khata_transactions;

CREATE POLICY anon_read_khata_transactions
  ON public.khata_transactions
  FOR SELECT
  TO anon
  USING (review_status = 'verified');

NOTIFY pgrst, 'reload schema';
