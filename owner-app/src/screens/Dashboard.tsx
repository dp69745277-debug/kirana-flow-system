import { useEffect, useState } from 'react';
import {
  Package, TrendingUp, TrendingDown, Truck, ShoppingCart, BookOpen,
  ArrowDownToLine, ArrowUpFromLine, IndianRupee, Wallet, Activity, Users,
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, Line } from 'recharts';
import { useApp } from '@/context/AppContext';
import { useLanguage } from '@/context/LanguageContext';
import { supabase } from '@/lib/supabase';
import { Card, MetricTile, MetricStrip, Panel, StatusPill, Spinner, EmptyState, Button } from '@/components/ui';
import { formatINR, formatDateTime, daysAgo } from '@/lib/format';
import { getStorePersonality } from '@/lib/storeTheme';
import { playClick } from '@/lib/sound';
import type { InventoryItem, StockTransaction, Agency, WholesaleCustomer, Order, AuditLog, StoreUser } from '@/lib/types';

interface DaySales { key: string; date: string; cash: number; upi: number; credit: number }

export default function Dashboard({ setPage }: { setPage: (p: import('@/components/Shell').PageKey) => void }) {
  const { store, isOwner, isModuleEnabled } = useApp();
  const { t } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [customers, setCustomers] = useState<WholesaleCustomer[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [txs, setTxs] = useState<StockTransaction[]>([]);
  const [users, setUsers] = useState<StoreUser[]>([]);
  const [audit, setAudit] = useState<AuditLog[]>([]);
  const [pendingOtpCount, setPendingOtpCount] = useState(0);
  const [range, setRange] = useState<7 | 30>(7);

  const storeTypeLower = store?.store_type?.toLowerCase() ?? 'retail';
  const personality = getStorePersonality(storeTypeLower);
  const isMandi = storeTypeLower === 'mandi';
  const canLinkMandi = !isMandi && ['retail', 'wholesale', 'mix', 'hybrid'].includes(storeTypeLower);
  const wholesale = storeTypeLower !== 'retail';
  const showGodown = isModuleEnabled('godown');
  const showBilling = isModuleEnabled('billing') || isModuleEnabled('customer_catalog');
  const showKhata = isModuleEnabled('khata');
  const showDispatch = isMandi && isModuleEnabled('truck_dispatch');

  useEffect(() => {
    if (!store) return;
    let mounted = true;
    async function load() {
      const [itemsRes, agRes, txRes, userRes, auditRes] = await Promise.all([
        supabase.from('inventory_items').select('*').eq('store_id', store!.id),
        supabase.from('agencies').select('*').eq('store_id', store!.id),
        supabase.from('stock_transactions').select('*').eq('store_id', store!.id).gte('created_at', new Date(Date.now() - 31 * 86400000).toISOString()).order('created_at', { ascending: false }),
        supabase.from('store_users').select('*').eq('store_id', store!.id),
        supabase.from('audit_logs').select('*').eq('store_id', store!.id).gte('created_at', new Date().setHours(0, 0, 0, 0)).order('created_at', { ascending: false }).limit(30),
      ]);
      if (!mounted) return;
      setItems((itemsRes.data as InventoryItem[]) ?? []);
      setAgencies((agRes.data as Agency[]) ?? []);
      setTxs((txRes.data as StockTransaction[]) ?? []);
      setUsers((userRes.data as StoreUser[]) ?? []);
      setAudit((auditRes.data as AuditLog[]) ?? []);
      if (wholesale) {
        const [custRes, ordRes, otpRes] = await Promise.all([
          supabase.from('wholesale_customers').select('*').eq('store_id', store!.id),
          supabase.from('orders').select('*').eq('store_id', store!.id).gte('created_at', new Date(Date.now() - 31 * 86400000).toISOString()),
          supabase.from('cash_handovers').select('id', { count: 'exact', head: true }).eq('store_id', store!.id).eq('status', 'given_to_driver'),
        ]);
        setCustomers((custRes.data as WholesaleCustomer[]) ?? []);
        setOrders((ordRes.data as Order[]) ?? []);
        setPendingOtpCount(otpRes.count ?? 0);
      }
      setLoading(false);
    }
    void load();
    return () => { mounted = false; };
  }, [store, wholesale]);

  if (!store) return null;
  if (loading) return <Spinner label="Loading dashboard…" />;

  const godownValue = items.reduce((s, i) => s + i.current_stock * (i.avg_base_price || 0), 0);
  const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
  const todayIn = txs.filter((t) => t.type === 'stock_in' && isToday(t.created_at));
  const todayOut = txs.filter((t) => t.type !== 'stock_in' && isToday(t.created_at));
  const lowStock = items.filter((i) => i.current_stock <= i.low_stock_threshold);

  const agencyPayable = agencies.reduce((s, a) => s + a.balance, 0);
  const pendingOrders = orders.filter((o) => !['delivered', 'cancelled'].includes(o.status)).length;
  const totalKhata = customers.reduce((s, c) => s + c.current_khata_balance, 0);
  const overdueCustomers = customers.filter((c) => {
    const last = orders.filter((o) => o.customer_id === c.id && o.status === 'delivered')
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    return c.current_khata_balance > 0 && last && daysAgo(last.created_at) > 30;
  }).length;

  // Sales trend: manual cash/UPI come from khata credits (payments) + khata manual debits as credit proxy
  const days: DaySales[] = [];
  for (let d = range - 1; d >= 0; d--) {
    const date = new Date(Date.now() - d * 86400000);
    const key = date.toISOString().slice(0, 10);
    days.push({ date: date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }), cash: 0, upi: 0, credit: 0, key } as DaySales);
  }
  if (wholesale) {
    for (const o of orders) {
      if (o.status !== 'delivered') continue;
      const day = days.find((d) => d.key === o.created_at.slice(0, 10));
      if (!day) continue;
      const mode = o.payment_mode;
      if (mode === 'cash') day.cash += o.final_total;
      else if (mode === 'upi') day.upi += o.final_total;
      else if (mode === 'khata') day.credit += o.khata_amount || o.final_total;
      else if (mode === 'split') {
        day.cash += o.paid_amount;
        day.credit += o.khata_amount;
      }
    }
  }

  const topCustomers = [...customers].sort((a, b) => b.current_khata_balance - a.current_khata_balance).slice(0, 5);
  const overdueList = customers
    .filter((c) => c.current_khata_balance > 0)
    .map((c) => {
      const last = orders.filter((o) => o.customer_id === c.id).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      return { c, days: last ? daysAgo(last.created_at) : 999 };
    })
    .sort((a, b) => b.days - a.days)
    .slice(0, 5);

  const userName = (id: string | null) => users.find((u) => u.id === id)?.name ?? 'System';

  return (
    <div className="space-y-5">
      {/* Store-Type Purpose & Identity Strip */}
      <div className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 ${personality.bannerClass}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${personality.dotClass}`} />
          <div className="min-w-0">
            <span className="text-xs font-extrabold uppercase tracking-wider" style={{ color: personality.hex }}>
              {personality.badgeText}
            </span>
            <p className="text-xs text-slate-600 dark:text-slate-300 truncate">{personality.focusText}</p>
          </div>
        </div>
        {isOwner && (
          <button
            type="button"
            onClick={() => setPage('plan')}
            className="text-xs font-bold hover:underline shrink-0"
            style={{ color: personality.hex }}
          >
            My Plan &rarr;
          </button>
        )}
      </div>

      {/* Pending Cash-in-Transit OTP alert banner */}
      {showDispatch && pendingOtpCount > 0 && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-bold text-amber-900 dark:text-amber-200">
            {pendingOtpCount} Cash-in-Transit Handover OTP{pendingOtpCount > 1 ? 's' : ''} waiting for your confirmation
          </div>
          <Button onClick={() => setPage('dispatches')} className="min-h-[44px] bg-brand text-white text-xs font-bold">
            {t('cta.confirmOtp')}
          </Button>
        </div>
      )}

      {/* Primary Quick Action Strip respecting enabled_modules */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {showDispatch && (
            <Button onClick={() => setPage('dispatches')} className="min-h-[48px] px-4 bg-brand text-white font-bold shadow-sm tactile-btn">
              <Truck size={16} /> {t('cta.createDispatch')}
            </Button>
          )}
          {isMandi && (
            <Button variant="secondary" onClick={() => setPage('buyers')} className="min-h-[48px] px-4 font-bold tactile-btn">
              <Users size={16} /> {t('nav.buyers')}
            </Button>
          )}
          {!showDispatch && showBilling && wholesale && (
            <Button onClick={() => setPage('orders')} className="min-h-[48px] px-4 bg-brand text-white font-bold shadow-sm tactile-btn">
              <ShoppingCart size={16} /> {t('nav.orders')}
            </Button>
          )}
          {canLinkMandi && (
            <Button variant="secondary" onClick={() => setPage('mandi')} className="min-h-[48px] px-4 font-bold tactile-btn">
              <Truck size={16} /> {t('nav.mandi')}
            </Button>
          )}
        </div>
        <Button variant="secondary" onClick={() => setPage('profile')} className="min-h-[44px] text-xs">
          {isMandi ? t('pedhi.cardTitle') : t('shop.cardTitle')} / {t('nav.profile')}
        </Button>
      </div>

      {/* KPI strip — sharp 1px bordered summary tiles, tabular-nums */}
      {showGodown && (
        <MetricStrip>
          <MetricTile className="stagger-item stagger-1" label="Inventory Items" value={String(items.length)} icon={<Package size={14} />} tone="teal" accentHex={personality.hex} />
          <MetricTile className="stagger-item stagger-2" label="Godown Value" value={formatINR(godownValue)} icon={<Wallet size={14} />} tone="green" accentHex={personality.hex} />
          <MetricTile className="stagger-item stagger-3" label="Stock In Today" value={`+${todayIn.reduce((s, t) => s + t.quantity, 0).toLocaleString('en-IN')}`} sub={`${todayIn.length} entries`} icon={<ArrowDownToLine size={14} />} tone="blue" accentHex={personality.hex} />
          <MetricTile className="stagger-item stagger-4" label="Stock Out Today" value={`-${todayOut.reduce((s, t) => s + t.quantity, 0).toLocaleString('en-IN')}`} sub={`${todayOut.length} entries`} icon={<ArrowUpFromLine size={14} />} tone="amber" accentHex={personality.hex} />
        </MetricStrip>
      )}

      <MetricStrip>
        <MetricTile className="stagger-item stagger-2" label="Agency Payable" value={formatINR(agencyPayable)} sub={`${agencies.length} agencies`} icon={<Truck size={14} />} tone="red" accentHex={personality.hex} />
        {wholesale && showBilling && (
          <MetricTile className="stagger-item stagger-3" label="Pending Orders" value={String(pendingOrders)} icon={<ShoppingCart size={14} />} tone="amber" accentHex={personality.hex} />
        )}
        {wholesale && showKhata && (
          <MetricTile className="stagger-item stagger-4" label="Total Khata" value={formatINR(totalKhata)} sub={`${overdueCustomers} overdue`} icon={<BookOpen size={14} />} tone="red" accentHex={personality.hex} />
        )}
        {!wholesale && showGodown && (
          <MetricTile className="stagger-item stagger-3" label="Low Stock Items" value={String(lowStock.length)} icon={<Package size={14} />} tone="amber" accentHex={personality.hex} />
        )}
      </MetricStrip>

      <div className="grid lg:grid-cols-3 gap-4">
        {/* Sales trend */}
        {showBilling && (
          <Panel
            className="lg:col-span-2"
            title="Sales Trend"
            actions={
              <div className="flex border border-slate-200 dark:border-[#262b36] text-xs">
                <button
                  onClick={() => {
                    playClick();
                    setRange(7);
                  }}
                  className={range === 7 ? 'bg-emerald-600 text-white px-2.5 py-1 font-semibold' : 'px-2.5 py-1 text-slate-500 hover:bg-slate-50'}
                >
                  7d
                </button>
                <button
                  onClick={() => {
                    playClick();
                    setRange(30);
                  }}
                  className={range === 30 ? 'bg-emerald-600 text-white px-2.5 py-1 font-semibold' : 'px-2.5 py-1 text-slate-500 hover:bg-slate-50'}
                >
                  30d
                </button>
              </div>
            }
          >
          {wholesale ? (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart key={range} data={days}>
                <XAxis dataKey="date" tick={{ fontSize: 10 }} interval={Math.floor(days.length / 7)} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip formatter={(v) => formatINR(Number(v ?? 0))} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar isAnimationActive animationDuration={600} animationEasing="ease-out" dataKey="cash" name="Cash" stackId="s" fill="#10b981" radius={[0, 0, 0, 0]} />
                <Bar isAnimationActive animationDuration={600} animationEasing="ease-out" dataKey="upi" name="UPI" stackId="s" fill="#0ea5e9" />
                <Bar isAnimationActive animationDuration={600} animationEasing="ease-out" dataKey="credit" name="Khata (Udhaar)" stackId="s" fill="#f59e0b" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <EmptyState
              icon={<TrendingUp size={28} />}
              title="Retail counter sales"
              message="Record daily counter cash and UPI sales in Daily Hisaab to build your trend."
              action={<button className="mt-2 text-sm font-medium text-emerald-700 hover:underline" onClick={() => setPage('hisaab')}>Open Daily Hisaab</button>}
            />
          )}
          </Panel>
        )}

        {/* Today's activity */}
        <Panel title="Today's Activity" bodyClassName="p-0">
          {audit.length === 0 ? (
            <p className="text-sm text-slate-400 py-6 text-center">No activity yet today</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-[#22262f] max-h-64 overflow-y-auto">
              {audit.map((a) => (
                <li key={a.id} className="px-4 py-2 text-xs">
                  <p className="text-slate-700 dark:text-slate-200 font-medium">{a.action}</p>
                  <p className="text-slate-400 tabular-nums">{userName(a.actor_user_id)} · {formatDateTime(a.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        {/* Low stock */}
        {showGodown && (
          <Panel
            title="Low Stock Alerts"
            bodyClassName="p-0"
            actions={<StatusPill tone={lowStock.length ? 'amber' : 'green'} dot>{lowStock.length}</StatusPill>}
          >
            {lowStock.length === 0 ? (
              <p className="text-sm text-slate-400 py-6 text-center">All items healthy</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-[#22262f] max-h-56 overflow-y-auto">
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
          <Panel title="Inventory Snapshot" bodyClassName="p-0">
            {items.length === 0 ? (
              <EmptyState title="No items yet" message="Add items in Inventory." />
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-[#22262f] max-h-56 overflow-y-auto">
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

        {/* Wholesale Khata widgets */}
        {wholesale && showKhata && (
          <div className="space-y-4">
            <Panel title="Top Buying Customers" bodyClassName="p-0">
              {topCustomers.length === 0 ? <p className="text-sm text-slate-400 py-6 text-center">No customers yet</p> : (
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-slate-100 dark:divide-[#22262f]">
                    {topCustomers.map((c, idx) => (
                      <tr key={c.id}>
                        <td className="px-4 py-2 truncate text-slate-700 dark:text-slate-200">{idx + 1}. {c.shop_name}</td>
                        <td className="px-4 py-2 text-right text-xs font-semibold tabular-nums">{formatINR(c.current_khata_balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
            <Panel title="Longest Overdue" bodyClassName="p-0">
              {overdueList.length === 0 ? <p className="text-sm text-slate-400 py-6 text-center">No outstanding khata</p> : (
                <ul className="divide-y divide-slate-100 dark:divide-[#22262f]">
                  {overdueList.map(({ c, days }) => (
                    <li key={c.id} className="flex items-center justify-between px-4 py-2 text-sm">
                      <span className="truncate text-slate-700 dark:text-slate-200">{c.shop_name}</span>
                      <StatusPill tone={days > 30 ? 'red' : days > 7 ? 'amber' : 'slate'}>
                        {formatINR(c.current_khata_balance)} · {days === 999 ? 'no orders' : `${days}d`}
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
