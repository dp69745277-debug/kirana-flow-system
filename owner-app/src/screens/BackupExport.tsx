import { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Download, FileSpreadsheet, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { supabase } from '@/lib/supabase';
import { googleAppsScriptSource } from '@/lib/googleSheets';
import {
  Badge, Button, Card, ConfirmDialog, Input, Label, Spinner, useToast,
} from '@/components/ui';
import type {
  Agency, AgencyPayment, AuditLog, Category, DailyHisaab, InventoryItem,
  KhataTransaction, Order, OrderItem, StockTransaction, StoreUser, WholesaleCustomer,
} from '@/lib/types';

type SheetBundle = { name: string; headers: string[]; rows: Array<Array<string | number | boolean | null>> };
type PageResult<T> = { data: T[] | null; error: { message: string } | null };
type StoreGoogleSettings = { google_sheet_webhook_url: string | null; google_sheet_last_synced_at: string | null };

async function fetchPages<T>(loadPage: (from: number, to: number) => PromiseLike<PageResult<T>>) {
  const all: T[] = [];
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await loadPage(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const batch = data ?? [];
    all.push(...batch);
    if (batch.length < pageSize) return all;
  }
}

function safeCell(value: string | number | boolean | null) {
  return typeof value === 'string' && /^[=+\-@]/.test(value) ? `'${value}` : value;
}

async function toWorkbook(bundles: SheetBundle[]) {
  const XLSX = await import('xlsx');
  const workbook = XLSX.utils.book_new();
  for (const bundle of bundles) {
    const rows = [bundle.headers, ...bundle.rows].map((row) => row.map(safeCell));
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet['!cols'] = bundle.headers.map((header, index) => ({
      wch: Math.min(44, Math.max(14, header.length + 2, ...bundle.rows.slice(0, 120).map((row) => String(row[index] ?? '').length + 2))),
    }));
    XLSX.utils.book_append_sheet(workbook, sheet, bundle.name);
  }
  return workbook;
}

function invoiceSummary(items: OrderItem[]) {
  return items.map((item) => `${item.item_name_snapshot} × ${item.quantity} @ ₹${item.final_unit_price} = ₹${item.line_total}`).join(' | ');
}

export default function BackupExport() {
  const { store, user, isOwner } = useApp();
  const storeId = store?.id;
  const { show, node: toastNode } = useToast();
  const [loading, setLoading] = useState(true);
  const hasLoadedOnce = useRef(false);
  const [bundles, setBundles] = useState<SheetBundle[]>([]);
  const [syncUrl, setSyncUrl] = useState('');
  const [syncToken, setSyncToken] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [savingUrl, setSavingUrl] = useState(false);
  const [copyingScript, setCopyingScript] = useState(false);
  const [oldStaffLogCount, setOldStaffLogCount] = useState(0);
  const [clearingStaffLogs, setClearingStaffLogs] = useState(false);
  const [confirmClearStaffLogs, setConfirmClearStaffLogs] = useState(false);

  const load = useCallback(async (targetStoreId: string) => {
    if (!user || !isOwner) return;
    if (!hasLoadedOnce.current) setLoading(true);
    try {
      const [inventory, categories, orders, customers, khata, agencies, agencyPayments, stockTx, daily, staff, staffLogs, storeSettings, setup, staffLogCount] = await Promise.all([
        fetchPages<InventoryItem>((from, to) => supabase.from('inventory_items').select('*').eq('store_id', targetStoreId).order('id').range(from, to)),
        fetchPages<Category>((from, to) => supabase.from('categories').select('*').eq('store_id', targetStoreId).order('id').range(from, to)),
        fetchPages<Order>((from, to) => supabase.from('orders').select('*').eq('store_id', targetStoreId).order('id').range(from, to)),
        fetchPages<WholesaleCustomer>((from, to) => supabase.from('wholesale_customers').select('id,store_id,name,shop_name,phone,address,credit_limit,current_khata_balance,is_active,created_at,is_demo').eq('store_id', targetStoreId).order('id').range(from, to)),
        fetchPages<KhataTransaction>((from, to) => supabase.from('khata_transactions').select('*').eq('store_id', targetStoreId).order('id').range(from, to)),
        fetchPages<Agency>((from, to) => supabase.from('agencies').select('*').eq('store_id', targetStoreId).order('id').range(from, to)),
        fetchPages<AgencyPayment>((from, to) => supabase.from('agency_payments').select('*').eq('store_id', targetStoreId).order('id').range(from, to)),
        fetchPages<StockTransaction>((from, to) => supabase.from('stock_transactions').select('*').eq('store_id', targetStoreId).order('id').range(from, to)),
        fetchPages<DailyHisaab>((from, to) => supabase.from('daily_hisaab').select('*').eq('store_id', targetStoreId).order('id').range(from, to)),
        fetchPages<StoreUser>((from, to) => supabase.from('store_users').select('id,store_id,name,phone,role,permissions,max_discount_pct,is_active,created_at').eq('store_id', targetStoreId).order('id').range(from, to)),
        fetchPages<AuditLog>((from, to) => supabase.from('audit_logs').select('id,store_id,actor_user_id,action,entity_type,entity_id,created_at').eq('store_id', targetStoreId).eq('entity_type', 'store_user').order('id').range(from, to)),
        supabase.from('stores').select('google_sheet_webhook_url,google_sheet_last_synced_at').eq('id', targetStoreId).single(),
        supabase.rpc('get_store_google_sheet_setup', { p_store_id: targetStoreId }),
        supabase.from('audit_logs').select('id', { count: 'exact', head: true }).eq('store_id', targetStoreId).eq('entity_type', 'store_user').lt('created_at', new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString()),
      ]);

      if (storeSettings.error) throw new Error(storeSettings.error.message);
      if (setup.error) throw new Error(setup.error.message);
      if (staffLogCount.error) throw new Error(staffLogCount.error.message);

      const allOrderItems: OrderItem[] = [];
      const orderIds = orders.map((order) => order.id);
      for (let i = 0; i < orderIds.length; i += 100) {
        const idBatch = orderIds.slice(i, i + 100);
        allOrderItems.push(...await fetchPages<OrderItem>((from, to) =>
          supabase.from('order_items').select('*').in('order_id', idBatch).order('id').range(from, to)
        ));
      }

      const itemById = new Map(inventory.map((item) => [item.id, item]));
      const categoryById = new Map(categories.map((category) => [category.id, category.name]));
      const agencyById = new Map(agencies.map((agency) => [agency.id, agency]));
      const customerById = new Map(customers.map((customer) => [customer.id, customer]));
      const staffById = new Map(staff.map((person) => [person.id, person]));
      const itemsByOrder = new Map<string, OrderItem[]>();
      for (const item of allOrderItems) itemsByOrder.set(item.order_id, [...(itemsByOrder.get(item.order_id) ?? []), item]);

      const nextBundles: SheetBundle[] = [
        {
          name: 'Inventory',
          headers: ['Item', 'Brand', 'Category', 'Supplier', 'Unit', 'Unit Value', 'Metric', 'Current Stock', 'Low Stock Threshold', 'Average Cost', 'Latest Cost', 'Wholesale Price', 'Retail Price', 'Visible to Customers', 'Demo Row', 'Created At'],
          rows: inventory.map((item) => [item.name, item.brand, categoryById.get(item.category_id ?? '') ?? '', agencyById.get(item.default_agency_id ?? '')?.name ?? '', item.unit_type, item.unit_value, item.metric, item.current_stock, item.low_stock_threshold, item.avg_base_price, item.latest_price, item.wholesale_price, item.retail_price, item.is_visible_to_customers, item.is_demo ?? false, item.created_at]),
        },
        {
          name: 'Orders',
          headers: ['Order Number', 'Created At', 'Customer', 'Customer Shop', 'Customer Phone', 'Status', 'Fulfillment', 'Subtotal', 'Discount', 'Final Total', 'Paid', 'Ledger Amount', 'Payment Mode', 'Line Items', 'Notes', 'Demo Row'],
          rows: orders.map((order) => {
            const customer = customerById.get(order.customer_id);
            return [order.order_number, order.created_at, customer?.name ?? '', customer?.shop_name ?? '', customer?.phone ?? '', order.status, order.fulfillment_type, order.subtotal, order.discount_amount, order.final_total, order.paid_amount, order.khata_amount, order.payment_mode ?? '', invoiceSummary(itemsByOrder.get(order.id) ?? []), order.notes ?? '', order.is_demo ?? false];
          }),
        },
        {
          name: 'Customer Ledger',
          headers: ['Entry Date', 'Customer', 'Customer Shop', 'Phone', 'Entry Type', 'Amount', 'Payment Mode', 'Balance After', 'Order ID', 'Notes', 'Demo Row'],
          rows: khata.map((entry) => {
            const customer = customerById.get(entry.customer_id);
            return [entry.created_at, customer?.name ?? '', customer?.shop_name ?? '', customer?.phone ?? '', entry.type, entry.amount, entry.payment_mode ?? '', entry.balance_after, entry.order_id ?? '', entry.notes ?? '', entry.is_demo ?? false];
          }),
        },
        {
          name: 'Suppliers',
          headers: ['Record Type', 'Supplier', 'Phone', 'Current Balance', 'Date', 'Item / Detail', 'Quantity', 'Unit Price', 'GST %', 'Invoice No.', 'Amount', 'Payment Status', 'Notes'],
          rows: [
            ...agencies.map((agency) => ['Supplier Account', agency.name, agency.phone ?? '', agency.balance, agency.created_at, '', '', '', '', '', '', '', agency.is_demo ? 'Sample account' : '']),
            ...stockTx.filter((tx) => !!tx.agency_id).map((tx) => {
              const agency = agencyById.get(tx.agency_id ?? '');
              const item = itemById.get(tx.item_id);
              const gst = Number(tx.gst_percent ?? 0);
              return ['Stock / Bill', agency?.name ?? '', agency?.phone ?? '', agency?.balance ?? '', tx.created_at, item?.name ?? '', tx.quantity, tx.unit_price, gst, tx.invoice_number ?? '', Number(tx.quantity) * Number(tx.unit_price) * (1 + gst / 100), tx.payment_status ?? '', tx.notes ?? ''];
            }),
            ...agencyPayments.map((payment) => {
              const agency = agencyById.get(payment.agency_id);
              return ['Supplier Payment', agency?.name ?? '', agency?.phone ?? '', agency?.balance ?? '', payment.created_at, payment.payment_mode, '', '', '', '', payment.amount, payment.status, payment.notes ?? ''];
            }),
          ],
        },
        {
          name: 'Daily Summary',
          headers: ['Date', 'Cash Sales', 'UPI / Online Sales', 'Auto Khata Sales', 'Expenses', 'Notes', 'Last Updated'],
          rows: daily.map((row) => [row.hisaab_date, row.cash_sales, row.upi_sales, row.auto_khata_sales, row.expenses, row.notes ?? '', row.updated_at]),
        },
        {
          name: 'Staff',
          headers: ['Record Type', 'Staff Name', 'Phone', 'Role', 'Active', 'Permissions', 'Max Discount %', 'Created At', 'Activity Date', 'Activity'],
          rows: [
            ...staff.map((person) => ['Staff Account', person.name, person.phone ?? '', person.role, person.is_active, JSON.stringify(person.permissions ?? {}), person.max_discount_pct ?? '', person.created_at, '', '']),
            ...staffLogs.map((log) => {
              const actor = staffById.get(log.actor_user_id ?? '');
              return ['Staff Activity', actor?.name ?? '', actor?.phone ?? '', actor?.role ?? '', actor?.is_active ?? '', JSON.stringify(actor?.permissions ?? {}), actor?.max_discount_pct ?? '', actor?.created_at ?? '', log.created_at, log.action];
            }),
          ],
        },
      ];

      setBundles(nextBundles);
      setSyncUrl(storeSettings.data.google_sheet_webhook_url ?? '');
      setLastSyncedAt(storeSettings.data.google_sheet_last_synced_at);
      const setupData = setup.data as { sync_token?: string; last_synced_at?: string | null } | null;
      setSyncToken(setupData?.sync_token ?? '');
      setLastSyncedAt(storeSettings.data.google_sheet_last_synced_at ?? setupData?.last_synced_at ?? null);
      setOldStaffLogCount(staffLogCount.count ?? 0);
    } catch (err: unknown) {
      show((err as Error).message || 'Could not prepare the business backup.', true);
    } finally {
      hasLoadedOnce.current = true;
      setLoading(false);
    }
  }, [isOwner, show, user]);

  useEffect(() => {
    if (storeId) void load(storeId);
    // Load only when the primitive store ID changes; context objects are refreshed frequently.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId]);

  async function downloadBundles(sheetsToDownload: SheetBundle[]) {
    if (!store || sheetsToDownload.length === 0) return;
    const wb = await toWorkbook(sheetsToDownload);
    const safeStoreName = store.shop_name.replace(/[\\/:*?"<>|]/g, '-').slice(0, 36) || 'Kirana';
    const date = new Date().toISOString().slice(0, 10);
    XLSX.writeFileXLSX(wb, `${safeStoreName}_${sheetsToDownload.length === 1 ? sheetsToDownload[0].name.replace(/[^a-z0-9]+/gi, '-') + '_' : ''}Backup_${date}.xlsx`, { compression: true });
  }

  async function saveGoogleSheetUrl() {
    if (!store) return;
    setSavingUrl(true);
    const { error } = await supabase.rpc('save_store_google_sheet_url', { p_store_id: store.id, p_url: syncUrl.trim() || null });
    setSavingUrl(false);
    if (error) return show(error.message, true);
    show(syncUrl.trim() ? 'Google Sheets sync URL saved.' : 'Google Sheets sync disconnected.');
    await refresh();
    if (storeId) void load(storeId);
  }

  async function copyAppsScript() {
    if (!syncToken) return show('Could not load your private Sheets setup token. Refresh and try again.', true);
    setCopyingScript(true);
    try {
      await navigator.clipboard.writeText(googleAppsScriptSource(syncToken));
      show('Google Apps Script copied. Paste it into your bound Google Sheet script editor.');
    } catch {
      show('Clipboard access is unavailable in this browser.', true);
    } finally {
      setCopyingScript(false);
    }
  }

  async function clearStaffLogs() {
    if (!store) return;
    setClearingStaffLogs(true);
    const { data, error } = await supabase.rpc('purge_old_staff_activity_logs', { p_store_id: store.id, p_older_than_days: 90 });
    setClearingStaffLogs(false);
    setConfirmClearStaffLogs(false);
    if (error) return show(error.message, true);
    show(`${Number(data) || 0} old staff activity log${Number(data) === 1 ? '' : 's'} cleared. Staff accounts and business records were kept.`);
    if (storeId) void load(storeId);
  }

  if (!store || !user || !isOwner) return null;
  if (loading) return <Spinner label="Preparing your complete business backup…" />;

  const connected = !!syncUrl.trim();
  const scriptSetup = googleAppsScriptSource(syncToken);

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-10">
      {toastNode}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-emerald-700 dark:text-emerald-300">Owner data control</p>
          <h1 className="mt-1 text-2xl font-black text-slate-900 dark:text-white">Backup &amp; Export</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Keep a portable copy of your stock, orders, khata and business activity.</p>
        </div>
        <Button onClick={() => void downloadBundles(bundles)} disabled={bundles.length !== 6} icon={<Download size={16} />}>
          Download Complete Business Excel (.xlsx)
        </Button>
      </div>

      <Card className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"><FileSpreadsheet size={19} /></div>
            <div><h2 className="font-bold text-slate-900 dark:text-white">One-click Excel backup</h2><p className="mt-1 text-xs text-slate-500">Six tidy tabs. Each tab can also be downloaded separately.</p></div>
          </div>
        <Button variant="secondary" size="sm" onClick={() => storeId && void load(storeId)} icon={<RefreshCw size={14} />}>Refresh data</Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {bundles.map((bundle) => (
            <div key={bundle.name} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
              <div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{bundle.name}</p><p className="text-[11px] text-slate-500">{bundle.rows.length.toLocaleString()} rows</p></div>
              <Button variant="outline" size="sm" onClick={() => void downloadBundles([bundle])} icon={<Download size={13} />}>Export</Button>
            </div>
          ))}
        </div>
      </Card>

      <Card className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="font-bold text-slate-900 dark:text-white">Live Google Sheets sync</h2><p className="mt-1 text-xs text-slate-500">Your own Google Sheet receives new orders, khata entries, purchase bills and saved daily summaries.</p></div>
          {lastSyncedAt ? <Badge tone="green">Live Sheet Synced · {new Date(lastSyncedAt).toLocaleString()}</Badge> : <Badge tone={connected ? 'amber' : 'slate'}>{connected ? 'Waiting for first sync' : 'Not connected'}</Badge>}
        </div>
        <ol className="grid gap-3 text-xs text-slate-600 dark:text-slate-300 sm:grid-cols-3">
          <li className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"><b className="mb-1 block text-slate-900 dark:text-white">1. Copy the script</b>Open a blank Google Sheet, then paste the copied code under Extensions → Apps Script.</li>
          <li className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"><b className="mb-1 block text-slate-900 dark:text-white">2. Deploy it</b>Choose Deploy → New deployment → Web app. Run as you, then allow access to anyone; the private token still guards incoming rows.</li>
          <li className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"><b className="mb-1 block text-slate-900 dark:text-white">3. Connect it here</b>Copy the Web app URL ending in /exec, paste it below and save.</li>
        </ol>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void copyAppsScript()} disabled={copyingScript || !syncToken} loading={copyingScript} icon={<Copy size={15} />}>Copy Google Apps Script</Button>
          <a className="inline-flex min-h-[44px] items-center rounded-lg px-3 text-xs font-semibold text-emerald-700 underline underline-offset-2 dark:text-emerald-300" href="https://sheets.google.com" target="_blank" rel="noreferrer">Open Google Sheets</a>
        </div>
        <details className="rounded-xl border border-slate-200 dark:border-slate-800">
          <summary className="cursor-pointer px-3 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300">View the copied Apps Script</summary>
          <pre className="max-h-64 overflow-auto border-t border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">{scriptSetup}</pre>
        </details>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <div><Label>Google Apps Script Web App URL</Label><Input type="url" inputMode="url" value={syncUrl} onChange={(event) => setSyncUrl(event.target.value)} placeholder="https://script.google.com/macros/s/.../exec" autoComplete="url" /></div>
          <Button onClick={() => void saveGoogleSheetUrl()} loading={savingUrl} icon={<ShieldCheck size={15} />}>Save sync URL</Button>
        </div>
      </Card>

      <Card className="flex flex-wrap items-center justify-between gap-3 border-amber-200/80 p-4 dark:border-amber-900/50">
        <div className="flex items-start gap-3"><Trash2 size={18} className="mt-0.5 text-amber-600" /><div><h2 className="font-bold text-slate-900 dark:text-white">Old staff activity logs</h2><p className="mt-1 text-xs text-slate-500">{oldStaffLogCount.toLocaleString()} staff-account activity logs older than 90 days. Clearing these will not remove staff accounts, orders, stock or ledgers.</p></div></div>
        <Button variant="outline" onClick={() => setConfirmClearStaffLogs(true)} disabled={oldStaffLogCount === 0 || clearingStaffLogs} loading={clearingStaffLogs}>Clear old logs</Button>
      </Card>

      <ConfirmDialog
        open={confirmClearStaffLogs}
        onClose={() => setConfirmClearStaffLogs(false)}
        onConfirm={() => void clearStaffLogs()}
        title="Clear old staff activity logs?"
        message={`This permanently removes ${oldStaffLogCount.toLocaleString()} staff-account activity logs older than 90 days for this store. Staff accounts and business records stay unchanged.`}
        confirmText="Clear old logs"
        loading={clearingStaffLogs}
        variant="danger"
      />
    </div>
  );
}
