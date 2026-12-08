-- High-trust owner exports, Google Sheets sync, purchase bill scanning,
-- and super-admin archive/cleanup. Financial records remain protected.

ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS google_sheet_webhook_url text,
  ADD COLUMN IF NOT EXISTS google_sheet_last_synced_at timestamptz;

ALTER TABLE public.stock_transactions
  ADD COLUMN IF NOT EXISTS invoice_number text,
  ADD COLUMN IF NOT EXISTS gst_percent numeric(5,2);

CREATE TABLE IF NOT EXISTS public.platform_secret_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  gemini_api_key text,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_secret_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_secret_settings FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.platform_secret_settings TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'stock_transactions_gst_percent_check'
  ) THEN
    ALTER TABLE public.stock_transactions
      ADD CONSTRAINT stock_transactions_gst_percent_check
      CHECK (gst_percent IS NULL OR gst_percent BETWEEN 0 AND 100);
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.store_google_sheet_sync_secrets (
  store_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  sync_token text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.store_google_sheet_sync_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_google_sheet_sync_secrets FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.store_google_sheet_sync_secrets TO service_role;

CREATE OR REPLACE FUNCTION public.get_store_google_sheet_setup(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_token text;
  v_last_synced timestamptz;
BEGIN
  IF NOT public.is_store_owner(p_store_id) THEN
    RAISE EXCEPTION 'Only the store owner can access Google Sheets setup';
  END IF;

  INSERT INTO public.store_google_sheet_sync_secrets (store_id, sync_token)
  VALUES (
    p_store_id,
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
  )
  ON CONFLICT (store_id) DO NOTHING;

  SELECT sync_token INTO v_token
  FROM public.store_google_sheet_sync_secrets
  WHERE store_id = p_store_id;

  SELECT google_sheet_last_synced_at INTO v_last_synced
  FROM public.stores
  WHERE id = p_store_id;

  RETURN jsonb_build_object('sync_token', v_token, 'last_synced_at', v_last_synced);
END;
$$;

CREATE OR REPLACE FUNCTION public.save_store_google_sheet_url(p_store_id uuid, p_url text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text := nullif(btrim(p_url), '');
BEGIN
  IF NOT public.is_store_owner(p_store_id) THEN
    RAISE EXCEPTION 'Only the store owner can change Google Sheets settings';
  END IF;

  IF v_url IS NOT NULL AND v_url !~ '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec/?$' THEN
    RAISE EXCEPTION 'Paste a Google Apps Script Web App URL ending in /exec';
  END IF;

  UPDATE public.stores
  SET google_sheet_webhook_url = v_url,
      google_sheet_last_synced_at = CASE
        WHEN google_sheet_webhook_url IS DISTINCT FROM v_url THEN NULL
        ELSE google_sheet_last_synced_at
      END
  WHERE id = p_store_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store not found';
  END IF;

  RETURN jsonb_build_object('saved', true, 'webhook_url', v_url);
END;
$$;

REVOKE ALL ON FUNCTION public.get_store_google_sheet_setup(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_store_google_sheet_url(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_store_google_sheet_setup(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_store_google_sheet_url(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.purge_old_staff_activity_logs(
  p_store_id uuid,
  p_older_than_days integer DEFAULT 90
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted integer;
BEGIN
  IF NOT public.is_store_owner(p_store_id) THEN
    RAISE EXCEPTION 'Only the store owner can clear staff activity logs';
  END IF;
  IF p_older_than_days < 90 OR p_older_than_days > 3650 THEN
    RAISE EXCEPTION 'Staff activity cleanup must retain at least 90 days';
  END IF;

  DELETE FROM public.audit_logs
  WHERE store_id = p_store_id
    AND entity_type = 'store_user'
    AND created_at < now() - make_interval(days => p_older_than_days);

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_old_staff_activity_logs(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.purge_old_staff_activity_logs(uuid, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.confirm_purchase_bill(
  p_store_id uuid,
  p_supplier_name text,
  p_invoice_number text,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id uuid;
  v_agency_id uuid;
  v_item jsonb;
  v_name text;
  v_raw_unit text;
  v_unit_type text;
  v_metric text;
  v_qty numeric;
  v_rate numeric;
  v_gst numeric;
  v_line_total numeric;
  v_bill_total numeric := 0;
  v_item_id uuid;
  v_current_stock numeric;
  v_avg_base_price numeric;
  v_new_avg numeric;
  v_tx_id uuid;
  v_item_count integer := 0;
  v_transaction_rows jsonb := '[]'::jsonb;
  v_invoice_number text := nullif(left(btrim(coalesce(p_invoice_number, '')), 120), '');
BEGIN
  IF NOT public.is_store_owner(p_store_id) THEN
    RAISE EXCEPTION 'Only the store owner can confirm a purchase bill';
  END IF;
  IF nullif(btrim(coalesce(p_supplier_name, '')), '') IS NULL OR length(btrim(p_supplier_name)) > 200 THEN
    RAISE EXCEPTION 'Enter a valid supplier name';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A purchase bill must contain between 1 and 100 line items';
  END IF;
  IF jsonb_array_length(p_items) < 1 OR jsonb_array_length(p_items) > 100 THEN
    RAISE EXCEPTION 'A purchase bill must contain between 1 and 100 line items';
  END IF;

  -- Serialize imports per store so two scans cannot create the same supplier/item concurrently.
  PERFORM 1 FROM public.stores WHERE id = p_store_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store not found';
  END IF;

  SELECT id INTO v_actor_id
  FROM public.store_users
  WHERE store_id = p_store_id
    AND auth_user_id = auth.uid()
    AND role = 'owner'
    AND is_active = true
  LIMIT 1;
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Owner account is not active for this store';
  END IF;

  SELECT id INTO v_agency_id
  FROM public.agencies
  WHERE store_id = p_store_id
    AND lower(btrim(name)) = lower(btrim(p_supplier_name))
  ORDER BY created_at
  LIMIT 1;

  IF v_agency_id IS NULL THEN
    INSERT INTO public.agencies (store_id, name, balance)
    VALUES (p_store_id, btrim(p_supplier_name), 0)
    RETURNING id INTO v_agency_id;
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_name := left(btrim(coalesce(v_item->>'name', '')), 180);
    v_raw_unit := coalesce(nullif(lower(btrim(v_item->>'unit')), ''), 'pcs');
    v_qty := nullif(v_item->>'quantity', '')::numeric;
    v_rate := nullif(v_item->>'rate', '')::numeric;
    v_gst := coalesce(nullif(v_item->>'gstPercent', '')::numeric, 0);

    IF v_name = '' OR v_qty IS NULL OR v_qty <= 0 OR v_rate IS NULL OR v_rate < 0 OR v_gst < 0 OR v_gst > 100 THEN
      RAISE EXCEPTION 'One or more purchase line items have invalid values';
    END IF;

    v_unit_type := CASE
      WHEN v_raw_unit IN ('piece', 'pieces', 'pc', 'pcs', 'unit', 'units') THEN 'Pcs'
      WHEN v_raw_unit IN ('kilogram', 'kilograms', 'kg', 'kgs') THEN 'Kg'
      WHEN v_raw_unit IN ('gram', 'grams', 'g') THEN 'G'
      WHEN v_raw_unit IN ('liter', 'litre', 'liters', 'litres', 'ltr', 'l') THEN 'Ltr'
      WHEN v_raw_unit IN ('milliliter', 'millilitre', 'ml') THEN 'Ml'
      WHEN v_raw_unit IN ('carton', 'box', 'boxes') THEN 'Box'
      WHEN v_raw_unit IN ('bag', 'bags', 'sack', 'sacks') THEN 'Bag'
      WHEN v_raw_unit IN ('packet', 'pack', 'packs', 'packets') THEN 'Packet'
      WHEN v_raw_unit IN ('dozen', 'dz') THEN 'Dozen'
      ELSE left(initcap(v_raw_unit), 24)
    END;
    v_metric := CASE
      WHEN v_unit_type = 'Pcs' THEN 'pcs'
      WHEN v_unit_type = 'Kg' THEN 'kg'
      WHEN v_unit_type = 'G' THEN 'g'
      WHEN v_unit_type = 'Ltr' THEN 'l'
      WHEN v_unit_type = 'Ml' THEN 'ml'
      ELSE lower(v_unit_type)
    END;

    v_current_stock := 0;
    v_avg_base_price := 0;
    SELECT id, current_stock, avg_base_price
    INTO v_item_id, v_current_stock, v_avg_base_price
    FROM public.inventory_items
    WHERE store_id = p_store_id
      AND lower(btrim(name)) = lower(v_name)
      AND lower(btrim(unit_type)) = lower(v_unit_type)
    ORDER BY created_at
    LIMIT 1
    FOR UPDATE;

    IF v_item_id IS NULL THEN
      INSERT INTO public.inventory_items (
        store_id, default_agency_id, name, unit_type, unit_value, metric,
        current_stock, low_stock_threshold, avg_base_price, latest_price,
        auto_update_threshold, wholesale_price, retail_price,
        is_visible_to_customers, last_movement_at
      ) VALUES (
        p_store_id, v_agency_id, v_name, v_unit_type, 1, v_metric,
        0, 0, 0, 0, 5, 0, 0, false, now()
      )
      RETURNING id INTO v_item_id;
      v_current_stock := 0;
      v_avg_base_price := 0;
    END IF;

    v_new_avg := CASE
      WHEN v_current_stock <= 0 THEN v_rate
      ELSE ((v_current_stock * v_avg_base_price) + (v_qty * v_rate)) / (v_current_stock + v_qty)
    END;

    UPDATE public.inventory_items
    SET current_stock = current_stock + v_qty,
        avg_base_price = round(v_new_avg, 2),
        latest_price = v_rate,
        default_agency_id = coalesce(default_agency_id, v_agency_id),
        last_movement_at = now()
    WHERE id = v_item_id AND store_id = p_store_id;

    v_line_total := round(v_qty * v_rate * (1 + v_gst / 100), 2);
    INSERT INTO public.stock_transactions (
      store_id, item_id, type, quantity, unit_price, agency_id,
      performed_by_user_id, payment_status, notes, invoice_number, gst_percent
    ) VALUES (
      p_store_id, v_item_id, 'stock_in', v_qty, v_rate, v_agency_id,
      v_actor_id, 'Added to Agency Balance',
      concat('AI bill scan', CASE WHEN v_invoice_number IS NOT NULL THEN ' · Invoice ' || v_invoice_number ELSE '' END),
      v_invoice_number, v_gst
    ) RETURNING id INTO v_tx_id;

    PERFORM public.increment_agency_balance(v_agency_id, v_line_total);
    v_bill_total := v_bill_total + v_line_total;
    v_item_count := v_item_count + 1;
    v_transaction_rows := v_transaction_rows || jsonb_build_array(jsonb_build_object(
      'id', v_tx_id, 'itemName', v_name, 'quantity', v_qty,
      'unit', v_unit_type, 'rate', v_rate, 'gstPercent', v_gst, 'amount', v_line_total
    ));
  END LOOP;

  INSERT INTO public.audit_logs (store_id, actor_user_id, actor_id, action, entity_type)
  VALUES (
    p_store_id, v_actor_id, auth.uid(),
    'AI purchase bill confirmed: ' || coalesce(v_invoice_number, 'no invoice number') || ' · ' || v_item_count || ' items',
    'purchase_bill'
  );

  RETURN jsonb_build_object(
    'supplier_id', v_agency_id,
    'supplier_name', btrim(p_supplier_name),
    'invoice_number', v_invoice_number,
    'items_count', v_item_count,
    'supplier_balance_added', round(v_bill_total, 2),
    'transactions', v_transaction_rows
  );
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_purchase_bill(uuid, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_purchase_bill(uuid, text, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_get_gemini_key_status()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text;
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only a Super Admin can manage the Gemini API key';
  END IF;

  SELECT gemini_api_key INTO v_key
  FROM public.platform_secret_settings
  WHERE id = 1;

  RETURN jsonb_build_object(
    'configured', coalesce(v_key, '') <> '',
    'key_hint', CASE WHEN coalesce(v_key, '') <> '' THEN right(v_key, 4) ELSE NULL END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_save_gemini_api_key(p_api_key text, p_clear boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text := nullif(btrim(p_api_key), '');
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only a Super Admin can manage the Gemini API key';
  END IF;
  IF NOT coalesce(p_clear, false) AND (v_key IS NULL OR length(v_key) < 20 OR length(v_key) > 512) THEN
    RAISE EXCEPTION 'Enter a valid Gemini API key';
  END IF;

  INSERT INTO public.platform_secret_settings (id, gemini_api_key, updated_by, updated_at)
  VALUES (1, CASE WHEN coalesce(p_clear, false) THEN NULL ELSE v_key END, auth.uid(), now())
  ON CONFLICT (id) DO UPDATE
  SET gemini_api_key = EXCLUDED.gemini_api_key,
      updated_by = EXCLUDED.updated_by,
      updated_at = EXCLUDED.updated_at;

  SELECT gemini_api_key INTO v_key FROM public.platform_secret_settings WHERE id = 1;
  RETURN jsonb_build_object(
    'configured', coalesce(v_key, '') <> '',
    'key_hint', CASE WHEN coalesce(v_key, '') <> '' THEN right(v_key, 4) ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_gemini_key_status() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_save_gemini_api_key(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_gemini_key_status() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_gemini_api_key(text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_storage_cleanup_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only a Super Admin can inspect storage cleanup';
  END IF;

  RETURN jsonb_build_object(
    'notifications_total', (SELECT count(*) FROM public.notifications),
    'old_read_notifications', (
      SELECT count(*) FROM public.notifications
      WHERE is_read = true AND created_at < now() - interval '90 days'
    ),
    'audit_logs_total', (SELECT count(*) FROM public.audit_logs),
    'old_audit_logs', (
      SELECT count(*) FROM public.audit_logs
      WHERE created_at < now() - interval '90 days'
    ),
    'otp_verifications_total', (SELECT count(*) FROM public.otp_verifications),
    'expired_otps', (
      SELECT count(*) FROM public.otp_verifications
      WHERE expires_at < now()
    ),
    'saas_payments_archived_only', (SELECT count(*) FROM public.saas_payments),
    'old_closed_orders_archived_only', (
      SELECT count(*) FROM public.orders
      WHERE status::text IN ('delivered', 'cancelled')
        AND created_at < now() - interval '90 days'
    ),
    'old_closed_order_items_archived_only', (
      SELECT count(*) FROM public.order_items oi
      JOIN public.orders o ON o.id = oi.order_id
      WHERE o.status::text IN ('delivered', 'cancelled')
        AND o.created_at < now() - interval '90 days'
    ),
    'active_stores_protected', (SELECT count(*) FROM public.stores WHERE is_active = true),
    'inventory_rows_protected', (SELECT count(*) FROM public.inventory_items),
    'customers_with_open_ledger_protected', (
      SELECT count(*) FROM public.wholesale_customers WHERE current_khata_balance > 0
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_export_archive_page(
  p_section text,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 500
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rows jsonb;
  v_limit integer := least(greatest(coalesce(p_limit, 500), 1), 500);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_cutoff timestamptz := now() - interval '90 days';
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only a Super Admin can export the storage archive';
  END IF;

  CASE p_section
    WHEN 'notifications' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) INTO v_rows
      FROM (
        SELECT * FROM public.notifications
        WHERE is_read = true AND created_at < v_cutoff
        ORDER BY created_at, id LIMIT v_limit OFFSET v_offset
      ) q;
    WHEN 'audit_logs' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) INTO v_rows
      FROM (
        SELECT * FROM public.audit_logs
        WHERE created_at < v_cutoff
        ORDER BY created_at, id LIMIT v_limit OFFSET v_offset
      ) q;
    WHEN 'expired_otps' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) INTO v_rows
      FROM (
        SELECT id, phone, purpose, attempts, verified, expires_at, created_at, consumed_at
        FROM public.otp_verifications
        WHERE expires_at < now()
        ORDER BY expires_at, id LIMIT v_limit OFFSET v_offset
      ) q;
    WHEN 'saas_payments' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) INTO v_rows
      FROM (
        SELECT * FROM public.saas_payments
        ORDER BY created_at, id LIMIT v_limit OFFSET v_offset
      ) q;
    WHEN 'closed_orders' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) INTO v_rows
      FROM (
        SELECT * FROM public.orders
        WHERE status::text IN ('delivered', 'cancelled') AND created_at < v_cutoff
        ORDER BY created_at, id LIMIT v_limit OFFSET v_offset
      ) q;
    WHEN 'closed_order_items' THEN
      SELECT coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) INTO v_rows
      FROM (
        SELECT oi.*
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.status::text IN ('delivered', 'cancelled') AND o.created_at < v_cutoff
        ORDER BY oi.created_at, oi.id LIMIT v_limit OFFSET v_offset
      ) q;
    ELSE
      RAISE EXCEPTION 'Unknown storage archive section';
  END CASE;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_purge_old_logs()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_notifications integer;
  v_audit_logs integer;
  v_otps integer;
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Only a Super Admin can purge old logs';
  END IF;

  DELETE FROM public.notifications
  WHERE is_read = true AND created_at < now() - interval '90 days';
  GET DIAGNOSTICS v_notifications = ROW_COUNT;

  DELETE FROM public.audit_logs
  WHERE created_at < now() - interval '90 days';
  GET DIAGNOSTICS v_audit_logs = ROW_COUNT;

  DELETE FROM public.otp_verifications
  WHERE expires_at < now();
  GET DIAGNOSTICS v_otps = ROW_COUNT;

  -- Payments, orders, stores, inventory, customer ledgers, and supplier balances
  -- are deliberately archive-only and are never touched by this cleanup RPC.
  RETURN jsonb_build_object(
    'notifications_deleted', v_notifications,
    'audit_logs_deleted', v_audit_logs,
    'expired_otps_deleted', v_otps,
    'financial_and_operational_records_preserved', true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_storage_cleanup_stats() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_export_archive_page(text, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_purge_old_logs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_storage_cleanup_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_export_archive_page(text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_purge_old_logs() TO authenticated;
