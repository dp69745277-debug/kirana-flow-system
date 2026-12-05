import React, { useEffect, useState } from 'react';
import {
  ShoppingBag,
  Package,
  Layers,
  Warehouse,
  Save,
  RefreshCw,
  CheckCircle2,
  Tag,
  Clock,
  Plus,
  Trash2,
  Percent,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { PricingPlan, PricingPlanStoreType, PromoCode } from '@/lib/types';
import { Card, Button, Input, Label, Badge, Select, ClickSpark, useToast } from '@/components/ui';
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

  // Promo Codes Manager state
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [promosLoading, setPromosLoading] = useState(true);
  const [newCode, setNewCode] = useState('');
  const [newDiscountType, setNewDiscountType] = useState<'percent' | 'flat'>('percent');
  const [newDiscountValue, setNewDiscountValue] = useState<number>(20);
  const [newMaxUses, setNewMaxUses] = useState<string>('');
  const [newExpiresAt, setNewExpiresAt] = useState<string>('');
  const [creatingPromo, setCreatingPromo] = useState(false);

  const fetchPromos = async () => {
    try {
      setPromosLoading(true);
      const { data, error } = await supabase
        .from('promo_codes')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      setPromos((data as PromoCode[]) || []);
    } catch (err: unknown) {
      console.warn('Promo codes load note:', (err as Error).message);
    } finally {
      setPromosLoading(false);
    }
  };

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
    void fetchPromos();
  }, []);

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = newCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!cleanCode) {
      toast('Enter a valid alphanumeric promo code (e.g. DIWALI20)', 'error');
      return;
    }
    if (!newDiscountValue || newDiscountValue <= 0) {
      toast('Discount value must be greater than 0', 'error');
      return;
    }
    if (newDiscountType === 'percent' && newDiscountValue > 100) {
      toast('Percentage discount cannot exceed 100%', 'error');
      return;
    }

    try {
      setCreatingPromo(true);
      const payload = {
        code: cleanCode,
        discount_type: newDiscountType,
        discount_value: Number(newDiscountValue),
        max_uses: newMaxUses.trim() ? Math.max(1, Number(newMaxUses)) : null,
        expires_at: newExpiresAt ? new Date(`${newExpiresAt}T23:59:59`).toISOString() : null,
        is_active: true,
      };
      const { error } = await supabase.from('promo_codes').insert(payload);
      if (error) throw error;
      toast(`Promo code ${cleanCode} created!`, 'success');
      setNewCode('');
      setNewMaxUses('');
      setNewExpiresAt('');
      void fetchPromos();
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to create promo code', 'error');
    } finally {
      setCreatingPromo(false);
    }
  };

  const handleTogglePromoActive = async (promo: PromoCode) => {
    try {
      const { error } = await supabase
        .from('promo_codes')
        .update({ is_active: !promo.is_active })
        .eq('id', promo.id);
      if (error) throw error;
      setPromos((prev) => prev.map((p) => (p.id === promo.id ? { ...p, is_active: !p.is_active } : p)));
      toast(`${promo.code} ${!promo.is_active ? 'activated' : 'paused'}`, 'info');
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to update promo code', 'error');
    }
  };

  const handleDeletePromo = async (promo: PromoCode) => {
    try {
      const { error } = await supabase.from('promo_codes').delete().eq('id', promo.id);
      if (error) throw error;
      setPromos((prev) => prev.filter((p) => p.id !== promo.id));
      toast(`Deleted promo code ${promo.code}`, 'info');
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to delete promo code', 'error');
    }
  };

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
          <Tag className="w-4 h-4" />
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

      {/* Promo Codes Manager */}
      <Card className="p-5 sm:p-6 space-y-5 border-slate-200/90 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center">
              <Percent className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Promo Codes Manager
              </h2>
              <p className="text-[11px] text-slate-500">
                Create flat ₹ or percentage % discount coupons usable by store owners during Cashfree upgrade checkout.
              </p>
            </div>
          </div>

          <Badge variant="slate" size="xs">
            {promos.filter((p) => p.is_active).length} Active
          </Badge>
        </div>

        <form onSubmit={handleCreatePromo} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <div className="lg:col-span-2">
            <Label required>Promo Code</Label>
            <Input
              value={newCode}
              onChange={(e) => setNewCode(e.target.value.toUpperCase())}
              placeholder="e.g. DIWALI20"
              className="font-mono font-bold uppercase"
              required
            />
          </div>
          <div>
            <Label required>Discount Type</Label>
            <Select
              value={newDiscountType}
              onChange={(e) => setNewDiscountType(e.target.value as 'percent' | 'flat')}
            >
              <option value="percent">Percent (%)</option>
              <option value="flat">Flat (₹)</option>
            </Select>
          </div>
          <div>
            <Label required>Value ({newDiscountType === 'percent' ? '%' : '₹'})</Label>
            <Input
              type="number"
              min={1}
              max={newDiscountType === 'percent' ? 100 : undefined}
              value={newDiscountValue}
              onChange={(e) => setNewDiscountValue(Number(e.target.value))}
              className="font-bold tabular-nums"
              required
            />
          </div>
          <div>
            <Label>Max Uses / Expiry</Label>
            <div className="grid grid-cols-2 gap-1.5">
              <Input
                type="number"
                min={1}
                placeholder="∞"
                value={newMaxUses}
                onChange={(e) => setNewMaxUses(e.target.value)}
                title="Optional max total redemptions"
              />
              <Input
                type="date"
                value={newExpiresAt}
                onChange={(e) => setNewExpiresAt(e.target.value)}
                title="Optional expiry date"
              />
            </div>
          </div>
          <div>
            <Button
              type="submit"
              variant="primary"
              className="w-full"
              loading={creatingPromo}
              icon={<Plus className="w-4 h-4" />}
            >
              Add Code
            </Button>
          </div>
        </form>

        {promosLoading ? (
          <p className="text-xs text-slate-400 py-4 text-center">Loading promo codes...</p>
        ) : promos.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            No promo codes created yet. Add one above to offer launch or festive discounts.
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Code</th>
                  <th className="py-3 px-4">Discount</th>
                  <th className="py-3 px-4">Redemptions</th>
                  <th className="py-3 px-4">Expires On</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {promos.map((promo) => (
                  <tr key={promo.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-4 font-mono font-extrabold text-slate-900 dark:text-white">
                      {promo.code}
                    </td>
                    <td className="py-3 px-4 font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {promo.discount_type === 'percent'
                        ? `${promo.discount_value}% OFF`
                        : `${formatCurrency(promo.discount_value)} OFF`}
                    </td>
                    <td className="py-3 px-4 tabular-nums text-slate-600 dark:text-slate-300">
                      {promo.used_count} / {promo.max_uses ?? '∞'}
                    </td>
                    <td className="py-3 px-4 text-slate-500">
                      {promo.expires_at ? new Date(promo.expires_at).toLocaleDateString('en-IN') : 'No expiry'}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <button
                        type="button"
                        onClick={() => void handleTogglePromoActive(promo)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                          promo.is_active
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                            : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                        }`}
                      >
                        {promo.is_active ? 'Active' : 'Paused'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDeletePromo(promo)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                        title="Delete Promo Code"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
