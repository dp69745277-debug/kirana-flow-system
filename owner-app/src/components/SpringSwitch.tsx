import { motion } from 'motion/react';
import { Receipt, BookOpen, Warehouse, Truck, Store as StoreIcon, Mic } from 'lucide-react';
import type { EnabledModules, ModuleKey, StoreType } from '../lib/types';
import { useLanguage } from '../context/LanguageContext';

export function SpringSwitch({
  checked,
  onChange,
  disabled = false,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${
        checked ? 'bg-brand' : 'bg-slate-300 dark:bg-slate-700'
      } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 520, damping: 32 }}
        className={`h-6 w-6 rounded-full bg-white shadow-md ${checked ? 'ml-auto' : 'mr-auto'}`}
      />
    </button>
  );
}

const MODULE_ITEMS: { key: ModuleKey; icon: typeof Receipt }[] = [
  { key: 'billing', icon: Receipt },
  { key: 'khata', icon: BookOpen },
  { key: 'godown', icon: Warehouse },
  { key: 'truck_dispatch', icon: Truck },
  { key: 'customer_catalog', icon: StoreIcon },
  { key: 'voice_order', icon: Mic },
];

export function ModuleSelectorGrid({
  modules,
  onChange,
  storeType,
}: {
  modules: EnabledModules;
  onChange: (next: EnabledModules) => void;
  storeType?: StoreType | null;
}) {
  const { t } = useLanguage();

  const normalizedType = storeType?.toLowerCase();
  const visibleItems = MODULE_ITEMS.filter(({ key }) => {
    if (key === 'truck_dispatch' && normalizedType && normalizedType !== 'mandi') return false;
    if (key === 'customer_catalog' && normalizedType === 'retail') return false;
    return true;
  });

  return (
    <div className="space-y-2.5">
      {visibleItems.map(({ key, icon: Icon }) => {
        const enabled = modules[key];
        return (
          <div
            key={key}
            onClick={() => onChange({ ...modules, [key]: !enabled })}
            className={`min-h-[56px] flex items-center justify-between gap-3 rounded-2xl border p-3.5 cursor-pointer transition-all active:scale-[0.99] ${
              enabled
                ? 'border-teal-600/35 bg-teal-50/60 dark:bg-teal-950/30 dark:border-teal-700/50'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 opacity-75'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
                  enabled
                    ? 'bg-brand text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                }`}
              >
                <Icon size={18} />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {t(`modules.${key}`)}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                  {t(`modules.${key}.desc`)}
                </div>
              </div>
            </div>
            <div onClick={(e) => e.stopPropagation()}>
              <SpringSwitch
                checked={enabled}
                onChange={(val) => onChange({ ...modules, [key]: val })}
                label={t(`modules.${key}`)}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
