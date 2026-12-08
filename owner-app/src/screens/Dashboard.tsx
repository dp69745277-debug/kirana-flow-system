import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Package,
  Truck,
  ShoppingCart,
  BookOpen,
  ArrowDownToLine,
  ArrowUpFromLine,
  Wallet,
  Users,
  X,
  ClipboardList,
  CalendarDays,
  BookOpenCheck,
  Boxes,
  FileText,
  Download,
  FileScan,
  Warehouse,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useLanguage } from '@/context/LanguageContext';
import { supabase } from '@/lib/supabase';
import { Panel, StatusPill, Spinner, EmptyState, Button } from '@/components/ui';
import {
  ExecutiveKpiCard,
  SalesStockAreaChart,
  LedgerVsCashBar,
  type SalesStockPoint,
} from '@/components/ExecutiveCharts';
import { formatINR, formatDateTime, daysAgo } from '@/lib/format';
import { getStorePersonality } from '@/lib/storeTheme';
import type { InventoryItem, StockTransaction, Agency, WholesaleCustomer, Order, AuditLog, StoreUser } from '@/lib/types';

interface DailyHisaabRow {
  hisaab_date: string;
  cash_sales: number;
  upi_sales: number;
  auto_khata_sales: number;
}

interface KhataTxSummaryRow {
  customer_id?: string | null;
  type: string;
  amount: number;
  payment_mode: string | null;
  created_at: string;
}

