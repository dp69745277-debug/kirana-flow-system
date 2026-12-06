import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  LayoutDashboard,
  Store as StoreIcon,
  Tag,
  CreditCard,
  Handshake,
  Megaphone,
  Settings,
  Clock,
  ArrowRight,
  Command,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Store } from '@/lib/types';
import type { NavTab } from '@/components/Navbar';
import { cn } from '@/components/ui';

interface CommandItem {
  id: string;
  group: 'Pages' | 'Quick Actions' | 'Stores';
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  run: () => void;
}

export const CommandPalette: React.FC<{
  open: boolean;
  onClose: () => void;
  onNavigateTab: (tab: NavTab) => void;
  onNavigateStoresFilter?: (filter: { status?: string; type?: string }) => void;
  onSelectStore?: (store: Store) => void;
}> = ({ open, onClose, onNavigateTab, onNavigateStoresFilter, onSelectStore }) => {
  const [query, setQuery] = useState('');
  const [stores, setStores] = useState<Store[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIdx(0);
    setTimeout(() => inputRef.current?.focus(), 20);

    let active = true;
    void supabase
      .from('stores')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(80)
      .then(({ data }) => {
        if (active && Array.isArray(data)) {
          setStores(data as Store[]);
        }
      });

    return () => {
      active = false;
    };
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const pages: CommandItem[] = [
      { id: 'p-dash', group: 'Pages', title: 'Overview', subtitle: 'KPIs, Revenue & Store Mix', icon: <LayoutDashboard className="w-4 h-4" />, run: () => onNavigateTab('dashboard') },
      { id: 'p-stores', group: 'Pages', title: 'Stores', subtitle: 'Trials, Modules & Overrides', icon: <StoreIcon className="w-4 h-4" />, run: () => onNavigateTab('stores') },
      { id: 'p-pricing', group: 'Pages', title: 'Pricing Plans', subtitle: 'Store Tiers & Promo Codes', icon: <Tag className="w-4 h-4" />, run: () => onNavigateTab('pricing') },
      { id: 'p-payments', group: 'Pages', title: 'Payments & Gateway', subtitle: 'History, Cashfree & UPI', icon: <CreditCard className="w-4 h-4" />, run: () => onNavigateTab('payments') },
      { id: 'p-partners', group: 'Pages', title: 'Partners & Payouts', subtitle: 'Referrals & Commissions', icon: <Handshake className="w-4 h-4" />, run: () => onNavigateTab('partners') },
      { id: 'p-broadcasts', group: 'Pages', title: 'Broadcasts', subtitle: 'Send Announcements & History', icon: <Megaphone className="w-4 h-4" />, run: () => onNavigateTab('broadcasts') },
      { id: 'p-settings', group: 'Pages', title: 'Settings (System & Brand)', subtitle: 'Branding, Maintenance & Default Modules', icon: <Settings className="w-4 h-4" />, run: () => onNavigateTab('settings') },
    ];

    const actions: CommandItem[] = [
      { id: 'a-broadcast', group: 'Quick Actions', title: 'Send New Broadcast', subtitle: 'Push announcement to stores, buyers or partners', icon: <Megaphone className="w-4 h-4 text-teal-600" />, run: () => onNavigateTab('broadcasts') },
      {
        id: 'a-expiring',
        group: 'Quick Actions',
        title: 'View Expiring Trials (< 48h)',
        subtitle: 'Filter stores needing renewal follow-up',
        icon: <Clock className="w-4 h-4 text-amber-600" />,
        run: () => {
          if (onNavigateStoresFilter) onNavigateStoresFilter({ status: 'expiring_soon' });
          else onNavigateTab('stores');
        },
      },
      { id: 'a-gateway', group: 'Quick Actions', title: 'Configure Payment Gateway', subtitle: 'Cashfree / Razorpay / UPI settings', icon: <CreditCard className="w-4 h-4 text-emerald-600" />, run: () => onNavigateTab('payments') },
    ];

    const q = query.trim().toLowerCase();
    const storeMatches: CommandItem[] = stores
      .filter((s) =>
        !q
          ? false
          : s.shop_name?.toLowerCase().includes(q) ||
            s.owner_name?.toLowerCase().includes(q) ||
            s.store_code?.toLowerCase().includes(q) ||
            s.phone?.includes(q)
      )
      .slice(0, 6)
      .map((s) => ({
        id: `s-${s.id}`,
        group: 'Stores',
        title: s.shop_name,
        subtitle: `${s.store_code} · ${s.owner_name} (${(s.store_type as string) === 'mix' ? 'Hybrid' : s.store_type})`,
        icon: <StoreIcon className="w-4 h-4 text-emerald-600" />,
        run: () => {
          if (onSelectStore) onSelectStore(s);
          else onNavigateTab('stores');
        },
      }));

    const combined = [...pages, ...actions, ...storeMatches];
    if (!q) return [...pages, ...actions];
    return combined.filter(
      (item) =>
        item.group === 'Stores' ||
        item.title.toLowerCase().includes(q) ||
        (item.subtitle?.toLowerCase().includes(q) ?? false)
    );
  }, [query, stores, onNavigateTab, onNavigateStoresFilter, onSelectStore]);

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

  const grouped: Array<'Pages' | 'Quick Actions' | 'Stores'> = ['Pages', 'Quick Actions', 'Stores'];

  return (
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center bg-black/55 backdrop-blur-[2px] p-4 pt-[12vh] animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#111318] shadow-2xl overflow-hidden animate-slide-up">
        {/* Search Input */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100 dark:border-white/[0.08]">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            placeholder="Search pages, actions, or type a store name / code…"
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 text-[10px] font-bold rounded border border-slate-200 dark:border-white/10 text-slate-400">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              No matching pages, actions, or stores.
            </div>
          ) : (
            grouped.map((groupName) => {
              const groupItems = items.filter((i) => i.group === groupName);
              if (groupItems.length === 0) return null;
              return (
                <div key={groupName}>
                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {groupName}
                  </div>
                  <div className="space-y-0.5">
                    {groupItems.map((item) => {
                      const flatIndex = items.indexOf(item);
                      const active = flatIndex === selectedIdx;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onMouseEnter={() => setSelectedIdx(flatIndex)}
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
                          <ArrowRight className={cn('w-3.5 h-3.5 shrink-0', active ? 'text-emerald-600' : 'text-slate-300 dark:text-slate-600')} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between px-4 py-2 border-t border-slate-100 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] text-[10px] text-slate-400">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Select</span>
            <span>ESC Close</span>
          </div>
          <span className="inline-flex items-center gap-1 font-semibold">
            <Command className="w-3 h-3" />K Quick Jump
          </span>
        </div>
      </div>
    </div>
  );
};
