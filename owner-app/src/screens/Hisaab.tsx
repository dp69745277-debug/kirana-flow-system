import { useEffect, useState } from 'react';
import { CalendarDays, Calculator } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useLanguage } from '@/context/LanguageContext';
import { supabase } from '@/lib/supabase';
import { queueGoogleSheetSync } from '@/lib/googleSheets';
import { Button, Input, Label, Card, MetricTile, MetricStrip, StatusPill, Panel, DataTable, Tr, Td, Spinner, useToast, EmptyState, ClickSpark } from '@/components/ui';
import { formatINR, todayISO } from '@/lib/format';
import type { DailyHisaab, KhataTransaction, StoreUser } from '@/lib/types';

const DAILY_SUMMARY_HEADERS = ['Record Key', 'Date', 'Cash Sales', 'UPI / Online Sales', 'Auto Khata Sales', 'Expenses', 'Notes', 'Last Updated'];

export default function Hisaab() {
  const { store, user } = useApp();
  const { t } = useLanguage();
  const { show, node: toastNode } = useToast();
  const [date, setDate] = useState(todayISO());
  const [rows, setRows] = useState<DailyHisaab[]>([]);
  const [khata, setKhata] = useState<KhataTransaction[]>([]);
  const [users, setUsers] = useState<StoreUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [cash, setCash] = useState('');
  const [upi, setUpi] = useState('');
  const [expenses, setExpenses] = useState('');
  const [notes, setNotes] = useState('');

  async function load() {
    if (!store) return;
    const [h, k, u] = await Promise.all([
      supabase.from('daily_hisaab').select('*').eq('store_id', store.id).order('hisaab_date', { ascending: false }).limit(31),
      supabase.from('khata_transactions').select('*').eq('store_id', store.id).gte('created_at', new Date(Date.now() - 31 * 86400000).toISOString()),
      supabase.from('store_users').select('*').eq('store_id', store.id),
    ]);
    setRows((h.data as DailyHisaab[]) ?? []);
    setKhata((k.data as KhataTransaction[]) ?? []);
    setUsers((u.data as StoreUser[]) ?? []);
    setLoading(false);
  }

  useEffect(() => { void load(); /* eslint-disable-next-line */ }, [store?.id]);

  useEffect(() => {
    if (!store) return;
    const existing = rows.find((r) => r.hisaab_date === date);
    setCash(existing ? String(existing.cash_sales) : '');
    setUpi(existing ? String(existing.upi_sales) : '');
    setExpenses(existing ? String(existing.expenses) : '');
    setNotes(existing?.notes ?? '');
    // eslint-disable-next-line
  }, [date, rows.length]);

  if (!store) return null;
  if (loading) return <Spinner label="Loading summary…" />;

  const existing = rows.find((r) => r.hisaab_date === date);

  // Auto-calculated credit sales for the selected date
  const dayStart = new Date(date + 'T00:00:00');
  const dayEnd = new Date(date + 'T23:59:59');
  const autoCredit = khata
    .filter((k) => k.type !== 'credit_payment' && new Date(k.created_at) >= dayStart && new Date(k.created_at) <= dayEnd)
    .reduce((s, k) => s + k.amount, 0);
  const cashCollections = khata
    .filter((k) => k.type === 'credit_payment' && k.payment_mode === 'Cash' && new Date(k.created_at) >= dayStart && new Date(k.created_at) <= dayEnd)
    .reduce((s, k) => s + k.amount, 0);

  const cashN = Number(cash) || 0;
  const upiN = Number(upi) || 0;
  const expensesN = Number(expenses) || 0;
  const totalSales = cashN + upiN + autoCredit;
  const netDrawer = cashN + cashCollections - expensesN;

  async function save() {
    if (!store || !user) return;
    setBusy(true);
    const payload = {
      store_id: store.id, hisaab_date: date,
      cash_sales: cashN, upi_sales: upiN, auto_khata_sales: autoCredit,
      expenses: expensesN, notes: notes.trim() || null, updated_by_user_id: user.id,
    };
    const { error } = existing
      ? await supabase.from('daily_hisaab').update(payload).eq('id', existing.id)
      : await supabase.from('daily_hisaab').insert(payload);
    setBusy(false);
    if (error) return show(error.message, true);
    if (store.google_sheet_webhook_url) {
      const rowKey = `DailySummary:${store.id}:${date}`;
      queueGoogleSheetSync(store.id, 'Daily Summary', DAILY_SUMMARY_HEADERS, [
        rowKey, date, cashN, upiN, autoCredit, expensesN, notes.trim(), new Date().toISOString(),
      ], rowKey);
    }
    show('Daily summary saved');
    void load();
  }

  return (
    <div className="space-y-4">
      {toastNode}
      <MetricStrip>
        <MetricTile label={t('hisaab.cashSalesToday')} value={formatINR(cashN)} icon={<CalendarDays size={14} />} tone="green" />
        <MetricTile label={t('hisaab.upiSalesToday')} value={formatINR(upiN)} icon={<CalendarDays size={14} />} tone="blue" />
        <MetricTile label={t('hisaab.creditSalesAuto')} value={formatINR(autoCredit)} icon={<CalendarDays size={14} />} tone="amber" />
        <MetricTile label={t('hisaab.netCashDrawer')} value={formatINR(netDrawer)} icon={<Calculator size={14} />} tone="teal" />
      </MetricStrip>

      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label required>Date</Label>
            <Input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} className="w-44" />
          </div>
          <p className="text-xs text-slate-400 flex items-center gap-1 pb-3">
            <CalendarDays size={13} /> {existing ? 'Editing existing entry' : 'New entry'}
          </p>
        </div>
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <Label>Counter Cash Sales (₹)</Label>
            <Input type="number" inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0" />
          </div>
          <div>
            <Label>Counter UPI / Online Sales (₹)</Label>
            <Input type="number" inputMode="decimal" value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="0" />
          </div>
          <div>
            <Label>Daily Expenses / Cash Paid Out (₹)</Label>
            <Input type="number" inputMode="decimal" value={expenses} onChange={(e) => setExpenses(e.target.value)} placeholder="0" />
          </div>
          <div className="sm:col-span-3">
            <Label>Notes</Label>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Expense details, remarks…" />
          </div>
        </div>
        <div className="mt-3 rounded-lg bg-emerald-50/80 dark:bg-slate-900/80 border border-emerald-200/80 dark:border-slate-800 p-3 text-sm text-slate-800 dark:text-slate-200">
          <div className="flex justify-between py-0.5"><span className="text-slate-600 dark:text-slate-400">Cash</span><span className="tabular-nums font-medium">{formatINR(cashN)}</span></div>
          <div className="flex justify-between py-0.5"><span className="text-slate-600 dark:text-slate-400">UPI</span><span className="tabular-nums font-medium">{formatINR(upiN)}</span></div>
          <div className="flex justify-between py-0.5"><span className="text-slate-600 dark:text-slate-400">Auto-Calculated Credit Sales</span><span className="tabular-nums font-medium">{formatINR(autoCredit)}</span></div>
          <div className="flex justify-between py-1 font-semibold text-slate-900 dark:text-slate-100 border-t border-emerald-200 dark:border-slate-800 mt-1">
            <span>Total Daily Sales</span><span className="tabular-nums">{formatINR(totalSales)}</span>
          </div>
          <div className="flex justify-between py-1 mt-1 text-teal-700 dark:text-teal-300 font-medium border-t border-emerald-200 dark:border-slate-800">
            <span className="flex items-center gap-1"><Calculator size={13} /> Net Cash in Drawer</span>
            <span className="tabular-nums">{formatINR(netDrawer)}</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Drawer = Cash Sales {formatINR(cashN)} + Cash Ledger Collections {formatINR(cashCollections)} − Cash Expenses {formatINR(expensesN)}</p>
        </div>
        <ClickSpark className="mt-3 w-full sm:w-auto" disabled={busy} sparkColor={['#10b981', '#34d399']}>
          <Button className="w-full sm:w-auto" onClick={() => save()} disabled={busy}>{busy ? t('cta.saving') : t('hisaab.saveEntry')}</Button>
        </ClickSpark>
      </Card>

      {rows.length === 0 ? (
        <EmptyState title="No entries yet" message="Save your first daily register above." />
      ) : (
        <Panel title="Daily Summary Register" subtitle={`Last 31 days · ${rows.length} day${rows.length === 1 ? '' : 's'}`} bodyClassName="p-0">
          <DataTable head={['Date', 'Cash', 'UPI', 'Credit', 'Expenses', 'Total', 'Updated By']}>
            {rows.map((r) => (
              <Tr key={r.id} onClick={() => setDate(r.hisaab_date)}>
                <Td className="font-medium text-slate-900 dark:text-slate-100">{r.hisaab_date}</Td>
                <Td num>{formatINR(r.cash_sales)}</Td>
                <Td num>{formatINR(r.upi_sales)}</Td>
                <Td num className="text-amber-700 dark:text-amber-400">{formatINR(r.auto_khata_sales)}</Td>
                <Td num className="text-red-600 dark:text-red-400">{formatINR(r.expenses)}</Td>
                <Td num className="font-bold">{formatINR(r.cash_sales + r.upi_sales + r.auto_khata_sales)}</Td>
                <Td>
                  <StatusPill tone={r.notes ? 'slate' : 'green'}>{users.find((u) => u.id === r.updated_by_user_id)?.name ?? '—'}</StatusPill>
                </Td>
              </Tr>
            ))}
          </DataTable>
        </Panel>
      )}
    </div>
  );
}
