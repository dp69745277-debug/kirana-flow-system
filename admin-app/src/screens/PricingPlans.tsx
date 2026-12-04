import React, { useEffect, useState } from 'react';
import {
  ShoppingBag,
  Package,
  Layers,
  Warehouse,
  Save,
  RefreshCw,
  CheckCircle2,
  Sparkles,
  Tag,
  Clock,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { PricingPlan, PricingPlanStoreType } from '@/lib/types';
import { Card, Button, Input, Label, Badge, ClickSpark, useToast } from '@/components/ui';
import { formatCurrency } from '@/lib/format';

const DEFAULT_PLANS: Record<PricingPlanStoreType, PricingPlan> = {
  retail: {
    store_type: 'retail',
    monthly_price: 299,
    quarterly_price: 799,
    yearly_price: 2999,
    custom_days: 180,
    custom_price: 1499,
    trial_days: 7,
    plan_tagline: 'Simple Kirana Billing, Stock & Daily Hisaab',
    is_active: true,
  },
  wholesale: {
    store_type: 'wholesale',
    monthly_price: 499,
    quarterly_price: 1349,
    yearly_price: 4999,
    custom_days: 180,
    custom_price: 2499,
    trial_days: 7,
    plan_tagline: 'B2B Orders, Buyer Khata Ledger & Mandi Ordering',
    is_active: true,
  },
  hybrid: {
    store_type: 'hybrid',
    monthly_price: 599,
    quarterly_price: 1599,
    yearly_price: 5999,
    custom_days: 180,
    custom_price: 2999,
    trial_days: 7,
    plan_tagline: 'Retail Billing + Wholesale Orders & Customer Storefront',
    is_active: true,
  },
  mandi: {
    store_type: 'mandi',
    monthly_price: 999,
    quarterly_price: 2699,
    yearly_price: 9999,
    custom_days: 180,
    custom_price: 4999,
    trial_days: 7,
    plan_tagline: 'Mandi Pedhi, Connected Buyers & Live Truck Dispatch',
    is_active: true,
  },
};

const PLAN_META: Array<{
  type: PricingPlanStoreType;
  title: string;
  subtitle: string;
  badgeVariant: 'emerald' | 'blue' | 'purple' | 'amber';
  accentBg: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    type: 'retail',
    title: 'Retail Store Plan',
    subtitle: 'Kirana & General Shops',
    badgeVariant: 'emerald',
    accentBg: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
    icon: ShoppingBag,
  },
  {
    type: 'wholesale',
    title: 'Wholesale Store Plan',
    subtitle: 'B2B Distributors & Traders',
    badgeVariant: 'blue',
    accentBg: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
    icon: Package,
  },
  {
    type: 'hybrid',
    title: 'Hybrid Store Plan',
    subtitle: 'Retail + Wholesale Combined',
    badgeVariant: 'purple',
    accentBg: 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300',
    icon: Layers,
  },
  {
    type: 'mandi',
    title: 'Mandi / Pedhi Plan',
    subtitle: 'APMC Commission Agents & Yards',
    badgeVariant: 'amber',
    accentBg: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
    icon: Warehouse,
  },
];

