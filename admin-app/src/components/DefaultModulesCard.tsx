import React, { useCallback, useEffect, useState } from 'react';
import {
  Blocks,
  ShoppingBag,
  Package,
  Layers,
  Warehouse,
  Smartphone,
  Save,
  RefreshCw,
  Receipt,
  BookOpen,
  Truck,
  Store as StoreIcon,
  Mic,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  DEFAULT_MODULES_BY_TYPE,
  normalizeEnabledModules,
  type DefaultModulesMap,
  type DefaultModulesTarget,
  type EnabledModules,
  type ModuleKey,
  type PricingPlanStoreType,
  type StoreType,
} from '@/lib/types';
import { Card, Button, Badge, ClickSpark, useToast } from '@/components/ui';
import { AdminModuleToggles, SpringSwitch } from '@/components/SpringSwitch';

const TARGET_TABS: Array<{
  id: DefaultModulesTarget;
  label: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'retail', label: 'Retail', subtitle: 'New Retail store signups', icon: ShoppingBag },
  { id: 'wholesale', label: 'Wholesale', subtitle: 'New Wholesale store signups', icon: Package },
  { id: 'hybrid', label: 'Hybrid', subtitle: 'New Hybrid store signups', icon: Layers },
  { id: 'mandi', label: 'Mandi', subtitle: 'Distributor / Mandi signups', icon: Warehouse },
  { id: 'customer_app', label: 'Customer App', subtitle: 'Buyer portal defaults', icon: Smartphone },
];

const CUSTOMER_MODULE_META: Array<{
  key: ModuleKey;
  label: string;
  desc: string;
  icon: typeof Receipt;
}> = [
  { key: 'customer_catalog', label: 'Catalog & Ordering', desc: 'Shop product catalog & cart checkout', icon: StoreIcon },
  { key: 'khata', label: 'Credit Ledger', desc: 'Buyer balance passbook & ledger statement', icon: BookOpen },
  { key: 'billing', label: 'Invoices & Estimates', desc: 'Order invoice PDFs & quick estimates', icon: Receipt },
  { key: 'godown', label: 'Live Stock Badges', desc: 'Real-time supplier stock availability', icon: Warehouse },
  { key: 'truck_dispatch', label: 'Live Dispatch & Cash OTP', desc: 'Delivery tracker & 4-digit driver cash OTP', icon: Truck },
  { key: 'voice_order', label: 'Voice-Note Ordering', desc: 'Speech input in Catalog & Cart', icon: Mic },
];

function cloneDefaultMap(): DefaultModulesMap {
  return {
    retail: { ...DEFAULT_MODULES_BY_TYPE.retail },
    wholesale: { ...DEFAULT_MODULES_BY_TYPE.wholesale },
    hybrid: { ...DEFAULT_MODULES_BY_TYPE.hybrid },
    mandi: { ...DEFAULT_MODULES_BY_TYPE.mandi },
    customer_app: { ...DEFAULT_MODULES_BY_TYPE.customer_app },
  };
}

function storeTypeForTarget(target: DefaultModulesTarget): StoreType | undefined {
  if (target === 'customer_app') return undefined;
  return target === 'hybrid' ? 'mix' : target;
}

