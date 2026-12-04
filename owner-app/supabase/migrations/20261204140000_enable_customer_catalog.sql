-- Safe non-destructive SQL check:
-- Ensures existing wholesale, hybrid (mix), and mandi stores have customer_catalog enabled
-- so no store's Customer App Shop/Cart catalog is accidentally hidden.
UPDATE public.stores
SET enabled_modules = jsonb_set(
  coalesce(enabled_modules, '{}'::jsonb),
  '{customer_catalog}',
  'true'::jsonb,
  true
)
WHERE store_type::text IN ('wholesale', 'mix', 'mandi');