export const PricingPlansScreen: React.FC = () => {
  const { toast } = useToast();
  const [plans, setPlans] = useState<Record<PricingPlanStoreType, PricingPlan>>(DEFAULT_PLANS);
  const [loading, setLoading] = useState(true);
  const [savingType, setSavingType] = useState<PricingPlanStoreType | 'all' | null>(null);

  const fetchPlans = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase.from('pricing_plans').select('*');
      if (error) throw error;

      const merged: Record<PricingPlanStoreType, PricingPlan> = { ...DEFAULT_PLANS };
      for (const row of (data || []) as PricingPlan[]) {
        if (row.store_type in merged) {
          merged[row.store_type] = {
            ...merged[row.store_type],
            ...row,
            monthly_price: Number(row.monthly_price) || 0,
            quarterly_price: Number(row.quarterly_price) || 0,
            yearly_price: Number(row.yearly_price) || 0,
            custom_days: Number(row.custom_days) || 180,
            custom_price: Number(row.custom_price) || 0,
            trial_days: Number(row.trial_days) || 7,
          };
        }
      }
      setPlans(merged);
    } catch (err: unknown) {
      toast((err as Error).message || 'Could not load pricing plans (showing defaults)', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchPlans();
  }, []);

  const updateField = <K extends keyof PricingPlan>(
    storeType: PricingPlanStoreType,
    key: K,
    value: PricingPlan[K]
  ) => {
    setPlans((prev) => ({
      ...prev,
      [storeType]: {
        ...prev[storeType],
        [key]: value,
      },
    }));
  };

  const handleSaveOne = async (storeType: PricingPlanStoreType) => {
    try {
      setSavingType(storeType);
      const p = plans[storeType];
      const payload = {
        store_type: storeType,
        monthly_price: Math.max(0, Number(p.monthly_price) || 0),
        quarterly_price: Math.max(0, Number(p.quarterly_price) || 0),
        yearly_price: Math.max(0, Number(p.yearly_price) || 0),
        custom_days: Math.max(1, Number(p.custom_days) || 30),
        custom_price: Math.max(0, Number(p.custom_price) || 0),
        trial_days: Math.max(0, Number(p.trial_days) || 0),
        plan_tagline: (p.plan_tagline || '').trim() || DEFAULT_PLANS[storeType].plan_tagline,
        is_active: p.is_active !== false,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from('pricing_plans')
        .upsert(payload, { onConflict: 'store_type' });

      if (error) throw error;
      toast(`Saved ${storeType.toUpperCase()} pricing plan! Owner Paywall syncs immediately.`, 'success');
    } catch (err: unknown) {
      toast((err as Error).message || `Failed to save ${storeType} plan`, 'error');
    } finally {
      setSavingType(null);
    }
  };

  const handleSaveAll = async () => {
    try {
      setSavingType('all');
      const rows = (Object.keys(plans) as PricingPlanStoreType[]).map((st) => {
        const p = plans[st];
        return {
          store_type: st,
          monthly_price: Math.max(0, Number(p.monthly_price) || 0),
          quarterly_price: Math.max(0, Number(p.quarterly_price) || 0),
          yearly_price: Math.max(0, Number(p.yearly_price) || 0),
          custom_days: Math.max(1, Number(p.custom_days) || 30),
          custom_price: Math.max(0, Number(p.custom_price) || 0),
          trial_days: Math.max(0, Number(p.trial_days) || 0),
          plan_tagline: (p.plan_tagline || '').trim() || DEFAULT_PLANS[st].plan_tagline,
          is_active: p.is_active !== false,
          updated_at: new Date().toISOString(),
        };
      });

      const { error } = await supabase.from('pricing_plans').upsert(rows, { onConflict: 'store_type' });
      if (error) throw error;
      toast('All 4 Store-Type pricing tiers updated live!', 'success');
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to save pricing plans', 'error');
    } finally {
      setSavingType(null);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <span>Pricing Plans by Store Type</span>
            <Badge variant="emerald" size="sm">
              Live Paywall Sync
            </Badge>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Configure standard Monthly, Quarterly, Yearly, Custom Duration & Free Trial days per store type.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchPlans()}
            loading={loading}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Refresh
          </Button>
          <ClickSpark>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void handleSaveAll()}
              loading={savingType === 'all'}
              icon={<Save className="w-3.5 h-3.5" />}
            >
              Save All 4 Plans
            </Button>
          </ClickSpark>
        </div>
      </div>

      {/* Priority Notice */}
      <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60 p-4 flex items-start gap-3">
        <div className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 shrink-0">
          <Sparkles className="w-4 h-4" />
        </div>
        <div className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
          <p className="font-bold text-emerald-900 dark:text-emerald-200">
            How Paywall Pricing Resolution Works
          </p>
          <p>
            Owner App expired paywalls automatically display these rates based on the store&apos;s type (Retail, Wholesale, Hybrid/Mix, or Mandi). If you set a{' '}
            <strong>Custom Negotiated Price Override</strong> inside a store&apos;s modal under <em>Stores</em>, that custom price always takes top priority.
          </p>
        </div>
      </div>

      {/* 4 Pricing Plan Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {PLAN_META.map((meta) => {
          const Icon = meta.icon;
          const plan = plans[meta.type];
          const isSaving = savingType === meta.type;

          return (
            <Card key={meta.type} className="p-5 sm:p-6 space-y-4 border-slate-200/90 dark:border-slate-800">
              {/* Card Header */}
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${meta.accentBg}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-extrabold text-slate-900 dark:text-white">{meta.title}</h2>
                      <Badge variant={meta.badgeVariant} size="xs">
                        {meta.type}
                      </Badge>
                    </div>
                    <p className="text-xs text-slate-400">{meta.subtitle}</p>
                  </div>
                </div>

                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={plan.is_active}
                    onChange={(e) => updateField(meta.type, 'is_active', e.target.checked)}
                    className="h-4 w-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                  />
                  Active
                </label>
              </div>

              {/* Monthly / Quarterly / Yearly Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label required>Monthly Price (₹)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={plan.monthly_price}
                    onChange={(e) => updateField(meta.type, 'monthly_price', Number(e.target.value))}
                    className="font-bold tabular-nums"
                  />
                </div>
                <div>
                  <Label required>Quarterly Price (₹)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={plan.quarterly_price}
                    onChange={(e) => updateField(meta.type, 'quarterly_price', Number(e.target.value))}
                    className="font-bold tabular-nums"
                  />
                </div>
                <div>
                  <Label required>Yearly Price (₹)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={plan.yearly_price}
                    onChange={(e) => updateField(meta.type, 'yearly_price', Number(e.target.value))}
                    className="font-bold tabular-nums"
                  />
                </div>
              </div>

              {/* Custom Duration & Price + Free Trial Days */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <Label className="flex items-center gap-1">
                    <Tag className="w-3 h-3 text-slate-400" /> Custom Price (₹)
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    value={plan.custom_price}
                    onChange={(e) => updateField(meta.type, 'custom_price', Number(e.target.value))}
                    className="font-bold tabular-nums"
                  />
                </div>
                <div>
                  <Label>Custom Duration (Days)</Label>
                  <Input
                    type="number"
                    min={1}
                    value={plan.custom_days}
                    onChange={(e) => updateField(meta.type, 'custom_days', Number(e.target.value))}
                    className="font-bold tabular-nums"
                  />
                </div>
                <div>
                  <Label className="flex items-center gap-1">
                    <Clock className="w-3 h-3 text-slate-400" /> Free Trial Days
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    value={plan.trial_days}
                    onChange={(e) => updateField(meta.type, 'trial_days', Number(e.target.value))}
                    className="font-bold tabular-nums"
                  />
                </div>
              </div>

              {/* Plan Tagline */}
              <div>
                <Label>Paywall Plan Tagline</Label>
                <Input
                  value={plan.plan_tagline}
                  onChange={(e) => updateField(meta.type, 'plan_tagline', e.target.value)}
                  placeholder="Short benefit line shown on paywall"
                />
              </div>

              {/* Footer Summary + Save */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {formatCurrency(plan.monthly_price)}/mo
                  </span>
                  <span>•</span>
                  <span>{formatCurrency(plan.quarterly_price)}/3m</span>
                  <span>•</span>
                  <span>{formatCurrency(plan.yearly_price)}/yr</span>
                  <span>•</span>
                  <span>{plan.trial_days}d trial</span>
                </div>

                <Button
                  variant="primary"
                  size="sm"
                  loading={isSaving}
                  onClick={() => void handleSaveOne(meta.type)}
                  icon={<Save className="w-3.5 h-3.5" />}
                >
                  Save {meta.type.charAt(0).toUpperCase() + meta.type.slice(1)} Plan
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
