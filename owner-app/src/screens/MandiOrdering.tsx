import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Warehouse,
  Plus,
  Copy,
  Check,
  Search,
  ShoppingCart,
  Truck,
  BookOpen,
  Phone,
  MessageCircle,
  MapPin,
  CheckCircle2,
  XCircle,
  QrCode,
  KeyRound,
  Minus,
  PackageCheck,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/context/AppContext';
import { useLanguage } from '@/context/LanguageContext';
import {
  Button,
  Input,
  Label,
  Select,
  Textarea,
  Card,
  Badge,
  MetricTile,
  MetricStrip,
  StatusPill,
  Modal,
  EmptyState,
  Spinner,
  useToast,
  AnimatedContent,
  ClickSpark,
  cn,
} from '@/components/ui';
import { DispatchTrackerCard } from '@/components/DispatchTrackerCard';
import { VoiceOrderButton } from '@/components/VoiceOrderButton';
import { formatINR, formatDateTime, waLink } from '@/lib/format';
import { buildUpiPaymentUri, generateQrDataUrl } from '@/services/payments';
import type {
  B2BMandiOrder,
  BuyerMandiWorkspace,
  ConnectedStoreSummary,
  InventoryItem,
  StoreConnection,
  TruckDispatch,
} from '@/lib/types';

type SubTab = 'catalog' | 'orders' | 'khata';

function unitRate(item: InventoryItem): number {
  return Number(item.wholesale_price) > 0 ? Number(item.wholesale_price) : Number(item.latest_price || 0);
}