export const DefaultModulesCard: React.FC<{
  settingsId: string;
  isSuperAdmin: boolean;
  onSettingsId?: (id: string) => void;
  onSaved?: () => Promise<void> | void;
}> = ({ settingsId, isSuperAdmin, onSettingsId, onSaved }) => {
  const { toast } = useToast();
  const [activeTarget, setActiveTarget] = useState<DefaultModulesTarget>('retail');
  const [templates, setTemplates] = useState<DefaultModulesMap>(cloneDefaultMap);
  const [resolvedSettingsId, setResolvedSettingsId] = useState(settingsId);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (settingsId) setResolvedSettingsId(settingsId);
  }, [settingsId]);

  const fetchTemplates = useCallback(async () => {
    try {
      setLoading(true);
      const [plansRes, settingsRes] = await Promise.all([
        supabase.from('pricing_plans').select('store_type, default_modules'),
        supabase
          .from('platform_settings')
          .select('id, default_modules')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      const next = cloneDefaultMap();

      const settingsMods = settingsRes.data?.default_modules as
        | Partial<Record<DefaultModulesTarget, Partial<EnabledModules>>>
        | undefined
        | null;
      if (settingsRes.data?.id) {
        setResolvedSettingsId(settingsRes.data.id);
        onSettingsId?.(settingsRes.data.id);
      }

      if (settingsMods && typeof settingsMods === 'object') {
        for (const key of ['retail', 'wholesale', 'hybrid', 'mandi', 'customer_app'] as DefaultModulesTarget[]) {
          if (settingsMods[key]) {
            next[key] = normalizeEnabledModules(settingsMods[key], storeTypeForTarget(key));
          }
        }
      }

      for (const row of (plansRes.data || []) as Array<{ store_type: PricingPlanStoreType; default_modules?: Partial<EnabledModules> | null }>) {
        if (row.store_type && row.default_modules && row.store_type in next) {
          next[row.store_type] = normalizeEnabledModules(
            row.default_modules,
            storeTypeForTarget(row.store_type)
          );
        }
      }

      setTemplates(next);
    } catch (err: unknown) {
      console.warn('Could not load default module templates:', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onSettingsId]);

  useEffect(() => {
    void fetchTemplates();
  }, [fetchTemplates]);

  const handleUpdateTarget = (target: DefaultModulesTarget, updated: EnabledModules) => {
    setTemplates((prev) => ({
      ...prev,
      [target]: normalizeEnabledModules(updated, storeTypeForTarget(target)),
    }));
  };

  const handleSaveDefaults = async () => {
    if (!isSuperAdmin) {
      toast('Only Super Admin can update Default Modules', 'error');
      return;
    }

    try {
      setSaving(true);
      const cleanMap: DefaultModulesMap = {
        retail: normalizeEnabledModules(templates.retail, 'retail'),
        wholesale: normalizeEnabledModules(templates.wholesale, 'wholesale'),
        hybrid: normalizeEnabledModules(templates.hybrid, 'mix'),
        mandi: normalizeEnabledModules(templates.mandi, 'mandi'),
        customer_app: normalizeEnabledModules(templates.customer_app),
      };

      const nowIso = new Date().toISOString();

      // 1. Update each store-type pricing plan default_modules
      const planUpdates = (['retail', 'wholesale', 'hybrid', 'mandi'] as PricingPlanStoreType[]).map((st) =>
        supabase
          .from('pricing_plans')
          .update({ default_modules: cleanMap[st], updated_at: nowIso })
          .eq('store_type', st)
      );
      const planResults = await Promise.all(planUpdates);
      const planErr = planResults.find((r) => r.error)?.error;
      if (planErr) throw planErr;

      // 2. Update platform_settings.default_modules (all 5 including customer_app)
      const targetId = resolvedSettingsId || settingsId;
      const settingsRes = targetId
        ? await supabase
            .from('platform_settings')
            .update({ default_modules: cleanMap, updated_at: nowIso })
            .eq('id', targetId)
            .select('id')
            .single()
        : await supabase
            .from('platform_settings')
            .insert({ default_modules: cleanMap, updated_at: nowIso })
            .select('id')
            .single();

      if (settingsRes.error) throw settingsRes.error;
      if (settingsRes.data?.id) {
        setResolvedSettingsId(settingsRes.data.id);
        onSettingsId?.(settingsRes.data.id);
      }

      if (onSaved) {
        await onSaved();
      }
      toast('Default Modules by Type saved & synced live!', 'success');
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to save default modules', 'error');
    } finally {
      setSaving(false);
    }
  };

  const activeMeta = TARGET_TABS.find((t) => t.id === activeTarget)!;
  const currentModules = templates[activeTarget];

  return (
    <Card className="p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center">
            <Blocks className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Default Modules by Type
            </h2>
            <p className="text-xs text-slate-500">
              Applied automatically on new store signups; customize individual stores anytime in Stores → Manage.
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="xs"
          loading={loading}
          onClick={() => void fetchTemplates()}
          icon={<RefreshCw className="w-3.5 h-3.5" />}
        >
          Reload
        </Button>
      </div>

      {/* 5 Type Selector Pills */}
      <div className="flex flex-wrap gap-2">
        {TARGET_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTarget === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTarget(tab.id)}
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                active
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700 shadow-xs'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2">
          <Badge variant={activeTarget === 'customer_app' ? 'blue' : 'emerald'} size="xs">
            {activeMeta.label}
          </Badge>
          <span className="text-xs text-slate-500">{activeMeta.subtitle}</span>
        </div>
      </div>

      {activeTarget === 'customer_app' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {CUSTOMER_MODULE_META.map(({ key, label, desc, icon: Icon }) => {
            const enabled = currentModules[key] !== false;
            return (
              <div
                key={key}
                className={`flex items-center justify-between gap-2 rounded-xl border p-3 ${
                  enabled
                    ? 'border-teal-500/35 bg-teal-50/60 dark:bg-teal-950/30'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 opacity-75'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
                      enabled ? 'bg-brand text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                    }`}
                  >
                    <Icon size={15} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{label}</div>
                    <div className="text-[11px] text-slate-500 truncate">{desc}</div>
                  </div>
                </div>
                <SpringSwitch
                  checked={enabled}
                  disabled={!isSuperAdmin || saving}
                  label={label}
                  onChange={(val) =>
                    handleUpdateTarget('customer_app', { ...currentModules, [key]: val })
                  }
                />
              </div>
            );
          })}
        </div>
      ) : (
        <AdminModuleToggles
          modules={currentModules}
          disabled={!isSuperAdmin || saving}
          storeType={activeTarget === 'hybrid' ? 'mix' : activeTarget}
          onChange={(next) => handleUpdateTarget(activeTarget, next)}
        />
      )}

      <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
        <ClickSpark>
          <Button
            type="button"
            variant="primary"
            size="md"
            loading={saving}
            disabled={!isSuperAdmin}
            onClick={() => void handleSaveDefaults()}
            icon={<Save className="w-4 h-4" />}
          >
            Save Default Modules
          </Button>
        </ClickSpark>
      </div>
    </Card>
  );
};
