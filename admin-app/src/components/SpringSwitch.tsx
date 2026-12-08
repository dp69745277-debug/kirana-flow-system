import { motion } from 'motion/react';
import { Receipt, BookOpen, Warehouse, Truck, Store as StoreIcon, Mic, Users, BarChart3, TruckIcon, AudioLines } from 'lucide-react';
import type { EnabledModules, ModuleKey, StoreType } from '../lib/types';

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
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ${
        checked ? 'bg-brand' : 'bg-slate-300 dark:bg-slate-700'
      } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 520, damping: 32 }}
        className={`h-5 w-5 rounded-full bg-white shadow ${checked ? 'ml-auto' : 'mr-auto'}`}
      />
    </button>
  );
}

const ADMIN_MODULE_LABELS: { key: ModuleKey; label: string; desc: string; icon: typeof Receipt }[] = [
  { key: 'billing', label: 'Billing & Invoices', desc: 'Thermal receipts, GST PDF & quick estimates', icon: Receipt },
  { key: 'khata', label: 'Credit Ledger', desc: 'Credit limits, ledger PDF & reminders', icon: BookOpen },
  { key: 'godown', label: 'Warehouse & Stock', desc: 'Inventory, units & dead stock tracking', icon: Warehouse },
  { key: 'distributors', label: 'Distributors', desc: 'Connected Mandi workspaces', icon: TruckIcon },
  { key: 'suppliers', label: 'Suppliers', desc: 'Offline supplier accounts', icon: StoreIcon },
  { key: 'reports', label: 'Reports', desc: 'Business reports & insights', icon: BarChart3 },
  { key: 'staff', label: 'Staff', desc: 'Staff users & permissions', icon: Users },
  { key: 'truck_dispatch', label: 'Dispatch & Delivery OTP', desc: 'Bags/units, freight, driver link & cash OTP', icon: Truck },
  { key: 'customer_catalog', label: 'Wholesale Buyer Catalog', desc: 'Buyer ordering & pricing portal', icon: StoreIcon },
  { key: 'voice_order', label: 'Voice-Note Ordering', desc: 'Marathi, Hindi & English speech input', icon: Mic },
  { key: 'kiku_voice', label: 'Kiku Voice Khata', desc: 'Hands-free voice khata assistant', icon: AudioLines },
];

export function AdminModuleToggles({
  modules,
  onChange,
  disabled = false,
  storeType,
}: {
  modules: EnabledModules;
  onChange: (next: EnabledModules) => void;
  disabled?: boolean;
  storeType?: StoreType;
}) {
  void storeType;
  const visible = ADMIN_MODULE_LABELS;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
      {visible.map(({ key, label, desc, icon: Icon }) => {
        const enabled = modules[key];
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
              <div className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${enabled ? 'bg-brand text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-400'}`}>
                <Icon size={15} />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{label}</div>
                <div className="text-[11px] text-slate-500 truncate">{desc}</div>
              </div>
            </div>
            <SpringSwitch
              checked={enabled}
              disabled={disabled}
              label={label}
              onChange={(val) => onChange({ ...modules, [key]: val })}
            />
          </div>
        );
      })}
    </div>
  );
}
