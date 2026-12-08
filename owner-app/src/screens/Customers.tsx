import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  MessageCircle,
  FileText,
  Phone,
  Users,
  Search,
  Mic,
  Pencil,
  Check,
  BookOpen,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useLanguage } from '@/context/LanguageContext';
import { supabase } from '@/lib/supabase';
import { queueGoogleSheetSync } from '@/lib/googleSheets';
import {
  Button,
  Input,
  Select,
  Label,
  Card,
  Badge,
  MetricTile,
  MetricStrip,
  Modal,
  EmptyState,
  Spinner,
  useToast,
  ConfirmDialog,
  cn,
  AnimatedContent,
  ClickSpark,
} from '@/components/ui';
import { formatINR, formatDateTime, waLink, agingBucket } from '@/lib/format';
import { generateKhataStatementPDF } from '@/lib/pdf';
import { useBrand } from '@/context/BrandContext';
import { getStorePersonality } from '@/lib/storeTheme';
import { buildKhataReminderText } from '@/services/whatsapp';
import type { WholesaleCustomer, KhataTransaction, Order, StoreUser, StaffPermissions } from '@/lib/types';

const LEDGER_SHEET_HEADERS = [
  'Record Key',
  'Entry Date',
  'Customer',
  'Customer Shop',
  'Phone',
  'Entry Type',
  'Amount',
  'Payment Mode',
  'Balance After',
  'Order ID',
  'Notes',
];

