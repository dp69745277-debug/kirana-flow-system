import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Search,
  ArrowRight,
  Command,
  ShoppingCart,
  Package,
  Users,
  Calculator,
  QrCode,
  UserCog,
  Crown,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatINR } from '@/lib/format';
import { cn } from '@/components/ui';
import type { PageKey } from '@/components/Shell';

interface PaletteItem {
  id: string;
  group: 'Pages' | 'Quick Actions' | 'Customers' | 'Inventory';
  title: string;
  subtitle?: string;
  icon: ReactNode;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  storeId,
  isOwner,
  navItems,
  onNavigate,
  onOpenCardModal,
}: {
  open: boolean;
  onClose: () => void;
  storeId: string;
  isOwner: boolean;
  navItems: Array<{ key: PageKey; label: string; icon: ReactNode }>;
  onNavigate: (page: PageKey) => void;
  onOpenCardModal: () => void;
}) {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [customers, setCustomers] = useState<Array<{ id: string; shop_name: string; name: string; phone: string; current_khata_balance: number }>>([]);
  const [inventory, setInventory] = useState<Array<{ id: string; name: string; brand: string | null; current_stock: number; unit_type: string }>>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIdx(0);
    setTimeout(() => inputRef.current?.focus(), 20);

    let active = true;
    void Promise.all([
      supabase
        .from('wholesale_customers')
        .select('id, shop_name, name, phone, current_khata_balance')
        .eq('store_id', storeId)
        .limit(40),
      supabase
        .from('inventory_items')
        .select('id, name, brand, current_stock, unit_type')
        .eq('store_id', storeId)
        .limit(40),
    ]).then(([custRes, invRes]) => {
      if (!active) return;
      if (Array.isArray(custRes.data)) setCustomers(custRes.data as typeof customers);
      if (Array.isArray(invRes.data)) setInventory(invRes.data as typeof inventory);
    });

    return () => {
      active = false;
    };
  }, [open, storeId]);

  const items = useMemo<PaletteItem[]>(() => {
    const allowedKeys = new Set(navItems.map((n) => n.key));

    const pages: PaletteItem[] = navItems.map((n) => ({
      id: `page-${n.key}`,
      group: 'Pages',
      title: n.label,
      subtitle: 'Go to section',
      icon: n.icon,
      run: () => onNavigate(n.key),
    }));

    const actions: PaletteItem[] = [
      ...(allowedKeys.has('orders')
        ? [{ id: 'act-order', group: 'Quick Actions' as const, title: 'New Order / View Orders', subtitle: 'Manage customer orders & billing', icon: <ShoppingCart size={16} className="text-emerald-600" />, run: () => onNavigate('orders') }]
        : []),
      ...(allowedKeys.has('inventory')
        ? [{ id: 'act-inv', group: 'Quick Actions' as const, title: 'Add Stock / Check Inventory', subtitle: 'Update quantities and pricing', icon: <Package size={16} className="text-teal-600" />, run: () => onNavigate('inventory') }]
        : []),
      ...(allowedKeys.has('customers')
        ? [{ id: 'act-cust', group: 'Quick Actions' as const, title: 'Open Credit Ledger', subtitle: 'Collect dues or add party entries', icon: <Users size={16} className="text-amber-600" />, run: () => onNavigate('customers') }]
        : []),
      ...(allowedKeys.has('hisaab')
        ? [{ id: 'act-hisaab', group: 'Quick Actions' as const, title: 'Record Daily Summary', subtitle: 'Log cash & UPI totals', icon: <Calculator size={16} className="text-blue-600" />, run: () => onNavigate('hisaab') }]
        : []),
      ...(isOwner && allowedKeys.has('staff')
        ? [{ id: 'act-staff', group: 'Quick Actions' as const, title: 'Add Staff Member', subtitle: 'Manage staff & permissions', icon: <UserCog size={16} className="text-purple-600" />, run: () => onNavigate('staff') }]
        : []),
      ...(isOwner && allowedKeys.has('plan')
        ? [{ id: 'act-plan', group: 'Quick Actions' as const, title: 'My Plan & Billing', subtitle: 'View subscription or apply promo code', icon: <Crown size={16} className="text-amber-600" />, run: () => onNavigate('plan') }]
        : []),
      { id: 'act-card', group: 'Quick Actions' as const, title: 'Share Business Card & QR', subtitle: 'Open digital store card', icon: <QrCode size={16} className="text-amber-600" />, run: () => onOpenCardModal() },
    ];

    const q = query.trim().toLowerCase();
    if (!q) return [...pages, ...actions];

    const customerMatches: PaletteItem[] = allowedKeys.has('customers')
      ? customers
          .filter(
            (c) =>
              c.shop_name?.toLowerCase().includes(q) ||
              c.name?.toLowerCase().includes(q) ||
              c.phone?.includes(q)
          )
          .slice(0, 5)
          .map((c) => ({
            id: `cust-${c.id}`,
            group: 'Customers',
            title: c.shop_name || c.name,
            subtitle: `${c.phone} · Due ${formatINR(c.current_khata_balance || 0)}`,
            icon: <Users size={16} className="text-amber-600" />,
            run: () => onNavigate('customers'),
          }))
      : [];

    const invMatches: PaletteItem[] = allowedKeys.has('inventory')
      ? inventory
          .filter((i) => i.name?.toLowerCase().includes(q) || (i.brand?.toLowerCase().includes(q) ?? false))
          .slice(0, 5)
          .map((i) => ({
            id: `inv-${i.id}`,
            group: 'Inventory',
            title: i.name,
            subtitle: `${i.brand ? `${i.brand} · ` : ''}${i.current_stock} ${i.unit_type} in stock`,
            icon: <Package size={16} className="text-teal-600" />,
            run: () => onNavigate('inventory'),
          }))
      : [];

    return [
      ...pages.filter((p) => p.title.toLowerCase().includes(q)),
      ...actions.filter((a) => a.title.toLowerCase().includes(q) || (a.subtitle?.toLowerCase().includes(q) ?? false)),
      ...customerMatches,
      ...invMatches,
    ];
  }, [query, navItems, isOwner, customers, inventory, onNavigate, onOpenCardModal]);

  useEffect(() => {
    setSelectedIdx((prev) => (items.length === 0 ? 0 : Math.min(prev, items.length - 1)));
  }, [items.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIdx((i) => (items.length > 0 ? (i + 1) % items.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIdx((i) => (items.length > 0 ? (i - 1 + items.length) % items.length : 0));
      } else if (e.key === 'Enter' && items[selectedIdx]) {
        e.preventDefault();
        items[selectedIdx].run();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, items, selectedIdx, onClose]);

  if (!open) return null;

  const groups: Array<'Pages' | 'Quick Actions' | 'Customers' | 'Inventory'> = [
    'Pages',
    'Quick Actions',
    'Customers',
    'Inventory',
  ];

  return (
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center bg-black/55 backdrop-blur-[2px] p-4 pt-[12vh] animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#111318] shadow-2xl overflow-hidden animate-modal-scale-up">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100 dark:border-white/[0.08]">
          <Search size={16} className="text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            placeholder="Search pages, actions, customers, or stock…"
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 text-[10px] font-bold rounded border border-slate-200 dark:border-white/10 text-slate-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No matches found.
            </div>
          ) : (
            groups.map((g) => {
              const groupItems = items.filter((i) => i.group === g);
              if (groupItems.length === 0) return null;
              return (
                <div key={g}>
                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {g}
                  </div>
                  <div className="space-y-0.5">
                    {groupItems.map((item) => {
                      const idx = items.indexOf(item);
                      const active = idx === selectedIdx;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onMouseEnter={() => setSelectedIdx(idx)}
                          onClick={() => {
                            item.run();
                            onClose();
                          }}
                          className={cn(
                            'w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors',
                            active
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                          )}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={cn(
                                'w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border',
                                active
                                  ? 'bg-white dark:bg-[#111318] border-emerald-200 dark:border-emerald-800 text-emerald-600'
                                  : 'bg-slate-50 dark:bg-white/[0.04] border-slate-200/70 dark:border-white/[0.08] text-slate-500'
                              )}
                            >
                              {item.icon}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-bold truncate">{item.title}</div>
                              {item.subtitle && (
                                <div className="text-[11px] text-slate-400 truncate">{item.subtitle}</div>
                              )}
                            </div>
                          </div>
                          <ArrowRight size={14} className={cn('shrink-0', active ? 'text-emerald-600' : 'text-slate-300 dark:text-slate-600')} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-2 border-t border-slate-100 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] text-[10px] text-slate-400">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Select</span>
            <span>ESC Close</span>
          </div>
          <span className="inline-flex items-center gap-1 font-semibold">
            <Command size={11} />K Quick Command
          </span>
        </div>
      </div>
    </div>
  );
}
