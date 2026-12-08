import { useState, useEffect, useMemo } from 'react';
import type { FormEvent } from 'react';
import {
  CreditCard,
  QrCode,
  Copy,
  Check,
  FileDown,
  ArrowUpRight,
  ArrowDownLeft,
  ChevronRight,
  User,
  Store,
  Phone,
  LogOut,
  Globe,
  Calendar,
  AlertCircle,
  Clock,
  Zap,
  Download,
  ExternalLink,
  CheckCircle2,
  ShieldCheck,
  RefreshCw,
  X,
  Sparkles,
  KeyRound,
  Truck,
  MessageCircle,
  QrCode as QrIcon,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import { supabase } from '@/lib/supabase';
import { formatINR, formatDateTime, upiPayLink, telLink, waLink } from '@/lib/format';
import { t } from '@/lib/i18n';
import { generateCustomerKhataPDF } from '@/lib/pdf';
import { Button, Card, Badge, Modal, EmptyState, Spinner, useToast, CountUp, ClickSpark, cn } from '@/components/ui';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { CelebrationCheck } from '@/components/CelebrationCheck';
import { DigitalPedhiCardModal } from '@/components/DigitalPedhiCardModal';
import { buildCashHandoverWhatsAppText, sendWhatsAppMessage } from '@/services/whatsapp';
import { playNotificationChime } from '@/services/notifications';
import type {
  KhataTransaction,
  Order,
  OrderItem,
  StoreUser,
  StorePaymentMode,
  PaymentTransaction,
  TruckDispatch,
  CashHandover,
} from '@/lib/types';

interface KhataScreenProps {
  onOpenOrderFromKhata: (orderId: string) => void;
}

export function KhataScreen({ onOpenOrderFromKhata }: KhataScreenProps) {
  const { customer, store, lang, signOut, refresh, isModuleEnabled } = useCustomerAuth();
  const { brand } = useBrand();
  const { t: tr } = useLanguage();
  const { show, node: toastNode } = useToast();

  const [transactions, setTransactions] = useState<KhataTransaction[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [storeUsers, setStoreUsers] = useState<StoreUser[]>([]);
  const [dispatches, setDispatches] = useState<TruckDispatch[]>([]);
  const [cashHandovers, setCashHandovers] = useState<CashHandover[]>([]);
  const [loading, setLoading] = useState(true);

  // Cash-in-Transit Handover OTP Modal State
  const [handoverModalOpen, setHandoverModalOpen] = useState(false);
  const [handoverAmount, setHandoverAmount] = useState('');
  const [handoverDriver, setHandoverDriver] = useState('');
  const [handoverDispatchId, setHandoverDispatchId] = useState('');
  const [handoverNotes, setHandoverNotes] = useState('');
  const [handoverSaving, setHandoverSaving] = useState(false);
  const [latestOtpHandover, setLatestOtpHandover] = useState<CashHandover | null>(null);
  const [pedhiCardOpen, setPedhiCardOpen] = useState(false);
  const [directPaymentModalOpen, setDirectPaymentModalOpen] = useState(false);
  const [directPaidAmount, setDirectPaidAmount] = useState('');
  const [directPaidMethod, setDirectPaidMethod] = useState<'cash' | 'bank_transfer'>('cash');
  const [directPaidReference, setDirectPaidReference] = useState('');
  const [directPaymentSending, setDirectPaymentSending] = useState(false);

  // Gateway mode from wholesaler
  const [gatewayMode, setGatewayMode] = useState<StorePaymentMode | null>(null);

  // Filters
  const [typeFilter, setTypeFilter] = useState<'all' | 'debit' | 'credit'>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'month' | 'three_months'>('all');

  // Copy UPI state
  const [copiedUpi, setCopiedUpi] = useState(false);

  // Order item detail modal when tapping on an order-linked entry
  const [selectedOrderForBill, setSelectedOrderForBill] = useState<Order | null>(null);
  const [selectedOrderLines, setSelectedOrderLines] = useState<OrderItem[]>([]);
  const [loadingLines, setLoadingLines] = useState(false);

  // Direct Online Payment states
  const [amountModalOpen, setAmountModalOpen] = useState(false);
  const [payAmount, setPayAmount] = useState<number>(customer?.current_khata_balance || 0);
  const [initiatingPay, setInitiatingPay] = useState(false);
  const [activeTx, setActiveTx] = useState<{
    id: string;
    gatewayOrderId?: string;
    qrPayload?: string;
    paymentUrl?: string;
    provider?: string;
    amount: number;
    mode?: string;
  } | null>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [confirmedReceipt, setConfirmedReceipt] = useState<{
    amount: number;
    utr: string;
    timestamp: string;
  } | null>(null);

  const balance = customer?.current_khata_balance || 0;
  const isSettled = balance <= 0;

  // Keep payAmount in sync with balance when modal opens
  useEffect(() => {
    if (balance > 0) {
      setPayAmount(balance);
    }
  }, [balance]);

  // Load gateway mode
  useEffect(() => {
    if (!customer?.store_id) return;
    let isMounted = true;

    async function fetchPaymentMode() {
      try {
        const { data, error } = await supabase.rpc('get_store_payment_mode', {
          p_store_id: customer!.store_id,
        });
        if (!error && data && isMounted) {
          setGatewayMode(data as StorePaymentMode);
        }
      } catch (err) {
        console.error('Error fetching store payment mode:', err);
      }
    }

    void fetchPaymentMode();
    return () => {
      isMounted = false;
    };
  }, [customer?.store_id]);

  async function loadKhataData() {
    if (!customer?.id || !customer.store_id) return;
    try {
      const [txRes, ordRes, usersRes, dispRes] = await Promise.all([
        supabase
          .from('khata_transactions')
          .select('*')
          .eq('customer_id', customer.id)
          .neq('review_status', 'pending_review')
          .neq('review_status', 'voided')
          .order('created_at', { ascending: false }),
        supabase.from('orders').select('*').eq('customer_id', customer.id),
        supabase.from('store_users').select('*').eq('store_id', customer.store_id),
        supabase.rpc('get_customer_dispatches', {
          p_store_id: customer.store_id,
          p_customer_id: customer.id,
          p_phone: customer.phone,
        }),
      ]);

      setTransactions((txRes.data as KhataTransaction[]) || []);
      setOrders((ordRes.data as Order[]) || []);
      setStoreUsers((usersRes.data as StoreUser[]) || []);
      const dispPayload = dispRes.data as { dispatches?: TruckDispatch[]; cash_handovers?: CashHandover[] } | null;
      setDispatches(Array.isArray(dispPayload?.dispatches) ? dispPayload.dispatches : []);
      setCashHandovers(Array.isArray(dispPayload?.cash_handovers) ? dispPayload.cash_handovers : []);
    } catch (err) {
      console.error('Error loading khata:', err);
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateCashHandover(e: React.FormEvent) {
    e.preventDefault();
    if (!customer || !store) return;
    const amt = Number(handoverAmount);
    if (!amt || amt <= 0) {
      show('Enter a valid cash amount', true);
      return;
    }
    setHandoverSaving(true);
    try {
      const { data, error } = await supabase.rpc('create_cash_handover_otp', {
        p_store_id: store.id,
        p_customer_id: customer.id,
        p_phone: customer.phone,
        p_dispatch_id: handoverDispatchId || null,
        p_driver_name: handoverDriver.trim() || 'Delivery Driver',
        p_amount: amt,
        p_notes: handoverNotes.trim() || null,
      });
      if (error || !data) throw error || new Error('Failed to create handover OTP');
      const created = data as CashHandover;
      setLatestOtpHandover(created);
      playNotificationChime('success');
      show(`4-Digit OTP Generated: ${created.otp_code}`);
      setHandoverAmount('');
      setHandoverNotes('');
      await loadKhataData();
    } catch (err: unknown) {
      show((err as Error).message || 'Could not generate cash OTP', true);
    } finally {
      setHandoverSaving(false);
    }
  }

  useEffect(() => {
    void loadKhataData();

    if (!customer?.id) return;

    // Realtime subscription on khata_transactions
    const channel = supabase
      .channel(`khata-screen-realtime-${customer.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'khata_transactions', filter: `customer_id=eq.${customer.id}` },
        () => {
          void loadKhataData();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [customer?.id]);

  // Realtime subscription for active payment transaction
  useEffect(() => {
    if (!activeTx?.id) return;

    const channel = supabase
      .channel(`tx-status-${activeTx.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'payment_transactions',
          filter: `id=eq.${activeTx.id}`,
        },
        (payload) => {
          const updated = payload.new as PaymentTransaction;
          if (updated && updated.status === 'success') {
            handlePaymentConfirmed(updated.amount, updated.utr_number || 'ONLINE');
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [activeTx?.id]);

  function handlePaymentConfirmed(amount: number, utr: string) {
    setQrModalOpen(false);
    setActiveTx(null);
    setConfirmedReceipt({
      amount,
      utr,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }),
    });

    try {
      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#16a34a', '#0d9488', '#f59e0b', '#3b82f6'],
      });
    } catch {
      // ignore
    }

    void loadKhataData();
    void refresh();
  }

  // Monthly stats calculations
  const monthlyStats = useMemo(() => {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

    const monthEntries = transactions.filter((t) => t.created_at >= startOfMonth);

    const billed = monthEntries
      .filter((t) => t.type !== 'credit_payment')
      .reduce((sum, t) => sum + Number(t.amount || 0), 0);

    const paid = monthEntries
      .filter((t) => t.type === 'credit_payment')
      .reduce((sum, t) => sum + Number(t.amount || 0), 0);

    return { billed, paid };
  }, [transactions]);

  // Filtered transactions
  const filteredTransactions = useMemo(() => {
    const now = new Date();

    return transactions.filter((t) => {
      // Type filter
      if (typeFilter === 'debit' && t.type !== 'credit_payment') return false;
      if (typeFilter === 'credit' && t.type === 'credit_payment') return false;

      // Date filter
      if (dateFilter === 'month') {
        const start = new Date(now.getFullYear(), now.getMonth(), 1);
        if (new Date(t.created_at) < start) return false;
      } else if (dateFilter === 'three_months') {
        const start = new Date();
        start.setMonth(start.getMonth() - 3);
        if (new Date(t.created_at) < start) return false;
      }

      return true;
    });
  }, [transactions, typeFilter, dateFilter]);

  // Open itemized order bill on tapping a khata entry
  async function handleOpenOrderBill(orderId: string) {
    const ord = orders.find((o) => o.id === orderId);
    if (!ord) return;
    setSelectedOrderForBill(ord);
    setLoadingLines(true);
    const { data } = await supabase.from('order_items').select('*').eq('order_id', orderId);
    setSelectedOrderLines((data as OrderItem[]) || []);
    setLoadingLines(false);
  }

  // Copy UPI ID handler
  function handleCopyUpi() {
    if (!store?.upi_id) return;
    navigator.clipboard.writeText(store.upi_id);
    setCopiedUpi(true);
    show(t('copied', lang));
    setTimeout(() => setCopiedUpi(false), 2500);
  }

  async function handleNotifyDirectPayment(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const amount = Number(directPaidAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > balance) {
      show(`Enter an amount between ₹1 and ${formatINR(balance)}`, true);
      return;
    }
    if (!store || !customer) return;

    setDirectPaymentSending(true);
    try {
      const methodLabel = directPaidMethod === 'cash' ? 'Cash' : 'Bank transfer';
      const message = [
        `*Paid Directly — Ledger Update Request*`,
        `Buyer: ${customer.shop_name || customer.name} (${customer.phone})`,
        `Store: ${store.shop_name}`,
        `Amount paid: *${formatINR(amount)}*`,
        `Payment method: ${methodLabel}`,
        directPaidReference.trim() ? `Reference / UTR: ${directPaidReference.trim()}` : '',
        `Please verify receipt and record this payment in my ledger. Current pending balance shown: ${formatINR(balance)}.`,
      ].filter(Boolean).join('\n');
      await sendWhatsAppMessage({ phone: store.whatsapp_number || store.phone, text: message });
      setDirectPaymentModalOpen(false);
      setDirectPaidReference('');
      show('WhatsApp opened with your payment confirmation. Your ledger updates after the store records it.');
    } catch (err: unknown) {
      show(err instanceof Error ? err.message : 'Could not open the store payment confirmation.', true);
    } finally {
      setDirectPaymentSending(false);
    }
  }

  function handleAskStoreForUpi() {
    if (!store || !customer) return;
    void sendWhatsAppMessage({
      phone: store.whatsapp_number || store.phone,
      text: `Hello ${store.owner_name || store.shop_name}, please add your UPI ID so I can pay my ledger balance of ${formatINR(balance)} online.\nBuyer: ${customer.shop_name || customer.name} (${customer.phone})`,
    });
  }

  // Initiate Online Khata Payment
  async function handleProceedPayment() {
    if (!customer?.id || !customer.store_id) return;
    if (payAmount <= 0) {
      show('Enter a valid payment amount', true);
      return;
    }
    if (payAmount > balance) {
      show(`Payment amount cannot exceed pending balance of ${formatINR(balance)}`, true);
      return;
    }

    setInitiatingPay(true);
    try {
      const { data, error } = await supabase.functions.invoke('create-payment-order', {
        body: {
          store_id: customer.store_id,
          customer_id: customer.id,
          purpose: 'khata_payment',
          amount: payAmount,
        },
      });

      if (error || !data || !data.ok) {
        show(error?.message || data?.error || 'Failed to initiate payment', true);
        return;
      }

      setAmountModalOpen(false);

      if (data.provider === 'razorpay') {
        if (typeof (window as unknown as { Razorpay?: unknown }).Razorpay !== 'undefined') {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const RazorpayClass = (window as any).Razorpay;
          const options = {
            key: data.keyId || gatewayMode?.public_key || '',
            amount: Math.round(payAmount * 100),
            currency: 'INR',
            name: store?.shop_name || 'Wholesale Store',
            description: `Ledger Payment - ${customer.shop_name}`,
            order_id: data.gatewayOrderId,
            prefill: {
              name: customer.name || customer.shop_name,
              contact: customer.phone,
            },
            theme: { color: '#16a34a' },
            handler: function () {
              void handleManualStatusCheck(data.transactionId);
            },
            modal: {
              ondismiss: function () {
                // User closed modal
              },
            },
          };
          const rzp = new RazorpayClass(options);
          rzp.open();

          setActiveTx({
            id: data.transactionId,
            gatewayOrderId: data.gatewayOrderId,
            qrPayload: data.qrPayload,
            paymentUrl: data.paymentUrl,
            provider: 'razorpay',
            amount: payAmount,
            mode: data.mode,
          });
          return;
        }
      }

      // Default or custom_upi: show QR Modal
      setActiveTx({
        id: data.transactionId,
        gatewayOrderId: data.gatewayOrderId,
        qrPayload: data.qrPayload,
        paymentUrl: data.paymentUrl,
        provider: data.provider,
        amount: payAmount,
        mode: data.mode,
      });
      setQrModalOpen(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error connecting to payment gateway';
      show(msg, true);
    } finally {
      setInitiatingPay(false);
    }
  }

  // Check Status via Edge Function (supports simulate_success in test mode)
  async function handleManualStatusCheck(targetTxId?: string, simulate?: boolean) {
    const txId = targetTxId || activeTx?.id;
    if (!txId) return;

    setCheckingStatus(true);
    try {
      const { data, error } = await supabase.functions.invoke('check-payment-status', {
        body: {
          transaction_id: txId,
          simulate_success: !!simulate,
        },
      });

      if (!error && data?.ok && data.status === 'success') {
        handlePaymentConfirmed(data.amount || payAmount, data.utr || 'TEST_UTR');
      } else {
        show('Payment is still pending. If already paid, please wait a few seconds and re-check.');
      }
    } catch {
      show('Could not verify status. Please retry in a moment.', true);
    } finally {
      setCheckingStatus(false);
    }
  }

  // Download PDF statement
  function handleDownloadStatement() {
    if (!store || !customer) return;

    let label = 'All Transactions';
    if (dateFilter === 'month') label = 'This Month';
    if (dateFilter === 'three_months') label = 'Last 3 Months';

    // Sort chronologically for PDF passbook
    const sorted = [...filteredTransactions].sort((a, b) =>
      a.created_at.localeCompare(b.created_at)
    );

    let running = 0;
    const entries = sorted.map((k) => {
      const isDebit = k.type !== 'credit_payment';
      running = isDebit ? running + Number(k.amount) : running - Number(k.amount);
      const ord = orders.find((o) => o.id === k.order_id);

      return {
        date: formatDateTime(k.created_at),
        ref: ord?.order_number || (k.type === 'credit_payment' ? 'Payment' : 'Manual Debit'),
        detail: k.notes || (k.payment_mode ? `Mode: ${k.payment_mode}` : '—'),
        debit: isDebit ? Number(k.amount) : 0,
        credit: !isDebit ? Number(k.amount) : 0,
        balance: Number(k.balance_after || running),
      };
    });

    const openingBalance =
      sorted.length > 0
        ? sorted[0].balance_after -
          (sorted[0].type !== 'credit_payment' ? sorted[0].amount : -sorted[0].amount)
        : 0;
    const closingBalance = customer.current_khata_balance;

    generateCustomerKhataPDF({
      store,
      customer,
      rangeLabel: label,
      openingBalance: Math.max(0, openingBalance),
      entries,
      closingBalance,
    });
  }

  function getUserName(userId: string | null | undefined): string {
    if (!userId) return '';
    const u = storeUsers.find((x) => x.id === userId);
    return u ? u.name : 'Staff';
  }

  const isOnlinePaymentEnabled =
    gatewayMode?.is_enabled && gatewayMode.provider !== 'manual_upi';
  const isPriorityHandover = isModuleEnabled('truck_dispatch');

  if (loading) {
    return <Spinner label="Loading Ledger..." />;
  }

  return (
    <div className="space-y-4 pb-28 md:pb-8 w-full overflow-x-hidden">
      {toastNode}

      {/* 1. Custom Amount Payment Modal */}
      {amountModalOpen && (
        <Modal
          open={true}
          onClose={() => setAmountModalOpen(false)}
          title={t('payKhataNow', lang)}
        >
          <div className="space-y-4 pt-1">
            <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-3.5 flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 block">
                  {t('pendingBalance', lang)}
                </span>
                <span className="text-xl font-extrabold text-emerald-950 dark:text-emerald-100 tabular-nums">
                  {formatINR(balance)}
                </span>
              </div>
              <Badge tone="green">{t('verifiedLedger', lang)}</Badge>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                {t('customAmount', lang)} (₹)
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-500 dark:text-slate-400 font-extrabold text-base pointer-events-none">
                  ₹
                </span>
                <input
                  type="number"
                  min="1"
                  max={balance}
                  value={payAmount || ''}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    setPayAmount(isNaN(val) ? 0 : val);
                  }}
                  className="w-full pl-9 pr-3 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-lg font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                  placeholder="Enter amount"
                />
              </div>
            </div>

            {/* Quick Amount Selection Chips */}
            <div>
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                {t('quickSelect', lang)}:
              </span>
              <div className="grid grid-cols-4 gap-2">
                {[500, 1000, 5000].map((amt) => {
                  if (amt > balance) return null;
                  return (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setPayAmount(amt)}
                      className={cn(
                        'py-2 px-1 text-xs font-bold rounded-xl border transition-all cursor-pointer',
                        payAmount === amt
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                      )}
                    >
                      ₹{amt.toLocaleString('en-IN')}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setPayAmount(balance)}
                  className={cn(
                    'py-2 px-1 text-xs font-bold rounded-xl border transition-all cursor-pointer',
                    payAmount === balance
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                      : 'bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-800'
                  )}
                >
                  {t('fullDue', lang)}
                </button>
              </div>
            </div>

            {payAmount > balance && (
              <p className="text-xs text-red-600 font-medium">
                Amount cannot exceed current pending balance ({formatINR(balance)})
              </p>
            )}

            <div className="pt-2">
              <ClickSpark
                className="w-full"
                disabled={initiatingPay || payAmount <= 0 || payAmount > balance}
                sparkColor={['#10b981', '#34d399']}
              >
                <Button
                  onClick={handleProceedPayment}
                  disabled={initiatingPay || payAmount <= 0 || payAmount > balance}
                  className="w-full py-3.5 font-extrabold text-base shadow-lg shadow-emerald-600/20"
                >
                  {initiatingPay ? (
                    <div className="flex items-center gap-2">
                      <Spinner label="" />
                      <span>{t('connectingGateway', lang)}</span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-center gap-2">
                      <Zap size={18} />
                      <span>{t('proceedToPay', lang)} {formatINR(payAmount)}</span>
                    </div>
                  )}
                </Button>
              </ClickSpark>
            </div>
          </div>
        </Modal>
      )}

      {directPaymentModalOpen && (
        <Modal
          open={true}
          onClose={() => setDirectPaymentModalOpen(false)}
          title="Paid Directly / Notify Store"
        >
          <form onSubmit={(e) => void handleNotifyDirectPayment(e)} className="space-y-4">
            <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-xs leading-relaxed text-indigo-900 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200">
              Tell the store about cash or a bank transfer you already made. The store will verify it and update your ledger.
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">Amount paid (₹)</label>
              <input
                type="number"
                required
                min="1"
                max={balance}
                step="0.01"
                value={directPaidAmount}
                onChange={(e) => setDirectPaidAmount(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-lg font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-500">Pending balance: {formatINR(balance)}</p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">Payment method</label>
              <select
                value={directPaidMethod}
                onChange={(e) => setDirectPaidMethod(e.target.value as 'cash' | 'bank_transfer')}
                className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="cash">Cash paid in person</option>
                <option value="bank_transfer">Bank transfer</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">Reference / UTR (optional)</label>
              <input
                type="text"
                value={directPaidReference}
                onChange={(e) => setDirectPaidReference(e.target.value)}
                placeholder="Bank transfer reference"
                className="min-h-[46px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <Button
              type="submit"
              disabled={directPaymentSending || Number(directPaidAmount) <= 0 || Number(directPaidAmount) > balance}
              className="min-h-[48px] w-full bg-brand text-white font-bold"
            >
              <MessageCircle size={17} /> {directPaymentSending ? 'Opening WhatsApp…' : 'Open WhatsApp & Notify Store'}
            </Button>
          </form>
        </Modal>
      )}

      {/* 2. Scannable UPI QR Payment Modal */}
      {qrModalOpen && activeTx && (
        <Modal
          open={true}
          onClose={() => setQrModalOpen(false)}
          title={t('scanAndPay', lang)}
        >
          <div className="space-y-4 text-center pt-1">
            <div className="inline-block mx-auto bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-4 py-1.5 rounded-full">
              <span className="text-xs text-emerald-800 dark:text-emerald-200 font-bold">
                {t('payableAmount', lang)}: <span className="text-sm font-black">{formatINR(activeTx.amount)}</span>
              </span>
            </div>

            {/* Live Dynamic UPI QR Code */}
            <div className="p-3 bg-white border border-slate-200 rounded-2xl inline-block shadow-md mx-auto">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=4&data=${encodeURIComponent(
                  activeTx.qrPayload || activeTx.paymentUrl || ''
                )}`}
                alt="UPI Payment QR"
                className="w-56 h-56 mx-auto rounded-lg"
              />
            </div>

            {/* Waiting for Confirmation Animated Indicator */}
            <div className="flex items-center justify-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50/80 dark:bg-emerald-950/40 py-2 px-3 rounded-xl border border-emerald-200/80 dark:border-emerald-800">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 animate-ping" />
              <span>{t('waitingConfirmation', lang)}</span>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed px-2">
              Scan with <strong>Google Pay, PhonePe, Paytm, BHIM</strong> or any UPI app. Your Ledger balance updates immediately on payment.
            </p>

            {/* Action Buttons */}
            <div className="space-y-2 pt-2">
              {/* Direct UPI Intent Link on Mobile */}
              <a
                href={activeTx.paymentUrl || activeTx.qrPayload || '#'}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm shadow-md transition-colors"
              >
                <ExternalLink size={16} />
                <span>{t('openInUpi', lang)}</span>
              </a>

              <div className="grid grid-cols-2 gap-2">
                <a
                  href={`https://api.qrserver.com/v1/create-qr-code/?size=500x500&margin=6&data=${encodeURIComponent(
                    activeTx.qrPayload || activeTx.paymentUrl || ''
                  )}`}
                  download="Ledger_Payment_QR.png"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold shadow-xs transition-colors"
                >
                  <Download size={14} className="text-emerald-600 dark:text-emerald-400" />
                  <span>{t('downloadQR', lang)}</span>
                </a>

                <button
                  type="button"
                  onClick={() => handleManualStatusCheck(activeTx.id)}
                  disabled={checkingStatus}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-950/80 text-emerald-800 dark:text-emerald-200 text-xs font-bold shadow-xs transition-colors cursor-pointer"
                >
                  <RefreshCw size={14} className={checkingStatus ? 'animate-spin' : ''} />
                  <span>{checkingStatus ? 'Checking...' : t('checkStatus', lang)}</span>
                </button>
              </div>

              {/* Wholesaler Test Mode Simulation Button */}
              {(activeTx.mode === 'test' || gatewayMode?.mode === 'test') && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-left space-y-1.5">
                    <p className="text-[11px] font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1">
                      <span>🧪</span> Wholesaler Test Mode Active
                    </p>
                    <p className="text-[10px] text-amber-700 dark:text-amber-300 leading-snug">
                      Tap below to simulate a verified UPI payment without spending real money.
                    </p>
                    <button
                      type="button"
                      onClick={() => handleManualStatusCheck(activeTx.id, true)}
                      disabled={checkingStatus}
                      className="w-full py-1.5 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-lg transition-colors cursor-pointer"
                    >
                      {t('simulateSuccess', lang)}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* 3. Confirmed Payment Receipt Modal */}
      {confirmedReceipt && (
        <Modal
          open={true}
          onClose={() => setConfirmedReceipt(null)}
          title={t('paymentReceipt', lang)}
        >
          <div className="text-center space-y-4 py-2">
            <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto shadow-inner">
              <CheckCircle2 size={36} />
            </div>

            <div>
              <h3 className="text-xl font-extrabold text-slate-900 dark:text-slate-100">{t('paymentSuccessful', lang)}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {t('paymentCreditedDesc', lang)}
              </p>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 text-xs space-y-2.5 text-left">
              <div className="flex justify-between items-center">
                <span className="text-slate-500 dark:text-slate-400">{t('amountPaidLabel', lang)}</span>
                <span className="text-base font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {formatINR(confirmedReceipt.amount)}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500 dark:text-slate-400">{t('utrLabel', lang)}</span>
                <span className="font-mono font-bold text-slate-800 dark:text-slate-100 text-[11px]">
                  {confirmedReceipt.utr}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500 dark:text-slate-400">{t('timeLabel', lang)}</span>
                <span className="font-semibold text-slate-800 dark:text-slate-100">{confirmedReceipt.timestamp}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex justify-between items-center">
                <span className="text-slate-700 dark:text-slate-200 font-bold">{t('remainingDue', lang)}</span>
                <span className="font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">{formatINR(balance)}</span>
              </div>
            </div>

            <Button
              onClick={() => setConfirmedReceipt(null)}
              className="w-full font-bold py-3 text-sm"
            >
              {t('doneViewPassbook', lang)}
            </Button>
          </div>
        </Modal>
      )}

      {/* Itemized Order Modal on tapping a khata entry */}
      {selectedOrderForBill && (
        <Modal
          open={true}
          onClose={() => setSelectedOrderForBill(null)}
          title={`Order #${selectedOrderForBill.order_number} Bill`}
          wide
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pb-2 border-b border-slate-200 dark:border-slate-800">
              <span>Date: {formatDateTime(selectedOrderForBill.created_at)}</span>
              <span className="font-bold text-slate-800 dark:text-slate-100 uppercase">
                {selectedOrderForBill.fulfillment_type}
              </span>
            </div>

            {loadingLines ? (
              <Spinner label="Loading items..." />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {selectedOrderLines.map((l) => (
                  <div key={l.id} className="py-2 flex justify-between items-center text-xs">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-slate-100">{l.item_name_snapshot}</p>
                      <p className="text-slate-500 dark:text-slate-400">
                        {l.quantity} units × {formatINR(l.final_unit_price)}
                      </p>
                    </div>
                    <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{formatINR(l.line_total)}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Subtotal</span>
                <span>{formatINR(selectedOrderForBill.subtotal)}</span>
              </div>
              {selectedOrderForBill.discount_amount > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                  <span>Discount</span>
                  <span>- {formatINR(selectedOrderForBill.discount_amount)}</span>
                </div>
              )}
              <div className="flex justify-between font-extrabold text-sm text-slate-900 dark:text-slate-100 pt-1">
                <span>Total Amount</span>
                <span className="text-emerald-800 dark:text-emerald-400">{formatINR(selectedOrderForBill.final_total)}</span>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* 4. Large Total Pending Balance Card with 1-Click Pay via UPI */}
      <div
        className={cn(
          'p-5 text-white border transition-colors',
          isSettled
            ? 'bg-teal-900 border-teal-800'
            : 'bg-slate-900 border-slate-800'
        )}
      >
        <div className="relative z-10">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="font-medium tracking-wide uppercase">
              {t('pendingBalance', lang)}
            </span>
            <span className="px-2 py-0.5 text-[10px] font-bold bg-white/15 truncate max-w-[150px]">
              {customer?.shop_name}
            </span>
          </div>

          <p className="text-3xl sm:text-4xl font-black mt-2 tracking-tight tabular-nums">
            <CountUp
              to={balance}
              prefix="₹"
              decimals={Number.isInteger(balance) ? 0 : 2}
              locale="en-IN"
              duration={0.85}
              trigger="load"
            />
          </p>

          {isSettled ? (
            <p className="text-xs text-emerald-300 font-semibold mt-1">
              ✓ {t('settledClear', lang)}
            </p>
          ) : (
            <p className="text-xs text-amber-300/90 font-medium mt-1">
              Balance due to {store?.shop_name}.
            </p>
          )}

          {/* Month Stats Row */}
          <div className="grid grid-cols-2 gap-2 mt-4 pt-3 border-t border-white/10 text-xs">
            <div>
              <span className="text-slate-400 block text-[11px]">{t('billedThisMonth', lang)}</span>
              <span className="font-extrabold text-white text-sm tabular-nums">
                <CountUp
                  to={monthlyStats.billed}
                  prefix="₹"
                  decimals={Number.isInteger(monthlyStats.billed) ? 0 : 2}
                  locale="en-IN"
                  duration={0.85}
                  trigger="load"
                />
              </span>
            </div>
            <div>
              <span className="text-slate-400 block text-[11px]">{t('paidThisMonth', lang)}</span>
              <span className="font-extrabold text-emerald-300 text-sm tabular-nums">
                <CountUp
                  to={monthlyStats.paid}
                  prefix="₹"
                  decimals={Number.isInteger(monthlyStats.paid) ? 0 : 2}
                  locale="en-IN"
                  duration={0.85}
                  trigger="load"
                />
              </span>
            </div>
          </div>

          {/* Pay online first; keep payment notification and driver cash as secondary choices. */}
          {balance > 0 && (
            <div className="mt-4 pt-3 border-t border-white/10 space-y-2">
              {isOnlinePaymentEnabled ? (
                <>
                  <button
                    onClick={() => {
                      setPayAmount(balance);
                      setAmountModalOpen(true);
                    }}
                    className="w-full min-h-[50px] rounded-xl flex items-center justify-center gap-2 px-4 py-3 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm transition-colors cursor-pointer"
                  >
                    <Zap size={18} className="fill-slate-950" />
                    <span>Pay Online (UPI / QR)</span>
                  </button>

                  {store?.upi_id && (
                    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-1 text-[11px] text-slate-300">
                      <button
                        onClick={handleCopyUpi}
                        className="hover:text-white underline underline-offset-2 flex items-center gap-1 cursor-pointer"
                      >
                        {copiedUpi ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                        <span>{copiedUpi ? t('copied', lang) : t('copyUpiId', lang)}</span>
                      </button>
                      <span>•</span>
                      <a
                        href={upiPayLink(store.upi_id, store.shop_name, balance)}
                        className="hover:text-white underline underline-offset-2 flex items-center gap-1"
                      >
                        <QrCode size={12} />
                        <span>Pay with UPI ID</span>
                      </a>
                      <button type="button" onClick={() => setPedhiCardOpen(true)} className="hover:text-white underline underline-offset-2 flex items-center gap-1">
                        <QrCode size={12} /> Show QR
                      </button>
                    </div>
                  )}
                </>
              ) : (
                store?.upi_id ? (
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={upiPayLink(store.upi_id, store.shop_name, balance)}
                      className="flex-1 min-w-[180px] min-h-[50px] rounded-xl inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm transition-colors"
                    >
                      <QrCode size={16} />
                      <span>Pay Online (UPI / QR)</span>
                    </a>

                    <button
                      onClick={handleCopyUpi}
                      className="min-h-[48px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-white/15 hover:bg-white/25 text-white font-semibold text-xs transition-colors cursor-pointer"
                    >
                      {copiedUpi ? <Check size={14} className="text-emerald-300" /> : <Copy size={14} />}
                      <span>{copiedUpi ? t('copied', lang) : t('copyUpiId', lang)}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPedhiCardOpen(true)}
                      className="min-h-[48px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white font-semibold text-xs transition-colors cursor-pointer"
                    >
                      <QrCode size={14} /> Show QR
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleAskStoreForUpi}
                    className="w-full min-h-[48px] rounded-xl border border-emerald-300/40 bg-white/10 px-3 py-2 text-sm font-bold text-emerald-100 hover:bg-white/15 inline-flex items-center justify-center gap-2"
                  >
                    <MessageCircle size={16} /> Ask store to add UPI ID
                  </button>
                )
              )}

              {isOnlinePaymentEnabled && !store?.upi_id && (
                <button
                  type="button"
                  onClick={handleAskStoreForUpi}
                  className="w-full min-h-[44px] rounded-xl border border-emerald-300/40 bg-white/10 px-3 py-2 text-xs font-bold text-emerald-100 hover:bg-white/15 inline-flex items-center justify-center gap-2"
                >
                  <MessageCircle size={15} /> Ask store to add UPI ID
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setDirectPaidAmount(balance.toFixed(2));
                  setDirectPaymentModalOpen(true);
                }}
                className="w-full min-h-[44px] rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-white font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors"
              >
                <MessageCircle size={15} /> Paid Directly / Notify Store
              </button>
            </div>
          )}

          {balance > 0 && isModuleEnabled('truck_dispatch') && (
            <button
              type="button"
              onClick={() => {
                setLatestOtpHandover(null);
                setHandoverAmount(balance > 0 ? String(Math.round(balance)) : '');
                if (dispatches[0]) {
                  setHandoverDispatchId(dispatches[0].id);
                  setHandoverDriver(dispatches[0].driver_name || '');
                }
                setHandoverModalOpen(true);
              }}
              className={`mt-2.5 w-full ${isPriorityHandover ? 'min-h-[46px] bg-amber-500/90 hover:bg-amber-400 text-slate-950 font-bold' : 'min-h-[40px] bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 font-medium'} rounded-xl text-xs inline-flex items-center justify-center gap-2 tactile-btn`}
            >
              <KeyRound size={15} />
              <span>Hand Cash to Driver (4-Digit OTP)</span>
            </button>
          )}
        </div>
      </div>

      {/* Cash-in-Transit Handovers Ledger */}
      {isModuleEnabled('truck_dispatch') && cashHandovers.length > 0 && (
        <Card className="p-4 space-y-3 border-amber-300/60 bg-amber-50/40 dark:bg-amber-950/20">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Truck size={16} className="text-amber-600" />
              {tr('otp.title')}
            </h3>
            <Badge tone="amber">{cashHandovers.length}</Badge>
          </div>
          <div className="space-y-2">
            {cashHandovers.map((ch) => (
              <div
                key={ch.id}
                className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    {formatINR(ch.amount)} • {ch.driver_name}
                  </div>
                  <div className="text-xs text-slate-500">
                    OTP: <span className="font-mono font-extrabold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 px-1.5 py-0.5 rounded">{ch.otp_code}</span> •{' '}
                    {formatDateTime(ch.created_at)}
                  </div>
                </div>
                <Badge
                  tone={
                    ch.status === 'received_by_owner'
                      ? 'green'
                      : ch.status === 'disputed'
                      ? 'red'
                      : 'amber'
                  }
                >
                  {ch.status === 'received_by_owner'
                    ? tr('otp.confirmedStatus')
                    : ch.status === 'disputed'
                    ? tr('otp.disputedStatus')
                    : tr('otp.pendingStatus')}
                </Badge>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Cash Handover Modal */}
      {isModuleEnabled('truck_dispatch') && <Modal
        open={handoverModalOpen}
        onClose={() => setHandoverModalOpen(false)}
        title={tr('otp.giveCash')}
      >
        {latestOtpHandover ? (
          <div className="space-y-4">
            <CelebrationCheck
              show
              title={tr('otp.generatedTitle')}
              subtitle={`Driver: ${latestOtpHandover.driver_name} • ${formatINR(latestOtpHandover.amount)}`}
            />
            <div className="rounded-2xl bg-[#FAF9F6] dark:bg-slate-800 border-2 border-dashed border-amber-400 p-5 text-center">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Share this 4-Digit OTP when owner receives cash</p>
              <p className="text-4xl font-mono font-black tracking-[0.35em] text-brand mt-2">
                {latestOtpHandover.otp_code}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void sendWhatsAppMessage({
                  phone: store?.whatsapp_number || store?.phone,
                  text: buildCashHandoverWhatsAppText({
                    appName: brand.app_name,
                    buyerShop: customer?.shop_name || customer?.name || '',
                    driverName: latestOtpHandover.driver_name,
                    amount: latestOtpHandover.amount,
                    otpCode: latestOtpHandover.otp_code,
                    lang,
                  }),
                })
              }
              className="w-full min-h-[48px] rounded-xl bg-brand text-white font-bold text-sm inline-flex items-center justify-center gap-2 tactile-btn"
            >
              <MessageCircle size={18} /> Send OTP Alert to Supplier on WhatsApp
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleCreateCashHandover(e)} className="space-y-3">
            {dispatches.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Select Dispatch (Optional)</label>
                <select
                  value={handoverDispatchId}
                  onChange={(e) => {
                    setHandoverDispatchId(e.target.value);
                    const found = dispatches.find((d) => d.id === e.target.value);
                    if (found?.driver_name) setHandoverDriver(found.driver_name);
                  }}
                  className="w-full min-h-[46px] rounded-xl border border-slate-300 dark:border-slate-700 px-3 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  <option value="">-- Direct Driver Cash Handover --</option>
                  {dispatches.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.driver_name} ({d.bora_count} Units • {d.status})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Driver Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Raju Driver"
                value={handoverDriver}
                onChange={(e) => setHandoverDriver(e.target.value)}
                className="w-full min-h-[48px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Cash Handed to Driver (₹)</label>
              <input
                type="number"
                required
                min={1}
                placeholder="Enter amount"
                value={handoverAmount}
                onChange={(e) => setHandoverAmount(e.target.value)}
                className="w-full min-h-[48px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-3 text-lg font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Notes (Optional)</label>
              <input
                type="text"
                placeholder="e.g. Cash against bill..."
                value={handoverNotes}
                onChange={(e) => setHandoverNotes(e.target.value)}
                className="w-full min-h-[46px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-3 text-sm"
              />
            </div>
            <Button
              type="submit"
              disabled={handoverSaving}
              className="w-full min-h-[48px] bg-brand text-white font-bold"
            >
              {handoverSaving ? 'Generating 4-Digit OTP...' : 'Generate 4-Digit Handover OTP'}
            </Button>
          </form>
        )}
      </Modal>}

      {/* 5. Passbook Heading & Statement Download */}
      <div className="flex items-center justify-between pt-1">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('passbook', lang)}</h3>
        </div>

        <button
          onClick={handleDownloadStatement}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-xs transition-colors cursor-pointer"
        >
          <FileDown size={14} className="text-emerald-600 dark:text-emerald-400" />
          <span>{t('statementPdf', lang)}</span>
        </button>
      </div>

      {/* 6. Filters: Type (All, Udhaar, Payment) + Date Range */}
      <div className="space-y-2">
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <button
            onClick={() => setTypeFilter('all')}
            className={cn(
              'px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer shrink-0',
              typeFilter === 'all'
                ? 'bg-slate-800 dark:bg-slate-700 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            )}
          >
            {t('filterAll', lang)} ({transactions.length})
          </button>
          <button
            onClick={() => setTypeFilter('debit')}
            className={cn(
              'px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer shrink-0',
              typeFilter === 'debit'
                ? 'bg-red-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            )}
          >
            {t('filterDebit', lang)}
          </button>
          <button
            onClick={() => setTypeFilter('credit')}
            className={cn(
              'px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer shrink-0',
              typeFilter === 'credit'
                ? 'bg-emerald-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            )}
          >
            {t('filterCredit', lang)}
          </button>

          <div className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-1 self-center shrink-0" />

          <button
            onClick={() => setDateFilter('month')}
            className={cn(
              'px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer shrink-0',
              dateFilter === 'month'
                ? 'bg-teal-700 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            )}
          >
            {t('filterMonth', lang)}
          </button>
          <button
            onClick={() => setDateFilter('three_months')}
            className={cn(
              'px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer shrink-0',
              dateFilter === 'three_months'
                ? 'bg-teal-700 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            )}
          >
            {t('filterThreeMonths', lang)}
          </button>
        </div>
      </div>

      {/* 7. Passbook Transactions List */}
      {filteredTransactions.length === 0 ? (
        <EmptyState
          icon={<Clock size={36} />}
          title={t('noTransactions', lang)}
          message={t('noTransactionsSub', lang)}
        />
      ) : (
        <div className="space-y-2.5">
          {filteredTransactions.map((tx) => {
            const isCredit = tx.type === 'credit_payment';
            const ord = orders.find((o) => o.id === tx.order_id);
            const staffName = getUserName(tx.performed_by_user_id);

            return (
              <Card
                key={tx.id}
                onClick={() => {
                  if (tx.order_id) void handleOpenOrderBill(tx.order_id);
                }}
                className={cn(
                  'p-3.5 flex items-center justify-between gap-3 transition-colors',
                  tx.order_id ? 'cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/60' : ''
                )}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={cn(
                      'w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5',
                      isCredit ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300' : 'bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400'
                    )}
                  >
                    {isCredit ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {ord ? `Order #${ord.order_number}` : isCredit ? t('paymentReceived', lang) : t('manualDebit', lang)}
                      </span>
                      {ord && (
                        <span className="text-[10px] text-emerald-700 dark:text-emerald-300 font-bold bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-1 rounded shrink-0">
                          {t('viewBill', lang)}
                        </span>
                      )}
                      {tx.entry_source === 'kiku_voice' && (
                        <span className="shrink-0 rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[9px] font-extrabold text-teal-800 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-200">Kiku verified</span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                      {formatDateTime(tx.created_at)}
                      {staffName && ` • by ${staffName}`}
                      {tx.payment_mode && ` • ${tx.payment_mode}`}
                    </p>
                    {tx.notes && <p className="text-[11px] text-slate-500 dark:text-slate-400 italic mt-0.5 truncate">{tx.notes}</p>}
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p
                    className={cn(
                      'text-sm font-extrabold tabular-nums',
                      isCredit ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                    )}
                  >
                    {isCredit ? `- ${formatINR(tx.amount)}` : `+ ${formatINR(tx.amount)}`}
                  </p>
                  <p className="text-[10px] text-slate-400 font-medium tabular-nums">
                    {t('balShort', lang)}: {formatINR(tx.balance_after)}
                  </p>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* 8. Profile & Wholesaler Info Card */}
      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {t('accountStoreDetails', lang)}
        </h4>

        {/* Customer Details */}
        <Card className="p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
            <User size={15} className="text-emerald-600 dark:text-emerald-400" />
            <span>{t('myProfile', lang)}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs pt-1">
            <div>
              <span className="text-slate-400 block text-[10px]">{t('shopNameLabel', lang)}</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100 truncate block">{customer?.shop_name}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px]">{t('ownerNameLabel', lang)}</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100 truncate block">{customer?.name}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px]">{t('mobileLabel', lang)}</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100">+91 {customer?.phone}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px]">{t('addressLabel', lang)}</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100 truncate block">
                {customer?.address || '—'}
              </span>
            </div>
          </div>
        </Card>

        {/* Wholesaler Details */}
        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
              <Store size={15} className="text-emerald-600 dark:text-emerald-400" />
              <span>{t('wholesalerDetails', lang)}</span>
            </div>
            {store?.phone && (
              <a
                href={telLink(store.phone)}
                className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1 hover:underline"
              >
                <Phone size={12} />
                <span>{t('callStore', lang)}</span>
              </a>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs pt-1">
            <div>
              <span className="text-slate-400 block text-[10px]">{t('storeNameLabel', lang)}</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100 truncate block">{store?.shop_name}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px]">{t('storeCodeLabel', lang)}</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100">{store?.store_code}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px]">{t('ownerLabel', lang)}</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100 truncate block">{store?.owner_name}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px]">{t('upiIdLabel', lang)}</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100 truncate block">
                {store?.upi_id || t('notSetLabel', lang)}
              </span>
            </div>
          </div>
        </Card>

        {/* Language Selection & Digital Pedhi Card & Logout */}
        <Card className="p-4 space-y-3">
          {store && (
            <button
              type="button"
              onClick={() => setPedhiCardOpen(true)}
              className="w-full min-h-[48px] rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-extrabold flex items-center justify-center gap-2 tactile-btn"
            >
              <QrIcon size={16} /> {t('viewSupplierCard', lang)}
            </button>
          )}

          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
              <Globe size={15} className="text-teal-700 dark:text-teal-400" />
              <span>{t('language', lang)} / भाषा</span>
            </div>
            <LanguageSwitcher />
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <Button
              variant="secondary"
              onClick={signOut}
              className="w-full min-h-[48px] text-red-600 dark:text-red-400 border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              <LogOut size={16} />
              <span>{t('logout', lang)}</span>
            </Button>
          </div>
        </Card>
      </div>

      {store && (
        <DigitalPedhiCardModal open={pedhiCardOpen} onClose={() => setPedhiCardOpen(false)} store={store} />
      )}
    </div>
  );
}