export default function Customers() {
  const { store, user, isOwner, lang, isModuleEnabled } = useApp();
  const { t } = useLanguage();
  const { brand } = useBrand();
  const { show, node: toastNode } = useToast();
  const [customers, setCustomers] = useState<WholesaleCustomer[]>([]);
  const [khata, setKhata] = useState<KhataTransaction[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [users, setUsers] = useState<StoreUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [dueOnly, setDueOnly] = useState(false);
  const [selected, setSelected] = useState<WholesaleCustomer | null>(null);

  const isRetail = store?.store_type?.toLowerCase() === 'retail';
  const canCustomerPortal = !isRetail && isModuleEnabled('customer_catalog');
  const canViewKhata = isRetail || isOwner || !!(user?.permissions as StaffPermissions)?.can_view_khata;

  const [addModal, setAddModal] = useState(false);
  const [addMode, setAddMode] = useState<'walkin' | 'b2b'>('walkin');
  const [form, setForm] = useState({
    name: '',
    shop_name: '',
    phone: '',
    address: '',
    password: '',
    credit_limit: '',
    opening_balance: '',
  });

  const [khataModal, setKhataModal] = useState(false);
  const [khataTarget, setKhataTarget] = useState<WholesaleCustomer | null>(null);
  const [khataType, setKhataType] = useState<'debit_manual' | 'credit_payment'>('debit_manual');
  const [khataAmount, setKhataAmount] = useState('');
  const [khataMode, setKhataMode] = useState('Cash');
  const [khataNotes, setKhataNotes] = useState('');

  const [busy, setBusy] = useState(false);
  const [deleteCustomer, setDeleteCustomer] = useState<WholesaleCustomer | null>(null);
  const [voiceReviewEntry, setVoiceReviewEntry] = useState<KhataTransaction | null>(null);
  const [voiceReviewAmount, setVoiceReviewAmount] = useState('');
  const [voiceReviewNotes, setVoiceReviewNotes] = useState('');
  const [editCustomer, setEditCustomer] = useState<WholesaleCustomer | null>(null);
  const [editForm, setEditForm] = useState({ name: '', shop_name: '', phone: '', address: '', opening_balance: '' });

  const load = useCallback(async () => {
    if (!store) return;
    const [c, k, o, u] = await Promise.all([
      supabase.from('wholesale_customers').select('*').eq('store_id', store.id).eq('is_active', true).order('name'),
      supabase.from('khata_transactions').select('*').eq('store_id', store.id).order('created_at', { ascending: false }),
      isRetail ? Promise.resolve({ data: [] }) : supabase.from('orders').select('*').eq('store_id', store.id),
      supabase.from('store_users').select('*').eq('store_id', store.id),
    ]);
    const freshCustomers = (c.data as WholesaleCustomer[]) ?? [];
    setCustomers(freshCustomers);
    setKhata((k.data as KhataTransaction[]) ?? []);
    setOrders((o.data as Order[]) ?? []);
    setUsers((u.data as StoreUser[]) ?? []);
    setSelected((prev) => (prev ? freshCustomers.find((row) => row.id === prev.id) ?? null : null));
    setLoading(false);
  }, [store?.id, isRetail]);

  useEffect(() => {
    void load();
  }, [load]);

  // Live refresh whenever Kiku saves/undoes a Khata entry OR database updates in realtime
  useEffect(() => {
    if (!store?.id) return;
    const onKikuUpdate = () => {
      void load();
    };
    window.addEventListener('kiku:khata-updated', onKikuUpdate);

    const channel = supabase
      .channel(`customers-khata-${store.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'khata_transactions', filter: `store_id=eq.${store.id}` },
        () => void load()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wholesale_customers', filter: `store_id=eq.${store.id}` },
        () => void load()
      )
      .subscribe();

    return () => {
      window.removeEventListener('kiku:khata-updated', onKikuUpdate);
      void supabase.removeChannel(channel);
    };
  }, [store?.id, load]);

  const filtered = useMemo(
    () =>
      customers.filter((c) => {
        if (dueOnly && Number(c.current_khata_balance || 0) <= 0) return false;
        const hay = `${c.name} ${c.shop_name} ${c.phone} ${c.address ?? ''}`.toLowerCase();
        return hay.includes(q.toLowerCase());
      }),
    [customers, q, dueOnly]
  );

  const buildReminder = (c: WholesaleCustomer, lastActivityLabel: string) => {
    const custDisplay = isRetail ? c.name : c.shop_name || c.name;
    if (lang === 'mr' || lang === 'hi') {
      return buildKhataReminderText({
        appName: brand.app_name,
        shopName: store?.shop_name || brand.app_name,
        customerName: custDisplay,
        balance: c.current_khata_balance,
        upiId: store?.upi_id,
        lang,
      });
    }
    if (lang === 'hinglish') {
      return `Namaste ${custDisplay} ji, ${store?.shop_name} se yaad dilana tha — aapka khata balance ${formatINR(c.current_khata_balance)} pending hai.${lastActivityLabel && !isRetail ? ` Last order: ${lastActivityLabel}.` : ''}${store?.upi_id ? ` UPI pe bhejein: ${store.upi_id}` : ''} Dhanyawad!`;
    }
    return `Hello ${custDisplay}, reminder from ${store?.shop_name}: your pending ledger balance is ${formatINR(c.current_khata_balance)}.${lastActivityLabel && !isRetail ? ` Last order: ${lastActivityLabel}.` : ''}${store?.upi_id ? ` Pay via UPI: ${store.upi_id}` : ''} Thank you!`;
  };

  function openAddModal() {
    setAddMode(isRetail ? 'walkin' : canCustomerPortal ? 'walkin' : 'walkin');
    setForm({
      name: '',
      shop_name: '',
      phone: '',
      address: '',
      password: '',
      credit_limit: '',
      opening_balance: '',
    });
    setAddModal(true);
  }

  async function addCustomer() {
    if (!store) return;
    const requireB2bFields = !isRetail && canCustomerPortal && addMode === 'b2b';
    if (!form.name.trim()) return show('Customer name is required', true);
    if (requireB2bFields && (!form.shop_name.trim() || !form.password)) {
      return show('Shop name and Customer App password are required for B2B Portal accounts', true);
    }
    if (!/^\d{10}$/.test(form.phone)) return show('Enter a valid 10-digit mobile number', true);

    setBusy(true);
    const cleanName = form.name.trim();
    const cleanShop = isRetail ? cleanName : form.shop_name.trim() || cleanName;
    const openingBal = Number(form.opening_balance) || 0;

    const { data: created, error } = await supabase
      .from('wholesale_customers')
      .insert({
        store_id: store.id,
        name: cleanName,
        shop_name: cleanShop,
        phone: form.phone,
        address: form.address.trim() || null,
        password_digest: requireB2bFields ? form.password : null,
        credit_limit: isRetail ? 0 : Number(form.credit_limit) || 0,
        current_khata_balance: openingBal,
      })
      .select('*')
      .single();

    if (!error && created && openingBal > 0) {
      await supabase.from('khata_transactions').insert({
        store_id: store.id,
        customer_id: created.id,
        type: 'debit_manual',
        amount: openingBal,
        balance_after: openingBal,
        performed_by_user_id: user?.id,
        notes: 'Opening balance',
      });
    }
    setBusy(false);

    if (error) {
      if (error.message.includes('wholesale_customers_store_id_phone_key')) {
        return show('A customer with this 10-digit mobile number already exists.', true);
      }
      return show(error.message, true);
    }

    setAddModal(false);
    setForm({
      name: '',
      shop_name: '',
      phone: '',
      address: '',
      password: '',
      credit_limit: '',
      opening_balance: '',
    });
    show(requireB2bFields ? 'Customer added — Customer App login is ready' : 'Walk-in Khata customer added');
    void load();
  }

  function openQuickKhata(customer: WholesaleCustomer, type: 'debit_manual' | 'credit_payment') {
    setKhataTarget(customer);
    setKhataType(type);
    setKhataAmount('');
    setKhataMode('Cash');
    setKhataNotes('');
    setKhataModal(true);
  }

  async function submitKhataEntry() {
    const target = khataTarget ?? selected;
    if (!store || !user || !target) return;
    const amt = Number(khataAmount);
    if (!amt || amt <= 0) return show('Enter a valid amount', true);
    setBusy(true);
    const newBal =
      khataType === 'debit_manual'
        ? target.current_khata_balance + amt
        : target.current_khata_balance - amt;
    const { error } = await supabase.from('khata_transactions').insert({
      store_id: store.id,
      customer_id: target.id,
      type: khataType,
      amount: amt,
      payment_mode: khataType === 'credit_payment' ? khataMode : null,
      balance_after: newBal,
      performed_by_user_id: user.id,
      notes: khataNotes.trim() || null,
    });
    if (!error) {
      await supabase.from('wholesale_customers').update({ current_khata_balance: newBal }).eq('id', target.id);
      if (!isOwner && khataType === 'credit_payment') {
        await supabase.from('pending_hisaab').insert({
          store_id: store.id,
          staff_user_id: user.id,
          entry_type: 'customer_collection',
          reference_id: target.id,
          amount: amt,
          payment_mode: khataMode,
        });
      }
      const custLabel = isRetail ? target.name : target.shop_name;
      await supabase.from('audit_logs').insert({
        store_id: store.id,
        actor_user_id: user.id,
        actor_id: user.auth_user_id,
        action: `Ledger ${khataType === 'debit_manual' ? 'credit given' : 'payment received'} ${formatINR(amt)} — ${custLabel}`,
        entity_type: 'khata_transaction',
        old_value: { khata_balance: target.current_khata_balance },
        new_value: { khata_balance: newBal, amount: amt, type: khataType },
      });
    }
    setBusy(false);
    if (error) return show(error.message, true);
    if (store.google_sheet_webhook_url) {
      const rowKey = `CustomerLedger:Manual:${store.id}:${crypto.randomUUID()}`;
      queueGoogleSheetSync(
        store.id,
        'Customer Ledger',
        LEDGER_SHEET_HEADERS,
        [
          rowKey,
          new Date().toISOString(),
          target.name,
          target.shop_name,
          target.phone,
          khataType,
          amt,
          khataType === 'credit_payment' ? khataMode : '',
          newBal,
          '',
          khataNotes.trim(),
        ],
        rowKey
      );
    }
    setKhataModal(false);
    setKhataTarget(null);
    setKhataAmount('');
    setKhataNotes('');
    show(khataType === 'debit_manual' ? 'Credit (Udhaar) recorded' : 'Payment (Jama) recorded');
    await load();
  }

  function openVoiceReview(entry: KhataTransaction) {
    setVoiceReviewEntry(entry);
    setVoiceReviewAmount(String(entry.amount));
    setVoiceReviewNotes(entry.notes === 'Voice draft awaiting review' ? '' : entry.notes || '');
  }

  async function quickVerifyVoiceEntry(entry: KhataTransaction) {
    setBusy(true);
    const cleanNote = entry.notes === 'Voice draft awaiting review' ? null : entry.notes || null;
    const { data, error } = await supabase.rpc('review_kiku_voice_entry', {
      p_entry_id: entry.id,
      p_amount: Number(entry.amount),
      p_notes: cleanNote,
      p_confirm: true,
    });
    setBusy(false);
    if (error) return show(error.message, true);
    show(
      (data as { confirmed?: boolean })?.confirmed
        ? 'Kiku entry verified and added to balance.'
        : 'This entry was already reviewed.'
    );
    await load();
  }

  async function confirmVoiceEntry() {
    if (!voiceReviewEntry) return;
    const amount = Number(voiceReviewAmount);
    if (!Number.isFinite(amount) || amount <= 0) return show('Enter a valid amount', true);
    setBusy(true);
    const { data, error } = await supabase.rpc('review_kiku_voice_entry', {
      p_entry_id: voiceReviewEntry.id,
      p_amount: amount,
      p_notes: voiceReviewNotes.trim() || null,
      p_confirm: true,
    });
    setBusy(false);
    if (error) return show(error.message, true);
    setVoiceReviewEntry(null);
    show(
      (data as { confirmed?: boolean })?.confirmed
        ? 'Kiku voice entry verified and balance updated.'
        : 'This voice entry was already reviewed.'
    );
    await load();
  }

  function startEditCustomer(customer: WholesaleCustomer) {
    setEditCustomer(customer);
    setEditForm({
      name: customer.name,
      shop_name: customer.shop_name,
      phone: customer.phone,
      address: customer.address || '',
      opening_balance: String(customer.current_khata_balance),
    });
  }

  async function saveCustomerSetup() {
    if (!editCustomer) return;
    if (!editForm.name.trim()) return show('Customer name is required', true);
    if (!isRetail && !editForm.shop_name.trim()) return show('Customer shop name is required', true);
    if (!/^\d{10}$/.test(editForm.phone)) return show('Phone must be exactly 10 digits', true);
    const openingBalance = Number(editForm.opening_balance);
    if (!Number.isFinite(openingBalance) || openingBalance < 0) return show('Enter a valid balance', true);
    setBusy(true);
    const { error } = await supabase.rpc('update_khata_customer_setup', {
      p_customer_id: editCustomer.id,
      p_name: editForm.name.trim(),
      p_shop_name: isRetail ? editForm.name.trim() : editForm.shop_name.trim(),
      p_phone: editForm.phone,
      p_address: editForm.address.trim() || null,
      p_opening_balance: openingBalance,
    });
    setBusy(false);
    if (error) return show(error.message, true);
    setEditCustomer(null);
    show('Customer details updated.');
    await load();
  }

  function downloadStatement(rangeKey: 'all' | 'month' | 'custom', customStart?: string, customEnd?: string) {
    if (!store || !selected) return;
    let start: Date | null = null;
    let end: Date | null = null;
    let label = 'All Time';
    if (rangeKey === 'month') {
      start = new Date();
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      label = 'This Month';
    }
    if (rangeKey === 'custom' && customStart && customEnd) {
      start = new Date(customStart);
      end = new Date(customEnd);
      end.setHours(23, 59, 59);
      label = `${customStart} to ${customEnd}`;
    }
    const entries = khata
      .filter((k) => k.customer_id === selected.id && k.review_status !== 'voided')
      .filter((k) => (!start || new Date(k.created_at) >= start) && (!end || new Date(k.created_at) <= end))
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    let running = 0;
    const rows = entries.map((k) => {
      const debit = k.type !== 'credit_payment';
      running = debit ? running + k.amount : running - k.amount;
      const order = orders.find((o) => o.id === k.order_id);
      return {
        date: formatDateTime(k.created_at),
        ref: order?.order_number ?? (k.type === 'credit_payment' ? 'Payment' : 'Manual'),
        detail: k.notes ?? '',
        debit: debit ? k.amount : 0,
        credit: debit ? 0 : k.amount,
        balance: k.balance_after,
      };
    });
    generateKhataStatementPDF({
      store,
      customerName: selected.name,
      customerShop: isRetail ? selected.name : selected.shop_name,
      customerPhone: selected.phone,
      rangeLabel: label,
      openingBalance: 0,
      entries: rows,
      closingBalance: running,
      appName: brand.app_name,
    });
  }

  if (!store) return null;
  if (loading) return <Spinner label="Loading customers…" />;
  if (!canViewKhata) {
    return (
      <EmptyState
        icon={<Users size={32} />}
        title="No access"
        message="You don't have permission to view the customer directory."
      />
    );
  }

  const pendingVoiceEntries = khata.filter(
    (entry) => entry.entry_source === 'kiku_voice' && entry.review_status === 'pending_review'
  );
  const personality = getStorePersonality(store.store_type?.toLowerCase());
  const totalDue = customers.reduce((s, c) => s + Math.max(0, Number(c.current_khata_balance || 0)), 0);
  const dueCount = customers.filter((c) => Number(c.current_khata_balance || 0) > 0).length;

  return (
    <div className="space-y-4">
      {toastNode}

      {/* Simple Khata Summary Strip */}
      <MetricStrip>
        <MetricTile
          label={isRetail ? 'Walk-in Customers' : 'Total Customers'}
          value={String(customers.length)}
          icon={<Users size={14} />}
          tone="teal"
          accentHex={personality.hex}
        />
        <MetricTile
          label="Total Credit Due"
          value={formatINR(totalDue)}
          icon={<BookOpen size={14} />}
          tone={totalDue > 0 ? 'amber' : 'green'}
          accentHex={personality.hex}
        />
        <MetricTile
          label="Accounts Pending"
          value={String(dueCount)}
          icon={<Users size={14} />}
          tone={dueCount > 0 ? 'amber' : 'green'}
          accentHex={personality.hex}
        />
        <MetricTile
          label="Kiku Drafts Pending"
          value={String(pendingVoiceEntries.length)}
          icon={<Mic size={14} />}
          tone={pendingVoiceEntries.length > 0 ? 'amber' : 'slate'}
          accentHex={personality.hex}
        />
      </MetricStrip>

      {/* Search + Quick Filters + Add Walk-in / Customer CTA */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder={isRetail ? 'Search customer name, phone, address…' : t('cust.searchPlaceholder')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pl-9"
          />
        </div>
        <button
          type="button"
          onClick={() => setDueOnly((v) => !v)}
          className={cn(
            'min-h-[40px] rounded-xl px-3.5 text-xs font-semibold border transition-colors',
            dueOnly
              ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
          )}
        >
          Due Only ({dueCount})
        </button>
        <Button onClick={openAddModal}>
          <Plus size={16} /> {isRetail ? 'Add Walk-in Customer' : t('cust.addCustomer')}
        </Button>
      </div>

      {/* Pending Kiku Voice Drafts */}
      {pendingVoiceEntries.length > 0 && (
        <Card className="space-y-3 border-amber-300/70 bg-amber-50/60 p-4 dark:border-amber-900/70 dark:bg-amber-950/20">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Mic size={17} className="text-amber-700 dark:text-amber-300" />
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Kiku Entries (Pending Review)
              </h2>
            </div>
            <Badge tone="amber">{pendingVoiceEntries.length}</Badge>
          </div>
          <div className="space-y-2">
            {pendingVoiceEntries.map((entry) => {
              const customer = customers.find((row) => row.id === entry.customer_id);
              const custDisplay = customer
                ? isRetail
                  ? customer.name
                  : customer.shop_name || customer.name
                : 'Customer';
              return (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2.5 dark:border-amber-900 dark:bg-slate-900"
                >
                  <button
                    type="button"
                    onClick={() => openVoiceReview(entry)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                      {custDisplay} ·{' '}
                      <span className={entry.type === 'credit_payment' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'}>
                        {entry.type === 'credit_payment' ? 'Payment (Jama)' : 'Credit (Udhaar)'}
                      </span>{' '}
                      · {formatINR(entry.amount)}
                    </span>
                    <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
                      {entry.voice_transcript || 'Kiku entry'}
                      {entry.notes && entry.notes !== 'Voice draft awaiting review' ? ` · ${entry.notes}` : ''}
                    </span>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      variant="secondary"
                      className="!min-h-[34px] !py-1 !px-2.5 text-xs"
                      onClick={() => openVoiceReview(entry)}
                    >
                      Edit
                    </Button>
                    <Button
                      className="!min-h-[34px] !py-1 !px-2.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                      disabled={busy}
                      onClick={() => void quickVerifyVoiceEntry(entry)}
                    >
                      <Check size={13} /> Confirm
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Customer Cards Grid */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users size={32} />}
          title={isRetail ? 'No walk-in Khata customers yet' : 'No customers found'}
          message={
            isRetail
              ? 'Add walk-in customers with Name & Mobile to record + Give Credit (Udhaar) and - Receive Payment (Jama).'
              : 'Add customers to manage credit ledgers and track payments.'
          }
        />
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {filtered.map((c, idx) => {
            const custOrders = orders
              .filter((o) => o.customer_id === c.id)
              .sort((a, b) => b.created_at.localeCompare(a.created_at));
            const lastOrder = custOrders[0];
            const custLatestDebit = khata.find(
              (k) => k.customer_id === c.id && k.type !== 'credit_payment' && k.review_status !== 'voided'
            );
            const agingDate = lastOrder?.created_at ?? custLatestDebit?.created_at;
            const aging = agingBucket(agingDate);
            const custTitle = isRetail ? c.name : c.shop_name || c.name;
            const showSubName = !isRetail && c.shop_name && c.shop_name.toLowerCase() !== c.name.toLowerCase();

            return (
              <AnimatedContent key={c.id} index={idx}>
                <Card className="p-4 flex flex-col justify-between h-full">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">{custTitle}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {showSubName ? `${c.name} · ` : ''}+91 {c.phone}
                        </p>
                        {c.address && (
                          <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate mt-0.5">{c.address}</p>
                        )}
                      </div>
                      <Badge
                        tone={
                          c.current_khata_balance > 0
                            ? aging.severity === 'danger'
                              ? 'red'
                              : aging.severity === 'warn'
                                ? 'amber'
                                : 'amber'
                            : 'green'
                        }
                      >
                        {c.current_khata_balance > 0 ? aging.label : t('cust.clear')}
                      </Badge>
                    </div>

                    <div className="mt-3">
                      <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        {formatINR(c.current_khata_balance)}
                      </p>
                      <p className="text-xs text-slate-400">
                        {t('cust.ledgerBalance')}
                        {!isRetail && c.credit_limit > 0 ? ` · ${t('cust.limit')} ${formatINR(c.credit_limit)}` : ''}
                      </p>
                    </div>
                  </div>

                  {/* 1-tap Simple Khata Actions */}
                  <div className="mt-3.5 space-y-2">
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => openQuickKhata(c, 'debit_manual')}
                        className="min-h-[38px] rounded-xl px-2 py-1.5 text-[11px] font-bold inline-flex items-center justify-center gap-1 border border-amber-300 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors leading-tight text-center"
                      >
                        + Give Credit (Udhaar)
                      </button>
                      <button
                        type="button"
                        onClick={() => openQuickKhata(c, 'credit_payment')}
                        className="min-h-[38px] rounded-xl px-2 py-1.5 text-[11px] font-bold inline-flex items-center justify-center gap-1 border border-emerald-300 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors leading-tight text-center"
                      >
                        − Receive Payment (Jama)
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="secondary"
                        className="!min-h-[36px] !py-1.5 text-xs flex-1"
                        onClick={() => {
                          setSelected(c);
                          void load();
                        }}
                      >
                        {t('cust.ledger')}
                      </Button>
                      <a
                        href={waLink(
                          c.phone,
                          buildReminder(c, lastOrder ? formatDateTime(lastOrder.created_at) : '')
                        )}
                        target="_blank"
                        rel="noreferrer"
                        title="Send WhatsApp Balance Reminder"
                      >
                        <Button variant="secondary" className="!min-h-[36px] !py-1.5 !px-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                          <MessageCircle size={14} />
                        </Button>
                      </a>
                      <a href={`tel:+91${c.phone}`} title={`Call ${custTitle}`}>
                        <Button variant="ghost" className="!min-h-[36px] !py-1.5 !px-2.5">
                          <Phone size={14} />
                        </Button>
                      </a>
                      <Button
                        variant="outline"
                        className="!min-h-[36px] !py-1.5 !px-2.5 text-xs"
                        onClick={() => startEditCustomer(c)}
                        aria-label={`Edit ${custTitle}`}
                      >
                        <Pencil size={14} />
                      </Button>
                      {isOwner && (
                        <Button
                          variant="danger"
                          className="!min-h-[36px] !py-1.5 !px-2.5 text-xs"
                          onClick={() => setDeleteCustomer(c)}
                        >
                          ✕
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              </AnimatedContent>
            );
          })}
        </div>
      )}

      {/* Customer Ledger History Modal */}
      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={`Ledger — ${selected ? (isRetail ? selected.name : selected.shop_name || selected.name) : ''}`}
        wide
      >
        {selected &&
          (() => {
            const entries = khata
              .filter((k) => k.customer_id === selected.id && k.review_status !== 'voided')
              .sort((a, b) => b.created_at.localeCompare(a.created_at));
            return (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatINR(selected.current_khata_balance)}
                    </p>
                    <p className="text-xs text-slate-400">
                      Current balance
                      {!isRetail && selected.credit_limit > 0 ? ` · Credit limit ${formatINR(selected.credit_limit)}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      className="!py-2 text-xs bg-amber-600 hover:bg-amber-700 text-white"
                      onClick={() => openQuickKhata(selected, 'debit_manual')}
                    >
                      + Give Credit (Udhaar)
                    </Button>
                    <Button
                      className="!py-2 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                      onClick={() => openQuickKhata(selected, 'credit_payment')}
                    >
                      − Receive Payment (Jama)
                    </Button>
                    <Button variant="secondary" className="!py-2 text-xs" onClick={() => downloadStatement('all')}>
                      <FileText size={13} /> PDF
                    </Button>
                    <Button variant="secondary" className="!py-2 text-xs" onClick={() => downloadStatement('month')}>
                      This Month
                    </Button>
                  </div>
                </div>
                {entries.length === 0 ? (
                  <p className="text-sm text-slate-400 py-4 text-center">No ledger entries yet</p>
                ) : (
                  <ul className="space-y-2 max-h-80 overflow-y-auto">
                    {entries.map((k) => {
                      const order = orders.find((o) => o.id === k.order_id);
                      const isCredit = k.type === 'credit_payment';
                      const isPending = k.entry_source === 'kiku_voice' && k.review_status === 'pending_review';
                      return (
                        <li
                          key={k.id}
                          className={cn(
                            'flex items-start justify-between gap-3 rounded-lg border px-3 py-2',
                            isCredit
                              ? 'border-emerald-200/80 dark:border-emerald-800/50 bg-emerald-50/60 dark:bg-emerald-950/30'
                              : 'border-amber-200/80 dark:border-amber-800/50 bg-amber-50/50 dark:bg-amber-950/30'
                          )}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                                {order ? order.order_number : isCredit ? 'Payment Received (Jama)' : 'Credit Given (Udhaar)'}
                                {k.payment_mode ? ` · ${k.payment_mode}` : ''}
                              </p>
                              {isPending && (
                                <button
                                  type="button"
                                  onClick={() => openVoiceReview(k)}
                                  className="rounded-full bg-amber-200/80 dark:bg-amber-900/70 px-2 py-0.5 text-[10px] font-bold text-amber-900 dark:text-amber-200 hover:underline"
                                >
                                  Kiku Draft · Review
                                </button>
                              )}
                            </div>
                            <p className="text-xs text-slate-400">
                              {formatDateTime(k.created_at)} ·{' '}
                              {users.find((u) => u.id === k.performed_by_user_id)?.name ?? k.created_by_name ?? '—'}
                              {k.notes && k.notes !== 'Voice draft awaiting review' ? ` · ${k.notes}` : ''}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className={cn('text-sm font-semibold tabular-nums', isCredit ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300')}>
                              {isCredit ? '−' : '+'}
                              {formatINR(k.amount)}
                            </p>
                            <p className="text-[11px] text-slate-400 tabular-nums">bal {formatINR(k.balance_after)}</p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })()}
      </Modal>

      {/* Add Walk-in / Customer Modal */}
      <Modal
        open={addModal}
        onClose={() => setAddModal(false)}
        title={isRetail ? 'Add Walk-in Customer' : addMode === 'walkin' ? 'Add Walk-in Khata Customer' : 'Add Wholesale / B2B Customer'}
        wide
      >
        {!isRetail && canCustomerPortal && (
          <div className="mb-3 flex gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-1">
            <button
              type="button"
              onClick={() => setAddMode('walkin')}
              className={cn(
                'flex-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors',
                addMode === 'walkin'
                  ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              )}
            >
              Simple Walk-in (No App Login)
            </button>
            <button
              type="button"
              onClick={() => setAddMode('b2b')}
              className={cn(
                'flex-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors',
                addMode === 'b2b'
                  ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              )}
            >
              Wholesale / Customer App Account
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label required>Customer Name</Label>
            <Input
              placeholder="e.g. Ramesh Kumar"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>

          {!isRetail && addMode === 'b2b' && (
            <div>
              <Label required>Customer Shop Name</Label>
              <Input
                placeholder="e.g. Ramesh Kirana"
                value={form.shop_name}
                onChange={(e) => setForm({ ...form, shop_name: e.target.value })}
              />
            </div>
          )}

          <div>
            <Label required>Mobile Number</Label>
            <Input
              inputMode="numeric"
              maxLength={10}
              placeholder="10-digit mobile"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '') })}
            />
          </div>

          {!isRetail && canCustomerPortal && addMode === 'b2b' && (
            <div>
              <Label required>Password (Customer App login)</Label>
              <Input
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </div>
          )}

          <div className={!isRetail && addMode === 'b2b' ? 'col-span-1 sm:col-span-2' : 'col-span-1'}>
            <Label>Address</Label>
            <Input
              placeholder="Street, area or landmark (optional)"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </div>

          {!isRetail && addMode === 'b2b' && (
            <div>
              <Label>Credit Limit (₹, optional)</Label>
              <Input
                type="number"
                value={form.credit_limit}
                onChange={(e) => setForm({ ...form, credit_limit: e.target.value })}
              />
            </div>
          )}

          <div>
            <Label>Opening Balance (₹)</Label>
            <Input
              type="number"
              placeholder="0"
              value={form.opening_balance}
              onChange={(e) => setForm({ ...form, opening_balance: e.target.value })}
            />
          </div>
        </div>

        {!isRetail && canCustomerPortal && addMode === 'b2b' && (
          <p className="mt-2 text-[11px] text-slate-400">
            The customer can log in to the Wholesale Customer App with this mobile number and password.
          </p>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setAddModal(false)}>
            Cancel
          </Button>
          <ClickSpark disabled={busy} sparkColor={['#10b981', '#34d399']}>
            <Button onClick={() => void addCustomer()} disabled={busy}>
              {busy ? 'Saving…' : 'Save Customer'}
            </Button>
          </ClickSpark>
        </div>
      </Modal>

      {/* Edit Customer Modal */}
      <Modal open={!!editCustomer} onClose={() => setEditCustomer(null)} title="Edit Khata Customer" wide>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label required>Customer Name</Label>
            <Input value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
          </div>
          {!isRetail && (
            <div>
              <Label required>Customer Shop Name</Label>
              <Input value={editForm.shop_name} onChange={(e) => setEditForm({ ...editForm, shop_name: e.target.value })} />
            </div>
          )}
          <div>
            <Label required>Mobile Number</Label>
            <Input
              inputMode="numeric"
              maxLength={10}
              value={editForm.phone}
              onChange={(e) => setEditForm({ ...editForm, phone: e.target.value.replace(/\D/g, '') })}
            />
          </div>
          <div>
            <Label>Address</Label>
            <Input value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} />
          </div>
          <div>
            <Label required>Opening / Current Khata Balance (₹)</Label>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={editForm.opening_balance}
              onChange={(e) => setEditForm({ ...editForm, opening_balance: e.target.value })}
            />
          </div>
        </div>
        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
          Changing the balance creates an adjustment entry so ledger history stays traceable.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setEditCustomer(null)}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={() => void saveCustomerSetup()}>
            {busy ? 'Saving…' : 'Save Customer'}
          </Button>
        </div>
      </Modal>

      {/* Quick Credit / Payment Entry Modal */}
      <Modal
        open={khataModal}
        onClose={() => {
          setKhataModal(false);
          setKhataTarget(null);
        }}
        title={`${khataType === 'debit_manual' ? '+ Give Credit (Udhaar)' : '− Receive Payment (Jama)'}${
          khataTarget ? ` — ${isRetail ? khataTarget.name : khataTarget.shop_name || khataTarget.name}` : ''
        }`}
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setKhataType('debit_manual')}
              className={cn(
                'rounded-xl py-2 text-xs font-bold border transition-colors',
                khataType === 'debit_manual'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              )}
            >
              + Give Credit (Udhaar)
            </button>
            <button
              type="button"
              onClick={() => setKhataType('credit_payment')}
              className={cn(
                'rounded-xl py-2 text-xs font-bold border transition-colors',
                khataType === 'credit_payment'
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              )}
            >
              − Receive Payment (Jama)
            </button>
          </div>
          <div>
            <Label required>Amount (₹)</Label>
            <Input
              type="number"
              inputMode="decimal"
              value={khataAmount}
              onChange={(e) => setKhataAmount(e.target.value)}
              placeholder="0"
            />
          </div>
          {khataType === 'credit_payment' && (
            <div>
              <Label required>Payment Mode</Label>
              <Select value={khataMode} onChange={(e) => setKhataMode(e.target.value)}>
                <option>Cash</option>
                <option>UPI</option>
                <option>Bank Transfer</option>
              </Select>
            </div>
          )}
          <div>
            <Label>Notes / Item details (optional)</Label>
            <Input
              value={khataNotes}
              onChange={(e) => setKhataNotes(e.target.value)}
              placeholder="e.g. Monthly groceries, rice & oil"
            />
          </div>
          <ClickSpark className="w-full" disabled={busy} sparkColor={['#10b981', '#34d399']}>
            <Button className="w-full" onClick={() => void submitKhataEntry()} disabled={busy}>
              {busy ? 'Saving…' : 'Save Entry'}
            </Button>
          </ClickSpark>
        </div>
      </Modal>

      {/* Review Kiku Voice / Assistant Entry Modal */}
      <Modal open={!!voiceReviewEntry} onClose={() => setVoiceReviewEntry(null)} title="Review Kiku Entry" wide>
        {voiceReviewEntry &&
          (() => {
            const voiceCustomer = customers.find((row) => row.id === voiceReviewEntry.customer_id);
            const custDisplay = voiceCustomer
              ? isRetail
                ? voiceCustomer.name
                : voiceCustomer.shop_name || voiceCustomer.name
              : 'Customer';
            return (
              <div className="space-y-3">
                <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
                  <b>{custDisplay}</b> ·{' '}
                  {voiceReviewEntry.type === 'credit_payment' ? 'Payment Received (Jama)' : 'Credit Given (Udhaar)'} ·{' '}
                  {voiceReviewEntry.created_by_name || 'Kiku'}
                  {voiceReviewEntry.voice_transcript && <p className="mt-1">“{voiceReviewEntry.voice_transcript}”</p>}
                </div>
                <div>
                  <Label required>Correct amount (₹)</Label>
                  <Input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={voiceReviewAmount}
                    onChange={(event) => setVoiceReviewAmount(event.target.value)}
                  />
                </div>
                <div>
                  <Label>Bill details / notes</Label>
                  <textarea
                    rows={4}
                    value={voiceReviewNotes}
                    onChange={(event) => setVoiceReviewNotes(event.target.value)}
                    placeholder="Optional notes, items, or bill reference"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isRetail
                    ? 'Customer balance updates immediately once you confirm.'
                    : 'Customer balance changes only after you confirm. The entry will then appear in the Customer App ledger.'}
                </p>
                <Button className="w-full" disabled={busy} onClick={() => void confirmVoiceEntry()}>
                  {busy ? 'Verifying…' : 'Confirm & Mark Verified'}
                </Button>
              </div>
            );
          })()}
      </Modal>

      <ConfirmDialog
        open={!!deleteCustomer}
        title="Delete Customer"
        message={`Delete ${deleteCustomer ? (isRetail ? deleteCustomer.name : deleteCustomer.shop_name || deleteCustomer.name) : ''}? Their ledger history will be removed. This cannot be undone.`}
        onConfirm={async () => {
          if (!deleteCustomer) return;
          await supabase.from('wholesale_customers').delete().eq('id', deleteCustomer.id);
          show('Customer deleted');
          void load();
        }}
        onClose={() => setDeleteCustomer(null)}
      />
    </div>
  );
}
