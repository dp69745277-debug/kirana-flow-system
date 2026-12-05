import { useState, useEffect, useCallback } from 'react';
import {
  ShieldOff,
  Clock,
  MessageSquare,
  Loader2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  QrCode,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/context/AppContext';
import {
  SubscriptionUpgradeCard,
  normalizePlanStoreType,
  type UpgradeCycleKey,
} from '@/components/SubscriptionUpgradeCard';
import { LegalFooter } from '@/components/LegalPages';
import { Button, Card } from '@/components/ui';

function getCfOrderIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const val = new URLSearchParams(window.location.search).get('cf_order_id');
  return val ? val.trim() : null;
}

function clearCfOrderIdFromUrl() {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (url.searchParams.has('cf_order_id')) {
    url.searchParams.delete('cf_order_id');
    const nextUrl = `${url.pathname}${url.searchParams.toString() ? `?${url.searchParams.toString()}` : ''}${url.hash}`;
    window.history.replaceState({}, '', nextUrl);
  }
}

export default function SuspendedScreen({
  onUnlocked,
}: {
  onUnlocked?: () => void;
}) {
  const { store, signOut, refresh } = useApp();
  const [access, setAccess] = useState<{
    allowed: boolean;
    reason: 'active' | 'trial_expired' | 'suspended' | 'not_found';
    days_left: number;
    amount_due: number;
    admin_whatsapp?: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedSummary, setSelectedSummary] = useState<{
    cycle: UpgradeCycleKey;
    durationLabel: string;
    days: number;
    finalAmount: number;
  }>({
    cycle: 'yearly',
    durationLabel: '365 Days',
    days: 365,
    finalAmount: 4999,
  });

  // Cashfree return redirect verification state
  const [payError, setPayError] = useState<string | null>(null);
  const [cfReturnOrderId, setCfReturnOrderId] = useState<string | null>(() => getCfOrderIdFromUrl());
  const [cfVerifyState, setCfVerifyState] = useState<'idle' | 'verifying' | 'unlocked' | 'failed'>(() =>
    getCfOrderIdFromUrl() ? 'verifying' : 'idle'
  );
  const [cfVerifyMsg, setCfVerifyMsg] = useState<string>('');

  // Secondary Direct UPI QR fallback state (collapsed by default)
  const [showUpiFallback, setShowUpiFallback] = useState(false);
  const [payingUpi, setPayingUpi] = useState(false);
  const [upiOrderData, setUpiOrderData] = useState<{
    payment_id?: string;
    gateway_order_id?: string;
    qr_payload?: string;
    payment_url?: string;
    admin_upi_id?: string;
    amount?: number;
  } | null>(null);
  const [verifyingUpi, setVerifyingUpi] = useState(false);

  const normalizedType = normalizePlanStoreType(store?.store_type);

  const verifyCashfreeReturn = useCallback(
    async (orderId: string) => {
      if (!store?.id || !orderId) return;
      setCfVerifyState('verifying');
      setCfVerifyMsg('Confirming your payment with Cashfree...');
      setPayError(null);

      try {
        const { data, error } = await supabase.functions.invoke('create-saas-cashfree-order', {
          body: {
            action: 'verify',
            order_id: orderId,
            store_id: store.id,
          },
        });

        if (error) throw error;

        if (data?.unlocked || data?.status === 'PAID') {
          setCfVerifyState('unlocked');
          setCfVerifyMsg('Payment Confirmed! Unlocking your store dashboard...');
          await new Promise((r) => setTimeout(r, 1100));
          clearCfOrderIdFromUrl();
          setCfReturnOrderId(null);
          await refresh();
          onUnlocked?.();
        } else {
          setCfVerifyState('failed');
          setCfVerifyMsg(
            data?.message || `Payment is currently ${data?.status || 'pending'}. If amount was debited, retry verification.`
          );
        }
      } catch (err: unknown) {
        setCfVerifyState('failed');
        setCfVerifyMsg((err as Error).message || 'Could not confirm Cashfree payment status yet.');
      }
    },
    [store?.id, refresh, onUnlocked]
  );

  useEffect(() => {
    let active = true;
    if (store?.id) {
      supabase
        .rpc('get_store_access_status', { p_store_id: store.id })
        .then(({ data, error }) => {
          if (!active) return;
          if (!error && data) setAccess(data);
          setLoading(false);
        });
    } else {
      setLoading(false);
    }
    return () => {
      active = false;
    };
  }, [store?.id]);

  useEffect(() => {
    if (cfReturnOrderId && store?.id) {
      void verifyCashfreeReturn(cfReturnOrderId);
    }
  }, [cfReturnOrderId, store?.id, verifyCashfreeReturn]);

  const isExpired =
    access?.reason === 'trial_expired' ||
    store?.subscription_status === 'expired' ||
    (store?.subscription_status === 'trial' &&
      store?.trial_ends_at &&
      new Date(store.trial_ends_at).getTime() < Date.now()) ||
    (store?.subscription_status === 'active' &&
      store?.subscription_ends_at &&
      new Date(store.subscription_ends_at).getTime() < Date.now());

  const handleGenerateUpiFallback = async () => {
    if (!store?.id) return;
    try {
      setPayingUpi(true);
      const res = await supabase.functions.invoke('create-saas-renewal-order', {
        body: {
          store_id: store.id,
          plan_name: 'pro',
          billing_cycle: selectedSummary.cycle,
          days_to_add: selectedSummary.days,
          amount: selectedSummary.finalAmount,
        },
      });
      if (res.error) throw res.error;
      setUpiOrderData(res.data);

      if (res.data?.payment_url && window.innerWidth < 768) {
        window.open(res.data.payment_url, '_blank');
      }
    } catch (err: unknown) {
      setPayError((err as Error).message || 'Failed to generate UPI QR');
    } finally {
      setPayingUpi(false);
    }
  };

  const handleVerifyUpiPayment = async () => {
    if (!upiOrderData?.gateway_order_id) return;
    try {
      setVerifyingUpi(true);
      const res = await supabase.functions.invoke('verify-saas-renewal-webhook', {
        body: {
          gateway_order_id: upiOrderData.gateway_order_id,
          payment_id: upiOrderData.payment_id,
        },
      });

      if (res.data?.ok) {
        setCfVerifyState('unlocked');
        setCfVerifyMsg('Payment verified! Unlocking your store dashboard...');
        await new Promise((r) => setTimeout(r, 1000));
        await refresh();
        onUnlocked?.();
      } else {
        setPayError('Payment not verified yet. If you paid via UPI, please allow 10-30 seconds or reach out to support.');
      }
    } catch (err: unknown) {
      setPayError((err as Error).message || 'Verification check error');
    } finally {
      setVerifyingUpi(false);
    }
  };

  const handleContactWhatsApp = () => {
    const phone = access?.admin_whatsapp || '9876543210';
    const clean = phone.replace(/\D/g, '');
    const full = clean.startsWith('91') ? clean : `91${clean}`;
    const text = `Namaste! My store "${store?.shop_name}" (${store?.store_code}) [${normalizedType.toUpperCase()}] subscription has ended. I want to renew the ${selectedSummary.cycle} (${selectedSummary.durationLabel}) plan (₹${selectedSummary.finalAmount}).`;
    window.open(`https://wa.me/${full}?text=${encodeURIComponent(text)}`, '_blank');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] flex items-center justify-center p-4">
        <Loader2 className="w-8 h-8 animate-spin text-teal-700" />
      </div>
    );
  }

  // Cashfree Return / Celebratory Unlock Screen
  if (cfVerifyState === 'verifying' || cfVerifyState === 'unlocked') {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] flex flex-col items-center justify-center p-4">
        <Card className="p-8 max-w-md w-full text-center space-y-5 bg-white dark:bg-slate-900 shadow-sm border border-slate-200 dark:border-slate-800">
          {cfVerifyState === 'verifying' ? (
            <>
              <div className="mx-auto w-14 h-14 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400 flex items-center justify-center">
                <Loader2 size={28} className="animate-spin" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Verifying payment...</h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">{cfVerifyMsg}</p>
              </div>
            </>
          ) : (
            <>
              <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <CheckCircle2 size={32} />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-xl font-extrabold text-emerald-700 dark:text-emerald-400">
                  Subscription Activated!
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-300">{cfVerifyMsg}</p>
              </div>
            </>
          )}
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] flex flex-col items-center justify-center p-4">
      <Card className="p-6 sm:p-8 max-w-lg w-full text-center space-y-5 bg-white dark:bg-slate-900 shadow-sm border border-slate-200 dark:border-slate-800">
        {/* Header Icon */}
        <div className="mx-auto w-14 h-14 rounded-2xl flex items-center justify-center">
          {isExpired ? (
            <div className="w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center border border-amber-200 dark:border-amber-800">
              <Clock size={28} />
            </div>
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center border border-rose-200 dark:border-rose-800">
              <ShieldOff size={28} />
            </div>
          )}
        </div>

        {/* Title & Shop Info */}
        <div>
          <div className="flex items-center justify-center gap-2">
            <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
              {store?.store_code}
            </span>
            <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
              {normalizedType} Plan
            </span>
          </div>
          <h1 className="mt-2.5 text-xl font-extrabold text-slate-900 dark:text-white">
            {isExpired ? 'Subscription / Trial Expired' : 'Store Access Suspended'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {isExpired
              ? `Access for "${store?.shop_name}" has ended. Choose Monthly, Quarterly, or Yearly to unlock your dashboard immediately.`
              : `Access for "${store?.shop_name}" has been temporarily paused by the platform administrator. Your data remains safe.`}
          </p>
        </div>

        {cfVerifyState === 'failed' && cfReturnOrderId && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-left space-y-2.5">
            <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200 font-semibold">
              <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
              <span>{cfVerifyMsg}</span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                className="flex-1 min-h-[40px] text-xs font-bold"
                onClick={() => void verifyCashfreeReturn(cfReturnOrderId)}
              >
                <RefreshCw size={14} /> Re-check Payment
              </Button>
              <Button
                variant="ghost"
                className="min-h-[40px] text-xs"
                onClick={() => {
                  clearCfOrderIdFromUrl();
                  setCfReturnOrderId(null);
                  setCfVerifyState('idle');
                }}
              >
                Dismiss
              </Button>
            </div>
          </div>
        )}

        {payError && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300 text-left flex items-start gap-2">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <span>{payError}</span>
          </div>
        )}

        {/* Expired Plan Selector + Promo Code + Cashfree Checkout */}
        {isExpired && store && (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3">
            <SubscriptionUpgradeCard
              store={store}
              compact
              title="Choose Renewal Plan"
              onPaymentError={(msg) => msg && setPayError(msg)}
              onSelectedSummaryChange={setSelectedSummary}
              onInlinePaid={(orderId) => {
                setCfReturnOrderId(orderId);
                void verifyCashfreeReturn(orderId);
              }}
            />

            {/* Secondary Tucked Direct UPI QR Fallback */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => {
                  const next = !showUpiFallback;
                  setShowUpiFallback(next);
                  if (next && !upiOrderData && !payingUpi) {
                    void handleGenerateUpiFallback();
                  }
                }}
                className="w-full flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:underline"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Or pay via direct UPI QR</span>
                {showUpiFallback ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {showUpiFallback && (
                <div className="pt-2 text-center space-y-3">
                  {payingUpi ? (
                    <div className="py-4 flex flex-col items-center gap-2 text-xs text-slate-500">
                      <Loader2 className="w-5 h-5 animate-spin text-teal-600" />
                      <span>Generating Direct UPI QR...</span>
                    </div>
                  ) : upiOrderData ? (
                    <>
                      <div className="p-3 bg-white rounded-xl border border-slate-200 inline-block">
                        <p className="text-[11px] font-bold text-slate-600 mb-1">Scan &amp; Pay via any UPI App</p>
                        <img
                          src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(
                            upiOrderData.qr_payload || ''
                          )}`}
                          alt="UPI QR"
                          className="w-36 h-36 mx-auto"
                        />
                        <p className="font-mono text-[11px] text-slate-500 mt-1">{upiOrderData.admin_upi_id}</p>
                      </div>

                      <Button
                        variant="secondary"
                        size="sm"
                        className="w-full min-h-[44px]"
                        onClick={() => void handleVerifyUpiPayment()}
                        loading={verifyingUpi}
                      >
                        I Have Paid (Verify &amp; Open)
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() => void handleGenerateUpiFallback()}
                    >
                      Generate Direct UPI QR (₹{selectedSummary.finalAmount})
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Contact Support & Sign Out */}
        <div className="space-y-2 pt-1">
          <Button
            variant="outline"
            className="w-full min-h-[44px] text-slate-700 dark:text-slate-300"
            onClick={handleContactWhatsApp}
            icon={<MessageSquare className="w-4 h-4 text-emerald-600" />}
          >
            Chat with Platform Support on WhatsApp
          </Button>

          <Button
            variant="ghost"
            size="sm"
            className="w-full text-slate-400 hover:text-rose-600"
            onClick={() => signOut()}
          >
            Sign Out
          </Button>
        </div>
      </Card>

      <LegalFooter className="mt-4" />
    </div>
  );
}
