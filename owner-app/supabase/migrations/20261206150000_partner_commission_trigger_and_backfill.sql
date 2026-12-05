-- ============================================================================
-- Phase 3.1: Fail-Safe Partner Commission Auto-Credit Trigger + Backfill
-- Safe, idempotent migration (PostgreSQL 17 / Supabase).
-- ============================================================================

-- 1. Trigger function: credit active referring partner on any paid saas_payments row
CREATE OR REPLACE FUNCTION public.credit_partner_commission_on_saas_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text := lower(trim(coalesce(NEW.status, '')));
  v_store public.stores%ROWTYPE;
  v_partner_id uuid;
  v_partner public.partners%ROWTYPE;
  v_def_type text;
  v_def_val numeric;
  v_comm_type text;
  v_comm_val numeric;
  v_comm_amt numeric;
BEGIN
  IF v_status NOT IN ('paid', 'success', 'captured') OR coalesce(NEW.amount, 0) <= 0 THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND lower(trim(coalesce(OLD.status, ''))) IN ('paid', 'success', 'captured')
     AND coalesce(OLD.amount, 0) = coalesce(NEW.amount, 0)
  THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_store
  FROM public.stores
  WHERE id = NEW.store_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  v_partner_id := v_store.referred_by_partner_id;

  IF v_partner_id IS NULL AND nullif(trim(coalesce(v_store.referral_code_used, '')), '') IS NOT NULL THEN
    SELECT p.id INTO v_partner_id
    FROM public.partners p
    WHERE upper(trim(p.referral_code)) = upper(trim(v_store.referral_code_used))
      AND coalesce(p.is_active, true) = true
    LIMIT 1;

    IF v_partner_id IS NOT NULL THEN
      UPDATE public.stores
      SET referred_by_partner_id = v_partner_id
      WHERE id = v_store.id
        AND referred_by_partner_id IS NULL;
    END IF;
  END IF;

  IF v_partner_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_partner
  FROM public.partners
  WHERE id = v_partner_id
    AND coalesce(is_active, true) = true;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  SELECT
    ps.default_partner_commission_type,
    ps.default_partner_commission_value
  INTO v_def_type, v_def_val
  FROM public.platform_settings ps
  ORDER BY ps.updated_at DESC NULLS LAST
  LIMIT 1;

  v_comm_type := lower(coalesce(nullif(trim(v_partner.commission_type), ''), nullif(trim(v_def_type), ''), 'percent'));
  v_comm_val := coalesce(v_partner.commission_value, v_def_val, 20);

  IF v_comm_type = 'flat' THEN
    v_comm_amt := round(greatest(0, v_comm_val)::numeric, 2);
  ELSE
    v_comm_amt := round((coalesce(NEW.amount, 0) * least(100, greatest(0, v_comm_val)) / 100.0)::numeric, 2);
  END IF;

  -- Guard against duplicate commission if another saas_payments row exists for the same gateway_order_id
  IF nullif(trim(coalesce(NEW.gateway_order_id, '')), '') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.partner_commissions pc
      WHERE pc.saas_payment_id = NEW.gateway_order_id
         OR pc.saas_payment_id IN (
           SELECT sp2.id::text
           FROM public.saas_payments sp2
           WHERE sp2.gateway_order_id = NEW.gateway_order_id
         )
    ) THEN
      RETURN NEW;
    END IF;
  END IF;

  INSERT INTO public.partner_commissions (
    partner_id,
    store_id,
    store_name_snapshot,
    saas_payment_id,
    order_amount,
    commission_amount,
    status
  )
  VALUES (
    v_partner.id,
    v_store.id,
    v_store.shop_name,
    NEW.id::text,
    coalesce(NEW.amount, 0),
    v_comm_amt,
    'approved'
  )
  ON CONFLICT (saas_payment_id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.credit_partner_commission_on_saas_payment() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_credit_partner_commission_on_saas_payment ON public.saas_payments;
CREATE TRIGGER trg_credit_partner_commission_on_saas_payment
  AFTER INSERT OR UPDATE OF status, amount ON public.saas_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.credit_partner_commission_on_saas_payment();

-- 2. Backfill referred_by_partner_id if any store only saved referral_code_used
UPDATE public.stores s
SET referred_by_partner_id = p.id
FROM public.partners p
WHERE s.referred_by_partner_id IS NULL
  AND nullif(trim(coalesce(s.referral_code_used, '')), '') IS NOT NULL
  AND upper(trim(p.referral_code)) = upper(trim(s.referral_code_used))
  AND coalesce(p.is_active, true) = true;

-- 3. 1-time idempotent backfill for already-paid saas_payments of referred stores
WITH defaults AS (
  SELECT
    coalesce(nullif(trim(ps.default_partner_commission_type), ''), 'percent') AS def_type,
    coalesce(ps.default_partner_commission_value, 20) AS def_val
  FROM public.platform_settings ps
  ORDER BY ps.updated_at DESC NULLS LAST
  LIMIT 1
),
deduped_paid AS (
  SELECT DISTINCT ON (coalesce(nullif(trim(sp.gateway_order_id), ''), sp.id::text))
    sp.id,
    sp.store_id,
    sp.amount,
    sp.gateway_order_id,
    sp.created_at
  FROM public.saas_payments sp
  WHERE lower(trim(coalesce(sp.status, ''))) IN ('paid', 'success', 'captured')
    AND coalesce(sp.amount, 0) > 0
  ORDER BY coalesce(nullif(trim(sp.gateway_order_id), ''), sp.id::text), sp.created_at ASC
)
INSERT INTO public.partner_commissions (
  partner_id,
  store_id,
  store_name_snapshot,
  saas_payment_id,
  order_amount,
  commission_amount,
  status,
  created_at
)
SELECT
  p.id AS partner_id,
  s.id AS store_id,
  s.shop_name AS store_name_snapshot,
  dp.id::text AS saas_payment_id,
  dp.amount AS order_amount,
  CASE
    WHEN lower(coalesce(nullif(trim(p.commission_type), ''), (SELECT def_type FROM defaults), 'percent')) = 'flat'
      THEN round(greatest(0, coalesce(p.commission_value, (SELECT def_val FROM defaults), 20))::numeric, 2)
    ELSE round((dp.amount * least(100, greatest(0, coalesce(p.commission_value, (SELECT def_val FROM defaults), 20))) / 100.0)::numeric, 2)
  END AS commission_amount,
  'approved' AS status,
  coalesce(dp.created_at, now()) AS created_at
FROM deduped_paid dp
JOIN public.stores s ON s.id = dp.store_id
JOIN public.partners p ON p.id = s.referred_by_partner_id
WHERE coalesce(p.is_active, true) = true
  AND NOT EXISTS (
    SELECT 1
    FROM public.partner_commissions pc
    WHERE pc.saas_payment_id = dp.id::text
       OR (
         nullif(trim(coalesce(dp.gateway_order_id, '')), '') IS NOT NULL
         AND (
           pc.saas_payment_id = dp.gateway_order_id
           OR pc.saas_payment_id IN (
             SELECT sp2.id::text
             FROM public.saas_payments sp2
             WHERE sp2.gateway_order_id = dp.gateway_order_id
           )
         )
       )
  )
ON CONFLICT (saas_payment_id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