export default function MandiOrdering() {
  const { store, isModuleEnabled } = useApp();
  const { t } = useLanguage();
  const { show, node: toastNode } = useToast();

  const [connLoading, setConnLoading] = useState(true);
  const [connections, setConnections] = useState<StoreConnection[]>([]);
  const [selectedMandiId, setSelectedMandiId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  // Connect Mandi modal
  const [connectOpen, setConnectOpen] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [previewMandi, setPreviewMandi] = useState<ConnectedStoreSummary | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [requestBusy, setRequestBusy] = useState(false);
  const [actingConnId, setActingConnId] = useState<string | null>(null);

  // Active Mandi Workspace
  const [wsLoading, setWsLoading] = useState(false);
  const [workspace, setWorkspace] = useState<BuyerMandiWorkspace | null>(null);
  const [subTab, setSubTab] = useState<SubTab>('catalog');

  // Catalog & Cart state
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [fulfillment, setFulfillment] = useState<'delivery' | 'pickup'>('delivery');
  const [orderNotes, setOrderNotes] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);
  const [recentOrderNum, setRecentOrderNum] = useState<string | null>(null);

  // Cash-in-Transit 4-digit OTP handover modal
  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [otpDispatchId, setOtpDispatchId] = useState('');
  const [otpDriverName, setOtpDriverName] = useState('');
  const [otpAmount, setOtpAmount] = useState('');
  const [otpNotes, setOtpNotes] = useState('');
  const [generatingOtp, setGeneratingOtp] = useState(false);
  const [directPaymentOpen, setDirectPaymentOpen] = useState(false);
  const [directPaymentAmount, setDirectPaymentAmount] = useState('');
  const [directPaymentMethod, setDirectPaymentMethod] = useState<'cash' | 'bank'>('cash');
  const [directPaymentNotes, setDirectPaymentNotes] = useState('');
  const [sendingDirectPayment, setSendingDirectPayment] = useState(false);
  const [freshOtpCode, setFreshOtpCode] = useState<string | null>(null);

  // Mandi UPI QR Modal
  const [upiQrOpen, setUpiQrOpen] = useState(false);
  const [upiQrDataUrl, setUpiQrDataUrl] = useState('');

  const loadConnections = useCallback(async () => {
    if (!store) return;
    setConnLoading(true);
    const { data, error } = await supabase.rpc('get_store_connections', {
      p_store_id: store.id,
    });
    setConnLoading(false);
    if (error) {
      show(error.message, true);
      return;
    }
    const list = Array.isArray(data) ? (data as StoreConnection[]) : [];
    setConnections(list);

    const firstApproved = list.find((c) => c.status === 'approved');
    setSelectedMandiId((prev) => {
      if (prev && list.some((c) => c.status === 'approved' && c.mandi_store_id === prev)) {
        return prev;
      }
      return firstApproved?.mandi_store_id ?? null;
    });
  }, [store]);

  const loadWorkspace = useCallback(
    async (mandiId: string) => {
      if (!store || !mandiId) return;
      setWsLoading(true);
      const { data, error } = await supabase.rpc('get_buyer_mandi_workspace', {
        p_buyer_store_id: store.id,
        p_mandi_store_id: mandiId,
      });
      setWsLoading(false);
      if (error) {
        show(error.message, true);
        setWorkspace(null);
        return;
      }
      setWorkspace(data as BuyerMandiWorkspace);
    },
    [store]
  );

  useEffect(() => {
    void loadConnections();
    if (!store) return;
    const ch = supabase
      .channel(`buyer-connections-${store.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'store_connections', filter: `buyer_store_id=eq.${store.id}` },
        () => void loadConnections()
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [store, loadConnections]);

  useEffect(() => {
    setCart({});
    setRecentOrderNum(null);
    setFreshOtpCode(null);
    if (selectedMandiId) {
      void loadWorkspace(selectedMandiId);
    } else {
      setWorkspace(null);
    }
  }, [selectedMandiId, loadWorkspace]);

  // Realtime updates for active Mandi workspace (orders, dispatches, cash_handovers)
  useEffect(() => {
    if (!store || !selectedMandiId) return;
    const ch = supabase
      .channel(`buyer-mandi-live-${store.id}-${selectedMandiId}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders', filter: `store_id=eq.${selectedMandiId}` },
        () => void loadWorkspace(selectedMandiId)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'truck_dispatches', filter: `store_id=eq.${selectedMandiId}` },
        () => void loadWorkspace(selectedMandiId)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'cash_handovers', filter: `store_id=eq.${selectedMandiId}` },
        () => void loadWorkspace(selectedMandiId)
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [store, selectedMandiId, loadWorkspace]);

  const approvedConnections = useMemo(
    () => connections.filter((c) => c.status === 'approved'),
    [connections]
  );
  const incomingInvites = useMemo(
    () => connections.filter((c) => c.status === 'pending' && c.initiated_by === 'mandi'),
    [connections]
  );
  const sentPending = useMemo(
    () => connections.filter((c) => c.status === 'pending' && c.initiated_by === 'buyer'),
    [connections]
  );

  const filteredItems = useMemo(() => {
    if (!workspace?.items) return [];
    const q = query.trim().toLowerCase();
    return workspace.items.filter((i) => {
      if (selectedCategory && i.category_id !== selectedCategory) return false;
      if (!q) return true;
      return (
        i.name.toLowerCase().includes(q) ||
        (i.brand || '').toLowerCase().includes(q)
      );
    });
  }, [workspace?.items, query, selectedCategory]);

  const cartLines = useMemo(() => {
    if (!workspace?.items) return [];
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([itemId, qty]) => {
        const item = workspace.items.find((i) => i.id === itemId);
        return item ? { item, quantity: qty, rate: unitRate(item), total: unitRate(item) * qty } : null;
      })
      .filter((x): x is { item: InventoryItem; quantity: number; rate: number; total: number } => x !== null);
  }, [cart, workspace?.items]);

  const cartTotalUnits = useMemo(
    () => cartLines.reduce((sum, l) => sum + l.quantity, 0),
    [cartLines]
  );
  const cartTotalAmount = useMemo(
    () => cartLines.reduce((sum, l) => sum + l.total, 0),
    [cartLines]
  );

  if (!store) return null;

  async function handleLookupMandi() {
    const clean = codeInput.trim().toUpperCase();
    if (!clean) return;
    setLookupBusy(true);
    setLookupError('');
    setPreviewMandi(null);
    const { data, error } = await supabase.rpc('find_store_by_code', {
      p_store_code: clean,
    });
    setLookupBusy(false);
    if (error) {
      setLookupError(error.message);
      return;
    }
    if (!data) {
      setLookupError(`No active store found with ID "${clean}".`);
      return;
    }
    const found = data as ConnectedStoreSummary;
    if (found.id === store!.id) {
      setLookupError('You cannot connect your own store.');
      return;
    }
    if (found.store_type !== 'mandi') {
      setLookupError(`"${found.shop_name}" is a ${found.store_type.toUpperCase()} store. Please enter a Distributor Store ID.`);
      return;
    }
    setPreviewMandi(found);
  }

  async function handleSendRequest() {
    const clean = codeInput.trim().toUpperCase();
    if (!clean) return show('Enter Distributor Store ID', true);
    setRequestBusy(true);
    const { error } = await supabase.rpc('request_store_connection', {
      p_caller_store_id: store!.id,
      p_target_store_code: clean,
    });
    setRequestBusy(false);
    if (error) return show(error.message, true);
    show('Link request sent to Distributor!');
    setConnectOpen(false);
    setCodeInput('');
    setPreviewMandi(null);
    setLookupError('');
    await loadConnections();
  }

  async function handleRespond(connectionId: string, action: 'approved' | 'rejected') {
    setActingConnId(connectionId);
    const { error } = await supabase.rpc('respond_store_connection', {
      p_caller_store_id: store!.id,
      p_connection_id: connectionId,
      p_action: action,
    });
    setActingConnId(null);
    if (error) return show(error.message, true);
    show(action === 'approved' ? 'Connected to Distributor!' : 'Request updated');
    await loadConnections();
  }

  function updateCartQty(itemId: string, delta: number) {
    setCart((prev) => {
      const nextVal = Math.max(0, (prev[itemId] ?? 0) + delta);
      if (nextVal <= 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: nextVal };
    });
  }

  function setCartQtyExact(itemId: string, val: number) {
    setCart((prev) => {
      if (val <= 0 || Number.isNaN(val)) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: Math.floor(val) };
    });
  }

  async function handlePlaceOrder() {
    if (!selectedMandiId || cartLines.length === 0) return;
    setPlacingOrder(true);
    const payload = cartLines.map((l) => ({ item_id: l.item.id, quantity: l.quantity }));
    const { data, error } = await supabase.rpc('place_b2b_mandi_order', {
      p_buyer_store_id: store!.id,
      p_mandi_store_id: selectedMandiId,
      p_items: payload,
      p_fulfillment_type: fulfillment,
      p_notes: orderNotes.trim() || null,
    });
    setPlacingOrder(false);
    if (error) return show(error.message, true);

    const res = data as { order_number?: string } | null;
    setRecentOrderNum(res?.order_number ?? 'Placed');
    setCart({});
    setOrderNotes('');
    setCheckoutOpen(false);
    setSubTab('orders');
    show(`Order ${res?.order_number ?? ''} sent to Distributor!`);
    await loadWorkspace(selectedMandiId);
  }

  function openHandoverOtpModal(dispatch?: TruckDispatch) {
    setOtpDispatchId(dispatch?.id ?? '');
    setOtpDriverName(dispatch?.driver_name ?? '');
    setOtpAmount('');
    setOtpNotes('');
    setFreshOtpCode(null);
    setOtpModalOpen(true);
  }

  async function handleCreateCashOtp() {
    if (!selectedMandiId) return;
    const amt = Number(otpAmount);
    if (!amt || amt <= 0) return show('Enter cash amount greater than zero', true);
    setGeneratingOtp(true);
    const { data, error } = await supabase.rpc('create_b2b_cash_handover_otp', {
      p_buyer_store_id: store!.id,
      p_mandi_store_id: selectedMandiId,
      p_dispatch_id: otpDispatchId || null,
      p_driver_name: otpDriverName.trim(),
      p_amount: amt,
      p_notes: otpNotes.trim() || null,
    });
    setGeneratingOtp(false);
    if (error) return show(error.message, true);

    const created = data as { otp_code?: string } | null;
    setFreshOtpCode(created?.otp_code ?? null);
    show('4-Digit Cash OTP generated! Share it with the driver.');
    await loadWorkspace(selectedMandiId);
  }

  async function handleOpenUpiPay() {
    if (!workspace?.mandi_store?.upi_id) return;
    const due = Math.max(0, Number(workspace.customer_account?.current_khata_balance || 0));
    const uri = buildUpiPaymentUri({
      upiId: workspace.mandi_store.upi_id,
      payeeName: workspace.mandi_store.shop_name,
      amount: due > 0 ? due : undefined,
      note: `${store!.shop_name} Ledger Payment`,
    });
    const qr = await generateQrDataUrl(uri);
    setUpiQrDataUrl(qr);
    setUpiQrOpen(true);
  }

  async function submitDirectPaymentReport() {
    if (!store || !selectedMandiId || !mandi) return;
    const amount = Number(directPaymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) return show('Enter a valid payment amount', true);
    if (dueBalance <= 0) return show('There is no outstanding Distributor balance to report a payment against', true);
    if (amount > dueBalance) return show('Payment report cannot exceed the current ledger balance', true);
    setSendingDirectPayment(true);
    const { error } = await supabase.rpc('request_buyer_direct_payment', {
      p_buyer_store_id: store.id,
      p_mandi_store_id: selectedMandiId,
      p_amount: amount,
      p_payment_method: directPaymentMethod,
      p_notes: directPaymentNotes.trim() || null,
    });
    setSendingDirectPayment(false);
    if (error) return show(error.message, true);
    const phone = (mandi.whatsapp_number || mandi.phone || '').replace(/\D/g, '');
    const message = `${directPaymentMethod === 'cash' ? 'Cash' : 'Bank'} payment report: ${store.shop_name} (${store.store_code}) paid ₹${amount.toLocaleString('en-IN')} toward its ledger. ${directPaymentNotes.trim() ? `Note: ${directPaymentNotes.trim()}. ` : ''}Please confirm it in your VyaparFlow app so both Khata balances stay in sync.`;
    if (phone) window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
    setDirectPaymentOpen(false);
    setDirectPaymentAmount('');
    setDirectPaymentNotes('');
    show('Payment report saved. Distributor confirmation is pending.');
  }

  function copyOwnId() {
    void navigator.clipboard.writeText(store!.store_code);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1500);
    show('Store ID copied!');
  }

  const mandi = workspace?.mandi_store;
  const truckDispatchEnabled = mandi?.enabled_modules?.truck_dispatch === true;
  const dueBalance = Number(workspace?.customer_account?.current_khata_balance || 0);
  const upiHref = mandi?.upi_id
    ? buildUpiPaymentUri({
        upiId: mandi.upi_id,
        payeeName: mandi.shop_name,
        amount: dueBalance > 0 ? dueBalance : undefined,
        note: `${store.shop_name} (${store.store_code})`,
      })
    : '';

  return (
    <div className="space-y-4 pb-16">
      {toastNode}

      {/* Metric strip — live distributor trade snapshot */}
      <MetricStrip>
        <MetricTile label="Linked Distributors" value={String(approvedConnections.length)} icon={<Warehouse size={14} />} tone="teal" />
        <MetricTile label="Pending Invites" value={String(incomingInvites.length)} icon={<Clock size={14} />} tone="amber" />
        <MetricTile label="Open B2B Orders" value={String(workspace?.orders.filter((o) => !['delivered', 'cancelled'].includes(o.status)).length ?? 0)} icon={<ShoppingCart size={14} />} tone="blue" />
        <MetricTile label="Ledger Due" value={formatINR(dueBalance)} icon={<BookOpen size={14} />} tone="red" />
      </MetricStrip>

      {/* Top Store ID & + Connect Mandi */}
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Your Store ID</p>
          <div className="flex items-center gap-2 mt-0.5">
            <span className="text-lg font-extrabold font-mono text-slate-900 dark:text-slate-100">
              {store.store_code}
            </span>
            <button
              type="button"
              onClick={copyOwnId}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-teal-700"
              title="Copy Store ID"
            >
              {copiedId ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}
            </button>
          </div>
        </div>
        <Button
          onClick={() => {
            setCodeInput('');
            setPreviewMandi(null);
            setLookupError('');
            setConnectOpen(true);
          }}
          className="min-h-[48px] px-4 bg-brand text-white font-bold shadow-sm tactile-btn"
        >
          <Plus size={17} /> Connect Distributor
        </Button>
      </Card>

      {/* Incoming Mandi Invites */}
      {incomingInvites.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400">
            Distributor Link Invites ({incomingInvites.length})
          </h3>
          {incomingInvites.map((c) => {
            const m = c.mandi_store;
            return (
              <Card
                key={c.id}
                className="p-4 border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/30 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-slate-900 dark:text-slate-100">{m?.shop_name}</span>
                    <Badge tone="teal">Distributor</Badge>
                    <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                      {m?.store_code}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    {[m?.market_yard, m?.gala_number, m?.city].filter(Boolean).join(' · ') || m?.owner_name}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => void handleRespond(c.id, 'rejected')}
                    disabled={actingConnId === c.id}
                    className="min-h-[44px] text-rose-700"
                  >
                    <XCircle size={15} /> Decline
                  </Button>
                  <ClickSpark sparkColor="#10b981">
                    <Button
                      onClick={() => void handleRespond(c.id, 'approved')}
                      disabled={actingConnId === c.id}
                      className="min-h-[44px] bg-brand text-white font-bold"
                    >
                      <CheckCircle2 size={15} /> Approve
                    </Button>
                  </ClickSpark>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Pending Outgoing Requests */}
      {sentPending.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {sentPending.map((c) => (
            <div
              key={c.id}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
            >
              <Clock size={13} className="text-amber-600" />
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                Waiting: {c.mandi_store?.shop_name} ({c.mandi_store?.store_code})
              </span>
              <button
                type="button"
                onClick={() => void handleRespond(c.id, 'rejected')}
                disabled={actingConnId === c.id}
                className="text-slate-400 hover:text-rose-600 font-bold ml-1"
                title="Cancel request"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      {connLoading ? (
        <Spinner label="Loading linked distributors…" />
      ) : approvedConnections.length === 0 ? (
        <EmptyState
          icon={<Warehouse size={36} />}
          title="No distributors connected yet"
          message='Click "+ Connect Distributor" and enter a Distributor Store ID (e.g. KRN-XXXXXX) to browse rates, place B2B stock orders, track dispatch, and view your Credit Ledger.'
        />
      ) : (
        <>
          {/* Switcher Pills for Connected Mandis */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {approvedConnections.map((c) => {
              const m = c.mandi_store;
              if (!m) return null;
              const active = m.id === selectedMandiId;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedMandiId(m.id)}
                  className={cn(
                    'min-h-[44px] shrink-0 rounded-xl px-4 py-2 text-left border transition-all active:scale-[0.98]',
                    active
                      ? 'bg-brand text-white border-transparent shadow-sm'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-teal-400'
                  )}
                >
                  <div className="text-sm font-bold leading-tight">{m.shop_name}</div>
                  <div className={cn('text-[10px] font-mono', active ? 'text-white/80' : 'text-slate-400')}>
                    {m.store_code} {m.city ? `· ${m.city}` : ''}
                  </div>
                </button>
              );
            })}
          </div>

          {wsLoading || !workspace || !mandi ? (
            <Spinner label="Loading distributor workspace…" />
          ) : (
            <div className="space-y-4">
              {/* Selected Distributor Profile Strip */}
              <Card className="p-4 flex flex-wrap items-center justify-between gap-3 bg-[#FAF9F6] dark:bg-slate-900">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">{mandi.shop_name}</h2>
                    <Badge tone="teal">Verified Distributor</Badge>
                    <span className="text-xs font-mono font-bold text-slate-500">{mandi.store_code}</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {mandi.owner_name}
                    {[mandi.gala_number ? `Unit ${mandi.gala_number}` : '', mandi.market_yard, mandi.city, mandi.state]
                      .filter(Boolean)
                      .join(', ')
                      ? ` · ${[mandi.gala_number ? `Unit ${mandi.gala_number}` : '', mandi.market_yard, mandi.city, mandi.state].filter(Boolean).join(', ')}`
                      : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a href={`tel:+91${mandi.phone}`}>
                    <Button variant="secondary" className="!py-1.5 !px-3 text-xs">
                      <Phone size={13} /> Call
                    </Button>
                  </a>
                  <a
                    href={waLink(
                      mandi.whatsapp_number || mandi.phone,
                      `Hello ${mandi.owner_name}, query from ${store.shop_name} (${store.store_code}).`
                    )}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Button variant="secondary" className="!py-1.5 !px-3 text-xs text-emerald-700">
                      <MessageCircle size={13} /> WhatsApp
                    </Button>
                  </a>
                  {mandi.maps_url && (
                    <a href={mandi.maps_url} target="_blank" rel="noreferrer">
                      <Button variant="secondary" className="!py-1.5 !px-3 text-xs">
                        <MapPin size={13} /> Map
                      </Button>
                    </a>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() => void loadWorkspace(mandi.id)}
                    className="!p-2 text-slate-500"
                    title="Refresh distributor data"
                  >
                    <RefreshCw size={15} />
                  </Button>
                </div>
              </Card>

              {/* 3 Workspace Sub-Tabs */}
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'catalog' as SubTab, label: 'Catalog & Cart', icon: ShoppingCart, badge: cartTotalUnits > 0 ? cartTotalUnits : undefined },
                  { id: 'orders' as SubTab, label: 'Orders & Track', icon: Truck, badge: workspace.orders.filter((o) => !['delivered', 'cancelled'].includes(o.status)).length || undefined },
                  { id: 'khata' as SubTab, label: 'Credit Ledger', icon: BookOpen, badge: dueBalance > 0 ? formatINR(dueBalance) : undefined },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = subTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSubTab(tab.id)}
                      className={cn(
                        'min-h-[48px] rounded-xl px-2.5 py-2 border text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-all',
                        active
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-teal-800 dark:text-teal-300 border-teal-600/40 shadow-2xs'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                      )}
                    >
                      <Icon size={15} className="shrink-0" />
                      <span className="truncate">{tab.label}</span>
                      {tab.badge !== undefined && (
                        <span className="rounded-full bg-brand text-white text-[10px] px-1.5 py-0.5 font-extrabold">
                          {tab.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* SUB-TAB 1: CATALOG & CART */}
              {subTab === 'catalog' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2 items-center">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <Input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={`Search items in ${mandi.shop_name}…`}
                        className="pl-9"
                      />
                    </div>
                    {isModuleEnabled('voice_order') && (
                      <VoiceOrderButton compact onTranscript={(txt) => setQuery(txt)} />
                    )}
                  </div>

                  {workspace.categories.length > 0 && (
                    <div className="flex gap-1.5 overflow-x-auto pb-1">
                      <button
                        type="button"
                        onClick={() => setSelectedCategory('')}
                        className={cn(
                          'px-3 py-1.5 rounded-full text-xs font-bold shrink-0 border',
                          !selectedCategory
                            ? 'bg-brand text-white border-transparent'
                            : 'bg-white dark:bg-slate-900 text-slate-600 border-slate-200 dark:border-slate-800'
                        )}
                      >
                        All ({workspace.items.length})
                      </button>
                      {workspace.categories.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setSelectedCategory(cat.id)}
                          className={cn(
                            'px-3 py-1.5 rounded-full text-xs font-bold shrink-0 border',
                            selectedCategory === cat.id
                              ? 'bg-brand text-white border-transparent'
                              : 'bg-white dark:bg-slate-900 text-slate-600 border-slate-200 dark:border-slate-800'
                          )}
                        >
                          {cat.name}
                        </button>
                      ))}
                    </div>
                  )}

                  {filteredItems.length === 0 ? (
                    <EmptyState
                      icon={<ShoppingCart size={32} />}
                      title="No products listed yet"
                      message="Ask this distributor to make items visible to buyers in their Inventory."
                    />
                  ) : (
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {filteredItems.map((item, idx) => {
                        const rate = unitRate(item);
                        const qty = cart[item.id] ?? 0;
                        const outOfStock = item.current_stock <= 0;
                        return (
                          <AnimatedContent key={item.id} index={idx}>
                            <Card className="p-4 flex flex-col justify-between gap-3 h-full">
                              <div>
                                <div className="flex items-start justify-between gap-2">
                                  <h4 className="font-bold text-slate-900 dark:text-slate-100 leading-snug">
                                    {item.name}
                                  </h4>
                                  <Badge tone={outOfStock ? 'red' : item.current_stock <= item.low_stock_threshold ? 'amber' : 'green'}>
                                    {outOfStock ? 'Out of stock' : `${item.current_stock} ${item.unit_type}`}
                                  </Badge>
                                </div>
                                <p className="text-xs text-slate-500 mt-1">
                                  {item.brand ? `${item.brand} · ` : ''}
                                  {item.unit_value} {item.metric} / {item.unit_type}
                                </p>
                              </div>

                              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                <div>
                                  <div className="text-base font-extrabold text-teal-800 dark:text-teal-300 tabular-nums">
                                    {formatINR(rate)}
                                  </div>
                                  <div className="text-[10px] text-slate-400">per {item.unit_type}</div>
                                </div>

                                {qty === 0 ? (
                                  <Button
                                    onClick={() => updateCartQty(item.id, 1)}
                                    disabled={outOfStock}
                                    className="min-h-[42px] px-4 bg-brand text-white text-xs font-bold"
                                  >
                                    <Plus size={14} /> Add
                                  </Button>
                                ) : (
                                  <div className="flex items-center gap-1 rounded-xl border border-teal-600/30 bg-teal-50/70 dark:bg-teal-950/40 p-1">
                                    <button
                                      type="button"
                                      onClick={() => updateCartQty(item.id, -1)}
                                      className="h-8 w-8 rounded-lg bg-white dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 font-bold"
                                    >
                                      <Minus size={14} />
                                    </button>
                                    <input
                                      type="number"
                                      min={1}
                                      value={qty}
                                      onChange={(e) => setCartQtyExact(item.id, Number(e.target.value))}
                                      className="w-11 text-center text-sm font-extrabold bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => updateCartQty(item.id, 1)}
                                      className="h-8 w-8 rounded-lg bg-brand text-white flex items-center justify-center font-bold"
                                    >
                                      <Plus size={14} />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </Card>
                          </AnimatedContent>
                        );
                      })}
                    </div>
                  )}

                  {/* Sticky Cart Checkout Bar */}
                  {cartLines.length > 0 && (
                    <Card className="p-4 border-teal-600/35 bg-emerald-50/90 dark:bg-emerald-950/70 sticky bottom-20 lg:bottom-4 z-10 shadow-xl flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-teal-800 dark:text-teal-300">
                          {cartLines.length} items ({cartTotalUnits} units)
                        </p>
                        <p className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
                          {formatINR(cartTotalAmount)}
                        </p>
                      </div>
                      <Button
                        onClick={() => setCheckoutOpen(true)}
                        className="min-h-[48px] px-5 bg-brand text-white font-bold shadow-sm tactile-btn"
                      >
                        <ShoppingCart size={16} /> Review & Place Order
                      </Button>
                    </Card>
                  )}
                </div>
              )}

              {/* SUB-TAB 2: ORDERS & LIVE TRUCK TRACKING */}
              {subTab === 'orders' && (
                <div className="space-y-4">
                  {recentOrderNum && (
                    <Card className="p-4 border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 flex items-center gap-3">
                      <PackageCheck size={24} className="text-emerald-600 shrink-0" />
                      <div>
                        <p className="text-sm font-extrabold text-emerald-900 dark:text-emerald-200">
                          Order #{recentOrderNum} sent to {mandi.shop_name}!
                        </p>
                        <p className="text-xs text-emerald-700 dark:text-emerald-300">
                          The distributor can now review this inside their Orders tab.
                        </p>
                      </div>
                    </Card>
                  )}

                  {/* Cash Handover to Driver Action Banner */}
                  {truckDispatchEnabled && <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <KeyRound size={16} className="text-amber-600" />
                        {t('otp.title')}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Handing cash to the driver? Generate a 4-digit OTP so the supplier confirms and credits your ledger.
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      onClick={() => openHandoverOtpModal()}
                      className="min-h-[44px] font-bold"
                    >
                      <KeyRound size={15} /> {t('otp.giveCash')}
                    </Button>
                  </Card>}

                  {/* Cash Handover OTP Records */}
                  {truckDispatchEnabled && workspace.cash_handovers.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Cash Handover OTP History
                      </h3>
                      <div className="grid sm:grid-cols-2 gap-2.5">
                        {workspace.cash_handovers.map((ch) => (
                          <Card key={ch.id} className="p-3.5 flex items-center justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                                  {formatINR(ch.amount)}
                                </span>
                                <Badge tone={ch.status === 'received_by_owner' ? 'green' : ch.status === 'disputed' ? 'red' : 'amber'}>
                                  {ch.status === 'received_by_owner'
                                    ? t('otp.confirmedStatus')
                                    : ch.status === 'disputed'
                                    ? t('otp.disputedStatus')
                                    : t('otp.pendingStatus')}
                                </Badge>
                              </div>
                              <p className="text-xs text-slate-500 mt-0.5">
                                Driver: {ch.driver_name} · {formatDateTime(ch.created_at)}
                              </p>
                            </div>
                            <div className="text-right">
                              <span className="text-[10px] uppercase text-slate-400 block">OTP</span>
                              <span className="font-mono text-lg font-black tracking-widest text-teal-800 dark:text-teal-300">
                                {ch.otp_code}
                              </span>
                            </div>
                          </Card>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Truck Dispatches */}
                  {truckDispatchEnabled && workspace.dispatches.length > 0 && (
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Live Dispatches ({workspace.dispatches.length})
                      </h3>
                      {workspace.dispatches.map((d) => (
                        <div key={d.id} className="space-y-2">
                          <DispatchTrackerCard dispatch={d} />
                          <div className="flex justify-end">
                            <Button
                              variant="secondary"
                              onClick={() => openHandoverOtpModal(d)}
                              className="!py-1.5 !px-3 text-xs font-bold"
                            >
                              <KeyRound size={13} /> Log Cash to {d.driver_name || 'Driver'}
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* B2B Orders History */}
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Orders Placed at {mandi.shop_name} ({workspace.orders.length})
                    </h3>
                    {workspace.orders.length === 0 ? (
                      <EmptyState
                        icon={<ShoppingCart size={30} />}
                        title="No orders with this distributor yet"
                        message="Switch to Catalog & Cart to place your first stock order."
                      />
                    ) : (
                      workspace.orders.map((o: B2BMandiOrder, idx) => (
                        <AnimatedContent key={o.id} index={idx}>
                          <Card className="border-l-2 border-l-amber-400 p-4 space-y-2">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-bold text-slate-900 dark:text-slate-100">{o.order_number}</span>
                                  <StatusPill tone={o.status === 'delivered' ? 'green' : o.status === 'cancelled' ? 'red' : 'teal'} dot>
                                    {o.status.replace(/_/g, ' ')}
                                  </StatusPill>
                                  <Badge tone="slate">{o.fulfillment_type === 'pickup' ? 'Self-Pickup' : 'Delivery'}</Badge>
                                </div>
                                <p className="text-xs text-slate-500 mt-0.5">{formatDateTime(o.created_at)}</p>
                              </div>
                              <p className="text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                                {formatINR(o.final_total)}
                              </p>
                            </div>
                            {o.items && o.items.length > 0 && (
                              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-2.5 text-xs space-y-1">
                                {o.items.map((li) => (
                                  <div key={li.id} className="flex justify-between gap-2 text-slate-700 dark:text-slate-200">
                                    <span>
                                      {li.item_name_snapshot} × <strong>{li.quantity}</strong>
                                    </span>
                                    <span className="font-semibold tabular-nums">{formatINR(li.line_total)}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </Card>
                        </AnimatedContent>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* SUB-TAB 3: MANDI KHATA PASSBOOK (READ-ONLY) */}
              {subTab === 'khata' && (
                <div className="space-y-4">
                  <Card className="p-5 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium text-slate-500">Current Ledger Balance Due</p>
                      <p className={cn('text-3xl font-black tabular-nums mt-0.5', dueBalance > 0 ? 'text-rose-600' : 'text-emerald-600')}>
                        {formatINR(dueBalance)}
                      </p>
                      {workspace.customer_account?.credit_limit ? (
                        <p className="text-xs text-slate-400 mt-1">
                          Credit Limit: {formatINR(workspace.customer_account.credit_limit)}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {mandi.upi_id ? (
                        <>
                        <a href={upiHref}>
                          <Button className="min-h-[48px] px-4 bg-brand text-white font-bold">
                            Pay via UPI App
                          </Button>
                        </a>
                        <Button variant="secondary" onClick={() => void handleOpenUpiPay()} className="min-h-[48px]">
                          <QrCode size={16} /> Show UPI QR
                        </Button>
                        </>
                      ) : <p className="text-xs text-slate-500">This Distributor has not added a UPI ID yet.</p>}
                      {dueBalance > 0 && <Button variant="secondary" onClick={() => { setDirectPaymentAmount(dueBalance.toFixed(2)); setDirectPaymentOpen(true); }} className="min-h-[48px] font-bold">
                        Record Cash / Bank Payment (Notify Distributor)
                      </Button>}
                    </div>
                  </Card>

                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Read-Only Ledger
                    </h3>
                    {workspace.khata_transactions.length === 0 ? (
                      <EmptyState
                        icon={<BookOpen size={30} />}
                        title="No ledger entries yet"
                        message="Credit bills and payments recorded by this distributor will appear here."
                      />
                    ) : (
                      <Card className="divide-y divide-slate-100 dark:divide-slate-800">
                        {workspace.khata_transactions.map((kt) => {
                          const isCredit = kt.type === 'credit_payment';
                          return (
                            <div key={kt.id} className="p-3.5 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <Badge tone={isCredit ? 'green' : 'amber'}>
                                    {isCredit ? 'Payment Credit' : kt.type === 'debit_order' ? 'Order Debit' : 'Manual Debit'}
                                  </Badge>
                                  {kt.payment_mode && (
                                    <span className="text-[11px] font-semibold uppercase text-slate-400">
                                      {kt.payment_mode}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-slate-500 mt-1 truncate">
                                  {kt.notes || 'Ledger entry'} · {formatDateTime(kt.created_at)}
                                </p>
                              </div>
                              <div className="text-right shrink-0">
                                <div className={cn('text-sm font-extrabold tabular-nums', isCredit ? 'text-emerald-600' : 'text-rose-600')}>
                                  {isCredit ? '-' : '+'}{formatINR(kt.amount)}
                                </div>
                                <div className="text-[11px] text-slate-400 tabular-nums">
                                  Bal: {formatINR(kt.balance_after)}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </Card>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Connect Mandi Modal */}
      <Modal open={connectOpen} onClose={() => setConnectOpen(false)} title="Connect to a Distributor">
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            Enter the Distributor&apos;s Store ID (e.g., <span className="font-mono font-bold">KRN-XXXXXX</span>) to send a connection request.
          </p>
          <div className="flex gap-2">
            <div className="flex-1">
              <Label required>Distributor Store ID</Label>
              <Input
                placeholder="e.g. KRN-XXXXXX"
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value.toUpperCase());
                  setPreviewMandi(null);
                  setLookupError('');
                }}
                onKeyDown={(e) => e.key === 'Enter' && void handleLookupMandi()}
                className="font-mono uppercase"
              />
            </div>
            <div className="pt-6">
              <Button
                type="button"
                variant="secondary"
                onClick={() => void handleLookupMandi()}
                disabled={lookupBusy || !codeInput.trim()}
                className="min-h-[42px]"
              >
                {lookupBusy ? 'Checking…' : 'Lookup'}
              </Button>
            </div>
          </div>

          {lookupError && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
              {lookupError}
            </div>
          )}

          {previewMandi && (
            <div className="rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/50 dark:bg-teal-950/30 p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900 dark:text-slate-100">{previewMandi.shop_name}</span>
                <Badge tone="teal">Distributor</Badge>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Owner: {previewMandi.owner_name} · Code: <span className="font-mono font-bold">{previewMandi.store_code}</span>
              </p>
              {(previewMandi.market_yard || previewMandi.gala_number || previewMandi.city) && (
                <p className="text-xs text-slate-500">
                  {[previewMandi.gala_number ? `Unit ${previewMandi.gala_number}` : '', previewMandi.market_yard, previewMandi.city].filter(Boolean).join(', ')}
                </p>
              )}
            </div>
          )}

          <div className="flex gap-2 justify-end pt-2">
            <Button variant="secondary" onClick={() => setConnectOpen(false)}>Cancel</Button>
            <ClickSpark sparkColor="#10b981">
              <Button
                onClick={() => void handleSendRequest()}
                disabled={requestBusy || !codeInput.trim()}
                className="min-h-[48px] px-5 bg-brand text-white font-bold"
              >
                {requestBusy ? 'Sending…' : 'Send Link Request'}
              </Button>
            </ClickSpark>
          </div>
        </div>
      </Modal>

      {/* Review & Place B2B Order Modal */}
      <Modal open={checkoutOpen} onClose={() => setCheckoutOpen(false)} title={`Place Stock Order — ${mandi?.shop_name ?? ''}`}>
        <div className="space-y-4">
          <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 max-h-56 overflow-y-auto">
            {cartLines.map((l) => (
              <div key={l.item.id} className="p-3 flex items-center justify-between gap-2 text-sm">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{l.item.name}</p>
                  <p className="text-xs text-slate-500">{l.quantity} {l.item.unit_type} × {formatINR(l.rate)}</p>
                </div>
                <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{formatINR(l.total)}</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setFulfillment('delivery')}
              className={cn(
                'min-h-[44px] rounded-xl border text-xs font-bold',
                fulfillment === 'delivery'
                  ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600'
              )}
            >
              Truck Delivery
            </button>
            <button
              type="button"
              onClick={() => setFulfillment('pickup')}
              className={cn(
                'min-h-[44px] rounded-xl border text-xs font-bold',
                fulfillment === 'pickup'
                  ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600'
              )}
            >
              Self Pickup
            </button>
          </div>

          <div>
            <Label>Order Notes (Optional)</Label>
            <Textarea
              rows={2}
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="e.g. Morning tempo load, good quality grading…"
            />
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <span className="text-xs text-slate-500 block">Order Total</span>
              <span className="text-xl font-black text-slate-900 dark:text-slate-100 tabular-nums">
                {formatINR(cartTotalAmount)}
              </span>
            </div>
            <ClickSpark sparkColor="#10b981">
              <Button
                onClick={() => void handlePlaceOrder()}
                disabled={placingOrder}
                className="min-h-[48px] px-6 bg-brand text-white font-bold"
              >
                {placingOrder ? 'Placing…' : t('cta.placeOrder')}
              </Button>
            </ClickSpark>
          </div>
        </div>
      </Modal>

      {/* Cash Handover OTP Modal */}
      {truckDispatchEnabled && <Modal open={otpModalOpen} onClose={() => setOtpModalOpen(false)} title={t('otp.title')}>
        {freshOtpCode ? (
          <div className="space-y-4 text-center py-2">
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">{t('otp.generatedTitle')}</p>
            <div className="mx-auto max-w-[220px] rounded-2xl bg-teal-50 dark:bg-teal-950/50 border-2 border-teal-600 py-4 px-6">
              <span className="font-mono text-4xl font-black tracking-[0.25em] text-teal-800 dark:text-teal-300">
                {freshOtpCode}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Show or message this 4-digit OTP. When the distributor enters it after receiving cash, your ledger updates automatically.
            </p>
            <Button onClick={() => setOtpModalOpen(false)} className="w-full min-h-[48px] bg-brand text-white font-bold">
              Done
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {workspace?.dispatches.length ? (
              <div>
                <Label>Link to Dispatch (Optional)</Label>
                <Select
                  value={otpDispatchId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setOtpDispatchId(id);
                    const found = workspace.dispatches.find((d) => d.id === id);
                    if (found?.driver_name) setOtpDriverName(found.driver_name);
                  }}
                >
                  <option value="">General cash handover</option>
                  {workspace.dispatches.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.driver_name || 'Driver'} · {d.bora_count} Units ({d.order_number || d.status})
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}
            <div>
              <Label required>Cash Amount Handed Over (₹)</Label>
              <Input
                type="number"
                inputMode="decimal"
                placeholder="e.g. 25000"
                value={otpAmount}
                onChange={(e) => setOtpAmount(e.target.value)}
              />
            </div>
            <div>
              <Label required>Driver Name</Label>
              <Input
                placeholder="e.g. Ramesh Driver"
                value={otpDriverName}
                onChange={(e) => setOtpDriverName(e.target.value)}
              />
            </div>
            <div>
              <Label>Notes (Optional)</Label>
              <Input
                placeholder="e.g. Part payment against last bill"
                value={otpNotes}
                onChange={(e) => setOtpNotes(e.target.value)}
              />
            </div>
            <div className="pt-2 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setOtpModalOpen(false)}>Cancel</Button>
              <ClickSpark sparkColor="#10b981">
                <Button
                  onClick={() => void handleCreateCashOtp()}
                  disabled={generatingOtp}
                  className="min-h-[48px] px-5 bg-brand text-white font-bold"
                >
                  {generatingOtp ? 'Generating…' : 'Generate 4-Digit OTP'}
                </Button>
              </ClickSpark>
            </div>
          </div>
        )}
      </Modal>}

      {/* UPI QR Pay Modal */}
      <Modal open={upiQrOpen} onClose={() => setUpiQrOpen(false)} title={`Pay ${mandi?.shop_name ?? ''} via UPI`}>
        <div className="space-y-4 text-center py-2">
          {dueBalance > 0 && (
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
              Balance Due: <span className="text-rose-600">{formatINR(dueBalance)}</span>
            </p>
          )}
          {upiQrDataUrl && (
            <img src={upiQrDataUrl} alt="Distributor UPI QR" className="mx-auto w-56 h-56 object-contain rounded-xl border border-slate-200 p-2 bg-white" />
          )}
          <p className="text-xs font-mono font-bold text-slate-600 dark:text-slate-300">UPI ID: {mandi?.upi_id}</p>
          {upiHref && (
            <a href={upiHref} className="block">
              <Button className="w-full min-h-[48px] bg-brand text-white font-bold">Open UPI App to Pay</Button>
            </a>
          )}
        </div>
      </Modal>

      <Modal open={directPaymentOpen} onClose={() => setDirectPaymentOpen(false)} title="Record Cash / Bank Payment">
        <div className="space-y-3">
          <p className="text-xs text-slate-500">This saves a pending payment report and notifies the connected Distributor owner. Your ledger changes only after they confirm it.</p>
          <div>
            <Label required>Amount (₹)</Label>
            <Input type="number" min="0.01" step="0.01" inputMode="decimal" value={directPaymentAmount} onChange={(event) => setDirectPaymentAmount(event.target.value)} placeholder="Enter amount" />
          </div>
          <div>
            <Label required>Payment method</Label>
            <Select value={directPaymentMethod} onChange={(event) => setDirectPaymentMethod(event.target.value as 'cash' | 'bank')}>
              <option value="cash">Cash</option>
              <option value="bank">Bank transfer</option>
            </Select>
          </div>
          <div>
            <Label>Reference / note (optional)</Label>
            <Textarea value={directPaymentNotes} onChange={(event) => setDirectPaymentNotes(event.target.value)} placeholder="e.g. Paid at counter or UTR reference" rows={3} />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={() => setDirectPaymentOpen(false)}>Cancel</Button>
            <Button onClick={() => void submitDirectPaymentReport()} loading={sendingDirectPayment} disabled={sendingDirectPayment} className="bg-brand text-white">Send payment report</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
