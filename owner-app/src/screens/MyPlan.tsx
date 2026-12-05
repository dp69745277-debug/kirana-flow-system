import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Crown,
  Calendar,
  CheckCircle2,
  Clock,
  ShieldOff,
  Receipt,
  RefreshCw,
  Tag,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { supabase } from '@/lib/supabase';
import { SubscriptionUpgradeCard } from '@/components/SubscriptionUpgradeCard';
import { Card, Badge, Button } from '@/components/ui';
import { getStorePersonality } from '@/lib/storeTheme';
import { LegalFooter } from '@/components/LegalPages';

interface SaasPaymentRow {
  id: string;
  amount: number;
  plan_name: string | null;
  billing_cycle: string | null;
  gateway_order_id: string | null;
  utr_number: string | null;
  status: string;
  days_added: number | null;
  payment_method: string | null;
  applied_promo_code: string | null;
  discount_amount: number | null;
  created_at: string;
  verified_at: string | null;
}

function formatPlanDate(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatCycleLabel(cycle?: string | null): string {
  const clean = (cycle || 'monthly').toLowerCase().trim();
  if (clean === 'yearly') return 'Yearly (365 Days)';
  if (clean === 'quarterly') return 'Quarterly (90 Days)';
  if (clean === 'custom') return 'Custom Cycle';
  return 'Monthly (30 Days)';
}

export default function MyPlanScreen() {
  const { store, refresh } = useApp();
  const [payments, setPayments] = useState<SaasPaymentRow[]>([]);
  const [loadingPays, setLoadingPays] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadHistory = useCallback(async () => {
    if (!store?.id) return;
    setLoadingPays(true);
    try {
      const { data, error } = await supabase
        .from('saas_payments')
        .select(
          'id, amount, plan_name, billing_cycle, gateway_order_id, utr_number, status, days_added, payment_method, applied_promo_code, discount_amount, created_at, verified_at'
        )
        .eq('store_id', store.id)
        .order('created_at', { ascending: false })
        .limit(20);

      if (!error && Array.isArray(data)) {
        setPayments(data as SaasPaymentRow[]);
      }
    } finally {
      setLoadingPays(false);
    }
  }, [store?.id]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const personality = useMemo(() => getStorePersonality(store?.store_type), [store?.store_type]);

  const planSummary = useMemo(() => {
    if (!store) return null;
    const rawStatus = (store.subscription_status || 'trial').toLowerCase();
    const isSuspended = !store.is_active || rawStatus === 'suspended';
    const subEndMs = store.subscription_ends_at ? new Date(store.subscription_ends_at).getTime() : 0;
    const trialEndMs = store.trial_ends_at ? new Date(store.trial_ends_at).getTime() : 0;

    const isActivePaid =
      !isSuspended &&
      rawStatus === 'active' &&
      (!store.subscription_ends_at || subEndMs > Date.now());
    const isActiveTrial = !isSuspended && rawStatus === 'trial' && trialEndMs > Date.now();

    const expiryIso = isActivePaid ? store.subscription_ends_at : store.trial_ends_at;
    const expiryMs = expiryIso ? new Date(expiryIso).getTime() : 0;
    const daysLeft = expiryMs > Date.now() ? Math.max(1, Math.ceil((expiryMs - Date.now()) / 86400000)) : 0;

    return {
      isSuspended,
      isActivePaid,
      isActiveTrial,
      statusLabel: isSuspended
        ? 'Suspended'
        : isActivePaid
          ? 'Active'
          : isActiveTrial
            ? 'Free Trial'
            : 'Expired',
      cycleLabel: isActivePaid
        ? formatCycleLabel(store.billing_cycle)
        : isActiveTrial
          ? 'Trial Access'
          : formatCycleLabel(store.billing_cycle),
      expiryDateLabel: isActivePaid && !store.subscription_ends_at ? 'Unlimited / Manual' : formatPlanDate(expiryIso),
      daysLeft,
      planTierLabel: isActivePaid
        ? `${(store.plan_name || 'Pro').toUpperCase()} Plan`
        : isActiveTrial
          ? 'Free Evaluation Trial'
          : 'Plan Renewal Needed',
    };
  }, [store]);

  if (!store || !planSummary) return null;

  const handleManualRefresh = async () => {
    setRefreshing(true);
    await Promise.all([refresh(), loadHistory()]);
    setRefreshing(false);
  };

  return (
    <div className="space-y-5 max-w-4xl">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Crown size={20} style={{ color: personality.hex }} />
            <span>My Plan &amp; Subscription</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            View your active plan coverage, extend or switch billing cycles, and check payment receipts.
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          onClick={() => void handleManualRefresh()}
          disabled={refreshing}
          className="text-xs min-h-[40px] px-3"
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
          <span>{refreshing ? 'Syncing...' : 'Refresh Status'}</span>
        </Button>
      </div>

      {/* Currently Active Plan Summary Card */}
      <Card className={`p-5 border-2 ${personality.bannerClass}`}>
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200/70 dark:border-slate-800">
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Currently Active Plan
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
                {planSummary.planTierLabel}
              </h2>
              {planSummary.isActivePaid && (
                <Badge tone="green">
                  <CheckCircle2 size={12} className="mr-1" /> Active
                </Badge>
              )}
              {planSummary.isActiveTrial && (
                <Badge tone="teal">
                  <Clock size={12} className="mr-1" /> Trial
                </Badge>
              )}
              {planSummary.isSuspended && (
                <Badge tone="red">
                  <ShieldOff size={12} className="mr-1" /> Suspended
                </Badge>
              )}
              {!planSummary.isActivePaid && !planSummary.isActiveTrial && !planSummary.isSuspended && (
                <Badge tone="amber">Expired</Badge>
              )}
            </div>
          </div>

          <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold ${personality.badgeClass}`}>
            <span className={`w-2 h-2 rounded-full ${personality.dotClass}`} />
            {personality.badgeText}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4">
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Active Status</p>
            <p className="text-sm font-extrabold text-slate-900 dark:text-white mt-0.5">
              {planSummary.statusLabel}
            </p>
          </div>

          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Plan Cycle</p>
            <p className="text-sm font-extrabold text-slate-900 dark:text-white mt-0.5">
              {planSummary.cycleLabel}
            </p>
          </div>

          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Expiry Date</p>
            <p className="text-sm font-extrabold text-slate-900 dark:text-white mt-0.5 flex items-center gap-1">
              <Calendar size={13} className="text-slate-400 shrink-0" />
              <span>{planSummary.expiryDateLabel}</span>
            </p>
          </div>

          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Remaining Days</p>
            <p
              className="text-base font-extrabold mt-0.5 tabular-nums"
              style={{ color: planSummary.daysLeft <= 3 ? '#B45309' : personality.hex }}
            >
              {planSummary.daysLeft} day{planSummary.daysLeft === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        {store.referral_code_used && (
          <div className="mt-3 pt-3 border-t border-slate-200/60 dark:border-slate-800 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <Tag size={13} style={{ color: personality.hex }} />
            <span>
              Joined via Partner Referral Code:{' '}
              <strong className="font-mono">{store.referral_code_used}</strong>
            </span>
          </div>
        )}
      </Card>

      {/* Upgrade / Extend / Switch Cycle Selector */}
      <Card className="p-4 sm:p-6">
        <SubscriptionUpgradeCard
          store={store}
          title={planSummary.isActivePaid ? 'Extend or Switch Your Plan' : 'Upgrade to Paid Plan'}
          subtitle={
            planSummary.isActivePaid
              ? 'New days stack automatically onto your existing expiry date — zero days lost.'
              : 'Upgrading during your free trial preserves all remaining trial days automatically.'
          }
          onInlinePaid={() => {
            void handleManualRefresh();
          }}
        />
      </Card>

      {/* Billing & Receipt History */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Receipt size={16} style={{ color: personality.hex }} />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Subscription Payments &amp; Receipts ({payments.length})
            </h3>
          </div>
        </div>

        {loadingPays ? (
          <div className="p-6 text-center text-xs text-slate-400">Loading payment records...</div>
        ) : payments.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No subscription payment receipts yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Plan Cycle</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Order ID / UTR</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {formatPlanDate(p.verified_at || p.created_at)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white capitalize">
                      {p.billing_cycle || 'monthly'} ({p.days_added || 30}d)
                      {p.applied_promo_code && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono">
                          {p.applied_promo_code}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                      ₹{Number(p.amount || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      <div>{p.utr_number || p.gateway_order_id || '—'}</div>
                    </td>
                    <td className="px-4 py-3">
                      {p.status === 'success' && <Badge tone="green">Paid</Badge>}
                      {p.status === 'pending' && <Badge tone="amber">Pending</Badge>}
                      {p.status === 'failed' && <Badge tone="red">Failed</Badge>}
                      {!['success', 'pending', 'failed'].includes(p.status) && (
                        <Badge tone="slate">{p.status}</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <LegalFooter />
    </div>
  );
}
