import { useCallback, useEffect, useState } from 'react';
import {
  Truck,
  Plus,
  Copy,
  Check,
  MessageCircle,
  ShieldCheck,
  KeyRound,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/context/AppContext';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import { Card, Button, Input, Select, Label, Modal, Badge, Spinner, EmptyState, useToast } from '@/components/ui';
import { DispatchTrackerCard } from '@/components/DispatchTrackerCard';
import { CelebrationCheck } from '@/components/CelebrationCheck';
import { buildDriverLiteShareText, sendWhatsAppMessage } from '@/services/whatsapp';
import { playNotificationChime } from '@/services/notifications';
import type { CashHandover, Order, TruckDispatch, WholesaleCustomer } from '@/lib/types';

export default function DispatchesScreen() {
  const { store, user } = useApp();
  const { brand } = useBrand();
  const { lang, t } = useLanguage();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [dispatches, setDispatches] = useState<TruckDispatch[]>([]);
  const [handovers, setHandovers] = useState<CashHandover[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<WholesaleCustomer[]>([]);

  // Modal create dispatch
  const [createOpen, setCreateOpen] = useState(false);
  const [orderId, setOrderId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [boraCount, setBoraCount] = useState('10');
  const [weightKg, setWeightKg] = useState('500');
  const [bhadaPerBora, setBhadaPerBora] = useState('40');
  const [saving, setSaving] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [celebrationMsg, setCelebrationMsg] = useState('');

  const loadData = useCallback(async () => {
    if (!store) return;
    setLoading(true);
    const [dRes, hRes, oRes, cRes] = await Promise.all([
      supabase
        .from('truck_dispatches')
        .select('*')
        .eq('store_id', store.id)
        .order('created_at', { ascending: false })
        .limit(60),
      supabase
        .from('cash_handovers')
        .select('*, wholesale_customers(name, shop_name, phone)')
        .eq('store_id', store.id)
        .order('created_at', { ascending: false })
        .limit(60),
      supabase
        .from('orders')
        .select('id, store_id, customer_id, order_number, fulfillment_type, status, subtotal, discount_amount, final_total, payment_mode, paid_amount, khata_amount, seen_by_user_id, delivered_by_user_id, delivery_proof_url, notes, delivered_at, created_at, updated_at, customer:wholesale_customers(name, shop_name, phone)')
        .eq('store_id', store.id)
        .neq('status', 'cancelled')
        .order('created_at', { ascending: false })
        .limit(30),
      supabase
        .from('wholesale_customers')
        .select('*')
        .eq('store_id', store.id)
        .eq('is_active', true)
        .order('shop_name'),
    ]);

    if (dRes.data) setDispatches(dRes.data as TruckDispatch[]);
    if (hRes.data) setHandovers(hRes.data as CashHandover[]);
    if (oRes.data) setOrders(oRes.data as unknown as Order[]);
    if (cRes.data) setCustomers(cRes.data as WholesaleCustomer[]);
    setLoading(false);
  }, [store]);

  useEffect(() => {
    void loadData();
    if (!store) return;
    const channel = supabase
      .channel(`dispatch-otp-${store.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'truck_dispatches', filter: `store_id=eq.${store.id}` }, () => {
        void loadData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_handovers', filter: `store_id=eq.${store.id}` }, () => {
        void loadData();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [store, loadData]);

  const handleOrderSelect = (nextOrderId: string) => {
    setOrderId(nextOrderId);
    const ord = orders.find((o) => o.id === nextOrderId);
    if (ord) {
      setCustomerId(ord.customer_id);
      setCustomerName(ord.customer?.shop_name || ord.customer?.name || '');
      setCustomerPhone(ord.customer?.phone || '');
    }
  };

  const handleCustomerSelect = (nextCustId: string) => {
    setCustomerId(nextCustId);
    const cust = customers.find((c) => c.id === nextCustId);
    if (cust) {
      setCustomerName(cust.shop_name || cust.name);
      setCustomerPhone(cust.phone);
    }
  };

  const totalBhadaPreview =
    Math.max(0, Number(boraCount || 0)) * Math.max(0, Number(bhadaPerBora || 0));

  const handleCreateDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!store || !customerName.trim()) return;
    setSaving(true);
    try {
      const { data: created, error } = await supabase
        .from('truck_dispatches')
        .insert({
          store_id: store.id,
          order_id: orderId || null,
          customer_id: customerId || null,
          customer_name: customerName.trim(),
          customer_phone: customerPhone.trim() || null,
          driver_name: driverName.trim() || 'Gadi Driver',
          driver_phone: driverPhone.trim() || null,
          vehicle_number: vehicleNumber.trim() || null,
          bora_count: Math.max(0, Number(boraCount) || 0),
          weight_kg: Math.max(0, Number(weightKg) || 0),
          bhada_per_bora: Math.max(0, Number(bhadaPerBora) || 0),
          total_bhada: totalBhadaPreview,
          status: 'packed',
        })
        .select('*')
        .single();

      if (error || !created) throw error || new Error('Failed to create dispatch');

      await supabase.from('audit_logs').insert({
        store_id: store.id,
        actor_user_id: user?.id ?? null,
        actor_id: user?.auth_user_id ?? null,
        action: 'dispatch_created',
        entity_type: 'truck_dispatch',
        entity_id: created.id,
        new_value: created,
      });

      toast('Truck Dispatch created with zero-login Driver link!');
      setCreateOpen(false);
      setDriverName('');
      setDriverPhone('');
      setVehicleNumber('');
      await loadData();
    } catch (err: unknown) {
      toast((err as Error).message || 'Could not create dispatch', 'error');
    } finally {
      setSaving(false);
    }
  };

  const driverUrlFor = (token: string) => `${window.location.origin}/driver/${token}`;

  const copyDriverLink = async (d: TruckDispatch) => {
    await navigator.clipboard.writeText(driverUrlFor(d.driver_token));
    setCopiedId(d.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleVerifyOtp = async (handover: CashHandover) => {
    const code = (otpInputs[handover.id] || '').trim();
    if (code.length !== 4) {
      toast('Enter valid 4-digit OTP', 'error');
      return;
    }
    setVerifyingId(handover.id);
    try {
      const { data, error } = await supabase.rpc('confirm_cash_handover_otp', {
        p_handover_id: handover.id,
        p_otp_code: code,
      });
      if (error) throw error;
      if (data && data.ok === false) {
        toast(data.error || 'Invalid 4-digit OTP code', 'error');
        return;
      }
      playNotificationChime('success');
      setCelebrationMsg(`₹${handover.amount} verified from ${handover.driver_name} & credited to Khata!`);
      setTimeout(() => setCelebrationMsg(''), 5000);
      await loadData();
    } catch (err: unknown) {
      toast((err as Error).message || 'OTP verification failed', 'error');
    } finally {
      setVerifyingId(null);
    }
  };

  const handleDispute = async (handover: CashHandover) => {
    try {
      const { error } = await supabase.rpc('dispute_cash_handover', {
        p_handover_id: handover.id,
        p_reason: 'Cash mismatch reported by Mandi Owner',
      });
      if (error) throw error;
      toast('Cash handover marked Disputed');
      await loadData();
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to mark disputed', 'error');
    }
  };

  const advanceStatus = async (d: TruckDispatch, nextStatus: TruckDispatch['status']) => {
    const { error } = await supabase
      .from('truck_dispatches')
      .update({ status: nextStatus })
      .eq('id', d.id);
    if (!error) {
      toast(`Dispatch marked ${t(`dispatch.${nextStatus}`)}`);
      await loadData();
    }
  };

  if (!store) return null;

  return (
    <div className="space-y-6 pb-8">
      {/* Header + 1 Clear Primary CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100">
            {t('nav.dispatches')} & {t('otp.title')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Zero-login Driver Lite link • 4-Stage Tracker • Cash-in-Transit 4-digit OTP
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => void loadData()} className="min-h-[48px]">
            <RefreshCw size={16} />
          </Button>
          <Button
            onClick={() => setCreateOpen(true)}
            className="min-h-[48px] px-4 bg-brand text-white font-bold shadow-md tactile-btn"
          >
            <Plus size={18} /> {t('cta.createDispatch')}
          </Button>
        </div>
      </div>

      <CelebrationCheck show={Boolean(celebrationMsg)} title={t('otp.verifiedToast')} subtitle={celebrationMsg} />

      {/* Cash-in-Transit Pending OTP Alerts */}
      {handovers.length > 0 && (
        <Card className="p-4 space-y-3 border-amber-300/60 dark:border-amber-800/50 bg-amber-50/40 dark:bg-amber-950/20">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <KeyRound size={17} className="text-amber-600" />
              {t('otp.title')} ({handovers.filter((h) => h.status === 'given_to_driver').length} pending)
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {handovers.map((h) => (
              <div
                key={h.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                      {h.wholesale_customers?.shop_name || h.wholesale_customers?.name || 'Buyer'}
                    </div>
                    <div className="text-xs text-slate-500">
                      Driver: <strong>{h.driver_name}</strong> • ₹
                      <strong className="text-slate-900 dark:text-white">{Number(h.amount).toLocaleString('en-IN')}</strong>
                    </div>
                  </div>
                  <Badge
                    tone={
                      h.status === 'received_by_owner'
                        ? 'green'
                        : h.status === 'disputed'
                        ? 'red'
                        : 'amber'
                    }
                  >
                    {h.status === 'received_by_owner'
                      ? t('otp.confirmedStatus')
                      : h.status === 'disputed'
                      ? t('otp.disputedStatus')
                      : t('otp.pendingStatus')}
                  </Badge>
                </div>

                {h.status === 'given_to_driver' && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      placeholder={t('otp.enterCode')}
                      value={otpInputs[h.id] || ''}
                      onChange={(e) =>
                        setOtpInputs((prev) => ({
                          ...prev,
                          [h.id]: e.target.value.replace(/\D/g, '').slice(0, 4),
                        }))
                      }
                      className="w-36 font-mono text-center tracking-widest font-bold min-h-[48px]"
                    />
                    <Button
                      onClick={() => void handleVerifyOtp(h)}
                      disabled={verifyingId === h.id}
                      className="min-h-[48px] bg-brand text-white font-bold flex-1"
                    >
                      <ShieldCheck size={16} />
                      {verifyingId === h.id ? 'Checking...' : t('cta.confirmOtp')}
                    </Button>
                    <button
                      type="button"
                      onClick={() => void handleDispute(h)}
                      title="Dispute Cash"
                      className="min-h-[48px] px-3 rounded-xl border border-rose-200 text-rose-600 text-xs font-bold hover:bg-rose-50 inline-flex items-center gap-1"
                    >
                      <AlertTriangle size={14} /> Dispute
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Truck Dispatches List */}
      {loading ? (
        <Spinner label="Loading dispatches..." />
      ) : dispatches.length === 0 ? (
        <EmptyState
          icon={<Truck size={28} />}
          title="No Gadi / Truck Dispatches Yet"
          subtitle="Create a dispatch to track Bora, Bhada, Load Photo, and send a Zero-Login link to the driver."
        />
      ) : (
        <div className="space-y-3">
          {dispatches.map((d) => (
            <div key={d.id} className="space-y-2">
              <DispatchTrackerCard dispatch={d} />
              <div className="flex flex-wrap items-center gap-2 px-1">
                <button
                  type="button"
                  onClick={() => void copyDriverLink(d)}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1.5 tactile-btn"
                >
                  {copiedId === d.id ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  {copiedId === d.id ? 'Link Copied' : t('dispatch.driverLiteLink')}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void sendWhatsAppMessage({
                      phone: d.driver_phone,
                      text: buildDriverLiteShareText({
                        appName: brand.app_name,
                        shopName: store.shop_name,
                        dispatch: d,
                        driverUrl: driverUrlFor(d.driver_token),
                        lang,
                      }),
                    })
                  }
                  className="min-h-[44px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 tactile-btn"
                >
                  <MessageCircle size={14} /> {t('dispatch.sendDriverWa')}
                </button>
                {d.status === 'packed' && (
                  <button
                    type="button"
                    onClick={() => void advanceStatus(d, 'loaded')}
                    className="min-h-[44px] px-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold"
                  >
                    Mark Loaded
                  </button>
                )}
                {d.status === 'loaded' && (
                  <button
                    type="button"
                    onClick={() => void advanceStatus(d, 'on_the_way')}
                    className="min-h-[44px] px-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold"
                  >
                    On The Way
                  </button>
                )}
                {(d.status === 'loaded' || d.status === 'on_the_way') && (
                  <button
                    type="button"
                    onClick={() => void advanceStatus(d, 'delivered')}
                    className="min-h-[44px] px-3 rounded-xl bg-teal-50 border border-teal-300 text-teal-900 text-xs font-bold"
                  >
                    {t('cta.markDelivered')}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Dispatch Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t('cta.createDispatch')} size="md">
        <form onSubmit={(e) => void handleCreateDispatch(e)} className="space-y-3">
          {orders.length > 0 && (
            <div>
              <Label>Link to Order (Optional)</Label>
              <Select value={orderId} onChange={(e) => handleOrderSelect(e.target.value)}>
                <option value="">-- Direct Mandi Dispatch (No Order) --</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    #{o.order_number} • {o.customer?.shop_name || o.customer?.name} (₹{o.final_total})
                  </option>
                ))}
              </Select>
            </div>
          )}

          {customers.length > 0 && (
            <div>
              <Label>Select Registered Buyer</Label>
              <Select value={customerId} onChange={(e) => handleCustomerSelect(e.target.value)}>
                <option value="">-- Choose Buyer or Type Below --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.shop_name} ({c.name})
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label required>Buyer / Party Name</Label>
              <Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} required />
            </div>
            <div>
              <Label>Buyer Phone</Label>
              <Input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label required>Driver Name</Label>
              <Input value={driverName} onChange={(e) => setDriverName(e.target.value)} placeholder="Ramesh Driver" required />
            </div>
            <div>
              <Label>Driver Mobile</Label>
              <Input value={driverPhone} onChange={(e) => setDriverPhone(e.target.value)} placeholder="98XXXXXXXX" />
            </div>
            <div>
              <Label>Gadi Number</Label>
              <Input value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} placeholder="MH-12-AB-1234" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label required>{t('dispatch.bora')}</Label>
              <Input type="number" min={0} value={boraCount} onChange={(e) => setBoraCount(e.target.value)} required />
            </div>
            <div>
              <Label>{t('dispatch.weightKg')}</Label>
              <Input type="number" min={0} value={weightKg} onChange={(e) => setWeightKg(e.target.value)} />
            </div>
            <div>
              <Label>{t('dispatch.bhadaPerBora')}</Label>
              <Input type="number" min={0} value={bhadaPerBora} onChange={(e) => setBhadaPerBora(e.target.value)} />
            </div>
          </div>

          <div className="rounded-xl bg-[#FAF9F6] dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3 flex items-center justify-between text-sm font-bold">
            <span>{t('dispatch.totalBhada')}</span>
            <span className="text-lg text-amber-700 dark:text-amber-400">₹{totalBhadaPreview.toLocaleString('en-IN')}</span>
          </div>

          <Button type="submit" disabled={saving} className="w-full min-h-[48px] bg-brand text-white font-bold">
            {saving ? 'Creating...' : t('cta.createDispatch')}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
