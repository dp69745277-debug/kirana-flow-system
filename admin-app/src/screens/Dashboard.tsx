import React, { useEffect, useState } from 'react';
import {
  Store,
  CreditCard,
  Clock,
  AlertTriangle,
  TrendingUp,
  ChevronRight,
  Send,
  CalendarPlus,
  RefreshCw,
  Tag,
  Wrench,
  Radio,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import type { Store as StoreModel, SaasPayment, PartnerPayout, PlatformSettings, PricingPlan, PricingPlanStoreType } from '@/lib/types';
import { Card, Badge, Button, useToast } from '@/components/ui';
import {
  ExecutiveKpiCard,
  RevenuePayoutBarChart,
  StoreMixDonutChart,
  type RevenuePayoutBucket,
  type StoreMixSlice,
} from '@/components/ExecutiveCharts';
import { formatCurrency, formatDate, formatDateTime, formatExpiryCountdown } from '@/lib/format';

interface DashboardProps {
  onNavigateToStores: (filter?: { status?: string; type?: string }) => void;
  onNavigateToPayments: () => void;
  onNavigateToPricing?: () => void;
  onNavigateToSystem?: () => void;
  onSelectStore: (store: StoreModel) => void;
}

export const DashboardScreen: React.FC<DashboardProps> = ({
  onNavigateToStores,
  onNavigateToPayments,
  onNavigateToPricing,
  onNavigateToSystem,
  onSelectStore,
}) => {
  const { toast } = useToast();
  const { brand, realtimeStatus, lastSyncedAt } = useBrand();
  const { t } = useLanguage();
  const [stores, setStores] = useState<StoreModel[]>([]);
  const [payments, setPayments] = useState<SaasPayment[]>([]);
  const [payouts, setPayouts] = useState<PartnerPayout[]>([]);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [pricingMap, setPricingMap] = useState<Partial<Record<PricingPlanStoreType, PricingPlan>>>({});
  const [channelLive, setChannelLive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [extendingStoreId, setExtendingStoreId] = useState<string | null>(null);
  const [chartPeriod, setChartPeriod] = useState<'weekly' | 'monthly'>('monthly');

  const fetchData = async () => {
    try {
      setLoading(true);
      // Fetch stores with counts
      const { data: storeData, error: sErr } = await supabase
        .from('stores')
        .select('*')
        .order('created_at', { ascending: false });

      if (sErr) throw sErr;

      // Fetch recent SaaS payments with store join
      const [{ data: payData, error: pErr }, { data: payoutData }] = await Promise.all([
        supabase
          .from('saas_payments')
          .select('*, store:stores(shop_name, store_code, owner_name, phone)')
          .order('created_at', { ascending: false })
          .limit(120),
        supabase
          .from('partner_payouts')
          .select('*')
          .order('requested_at', { ascending: false })
          .limit(120),
      ]);

      if (pErr) console.warn('Payments fetch error:', pErr);

      // Fetch pricing plans & platform settings cleanly
      const [{ data: setRow }, { data: plansData }] = await Promise.all([
        supabase.from('platform_settings').select('id, default_monthly_price, admin_upi_id').maybeSingle(),
        supabase.from('pricing_plans').select('*'),
      ]);

      const nextPricing: Partial<Record<PricingPlanStoreType, PricingPlan>> = {};
      for (const row of (plansData || []) as PricingPlan[]) {
        nextPricing[row.store_type] = row;
      }

      setStores((storeData as StoreModel[]) || []);
      setPayments((payData as SaasPayment[]) || []);
      setPayouts((payoutData as PartnerPayout[]) || []);
      setSettings(setRow as PlatformSettings | null);
      setPricingMap(nextPricing);
    } catch (err: unknown) {
      console.error('Error fetching dashboard data:', err);
      toast((err as Error).message || 'Failed to load dashboard data', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();

    // Supabase Realtime subscription for live store updates
    const channel = supabase
      .channel(`dashboard_realtime_feed_${Date.now()}_${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stores' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const newStore = payload.new as StoreModel;
            toast(`🎉 New Store Registered: ${newStore.shop_name} (${newStore.store_code})`, 'info');
            setStores((prev) => [newStore, ...prev]);
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as StoreModel;
            setStores((prev) => prev.map((s) => (s.id === updated.id ? { ...s, ...updated } : s)));
          } else if (payload.eventType === 'DELETE') {
            const deletedId = (payload.old as { id: string }).id;
            setStores((prev) => prev.filter((s) => s.id !== deletedId));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'saas_payments' },
        () => {
          fetchData();
        }
      )
      .subscribe((status) => {
        setChannelLive(status === 'SUBSCRIBED');
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Quick 1-click trial extender (+3 days)
  const handleQuickExtend = async (store: StoreModel, daysToAdd: number = 3) => {
    try {
      setExtendingStoreId(store.id);
      const base = new Date(store.trial_ends_at && new Date(store.trial_ends_at) > new Date() ? store.trial_ends_at : new Date());
      base.setDate(base.getDate() + daysToAdd);
      const newTrialEndsAt = base.toISOString();

      const { error } = await supabase
        .from('stores')
        .update({
          trial_ends_at: newTrialEndsAt,
          subscription_status: 'trial',
          is_active: true,
        })
        .eq('id', store.id);

      if (error) throw error;

      toast(`Extended demo for ${store.shop_name} by +${daysToAdd} days!`, 'success');
      setStores((prev) =>
        prev.map((s) =>
          s.id === store.id
            ? { ...s, trial_ends_at: newTrialEndsAt, subscription_status: 'trial', is_active: true }
            : s
        )
      );
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to extend trial', 'error');
    } finally {
      setExtendingStoreId(null);
    }
  };

  // WhatsApp reminder generator
  const handleSendWhatsAppReminder = (store: StoreModel) => {
    const countdown = formatExpiryCountdown(store.trial_ends_at, store.subscription_status);
    const amount = store.custom_plan_price || settings?.default_monthly_price || 499;
    const adminUpi = settings?.admin_upi_id || 'kirana@upi';
    const cleanPhone = store.phone.replace(/\D/g, '');
    const phoneWithCountry = cleanPhone.startsWith('91') ? cleanPhone : `91${cleanPhone}`;

    const text = `Hello ${store.owner_name},\n\nYour trial for *${store.shop_name}* (${store.store_code}) is ${countdown.label}.\n\nRenew your monthly plan for *₹${amount}/mo* to continue.\n\nPay via UPI: *${adminUpi}*`;

    const url = `https://wa.me/${phoneWithCountry}?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  };

  // Compute SaaS KPIs
  const totalStores = stores.length;
  const retailCount = stores.filter((s) => s.store_type === 'retail').length;
  const wholesaleCount = stores.filter((s) => s.store_type === 'wholesale').length;
  const hybridCount = stores.filter((s) => (s.store_type as string) === 'mix' || (s.store_type as string) === 'hybrid').length;
  const mandiCount = stores.filter((s) => s.store_type === 'mandi').length;

  const activePaidStores = stores.filter(
    (s) => s.subscription_status === 'active' && s.is_active
  );
  const mrr = activePaidStores.reduce((acc, s) => {
    const customPrice = Number(s.custom_plan_price);
    if (customPrice > 0) return acc + customPrice;
    const planKey = ((s.store_type as string) === 'mix' ? 'hybrid' : s.store_type) as PricingPlanStoreType;
    const planMonthly = Number(pricingMap[planKey]?.monthly_price || 0);
    return acc + (planMonthly > 0 ? planMonthly : 499);
  }, 0);

  const trialStores = stores.filter(
    (s) => s.subscription_status === 'trial' && s.is_active
  );

  const now = Date.now();
  const expiringTrialsSoon = trialStores.filter((s) => {
    if (!s.trial_ends_at) return false;
    const diffHours = (new Date(s.trial_ends_at).getTime() - now) / (1000 * 60 * 60);
    return diffHours >= 0 && diffHours <= 48; // Expiring in < 48 hours
  });

  // Mini 7-day sparklines from live timestamps
  const dayBuckets = Array.from({ length: 7 }, (_, i) => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (6 - i));
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { startMs: start.getTime(), endMs: end.getTime() };
  });

  const storeTotalSpark = dayBuckets.map(
    (b) => stores.filter((s) => new Date(s.created_at).getTime() < b.endMs).length
  );
  const paidSpark = dayBuckets.map(
    (b) => activePaidStores.filter((s) => new Date(s.created_at).getTime() < b.endMs).length
  );
  const expiringSpark = dayBuckets.map((b) =>
    trialStores.filter((s) => {
      if (!s.trial_ends_at) return false;
      const diffHours = (new Date(s.trial_ends_at).getTime() - b.endMs) / (1000 * 60 * 60);
      return diffHours >= -24 && diffHours <= 48;
    }).length
  );
  const revSpark = dayBuckets.map((b) =>
    payments
      .filter(
        (p) =>
          (p.status === 'success' || (p.status as string) === 'paid') &&
          new Date(p.created_at).getTime() >= b.startMs &&
          new Date(p.created_at).getTime() < b.endMs
      )
      .reduce((acc, p) => acc + Number(p.amount || 0), 0)
  );

  // Interactive SVG Bar Chart buckets: SaaS Revenue vs Partner Payouts
  const revenuePayoutBuckets: RevenuePayoutBucket[] = (() => {
    if (chartPeriod === 'monthly') {
      return Array.from({ length: 6 }, (_, i) => {
        const d = new Date();
        d.setDate(1);
        d.setHours(0, 0, 0, 0);
        d.setMonth(d.getMonth() - (5 - i));
        const nextM = new Date(d);
        nextM.setMonth(nextM.getMonth() + 1);
        const startMs = d.getTime();
        const endMs = nextM.getTime();
        const rev = payments
          .filter((p) => {
            const ms = new Date(p.created_at).getTime();
            return (p.status === 'success' || (p.status as string) === 'paid') && ms >= startMs && ms < endMs;
          })
          .reduce((acc, p) => acc + Number(p.amount || 0), 0);
        const pay = payouts
          .filter((po) => {
            const ms = new Date(po.paid_at || po.requested_at).getTime();
            return po.status === 'paid' && ms >= startMs && ms < endMs;
          })
          .reduce((acc, po) => acc + Number(po.amount || 0), 0);
        return {
          label: d.toLocaleDateString('en-IN', { month: 'short' }),
          revenue: rev,
          payouts: pay,
        };
      });
    }
    return Array.from({ length: 7 }, (_, i) => {
      const end = new Date();
      end.setHours(23, 59, 59, 999);
      end.setDate(end.getDate() - (6 - i) * 7);
      const start = new Date(end);
      start.setDate(start.getDate() - 6);
      start.setHours(0, 0, 0, 0);
      const startMs = start.getTime();
      const endMs = end.getTime();
      const rev = payments
        .filter((p) => {
          const ms = new Date(p.created_at).getTime();
          return (p.status === 'success' || (p.status as string) === 'paid') && ms >= startMs && ms <= endMs;
        })
        .reduce((acc, p) => acc + Number(p.amount || 0), 0);
      const pay = payouts
        .filter((po) => {
          const ms = new Date(po.paid_at || po.requested_at).getTime();
          return po.status === 'paid' && ms >= startMs && ms <= endMs;
        })
        .reduce((acc, po) => acc + Number(po.amount || 0), 0);
      return {
        label: start.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
        revenue: rev,
        payouts: pay,
      };
    });
  })();

  // Store Mix Donut Chart slices
  const storeMixSlices: StoreMixSlice[] = [
    { key: 'retail', label: t('storeType.retail'), count: retailCount, color: '#10b981' },
    { key: 'wholesale', label: t('storeType.wholesale'), count: wholesaleCount, color: '#3b82f6' },
    { key: 'mix', label: t('storeType.hybrid'), count: hybridCount, color: '#8b5cf6' },
    { key: 'mandi', label: t('storeType.mandi'), count: mandiCount, color: '#f59e0b' },
  ];

  const verifiedPaymentCount = payments.filter(
    (p) => p.status === 'success' || (p.status as string) === 'paid'
  ).length;

  const isRealtimeHealthy = realtimeStatus === 'connected' || channelLive;

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      {/* Top Welcome & Live Sync Status Bar */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight flex flex-wrap items-center gap-2">
            <span>{t('nav.dashboard')}</span>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full border ${
                isRealtimeHealthy
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                  : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
              }`}
              title={lastSyncedAt ? `Last synced at ${formatDateTime(lastSyncedAt)}` : 'Checking Supabase Realtime'}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>
                {isRealtimeHealthy
                  ? 'Live Sync: Owner • Buyer • Admin'
                  : 'Reconnecting...'}
              </span>
            </span>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(brand.maintenance_owner || brand.maintenance_customer) && onNavigateToSystem && (
            <Button
              variant="outline"
              size="sm"
              onClick={onNavigateToSystem}
              className="border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-300"
              icon={<Wrench className="w-3.5 h-3.5" />}
            >
              Maintenance Active
            </Button>
          )}
          {onNavigateToPricing && (
            <Button
              variant="outline"
              size="sm"
              onClick={onNavigateToPricing}
              icon={<Tag className="w-3.5 h-3.5" />}
            >
              {t('nav.pricing')}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={fetchData}
            loading={loading}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            {t('dash.refresh')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => onNavigateToStores()}
            icon={<Store className="w-3.5 h-3.5" />}
          >
            {t('dash.manageStores')}
          </Button>
        </div>
      </div>

      {/* Top 4 Executive KPI Cards with Sparklines & tabular-nums */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <ExecutiveKpiCard
          label={t('dash.totalStores')}
          value={totalStores}
          suffix={t('dash.registered')}
          sparkline={storeTotalSpark}
          sparkColor="#64748b"
          trendLabel={`${trialStores.length} trial`}
          trendTone="slate"
          icon={<Store className="w-4 h-4" />}
          onClick={() => onNavigateToStores()}
          footer={
            <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
              R:{retailCount} · W:{wholesaleCount} · H:{hybridCount} · M:{mandiCount}
            </span>
          }
        />

        <ExecutiveKpiCard
          label={t('dash.activePaid')}
          value={activePaidStores.length}
          suffix={t('dash.paying')}
          sparkline={paidSpark}
          sparkColor="#10b981"
          trendLabel={totalStores > 0 ? `${Math.round((activePaidStores.length / totalStores) * 100)}% conversion` : 'Active'}
          trendTone="emerald"
          icon={<CreditCard className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
          onClick={() => onNavigateToStores({ status: 'active' })}
          footer={
            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center">
              View <ChevronRight className="w-3 h-3" />
            </span>
          }
        />

        <ExecutiveKpiCard
          label={t('dash.trialsExpiring')}
          value={expiringTrialsSoon.length}
          suffix="< 48h"
          sparkline={expiringSpark}
          sparkColor="#f59e0b"
          trendLabel={expiringTrialsSoon.length > 0 ? 'Action needed' : 'All healthy'}
          trendTone={expiringTrialsSoon.length > 0 ? 'amber' : 'emerald'}
          icon={<Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />}
          onClick={() => onNavigateToStores({ status: 'expiring_soon' })}
          footer={
            <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 inline-flex items-center">
              Filter <ChevronRight className="w-3 h-3" />
            </span>
          }
        />

        <ExecutiveKpiCard
          label={t('dash.monthlyMrr')}
          value={mrr}
          prefix="₹"
          suffix="/mo"
          sparkline={revSpark}
          sparkColor="#0f766e"
          trendLabel={`${verifiedPaymentCount} paid txns`}
          trendTone="emerald"
          icon={<TrendingUp className="w-4 h-4 text-teal-600 dark:text-teal-400" />}
          onClick={onNavigateToPayments}
          footer={
            <span className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 inline-flex items-center">
              Payments <ChevronRight className="w-3 h-3" />
            </span>
          }
        />
      </div>

      {/* Interactive SVG Charts: Revenue & Payouts Bar Chart + Store Mix Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <RevenuePayoutBarChart
            buckets={revenuePayoutBuckets}
            period={chartPeriod}
            onPeriodChange={setChartPeriod}
          />
        </div>
        <StoreMixDonutChart
          slices={storeMixSlices}
          onSelectType={(type) => onNavigateToStores({ type })}
        />
      </div>

      {/* Main Grid: Quick Attention Lists & Recent Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (2 spans): Trials Expiring Soon & Recent Payments */}
        <div className="lg:col-span-2 space-y-6">
          {/* Quick Attention: Trials Expiring Soon (< 48h) */}
          <Card className="p-5 rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#111318]">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    {t('dash.trialsExpiring')} ({expiringTrialsSoon.length})
                  </h2>
                </div>
              </div>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => onNavigateToStores({ status: 'trial' })}
              >
                {t('dash.viewAll')}
              </Button>
            </div>

            {expiringTrialsSoon.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                🎉 No trials expiring in the next 48 hours! All demo timers are in good standing.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 mt-2">
                {expiringTrialsSoon.map((store) => {
                  const countdown = formatExpiryCountdown(store.trial_ends_at, store.subscription_status);
                  const isBusy = extendingStoreId === store.id;

                  return (
                    <div
                      key={store.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/60 dark:hover:bg-slate-800/30 rounded-xl px-2 transition-colors"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span
                            onClick={() => onSelectStore(store)}
                            className="font-bold text-sm text-slate-900 dark:text-slate-100 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                          >
                            {store.shop_name}
                          </span>
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                            {store.store_code}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-xs text-slate-500">
                          <span>Owner: {store.owner_name}</span>
                          <span>•</span>
                          <span>Phone: {store.phone}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`text-xs px-2 py-0.5 rounded-lg border font-semibold ${countdown.badgeColor}`}>
                          {countdown.label}
                        </span>

                        <Button
                          variant="secondary"
                          size="xs"
                          loading={isBusy}
                          onClick={() => handleQuickExtend(store, 3)}
                          title="Extend demo timer by 3 days"
                          icon={<CalendarPlus className="w-3.5 h-3.5 text-blue-600" />}
                        >
                          +3 Days
                        </Button>

                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => handleSendWhatsAppReminder(store)}
                          className="text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800"
                          icon={<Send className="w-3.5 h-3.5" />}
                        >
                          WhatsApp
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Recent SaaS Payments Feed */}
          <Card className="p-5 rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#111318]">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Recent Payments
                  </h2>
                </div>
              </div>
              <Button variant="ghost" size="xs" onClick={onNavigateToPayments}>
                View All
              </Button>
            </div>

            {payments.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No subscription payments recorded yet. Click &quot;SaaS Payments&quot; to log manual UPI/cash receipts.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 mt-2">
                {payments.slice(0, 5).map((pay) => (
                  <div key={pay.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <p className="font-semibold text-slate-800 dark:text-slate-200">
                        {pay.store?.shop_name || 'Store Payment'}
                      </p>
                      <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono">
                        <span>{pay.store?.store_code || pay.gateway_order_id}</span>
                        {pay.utr_number && <span>UTR: {pay.utr_number}</span>}
                      </div>
                    </div>
                    <div className="text-right space-y-0.5">
                      <p className="font-bold text-slate-900 dark:text-white tabular-nums">
                        {formatCurrency(pay.amount)}
                      </p>
                      <Badge
                        variant={pay.status === 'success' ? 'emerald' : pay.status === 'pending' ? 'amber' : 'rose'}
                        size="xs"
                      >
                        {pay.status} ({pay.days_added}d)
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Right Column (1 span): Live Registration Feed */}
        <div className="space-y-6">
          {/* Realtime Live Registration Feed */}
          <Card className="p-5 rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#111318]">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Recent Store Registrations
                </h2>
              </div>
              <Badge variant="emerald" size="xs">Live Feed</Badge>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 mt-2">
              {stores.slice(0, 7).map((store) => (
                <div
                  key={store.id}
                  onClick={() => onSelectStore(store)}
                  className="py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40 px-1 rounded-lg cursor-pointer transition-colors"
                >
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {store.shop_name}
                    </p>
                    <p className="text-[11px] text-slate-400 font-mono">
                      {store.store_code} • {store.owner_name}
                    </p>
                  </div>
                  <div className="text-right space-y-0.5">
                    <Badge
                      variant={
                        store.store_type === 'mandi'
                          ? 'amber'
                          : store.store_type === 'wholesale'
                          ? 'blue'
                          : (store.store_type as string) === 'mix' || (store.store_type as string) === 'hybrid'
                          ? 'purple'
                          : 'emerald'
                      }
                      size="xs"
                    >
                      {(store.store_type as string) === 'mix' ? 'hybrid' : store.store_type === 'mandi' ? 'distributor' : store.store_type}
                    </Badge>
                    <p className="text-[10px] text-slate-400">{formatDate(store.created_at)}</p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
