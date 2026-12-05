import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ShieldOff,
  Clock,
  CreditCard,
  MessageSquare,
  Loader2,
  Sparkles,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  QrCode,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { load as loadCashfree } from '@cashfreepayments/cashfree-js';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/context/AppContext';
import type { PricingPlan, PricingPlanStoreType } from '@/lib/types';
import { Button, Card, DotGrid } from '@/components/ui';

type CycleKey = 'monthly' | 'quarterly' | 'yearly' | 'custom';

function normalizePlanStoreType(storeType?: string | null): PricingPlanStoreType {
  const clean = (storeType || 'retail').toLowerCase().trim();
  if (clean === 'mix' || clean === 'hybrid') return 'hybrid';
  if (clean === 'wholesale' || clean === 'mandi' || clean === 'retail') return clean;
  return 'retail';
}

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
    store_name?: string;
    admin_whatsapp?: string;
    admin_phone?: string;
    admin_upi_id?: string;
    gateway_enabled?: boolean;
    gateway_provider?: string;
  } | null>(null);
  const [pricingPlan, setPricingPlan] = useState<PricingPlan | null>(null);
  const [selectedCycle, setSelectedCycle] = useState<CycleKey>('monthly');
  const [loading, setLoading] = useState(true);

  // Cashfree primary checkout & return-redirect verification state
  const [cashfreeBusy, setCashfreeBusy] = useState(false);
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
          await new Promise((r) => setTimeout(r, 1200));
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
    async function loadPaywallPricing() {
      try {
        const planReq = supabase
          .from('pricing_plans')
          .select('*')
          .eq('store_type', normalizedType)
          .maybeSingle();

        const accessReq = store?.id
          ? supabase.rpc('get_store_access_status', { p_store_id: store.id })
          : Promise.resolve({ data: null, error: null });

        const [planRes, accessRes] = await Promise.all([planReq, accessReq]);
        if (!active) return;

        if (!planRes.error && planRes.data) {
          setPricingPlan(planRes.data as PricingPlan);
        }
        if (!accessRes.error && accessRes.data) {
          setAccess(accessRes.data);
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadPaywallPricing();
    return () => {
      active = false;
    };
  }, [store?.id, normalizedType]);

  // Automatically verify Cashfree order if returned via ?cf_order_id=...
  useEffect(() => {
    if (cfReturnOrderId && store?.id) {
      void verifyCashfreeReturn(cfReturnOrderId);
    }
  }, [cfReturnOrderId, store?.id, verifyCashfreeReturn]);

  const customOverridePrice = Number(store?.custom_plan_price || 0);
  const hasCustomOverride = customOverridePrice > 0;

  const isExpired =
    access?.reason === 'trial_expired' ||
    store?.subscription_status === 'expired' ||
    (store?.subscription_status === 'trial' &&
      store?.trial_ends_at &&
      new Date(store.trial_ends_at).getTime() < Date.now()) ||
    (store?.subscription_status === 'active' &&
      store?.subscription_ends_at &&
      new Date(store.subscription_ends_at).getTime() < Date.now());

  const cycleOptions = useMemo(() => {
    const monthly = Number(pricingPlan?.monthly_price) || Number(access?.amount_due) || 499;
    const quarterly = Number(pricingPlan?.quarterly_price) || monthly * 3;
    const yearly = Number(pricingPlan?.yearly_price) || monthly * 10;
    const customDays = Number(pricingPlan?.custom_days) || 180;
    const customPrice = Number(pricingPlan?.custom_price) || monthly * 5;

    return [
      { key: 'monthly' as const, label: 'Monthly', durationLabel: '30 Days', days: 30, price: monthly },
      { key: 'quarterly' as const, label: 'Quarterly', durationLabel: '90 Days', days: 90, price: quarterly },
      { key: 'yearly' as const, label: 'Yearly', durationLabel: '365 Days', days: 365, price: yearly },
      {
        key: 'custom' as const,
        label: 'Custom Plan',
        durationLabel: `${customDays} Days`,
        days: customDays,
        price: customPrice,
      },
    ];
  }, [pricingPlan, access?.amount_due]);

  const activeCycle = cycleOptions.find((c) => c.key === selectedCycle) || cycleOptions[0];
  const payableAmount = hasCustomOverride ? customOverridePrice : activeCycle.price;
  const payableDays = hasCustomOverride ? 30 : activeCycle.days;
  const payableLabel = hasCustomOverride
    ? 'Custom Negotiated Monthly Rate'
    : `${activeCycle.label} (${activeCycle.durationLabel})`;

  // Primary CTA: Pay via Cashfree JS SDK v3
  const handlePayCashfree = async () => {
    if (!store?.id) return;
    try {
      setPayError(null);
      setCashfreeBusy(true);

      const { data, error } = await supabase.functions.invoke('create-saas-cashfree-order', {
        body: {
          action: 'create',
          store_id: store.id,
          billing_cycle: hasCustomOverride ? 'monthly' : activeCycle.key,
          origin: window.location.origin,
        },
      });

      if (error) throw error;
      if (!data?.payment_session_id) {
        throw new Error(data?.error || 'Could not start Cashfree checkout session');
      }

      const mode = data.gateway_mode === 'production' ? 'production' : 'sandbox';
      const cashfree = await loadCashfree({ mode });
      if (!cashfree) {
        throw new Error('Cashfree Payment SDK failed to load. Please check internet connection.');
      }

      const checkoutResult = await cashfree.checkout({
        paymentSessionId: data.payment_session_id,
        redirectTarget: '_self',
      });

      if (checkoutResult?.error?.message) {
        throw new Error(checkoutResult.error.message);
      }

      // If SDK resolved inline without full-page redirect, verify order immediately
      if (checkoutResult?.paymentDetails && data.order_id) {
        setCfReturnOrderId(data.order_id);
        await verifyCashfreeReturn(data.order_id);
      }
    } catch (err: unknown) {
      setPayError((err as Error).message || 'Failed to launch Cashfree checkout');
    } finally {
      setCashfreeBusy(false);
    }
  };

  // Secondary Fallback: Manual Direct UPI QR
  const handleGenerateUpiFallback = async () => {
    if (!store?.id) return;
    try {
      setPayingUpi(true);
      const res = await supabase.functions.invoke('create-saas-renewal-order', {
        body: {
          store_id: store.id,
          plan_name: 'pro',
          billing_cycle: hasCustomOverride ? 'monthly' : activeCycle.key,
          days_to_add: payableDays,
          amount: payableAmount,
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
    const text = `Namaste! My store "${store?.shop_name}" (${store?.store_code}) [${normalizedType.toUpperCase()}] subscription has ended. I want to renew the ${payableLabel} plan (₹${payableAmount}).`;
    window.open(`https://wa.me/${full}?text=${encodeURIComponent(text)}`, '_blank');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#090d16] flex items-center justify-center p-4">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  // Cashfree Return / Celebratory Unlock Screen
  if (cfVerifyState === 'verifying' || cfVerifyState === 'unlocked') {
    return (
      <div className="relative min-h-screen bg-slate-50 dark:bg-[#090d16] flex items-center justify-center p-4 overflow-hidden">
        <DotGrid dotSize={1.5} gap={24} />
        <Card className="relative z-10 p-8 max-w-md w-full text-center space-y-5 bg-white dark:bg-slate-900 shadow-2xl border-slate-200/80 dark:border-slate-800/80">
          {cfVerifyState === 'verifying' ? (
            <>
              <div className="mx-auto w-16 h-16 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center shadow-sm">
                <Loader2 size={32} className="animate-spin" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Verifying payment...</h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">{cfVerifyMsg}</p>
              </div>
            </>
          ) : (
            <>
              <div className="mx-auto w-16 h-16 rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-lg animate-bounce">
                <CheckCircle2 size={36} />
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
    <div className="relative min-h-screen bg-slate-50 dark:bg-[#090d16] flex items-center justify-center p-4 overflow-hidden">
      <DotGrid dotSize={1.5} gap={24} />
      <Card className="relative z-10 p-6 sm:p-8 max-w-md w-full text-center space-y-5 bg-white dark:bg-slate-900 shadow-2xl border-slate-200/80 dark:border-slate-800/80">
        {/* Header Icon */}
        <div className="mx-auto w-16 h-16 rounded-2xl flex items-center justify-center shadow-lg">
          {isExpired ? (
            <div className="w-16 h-16 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Clock size={32} />
            </div>
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <ShieldOff size={32} />
            </div>
          )}
        </div>

        {/* Title & Shop Info */}
        <div>
          <div className="flex items-center justify-center gap-2">
            <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
              {store?.store_code}
            </span>
            <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300">
              {normalizedType} Plan
            </span>
          </div>
          <h1 className="mt-2 text-xl font-extrabold text-slate-900 dark:text-white">
            {isExpired ? 'Subscription / Trial Expired' : 'Store Access Suspended'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {isExpired
              ? pricingPlan?.plan_tagline ||
                `Your access for "${store?.shop_name}" has ended. Renew in 1 tap to unlock billing, inventory & orders immediately.`
              : `Access for "${store?.shop_name}" has been temporarily paused by the platform administrator. Your data remains completely safe.`}
          </p>
        </div>

        {/* Returned Cashfree Failure / Pending Retry Box */}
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

        {/* Expired Renewal Pricing Box */}
        {isExpired && (
          <div className="p-4 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-left space-y-3">
            {hasCustomOverride ? (
              <div className="p-3 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-emerald-300 dark:border-emerald-700 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                    <Sparkles className="w-3.5 h-3.5" /> Special Negotiated Rate
                  </span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="flex items-baseline justify-between pt-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Monthly Override Price:
                  </span>
                  <span className="text-2xl font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                    ₹{customOverridePrice}
                    <span className="text-xs font-normal text-slate-500">/mo</span>
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                    Choose Renewal Plan
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    ₹{payableAmount} ({activeCycle.durationLabel})
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {cycleOptions.map((opt) => {
                    const selected = activeCycle.key === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          setSelectedCycle(opt.key);
                          setUpiOrderData(null);
                          setPayError(null);
                        }}
                        className={`p-2.5 rounded-xl border text-left transition-all ${
                          selected
                            ? 'bg-white dark:bg-slate-900 border-emerald-600 ring-2 ring-emerald-500/20 shadow-xs'
                            : 'bg-white/60 dark:bg-slate-900/50 border-emerald-200/70 dark:border-emerald-800/60 hover:border-emerald-400'
                        }`}
                      >
                        <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                          {opt.label}
                        </div>
                        <div className="text-base font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                          ₹{opt.price}
                        </div>
                        <div className="text-[10px] text-slate-500">{opt.durationLabel}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1 pt-1">
              <div>✓ Instant UPI, Cards &amp; Netbanking unlock</div>
              <div>✓ Unlimited inventory, GST/Thermal billing &amp; Khata</div>
              <div>✓ WhatsApp PDF bills &amp; live buyer portal sync</div>
            </div>

            {/* Primary CTA: Cashfree Payment Gateway */}
            <Button
              variant="primary"
              className="w-full min-h-[48px] font-bold text-sm"
              onClick={() => void handlePayCashfree()}
              loading={cashfreeBusy}
              icon={<CreditCard className="w-4 h-4" />}
            >
              {cashfreeBusy ? 'Opening Cashfree Checkout...' : `Pay ₹${payableAmount} via Cashfree`}
            </Button>

            {/* Secondary Tucked Direct UPI QR Fallback */}
            <div className="pt-1 border-t border-emerald-200/70 dark:border-emerald-800/50">
              <button
                type="button"
                onClick={() => {
                  const next = !showUpiFallback;
                  setShowUpiFallback(next);
                  if (next && !upiOrderData && !payingUpi) {
                    void handleGenerateUpiFallback();
                  }
                }}
                className="w-full flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:underline"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Or pay via direct UPI QR</span>
                {showUpiFallback ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {showUpiFallback && (
                <div className="pt-2 text-center space-y-3">
                  {payingUpi ? (
                    <div className="py-4 flex flex-col items-center gap-2 text-xs text-slate-500">
                      <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
                      <span>Generating Direct UPI QR...</span>
                    </div>
                  ) : upiOrderData ? (
                    <>
                      <div className="p-3 bg-white rounded-xl border border-slate-200 inline-block shadow-sm">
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
                      Generate Direct UPI QR (₹{payableAmount})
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
    </div>
  );
}
