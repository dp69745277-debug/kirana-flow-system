import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Tag,
  X,
  AlertTriangle,
  Calendar,
  Loader2,
} from 'lucide-react';
import { load as loadCashfree } from '@cashfreepayments/cashfree-js';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/context/AppContext';
import type { PricingPlan, PricingPlanStoreType, Store } from '@/lib/types';
import { Button } from '@/components/ui';

export type UpgradeCycleKey = 'monthly' | 'quarterly' | 'yearly';

export function normalizePlanStoreType(storeType?: string | null): PricingPlanStoreType {
  const clean = (storeType || 'retail').toLowerCase().trim();
  if (clean === 'mix' || clean === 'hybrid') return 'hybrid';
  if (clean === 'wholesale' || clean === 'mandi' || clean === 'retail') return clean;
  return 'retail';
}

interface PlanOption {
  key: UpgradeCycleKey;
  label: string;
  durationLabel: string;
  days: number;
  price: number;
  perMonth: number;
  savingsPct: number;
}

export function SubscriptionUpgradeCard({
  store,
  title = 'Subscription / Upgrade Plan',
  subtitle,
  compact = false,
  onInlinePaid,
  onPaymentError,
  onSelectedSummaryChange,
}: {
  store: Store;
  title?: string;
  subtitle?: string;
  compact?: boolean;
  onInlinePaid?: (orderId: string) => void;
  onPaymentError?: (msg: string) => void;
  onSelectedSummaryChange?: (summary: {
    cycle: UpgradeCycleKey;
    durationLabel: string;
    days: number;
    finalAmount: number;
  }) => void;
}) {
  const { refresh } = useApp();
  const normalizedType = normalizePlanStoreType(store?.store_type);
  const subEndMs = store.subscription_ends_at ? new Date(store.subscription_ends_at).getTime() : 0;
  const isActivePaid =
    Boolean(store.is_active) &&
    store.subscription_status === 'active' &&
    (!store.subscription_ends_at || subEndMs > Date.now());
  const rawCycle = (store.billing_cycle || 'monthly').toLowerCase().trim();
  const currentActiveCycle: UpgradeCycleKey | null = isActivePaid
    ? ((rawCycle === 'quarterly' || rawCycle === 'yearly' ? rawCycle : 'monthly') as UpgradeCycleKey)
    : null;

  const [pricingPlan, setPricingPlan] = useState<PricingPlan | null>(null);
  const [selectedCycle, setSelectedCycle] = useState<UpgradeCycleKey>(() => currentActiveCycle || 'yearly');
  const [cashfreeBusy, setCashfreeBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  // Promo code state
  const [promoInput, setPromoInput] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    discountType: 'flat' | 'percent';
    discountValue: number;
    discountAmount: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    supabase
      .from('pricing_plans')
      .select('*')
      .eq('store_type', normalizedType)
      .maybeSingle()
      .then(({ data, error }) => {
        if (active && !error && data) {
          setPricingPlan(data as PricingPlan);
        }
      });
    return () => {
      active = false;
    };
  }, [normalizedType]);

  const customOverride = Number(store.custom_plan_price || 0);
  const hasOverride = customOverride > 0;

  const options: PlanOption[] = useMemo(() => {
    const stdMonthly = Number(pricingPlan?.monthly_price) || 499;
    const stdQuarterly = Number(pricingPlan?.quarterly_price) || stdMonthly * 3;
    const stdYearly = Number(pricingPlan?.yearly_price) || stdMonthly * 10;

    const monthly = hasOverride ? customOverride : stdMonthly;
    const qRatio = stdMonthly > 0 ? stdQuarterly / stdMonthly : 2.85;
    const yRatio = stdMonthly > 0 ? stdYearly / stdMonthly : 10;

    const quarterly = hasOverride ? Math.round(monthly * qRatio) : stdQuarterly;
    const yearly = hasOverride ? Math.round(monthly * yRatio) : stdYearly;

    const qSavings = monthly > 0 ? Math.max(0, Math.round((1 - quarterly / (monthly * 3)) * 100)) : 0;
    const ySavings = monthly > 0 ? Math.max(0, Math.round((1 - yearly / (monthly * 12)) * 100)) : 0;

    return [
      {
        key: 'monthly',
        label: 'Monthly',
        durationLabel: '30 Days',
        days: 30,
        price: monthly,
        perMonth: monthly,
        savingsPct: 0,
      },
      {
        key: 'quarterly',
        label: 'Quarterly',
        durationLabel: '90 Days',
        days: 90,
        price: quarterly,
        perMonth: Math.round(quarterly / 3),
        savingsPct: qSavings,
      },
      {
        key: 'yearly',
        label: 'Yearly',
        durationLabel: '365 Days',
        days: 365,
        price: yearly,
        perMonth: Math.round(yearly / 12),
        savingsPct: ySavings,
      },
    ];
  }, [pricingPlan, customOverride, hasOverride]);

  const activeOption = options.find((o) => o.key === selectedCycle) || options[0];

  // Re-calculate discount locally if user switches cycle after applying promo code
  const { discountAmount, finalAmount } = useMemo(() => {
    if (!appliedPromo) {
      return { discountAmount: 0, finalAmount: activeOption.price };
    }
    const base = activeOption.price;
    const rawDisc =
      appliedPromo.discountType === 'percent'
        ? Math.round(((base * Math.min(100, appliedPromo.discountValue)) / 100) * 100) / 100
        : Math.min(base, appliedPromo.discountValue);
    const clampedFinal = Math.max(1, Number((base - rawDisc).toFixed(2)));
    return {
      discountAmount: Number((base - clampedFinal).toFixed(2)),
      finalAmount: clampedFinal,
    };
  }, [appliedPromo, activeOption.price]);

  useEffect(() => {
    onSelectedSummaryChange?.({
      cycle: activeOption.key,
      durationLabel: activeOption.durationLabel,
      days: activeOption.days,
      finalAmount,
    });
  }, [activeOption.key, activeOption.durationLabel, activeOption.days, finalAmount, onSelectedSummaryChange]);

  const handleApplyPromo = async () => {
    const clean = promoInput.trim().toUpperCase();
    setPromoError(null);
    if (!clean) {
      setPromoError('Enter a promo code first.');
      return;
    }

    setPromoBusy(true);
    try {
      const { data, error } = await supabase.rpc('validate_promo_code', {
        p_code: clean,
        p_base_amount: activeOption.price,
      });
      if (error) throw error;

      if (!data?.valid) {
        setAppliedPromo(null);
        setPromoError(data?.reason || 'Promo code is invalid or expired.');
        return;
      }

      setAppliedPromo({
        code: String(data.code || clean),
        discountType: data.discount_type === 'percent' ? 'percent' : 'flat',
        discountValue: Number(data.discount_value || 0),
        discountAmount: Number(data.discount_amount || 0),
      });
      setPromoInput(String(data.code || clean));
    } catch (err: unknown) {
      setPromoError((err as Error).message || 'Could not validate promo code.');
    } finally {
      setPromoBusy(false);
    }
  };

  const handleCheckout = async () => {
    setLocalError(null);
    onPaymentError?.('');
    setCashfreeBusy(true);

    try {
      const { data, error } = await supabase.functions.invoke('create-saas-cashfree-order', {
        body: {
          action: 'create',
          store_id: store.id,
          billing_cycle: activeOption.key,
          origin: window.location.origin,
          ...(appliedPromo ? { promo_code: appliedPromo.code } : {}),
        },
      });

      if (error) throw error;
      if (!data?.payment_session_id) {
        throw new Error(data?.error || 'Could not start Cashfree checkout session');
      }

      const mode = data.gateway_mode === 'production' ? 'production' : 'sandbox';
      const cashfree = await loadCashfree({ mode });
      if (!cashfree) {
        throw new Error('Cashfree Payment SDK failed to load. Check internet connection.');
      }

      const checkoutRes = await cashfree.checkout({
        paymentSessionId: data.payment_session_id,
        redirectTarget: '_self',
      });

      if (checkoutRes?.error?.message) {
        throw new Error(checkoutRes.error.message);
      }

      if (checkoutRes?.paymentDetails && data.order_id) {
        if (onInlinePaid) {
          onInlinePaid(data.order_id);
        } else {
          await supabase.functions.invoke('create-saas-cashfree-order', {
            body: { action: 'verify', order_id: data.order_id, store_id: store.id },
          });
          await refresh();
        }
      }
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Failed to launch Cashfree checkout';
      setLocalError(msg);
      onPaymentError?.(msg);
    } finally {
      setCashfreeBusy(false);
    }
  };

  // Current subscription status banner metadata
  const statusInfo = useMemo(() => {
    const isTrial = store.subscription_status === 'trial';
    const isActivePaid = store.subscription_status === 'active' && store.is_active;
    const expiryIso = isActivePaid ? store.subscription_ends_at : store.trial_ends_at;
    const expiryMs = expiryIso ? new Date(expiryIso).getTime() : 0;
    const daysLeft = expiryMs ? Math.max(0, Math.ceil((expiryMs - Date.now()) / 86400000)) : 0;

    if (!store.is_active || store.subscription_status === 'suspended') {
      return { label: 'Suspended', tone: 'rose', detail: 'Account paused' };
    }
    if (isActivePaid && expiryMs > Date.now()) {
      return {
        label: `Active (${store.billing_cycle || 'monthly'})`,
        tone: 'emerald',
        detail: `${daysLeft} day${daysLeft === 1 ? '' : 's'} remaining`,
      };
    }
    if (isTrial && expiryMs > Date.now()) {
      return {
        label: `Free Trial`,
        tone: daysLeft <= 2 ? 'amber' : 'teal',
        detail: `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`,
      };
    }
    return { label: 'Expired', tone: 'amber', detail: 'Renewal required' };
  }, [store]);

  return (
    <div className={compact ? 'space-y-3 text-left' : 'space-y-4 text-left'}>
      {/* Status Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">{title}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {subtitle || `${normalizedType === 'mandi' ? 'Distributor' : normalizedType.charAt(0).toUpperCase() + normalizedType.slice(1)} Plan`}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border ${
              statusInfo.tone === 'emerald'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                : statusInfo.tone === 'rose'
                ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
                : statusInfo.tone === 'amber'
                ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
            }`}
          >
            <Calendar size={12} />
            <span>
              {statusInfo.label} · {statusInfo.detail}
            </span>
          </span>
        </div>
      </div>

      {hasOverride && (
        <div className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between text-xs">
          <span className="font-medium text-slate-600 dark:text-slate-300">
            Special Negotiated Monthly Base Applied
          </span>
          <span className="font-bold text-slate-900 dark:text-white tabular-nums">₹{customOverride}/mo</span>
        </div>
      )}

      {/* Monthly / Quarterly / Yearly Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {options.map((opt) => {
          const selected = opt.key === activeOption.key;
          const isCurrentPlan = currentActiveCycle === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => {
                setSelectedCycle(opt.key);
                setLocalError(null);
              }}
              className={`relative p-3 rounded-xl border text-left transition-colors ${
                selected
                  ? 'border-teal-700 bg-teal-50/60 dark:bg-teal-950/30 dark:border-teal-500 ring-1 ring-teal-600/20'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1 flex-wrap">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100">{opt.label}</span>
                <div className="flex items-center gap-1">
                  {isCurrentPlan && (
                    <span className="px-1.5 py-0.5 rounded bg-teal-700 text-white text-[10px] font-bold">
                      Current Plan
                    </span>
                  )}
                  {opt.savingsPct > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                      Save {opt.savingsPct}%
                    </span>
                  )}
                </div>
              </div>
              <div className="mt-1.5 text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
                ₹{opt.price}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {opt.durationLabel} · ₹{opt.perMonth}/mo
              </div>
            </button>
          );
        })}
      </div>

      {/* Promo Code Input */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Tag size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={promoInput}
              onChange={(e) => {
                setPromoInput(e.target.value.toUpperCase());
                setPromoError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleApplyPromo();
                }
              }}
              placeholder="PROMO CODE (Optional)"
              disabled={Boolean(appliedPromo) || promoBusy}
              className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-slate-100 placeholder:normal-case placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-teal-600/30 disabled:opacity-70"
            />
          </div>

          {appliedPromo ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setAppliedPromo(null);
                setPromoInput('');
                setPromoError(null);
              }}
              className="min-h-[42px] px-3 text-xs font-semibold shrink-0"
            >
              <X size={14} /> Remove
            </Button>
          ) : (
            <Button
              type="button"
              variant="secondary"
              onClick={() => void handleApplyPromo()}
              disabled={promoBusy || !promoInput.trim()}
              className="min-h-[42px] px-4 text-xs font-bold shrink-0"
            >
              {promoBusy ? 'Checking…' : 'Apply'}
            </Button>
          )}
        </div>

        {promoError && (
          <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{promoError}</p>
        )}

        {appliedPromo && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2 text-xs space-y-1">
            <div className="flex items-center justify-between text-emerald-800 dark:text-emerald-300 font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 size={14} /> Promo {appliedPromo.code} applied (
                {appliedPromo.discountType === 'percent'
                  ? `${appliedPromo.discountValue}% off`
                  : `₹${appliedPromo.discountValue} flat off`}
                )
              </span>
              <span className="tabular-nums">-₹{discountAmount}</span>
            </div>
            <div className="flex items-center justify-between text-slate-700 dark:text-slate-200 pt-1 border-t border-emerald-200/70 dark:border-emerald-800/60">
              <span>Original: ₹{activeOption.price}</span>
              <strong className="text-sm text-slate-900 dark:text-white tabular-nums">
                Final Payable: ₹{finalAmount}
              </strong>
            </div>
          </div>
        )}
      </div>

      {localError && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-start gap-2">
          <AlertTriangle size={15} className="shrink-0 mt-0.5" />
          <span>{localError}</span>
        </div>
      )}

      {/* Primary Cashfree Pay CTA */}
      <Button
        type="button"
        variant="primary"
        className="w-full min-h-[48px] font-bold text-sm"
        onClick={() => void handleCheckout()}
        disabled={cashfreeBusy}
      >
        {cashfreeBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CreditCard className="w-4 h-4" />}
        <span>
          {cashfreeBusy
            ? 'Opening Cashfree Checkout...'
            : isActivePaid && currentActiveCycle === activeOption.key
              ? `Extend Plan · Pay ₹${finalAmount} via Cashfree (${activeOption.label})`
              : isActivePaid
                ? `Switch / Upgrade Plan · Pay ₹${finalAmount} (${activeOption.label})`
                : `Pay ₹${finalAmount} via Cashfree (${activeOption.label})`}
        </span>
      </Button>
    </div>
  );
}