export default function Dashboard({ setPage, onScanPurchaseBill }: { setPage: (p: import('@/components/Shell').PageKey) => void; onScanPurchaseBill?: () => void }) {
  const { store, setStore, isOwner, isModuleEnabled } = useApp();
  const { t } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [customers, setCustomers] = useState<WholesaleCustomer[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [txs, setTxs] = useState<StockTransaction[]>([]);
  const [hisaabRows, setHisaabRows] = useState<DailyHisaabRow[]>([]);
  const [khataPayments, setKhataPayments] = useState<KhataTxSummaryRow[]>([]);
  const [users, setUsers] = useState<StoreUser[]>([]);
  const [audit, setAudit] = useState<AuditLog[]>([]);
  const [pendingOtpCount, setPendingOtpCount] = useState(0);
  const [range, setRange] = useState<7 | 30>(7);
  const [demoRowsPresent, setDemoRowsPresent] = useState(false);
  const [clearingDemo, setClearingDemo] = useState(false);
  const [demoBannerDismissed, setDemoBannerDismissed] = useState(false);
  const [showMonthBackupReminder, setShowMonthBackupReminder] = useState(false);

  const storeTypeLower = store?.store_type?.toLowerCase() ?? 'retail';
  const personality = getStorePersonality(storeTypeLower);
  const isRetail = storeTypeLower === 'retail';
  const isMandi = storeTypeLower === 'mandi';
  const wholesale = !isRetail;
  const showGodown = isModuleEnabled('godown');
  const showBilling = !isRetail && (isModuleEnabled('billing') || isModuleEnabled('customer_catalog'));
  const showKhata = isRetail || isModuleEnabled('khata');
  const showDispatch = isMandi && isModuleEnabled('truck_dispatch');
  const reminderNow = new Date();
  const reminderMonthKey = store ? `vf_month_backup_reminder:${store.id}:${reminderNow.getFullYear()}-${String(reminderNow.getMonth() + 1).padStart(2, '0')}` : '';

  useEffect(() => {
    if (!store || !isOwner || reminderNow.getDate() < 28) {
      setShowMonthBackupReminder(false);
      return;
    }
    setShowMonthBackupReminder(localStorage.getItem(reminderMonthKey) !== 'dismissed');
  }, [isOwner, reminderMonthKey, store?.id]);

  function dismissMonthBackupReminder() {
    if (reminderMonthKey) localStorage.setItem(reminderMonthKey, 'dismissed');
    setShowMonthBackupReminder(false);
  }

  useEffect(() => {
    if (!store) return;
    let mounted = true;
    const sinceIso = new Date(Date.now() - 31 * 86400000).toISOString();
    const sinceDate = sinceIso.slice(0, 10);

    async function load() {
      const [itemsRes, agRes, txRes, userRes, auditRes, hisaabRes, demoItems, demoCustomers, demoOrders, demoLedger] = await Promise.all([
        supabase.from('inventory_items').select('*').eq('store_id', store!.id),
        supabase.from('agencies').select('*').eq('store_id', store!.id),
        supabase
          .from('stock_transactions')
          .select('*')
          .eq('store_id', store!.id)
          .gte('created_at', sinceIso)
          .order('created_at', { ascending: false }),
        supabase.from('store_users').select('*').eq('store_id', store!.id),
        supabase
          .from('audit_logs')
          .select('*')
          .eq('store_id', store!.id)
          .gte('created_at', new Date(new Date().setHours(0, 0, 0, 0)).toISOString())
          .order('created_at', { ascending: false })
          .limit(30),
        supabase
          .from('daily_hisaab')
          .select('hisaab_date, cash_sales, upi_sales, auto_khata_sales')
          .eq('store_id', store!.id)
          .gte('hisaab_date', sinceDate)
          .order('hisaab_date', { ascending: true }),
        supabase.from('inventory_items').select('id', { count: 'exact', head: true }).eq('store_id', store!.id).eq('is_demo', true),
        supabase.from('wholesale_customers').select('id', { count: 'exact', head: true }).eq('store_id', store!.id).eq('is_demo', true),
        supabase.from('orders').select('id', { count: 'exact', head: true }).eq('store_id', store!.id).eq('is_demo', true),
        supabase.from('khata_transactions').select('id', { count: 'exact', head: true }).eq('store_id', store!.id).eq('is_demo', true),
      ]);
      if (!mounted) return;
      setItems((itemsRes.data as InventoryItem[]) ?? []);
      setAgencies((agRes.data as Agency[]) ?? []);
      setTxs((txRes.data as StockTransaction[]) ?? []);
      setUsers((userRes.data as StoreUser[]) ?? []);
      setAudit((auditRes.data as AuditLog[]) ?? []);
      setHisaabRows((hisaabRes.data as DailyHisaabRow[]) ?? []);
      setDemoRowsPresent(Boolean(demoItems.count || demoCustomers.count || demoOrders.count || demoLedger.count));

      if (showKhata || wholesale) {
        const [custRes, khataRes] = await Promise.all([
          showKhata
            ? supabase.from('wholesale_customers').select('*').eq('store_id', store!.id).eq('is_active', true)
            : Promise.resolve({ data: [] }),
          showKhata
            ? supabase
                .from('khata_transactions')
                .select('customer_id, type, amount, payment_mode, created_at')
                .eq('store_id', store!.id)
                .neq('review_status', 'voided')
                .gte('created_at', sinceIso)
            : Promise.resolve({ data: [] }),
        ]);
        if (!mounted) return;
        setCustomers((custRes.data as WholesaleCustomer[]) ?? []);
        setKhataPayments((khataRes.data as KhataTxSummaryRow[]) ?? []);
      }

      if (wholesale) {
        const [ordRes, otpRes] = await Promise.all([
          supabase.from('orders').select('*').eq('store_id', store!.id).gte('created_at', sinceIso),
          supabase.from('cash_handovers').select('id', { count: 'exact', head: true }).eq('store_id', store!.id).eq('status', 'given_to_driver'),
        ]);
        if (!mounted) return;
        setOrders((ordRes.data as Order[]) ?? []);
        setPendingOtpCount(otpRes.count ?? 0);
      }
      setLoading(false);
    }
    void load();
    const onKikuUpdate = () => void load();
    window.addEventListener('kiku:khata-updated', onKikuUpdate);
    return () => {
      mounted = false;
      window.removeEventListener('kiku:khata-updated', onKikuUpdate);
    };
  }, [store, wholesale, showKhata]);

  if (!store) return null;
  if (loading) return <Spinner label={t('dash.loading')} />;

  const godownValue = items.reduce((s, i) => s + i.current_stock * (i.avg_base_price || 0), 0);
  const itemPriceMap = new Map<string, number>(items.map((i) => [i.id, i.avg_base_price || i.retail_price || 0]));

  const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
  const todayIn = txs.filter((t) => t.type === 'stock_in' && isToday(t.created_at));
  const todayOut = txs.filter((t) => t.type !== 'stock_in' && isToday(t.created_at));
  const lowStock = items.filter((i) => i.current_stock <= i.low_stock_threshold);

  const agencyPayable = agencies.reduce((s, a) => s + a.balance, 0);
  const pendingOrders = orders.filter((o) => !['delivered', 'cancelled'].includes(o.status)).length;
  const totalKhata = customers.reduce((s, c) => s + c.current_khata_balance, 0);
  const lastActivityForCustomer = (customerId: string): string | undefined => {
    const lastOrd = orders
      .filter((o) => o.customer_id === customerId && o.status === 'delivered')
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    if (lastOrd?.created_at) return lastOrd.created_at;
    const latestTx = khataPayments
      .filter((k) => k.customer_id === customerId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    return latestTx?.created_at;
  };

  const overdueCustomers = customers.filter((c) => {
    const lastIso = lastActivityForCustomer(c.id);
    return c.current_khata_balance > 0 && lastIso && daysAgo(lastIso) > 30;
  }).length;

  // Build 7d / 30d Sales & Stock Flow dataset
  const chartDays: SalesStockPoint[] = [];
  for (let d = range - 1; d >= 0; d--) {
    const date = new Date(Date.now() - d * 86400000);
    const key = date.toISOString().slice(0, 10);
    chartDays.push({
      key,
      date: date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      sales: 0,
      stockFlow: 0,
      stockUnits: 0,
    });
  }

  let cashCollectionTotal = 0;
  let upiCollectionTotal = 0;

  if (showKhata || wholesale) {
    for (const kt of khataPayments) {
      if (kt.type === 'credit_payment' || kt.type === 'credit' || kt.type === 'payment') {
        if ((kt.payment_mode || '').toLowerCase() === 'upi') upiCollectionTotal += Number(kt.amount || 0);
        else cashCollectionTotal += Number(kt.amount || 0);
      }
    }
  }

  if (wholesale) {
    for (const o of orders) {
      if (o.status === 'cancelled') continue;
      const dayKey = o.created_at.slice(0, 10);
      const day = chartDays.find((d) => d.key === dayKey);
      if (o.status === 'delivered') {
        if (day) day.sales += Number(o.final_total || 0);
        if (o.payment_mode === 'cash') cashCollectionTotal += Number(o.final_total || 0);
        else if (o.payment_mode === 'upi') upiCollectionTotal += Number(o.final_total || 0);
        else if (o.payment_mode === 'split') cashCollectionTotal += Number(o.paid_amount || 0);
      }
    }
  }

  // Always fold daily_hisaab entries (especially vital for Retail & Mixed counters!)
  for (const h of hisaabRows) {
    const hCash = Number(h.cash_sales || 0);
    const hUpi = Number(h.upi_sales || 0);
    const hKhata = Number(h.auto_khata_sales || 0);
    if (!wholesale) {
      cashCollectionTotal += hCash;
      upiCollectionTotal += hUpi;
    }
    const day = chartDays.find((d) => d.key === h.hisaab_date);
    if (day && (!wholesale || day.sales === 0)) {
      day.sales += hCash + hUpi + hKhata;
    }
  }

  for (const tx of txs) {
    const day = chartDays.find((d) => d.key === tx.created_at.slice(0, 10));
    if (!day) continue;
    const estPrice = Number(tx.unit_price || itemPriceMap.get(tx.item_id) || 0);
    const qty = Math.abs(Number(tx.quantity || 0));
    day.stockFlow += qty * estPrice;
    day.stockUnits += qty;
  }

  const paidCollected = cashCollectionTotal + upiCollectionTotal;

  // 7-day sparkline arrays
  const last7Keys = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(Date.now() - (6 - i) * 86400000);
    return date.toISOString().slice(0, 10);
  });
  const stockInSpark = last7Keys.map((k) =>
    txs.filter((t) => t.type === 'stock_in' && t.created_at.slice(0, 10) === k).reduce((s, t) => s + t.quantity, 0)
  );
  const stockOutSpark = last7Keys.map((k) =>
    txs.filter((t) => t.type !== 'stock_in' && t.created_at.slice(0, 10) === k).reduce((s, t) => s + t.quantity, 0)
  );
  const salesSpark = last7Keys.map((k) => {
    const pt = chartDays.find((d) => d.key === k);
    if (pt) return pt.sales;
    return orders
      .filter((o) => o.status === 'delivered' && o.created_at.slice(0, 10) === k)
      .reduce((s, o) => s + Number(o.final_total || 0), 0);
  });
  const valueSpark = last7Keys.map((k, idx) => {
    const inVal = txs
      .filter((t) => t.type === 'stock_in' && t.created_at.slice(0, 10) <= k)
      .reduce((s, t) => s + Number(t.quantity || 0) * Number(t.unit_price || itemPriceMap.get(t.item_id) || 0), 0);
    return Math.max(0, godownValue - (6 - idx) * (inVal * 0.02));
  });

  const topCustomers = [...customers].sort((a, b) => b.current_khata_balance - a.current_khata_balance).slice(0, 5);
  const overdueList = customers
    .filter((c) => c.current_khata_balance > 0)
    .map((c) => {
      const lastIso = lastActivityForCustomer(c.id);
      return { c, days: lastIso ? daysAgo(lastIso) : 999 };
    })
    .sort((a, b) => b.days - a.days)
    .slice(0, 5);

  const userName = (id: string | null) => users.find((u) => u.id === id)?.name ?? 'System';

  async function clearDemoData() {
    if (!store || clearingDemo) return;
    setClearingDemo(true);
    const { error } = await supabase.rpc('clear_store_demo_data', { p_store_id: store.id });
    setClearingDemo(false);
    if (error) return;
    setDemoRowsPresent(false);
    setItems((current) => current.filter((item) => !item.is_demo));
    setCustomers((current) => current.filter((customer) => !customer.is_demo));
    setOrders((current) => current.filter((order) => !order.is_demo));
    setStore({ ...store, has_cleared_demo: true });
  }

  return (
    <div className="space-y-5">
      {demoRowsPresent && !store.has_cleared_demo && !demoBannerDismissed && (
        <section className="flex flex-col gap-3 rounded-2xl border border-blue-200 bg-blue-50/80 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-blue-900 dark:bg-blue-950/30" aria-label="Sample data notice">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-blue-700 shadow-sm dark:bg-slate-900 dark:text-blue-300"><Boxes size={18} /></span>
            <div><p className="text-sm font-bold text-slate-900 dark:text-white">Sample data is loaded so you can explore how everything works.</p><p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">Your own entries stay safe when you clear the examples.</p></div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={() => setDemoBannerDismissed(true)} aria-label="Dismiss sample data notice" className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-white/70 dark:hover:bg-slate-800"><X size={17} /></button>
            <button type="button" onClick={() => void clearDemoData()} disabled={clearingDemo} className="min-h-11 rounded-xl bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-60">{clearingDemo ? 'Clearing…' : 'Clear Demo Data & Start Fresh'}</button>
          </div>
        </section>
      )}
      {isOwner && reminderNow.getDate() >= 28 && showMonthBackupReminder && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 dark:border-emerald-900/60 dark:bg-emerald-950/25" aria-label="Month-end backup reminder">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-emerald-900 dark:text-emerald-100">
            <Download size={17} className="shrink-0" />
            <span>Month-end reminder: Download your monthly Excel backup in 1 click.</span>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => setPage('backup')}>Download backup</Button>
            <button type="button" onClick={dismissMonthBackupReminder} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-white/80 dark:hover:bg-slate-800" aria-label="Dismiss reminder for this month"><X size={16} /></button>
          </div>
        </section>
      )}
      {/* Store-Type Purpose & Identity Strip */}
      <div className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 ${personality.bannerClass}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${personality.dotClass}`} />
          <div className="min-w-0">
            <span className="text-xs font-extrabold uppercase tracking-wider" style={{ color: personality.hex }}>
              {t(`storeType.${storeTypeLower === 'hybrid' ? 'mix' : storeTypeLower}`, personality.label)} {t('header.workspace')}
            </span>
          </div>
        </div>
        {isOwner && (
          <button
            type="button"
            onClick={() => setPage('plan')}
            className="text-xs font-bold hover:underline shrink-0"
            style={{ color: personality.hex }}
          >
            {t('nav.plan')} &rarr;
          </button>
        )}
      </div>

      {/* Pending Cash-in-Transit OTP alert banner */}
      {showDispatch && pendingOtpCount > 0 && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-bold text-amber-900 dark:text-amber-200">
            {pendingOtpCount} {t('dash.otpWaiting')}
          </div>
          <Button onClick={() => setPage('dispatches')} className="min-h-[44px] bg-brand text-white text-xs font-bold">
            {t('cta.confirmOtp')}
          </Button>
        </div>
      )}

      {/* Executive KPI Cards with inline Sparklines & tabular-nums */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {showGodown && (
          <ExecutiveKpiCard
            label={t('dash.inventoryValue')}
            value={godownValue}
            prefix="₹"
            sparkline={valueSpark}
            sparkColor={personality.hex}
            accentHex={personality.hex}
            pillLabel={`${items.length} ${t('dash.activeSkus')}`}
            pillTone={lowStock.length > 0 ? 'amber' : 'emerald'}
            subtext={lowStock.length > 0 ? `${lowStock.length} ${t('dash.lowStock')}` : t('dash.allHealthy')}
            icon={<Wallet size={14} />}
            onClick={() => setPage('inventory')}
          />
        )}

        {showGodown && (
          <ExecutiveKpiCard
            label={t('dash.stockInToday')}
            value={todayIn.reduce((s, entry) => s + entry.quantity, 0)}
            prefix="+"
            sparkline={stockInSpark}
            sparkColor="#10b981"
            accentHex={personality.hex}
            pillLabel={`${todayIn.length} ${t('dash.entries')}`}
            pillTone="emerald"
            subtext={`${t('dash.outToday')}: -${todayOut.reduce((s, entry) => s + entry.quantity, 0).toLocaleString('en-IN')}`}
            icon={<ArrowDownToLine size={14} />}
            onClick={() => setPage('inventory')}
          />
        )}

        {wholesale && showBilling ? (
          <ExecutiveKpiCard
            label={t('dash.salesTrend')}
            value={chartDays.reduce((s, d) => s + d.sales, 0)}
            prefix="₹"
            sparkline={salesSpark}
            sparkColor="#0ea5e9"
            accentHex={personality.hex}
            pillLabel={`${pendingOrders} ${t('dash.pendingOrders')}`}
            pillTone={pendingOrders > 0 ? 'amber' : 'emerald'}
            subtext={t('dash.lastDays').replace('{n}', String(range))}
            icon={<ShoppingCart size={14} />}
            onClick={() => setPage('orders')}
          />
        ) : (
          <ExecutiveKpiCard
            label={t('dash.stockOutToday')}
            value={todayOut.reduce((s, entry) => s + entry.quantity, 0)}
            sparkline={stockOutSpark}
            sparkColor="#f59e0b"
            accentHex={personality.hex}
            pillLabel={`${todayOut.length} ${t('dash.entries')}`}
            pillTone="amber"
            subtext={`${lowStock.length} ${t('dash.lowStockItems')}`}
            icon={<ArrowUpFromLine size={14} />}
            onClick={() => setPage('inventory')}
          />
        )}

        {showKhata ? (
          <ExecutiveKpiCard
            label={t('dash.creditLedger')}
            value={totalKhata}
            prefix="₹"
            sparkline={salesSpark}
            sparkColor={overdueCustomers > 0 ? '#ef4444' : '#f59e0b'}
            accentHex={personality.hex}
            pillLabel={overdueCustomers > 0 ? `${overdueCustomers} ${t('dash.overdue')}` : t('dash.withinLimits')}
            pillTone={overdueCustomers > 0 ? 'rose' : 'slate'}
            subtext={`${customers.length} ${t('dash.accounts')}`}
            icon={<BookOpen size={14} />}
            onClick={() => setPage('customers')}
          />
        ) : (
          <ExecutiveKpiCard
            label={t('dash.supplierPayable')}
            value={agencyPayable}
            prefix="₹"
            sparkline={stockInSpark}
            sparkColor="#ef4444"
            accentHex={personality.hex}
            pillLabel={`${agencies.length} ${t('dash.suppliers')}`}
            pillTone={agencyPayable > 0 ? 'amber' : 'emerald'}
            subtext={agencyPayable > 0 ? t('dash.balanceDue') : t('dash.settled')}
            icon={<Truck size={14} />}
            onClick={() => setPage('agencies')}
          />
        )}
      </div>

      {/* High visibility shortcuts for the daily tasks this store can use. */}
      <section aria-labelledby="quick-hub-title" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/[0.08] dark:bg-[#111318] sm:p-5">
        <div className="mb-4 flex items-center justify-between gap-3"><div><h2 id="quick-hub-title" className="text-base font-extrabold text-slate-900 dark:text-white">Quick Hub</h2><p className="mt-0.5 text-xs text-slate-500">Your everyday work, one tap away</p></div><ClipboardList size={19} className="text-slate-400" /></div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {showBilling && wholesale && <QuickHubTile icon={<ShoppingCart size={21} />} label="Orders" onClick={() => setPage('orders')} accent={personality.hex} />}
          {showGodown && <QuickHubTile icon={<Package size={21} />} label="Inventory" onClick={() => setPage('inventory')} accent={personality.hex} />}
          {isOwner && showGodown && <QuickHubTile icon={<FileScan size={21} />} label="Scan Purchase Bill" onClick={() => onScanPurchaseBill?.()} accent={personality.hex} />}
          {showKhata && <QuickHubTile icon={<BookOpenCheck size={21} />} label="Credit Ledger" onClick={() => setPage('customers')} accent={personality.hex} />}
          {isMandi && showDispatch && <QuickHubTile icon={<Truck size={21} />} label="Dispatch" onClick={() => setPage('dispatches')} accent={personality.hex} />}
          {isMandi && <QuickHubTile icon={<Users size={21} />} label="Connected Buyers" onClick={() => setPage('buyers')} accent={personality.hex} />}
          {!isMandi && isModuleEnabled('distributors') && <QuickHubTile icon={<Warehouse size={21} />} label="Distributors" onClick={() => setPage('mandi')} accent={personality.hex} />}
          {isModuleEnabled('suppliers') && <QuickHubTile icon={<Truck size={21} />} label="Suppliers" onClick={() => setPage('agencies')} accent={personality.hex} />}
          {isOwner && (isModuleEnabled('billing') || isModuleEnabled('khata')) && <QuickHubTile icon={<CalendarDays size={21} />} label="Daily Summary" onClick={() => setPage('hisaab')} accent={personality.hex} />}
          {isOwner && <QuickHubTile icon={<Download size={21} />} label="Backup & Export" onClick={() => setPage('backup')} accent={personality.hex} />}
          {isOwner && isModuleEnabled('reports') && <QuickHubTile icon={<FileText size={21} />} label="Reports" onClick={() => setPage('reports')} accent={personality.hex} />}
        </div>
      </section>

      {/* Interactive SVG Charts Row */}
      <div className="grid lg:grid-cols-3 gap-4">
        {(showBilling || showGodown) && (
          <div className="lg:col-span-2">
            <SalesStockAreaChart
              data={chartDays}
              range={range}
              onRangeChange={setRange}
              accentHex={personality.hex}
              ctaAction={
                !wholesale ? (
                  <button
                    type="button"
                    onClick={() => setPage('hisaab')}
                    className="text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline"
                  >
                    {t('dash.addDailySummary')}
                  </button>
                ) : undefined
              }
            />
          </div>
        )}

        <LedgerVsCashBar
          paidCollected={paidCollected}
          pendingCredit={totalKhata}
          agencyPayable={agencyPayable}
          onOpenHisaab={() => setPage('hisaab')}
          onOpenCustomers={() => setPage(showKhata ? 'customers' : 'agencies')}
        />
      </div>

      {/* Operational Widgets */}
      <div className="grid lg:grid-cols-3 gap-4">
        {/* Today's activity */}
        <Panel title={t('dash.todaysActivity')} className="rounded-xl border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#111318]" bodyClassName="p-0">
          {audit.length === 0 ? (
            <p className="text-sm text-slate-400 py-6 text-center">{t('dash.noActivity')}</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-white/[0.06] max-h-64 overflow-y-auto">
              {audit.map((a) => (
                <li key={a.id} className="px-4 py-2 text-xs">
                  <p className="text-slate-700 dark:text-slate-200 font-medium">{a.action}</p>
                  <p className="text-slate-400 tabular-nums">{userName(a.actor_user_id)} · {formatDateTime(a.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {/* Low stock */}
        {showGodown && (
          <Panel
            title={t('dash.lowStockAlerts')}
            className="rounded-xl border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#111318]"
            bodyClassName="p-0"
            actions={<StatusPill tone={lowStock.length ? 'amber' : 'green'} dot>{lowStock.length}</StatusPill>}
          >
            {lowStock.length === 0 ? (
              <p className="text-sm text-slate-400 py-6 text-center">{t('dash.allItemsHealthy')}</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-white/[0.06] max-h-56 overflow-y-auto">
                {lowStock.slice(0, 8).map((i) => (
                  <li key={i.id} className="flex items-center justify-between px-4 py-2 text-sm">
                    <span className="truncate text-slate-700 dark:text-slate-200">{i.name} {i.brand ? `· ${i.brand}` : ''}</span>
                    <StatusPill tone={i.current_stock === 0 ? 'red' : 'amber'}>{i.current_stock} {i.unit_type}</StatusPill>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}

        {/* Quick inventory snapshot */}
        {showGodown && (
          <Panel title={t('dash.inventorySnapshot')} className="rounded-xl border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#111318]" bodyClassName="p-0">
            {items.length === 0 ? (
              <EmptyState icon={<Package size={24} />} title={t('dash.noItemsYet')} message={t('dash.addItemsHint')} />
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-white/[0.06] max-h-56 overflow-y-auto">
                {items.slice(0, 8).map((i) => (
                  <li key={i.id} className="flex items-center justify-between px-4 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate text-slate-700 dark:text-slate-200 font-medium">{i.name}</p>
                      <p className="text-[11px] text-slate-400">{i.brand ?? '—'} · {(i.current_stock * i.unit_value).toLocaleString('en-IN')} {i.metric}</p>
                    </div>
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0 ml-2 tabular-nums">{i.current_stock} {i.unit_type}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}

        {/* Khata / Walk-in Ledger widgets */}
        {showKhata && (
          <div className="space-y-4 lg:col-span-3 grid lg:grid-cols-2 gap-4">
            <Panel title={t('dash.topCustomers')} className="rounded-xl border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#111318]" bodyClassName="p-0">
              {topCustomers.length === 0 ? (
                <p className="text-sm text-slate-400 py-6 text-center">{t('dash.noCustomersYet')}</p>
              ) : (
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                    {topCustomers.map((c, idx) => (
                      <tr key={c.id} className="cursor-pointer hover:bg-slate-50/70 dark:hover:bg-white/[0.03]" onClick={() => setPage('customers')}>
                        <td className="px-4 py-2 truncate text-slate-700 dark:text-slate-200">{idx + 1}. {isRetail ? c.name : c.shop_name}</td>
                        <td className="px-4 py-2 text-right text-xs font-semibold tabular-nums">{formatINR(c.current_khata_balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
            <Panel title={t('dash.longestOverdue')} className="rounded-xl border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#111318]" bodyClassName="p-0">
              {overdueList.length === 0 ? (
                <p className="text-sm text-slate-400 py-6 text-center">{t('dash.noOutstandingLedger')}</p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {overdueList.map(({ c, days }) => (
                    <li key={c.id} className="flex items-center justify-between px-4 py-2 text-sm cursor-pointer hover:bg-slate-50/70 dark:hover:bg-white/[0.03]" onClick={() => setPage('customers')}>
                      <span className="truncate text-slate-700 dark:text-slate-200">{isRetail ? c.name : c.shop_name}</span>
                      <StatusPill tone={days > 30 ? 'red' : days > 7 ? 'amber' : 'slate'}>
                        {formatINR(c.current_khata_balance)} · {days === 999 ? 'Due' : `${days}d`}
                      </StatusPill>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        )}
      </div>
    </div>
  );
}

function QuickHubTile({ icon, label, onClick, accent }: { icon: ReactNode; label: string; onClick: () => void; accent: string }) {
  return (
    <button type="button" onClick={onClick} className="group flex min-h-[100px] flex-col items-start justify-between rounded-2xl border border-slate-200 bg-white p-3 text-left transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600">
      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-50 dark:bg-slate-800" style={{ color: accent }}>{icon}</span>
      <span className="mt-3 text-sm font-bold leading-tight text-slate-800 dark:text-slate-100">{label}</span>
    </button>
  );
}
