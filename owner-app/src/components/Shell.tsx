import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  LayoutDashboard, Package, ShoppingCart, Users, Calculator,
  Truck, Skull, BarChart3, UserCog, Store as StoreIcon,
  Menu, X, LogOut, Copy, Check, QrCode, Navigation,
  Warehouse, Handshake, Crown, Search, Download,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import { supabase } from '@/lib/supabase';
import { cn } from '@/components/ui';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ThemeWipeButton } from '@/components/ThemeWipeButton';
import { NotificationBell } from '@/components/NotificationBell';
import { DigitalPedhiCardModal } from '@/components/DigitalPedhiCardModal';
import { CommandPalette } from '@/components/CommandPalette';
import { KikuAssistant } from '@/components/KikuAssistant';
import { t as legacyT } from '@/lib/i18n';
import { getStorePersonality } from '@/lib/storeTheme';
import { playClick } from '@/lib/sound';
import type { PriceAlert, InventoryItem, ModuleKey, StoreType } from '@/lib/types';

export type PageKey =
  | 'dashboard' | 'inventory' | 'orders' | 'mandi' | 'buyers' | 'dispatches' | 'customers' | 'hisaab'
  | 'agencies' | 'deadstock' | 'reports' | 'staff' | 'plan' | 'profile' | 'backup';

type NavGroup = 'core' | 'accounts' | 'insights' | 'account';

interface NavItem {
  key: PageKey;
  labelKey: string;
  dictKey: string;
  icon: ReactNode;
  wholesaleOnly?: boolean;
  ownerOnly?: boolean;
  moduleKey?: ModuleKey;
  allowedTypes?: StoreType[];
  group?: NavGroup;
  hideInMenu?: boolean;
}

const GROUP_LABEL_KEYS: Record<NavGroup, string> = {
  core: 'group.core',
  accounts: 'group.accounts',
  insights: 'group.insights',
  account: 'group.account',
};

function groupOf(key: PageKey): NavGroup {
  if (key === 'dashboard' || key === 'inventory' || key === 'orders' || key === 'mandi' || key === 'buyers' || key === 'dispatches') return 'core';
  if (key === 'customers' || key === 'hisaab' || key === 'agencies') return 'accounts';
  if (key === 'reports' || key === 'staff' || key === 'deadstock') return 'insights';
  return 'account';
}

const NAV: NavItem[] = [
  { key: 'dashboard', labelKey: 'dashboard', dictKey: 'nav.dashboard', icon: <LayoutDashboard size={20} /> },
  { key: 'inventory', labelKey: 'inventory', dictKey: 'nav.inventory', icon: <Package size={20} />, moduleKey: 'godown' },
  { key: 'orders', labelKey: 'orders', dictKey: 'nav.orders', icon: <ShoppingCart size={20} /> },
  { key: 'mandi', labelKey: 'mandi', dictKey: 'nav.mandi', icon: <Warehouse size={20} />, moduleKey: 'distributors', allowedTypes: ['wholesale', 'mix', 'retail'] },
  { key: 'buyers', labelKey: 'buyers', dictKey: 'nav.buyers', icon: <Handshake size={20} />, allowedTypes: ['mandi'] },
  { key: 'dispatches', labelKey: 'dispatches', dictKey: 'nav.dispatches', icon: <Navigation size={20} />, moduleKey: 'truck_dispatch' },
  { key: 'customers', labelKey: 'customers', dictKey: 'nav.customers', icon: <Users size={20} />, moduleKey: 'khata' },
  { key: 'hisaab', labelKey: 'hisaab', dictKey: 'nav.hisaab', icon: <Calculator size={20} />, ownerOnly: true },
  { key: 'agencies', labelKey: 'agencies', dictKey: 'nav.agencies', icon: <Truck size={20} />, moduleKey: 'suppliers' },
  { key: 'deadstock', labelKey: 'deadStock', dictKey: 'nav.deadstock', icon: <Skull size={20} />, moduleKey: 'godown', hideInMenu: true },
  { key: 'reports', labelKey: 'reports', dictKey: 'nav.reports', icon: <BarChart3 size={20} />, ownerOnly: true, moduleKey: 'reports' },
  { key: 'staff', labelKey: 'staff', dictKey: 'nav.staff', icon: <UserCog size={20} />, ownerOnly: true, moduleKey: 'staff' },
  { key: 'plan', labelKey: 'plan', dictKey: 'nav.plan', icon: <Crown size={20} />, ownerOnly: true },
  { key: 'backup', labelKey: 'backup', dictKey: 'nav.backup', icon: <Download size={20} />, ownerOnly: true },
  { key: 'profile', labelKey: 'profile', dictKey: 'nav.profile', icon: <StoreIcon size={20} /> },
];

const MOBILE_PRIORITY: PageKey[] = ['dashboard', 'orders', 'mandi', 'dispatches', 'inventory', 'customers', 'hisaab'];

export default function Shell({ page, setPage, children }: { page: PageKey; setPage: (p: PageKey) => void; children: ReactNode }) {
  const { store, user, lang, signOut, hasFeature, isOwner, isModuleEnabled } = useApp();
  const { brand } = useBrand();
  const { t } = useLanguage();
  const [drawer, setDrawer] = useState(false);
  const [pedhiCardOpen, setPedhiCardOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [lowStockItems, setLowStockItems] = useState<InventoryItem[]>([]);
  const [priceAlerts, setPriceAlerts] = useState<Array<PriceAlert & { item?: { name: string } }>>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!store) return;
    let mounted = true;
    async function load() {
      const { data: items } = await supabase.from('inventory_items').select('*').eq('store_id', store!.id);
      if (mounted && items) {
        setLowStockItems((items as InventoryItem[]).filter((i) => i.current_stock <= i.low_stock_threshold));
      }
      const { data: alerts } = await supabase
        .from('price_alerts')
        .select('*, item:inventory_items(name)')
        .eq('store_id', store!.id)
        .eq('is_read', false)
        .order('created_at', { ascending: false })
        .limit(20);
      if (mounted && alerts) setPriceAlerts(alerts as Array<PriceAlert & { item?: { name: string } }>);
      if (isOwner) {
        const { count } = await supabase
          .from('pending_hisaab')
          .select('id', { count: 'exact', head: true })
          .eq('store_id', store!.id)
          .eq('status', 'pending');
        if (mounted) setPendingCount(count ?? 0);
      }
    }
    void load();
    const channel = supabase
      .channel(`shell-updates-${store.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_items', filter: `store_id=eq.${store.id}` }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'price_alerts', filter: `store_id=eq.${store.id}` }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pending_hisaab', filter: `store_id=eq.${store.id}` }, () => void load())
      .subscribe();
    return () => {
      mounted = false;
      void supabase.removeChannel(channel);
    };
  }, [store, isOwner]);

  if (!store || !user) return null;

  const storeTypeLower = store?.store_type?.toLowerCase() ?? '';
  const storePersonality = getStorePersonality(storeTypeLower);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.style.setProperty('--store-accent', storePersonality.hex);
    }
  }, [storePersonality.hex]);

  const isMandi = storeTypeLower === 'mandi';
  const isWholesaleOrHybrid = storeTypeLower === 'wholesale' || storeTypeLower === 'mix' || storeTypeLower === 'hybrid';
  const isLayer2Buyer = storeTypeLower === 'retail' || isWholesaleOrHybrid;

  const eligibleNav = NAV.filter((n) => {
    if (n.key === 'dispatches' && !isModuleEnabled('truck_dispatch')) return false;
    if (n.key === 'buyers' && !isMandi) return false;
    if (n.key === 'mandi' && !isLayer2Buyer) return false;
    if (n.allowedTypes && !n.allowedTypes.includes(storeTypeLower === 'hybrid' ? 'mix' : (storeTypeLower as StoreType))) return false;
    if (n.wholesaleOnly && !((isWholesaleOrHybrid || isMandi) && hasFeature('wholesale_module'))) return false;
    if (n.ownerOnly && !isOwner) return false;
    if (n.moduleKey && !isModuleEnabled(n.moduleKey)) return false;
    if (n.key === 'orders' && (storeTypeLower === 'retail' || !hasFeature('wholesale_module') || (!isModuleEnabled('billing') && !isModuleEnabled('customer_catalog')))) return false;
    if (n.key === 'hisaab' && !isModuleEnabled('billing') && !isModuleEnabled('khata')) return false;
    return true;
  });

  const visibleNav = eligibleNav.filter((n) => !n.hideInMenu);

  // Strict max 4 bottom navigation tabs on mobile (3 dynamic priority items + More button)
  const mobileItems = MOBILE_PRIORITY.filter((k) => visibleNav.some((n) => n.key === k)).slice(0, 3);

  async function markAlertsRead() {
    await supabase.from('price_alerts').update({ is_read: true }).eq('store_id', store!.id).eq('is_read', false);
    setPriceAlerts([]);
  }

  function copyStoreCode() {
    void navigator.clipboard.writeText(store!.store_code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const pageTitles: Record<PageKey, string> = NAV.reduce(
    (acc, n) => ({ ...acc, [n.key]: t(n.dictKey) }),
    {} as Record<PageKey, string>
  );
  const paletteNavItems = eligibleNav.map((n) => ({
    key: n.key,
    label: t(n.dictKey),
    icon: n.icon,
  }));

  const planBadge = (() => {
    const subEndMs = store.subscription_ends_at ? new Date(store.subscription_ends_at).getTime() : 0;
    const isPaidActive =
      Boolean(store.is_active) &&
      store.subscription_status === 'active' &&
      (!store.subscription_ends_at || subEndMs > Date.now());
    if (isPaidActive) {
      const cycle = (store.billing_cycle || 'monthly').toLowerCase();
      return {
        label: `${t('header.proPlan')} · ${cycle.charAt(0).toUpperCase() + cycle.slice(1)}`,
        className: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
      };
    }
    const trialMs = store.trial_ends_at ? new Date(store.trial_ends_at).getTime() : 0;
    const daysLeft = trialMs ? Math.max(0, Math.ceil((trialMs - Date.now()) / 86400000)) : 0;
    return {
      label: daysLeft > 0 ? `${t('header.trialPrefix')}: ${daysLeft}${t('header.daysLeft')}` : t('header.trialEnded'),
      className:
        daysLeft <= 2
          ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
          : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    };
  })();

  const SIDEBAR_W = 'lg:w-[240px]';

  const groupedNav: NavGroup[] = [];
  visibleNav.forEach((n) => {
    const g = n.group ?? groupOf(n.key);
    if (!groupedNav.includes(g)) groupedNav.push(g);
  });

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0A0C10]">
      {/* Desktop sidebar — compact 240px, crisp 1px border, grouped nav */}
      <aside className={cn('hidden lg:flex fixed inset-y-0 left-0 w-60 flex-col bg-white dark:bg-[#111318] border-r border-slate-200/90 dark:border-white/[0.08] z-30', SIDEBAR_W)}>
        <div className="flex items-center gap-2.5 px-4 h-14 border-b border-slate-200 dark:border-[#262b36] shrink-0">
          {brand.logo_url ? (
            <img src={brand.logo_url} alt={brand.app_name} className="w-8 h-8 rounded-lg object-cover shrink-0 border border-slate-200 bg-white" />
          ) : (
            <div className="w-8 h-8 rounded-lg text-white flex items-center justify-center shrink-0" style={{ backgroundColor: storePersonality.hex }}>
              <StoreIcon size={16} />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate leading-tight">{store.shop_name}</p>
            <button onClick={copyStoreCode} className="flex items-center gap-1 text-[11px] font-mono text-slate-400 hover:text-emerald-600 leading-tight">
              {store.store_code} {copied ? <Check size={10} /> : <Copy size={10} />}
            </button>
          </div>
          <span className={cn('inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold shrink-0', storePersonality.badgeClass)}>
            <span className={cn('w-1 h-1 rounded-full', storePersonality.dotClass)} />
            {t(`storeType.${storeTypeLower === 'hybrid' ? 'mix' : storeTypeLower}`, storePersonality.label)}
          </span>
        </div>
        {isOwner && (
          <div className="px-3 pt-3 pb-0">
            <button
              type="button"
              onClick={() => {
                playClick();
                setPage('plan');
              }}
              className={cn(
                'w-full px-2.5 py-1.5 rounded-lg border text-[11px] font-bold text-left transition-colors hover:opacity-90 truncate flex items-center justify-between gap-1',
                planBadge.className,
                page === 'plan' && 'ring-2 ring-offset-1 ring-teal-500/40 dark:ring-offset-slate-900'
              )}
            >
              <span className="truncate">{planBadge.label}</span>
              <Crown size={12} className="shrink-0 opacity-75" />
            </button>
          </div>
        )}
        <nav className="flex-1 px-2 py-3 overflow-y-auto">
          {groupedNav.map((g) => {
            const items = visibleNav.filter((n) => (n.group ?? groupOf(n.key)) === g);
            return (
              <div key={g} className="mb-4">
                <p className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500">{t(GROUP_LABEL_KEYS[g])}</p>
                <div className="space-y-0.5">
                  {items.map((n) => {
                    const isActive = page === n.key;
                    return (
                      <button
                        key={n.key}
                        onClick={() => {
                          playClick();
                          setPage(n.key);
                        }}
                        className={cn(
                          'relative w-full min-h-[34px] flex items-center gap-2.5 rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors duration-100',
                          isActive
                            ? cn(storePersonality.navActiveClass, 'font-semibold')
                            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200'
                        )}
                      >
                        {isActive && (
                          <>
                            <motion.span
                              layoutId="ownerSidebarActiveBar"
                              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                              className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r-full"
                              style={{ backgroundColor: storePersonality.hex }}
                            />
                            <motion.span
                              layoutId="ownerSidebarActiveBg"
                              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                              className="absolute inset-0 rounded-md -z-10 bg-slate-100/80 dark:bg-slate-800/40"
                            />
                          </>
                        )}
                        <span className="shrink-0 [&>svg]:w-4 [&>svg]:h-4">{n.icon}</span>
                        <span className="truncate">{t(n.dictKey)}</span>
                        {n.key === 'agencies' && isOwner && pendingCount > 0 && (
                          <span className="ml-auto bg-amber-100 text-amber-700 dark:bg-amber-950/80 dark:text-amber-300 rounded-full px-1.5 text-[10px] font-bold">{pendingCount}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>
        <button onClick={signOut} className="flex items-center gap-2.5 px-6 py-3.5 text-[13px] font-medium text-slate-500 hover:text-red-600 hover:bg-slate-50 dark:hover:bg-slate-800 border-t border-slate-200 dark:border-[#262b36] shrink-0">
          <LogOut size={16} /> {t('cta.logout')}
        </button>
      </aside>

      {/* Header — 56px, page title + search left, utilities right */}
      <header className="lg:pl-60 sticky top-0 z-20 bg-white/95 dark:bg-[#111318]/95 backdrop-blur border-b border-slate-200/90 dark:border-white/[0.08]">
        <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 h-14">
          <button className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300" onClick={() => setDrawer(true)}>
            <Menu size={20} />
          </button>
          <div className="min-w-0 flex-1 flex items-center gap-2">
            <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate shrink-0">{pageTitles[page] ?? t(`nav.${page}`)}</h1>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden md:flex items-center justify-between gap-2 max-w-xs w-full h-8 px-2.5 rounded-lg border border-slate-200/90 dark:border-white/[0.08] bg-[#F7F8FA] dark:bg-white/[0.03] text-xs text-slate-400 hover:border-slate-300 dark:hover:border-white/[0.16] transition-colors"
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Search size={13} className="shrink-0" />
                <span className="truncate">{t('header.search')}</span>
              </span>
              <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-[#1b1f29] border border-slate-200 dark:border-white/10 text-[10px] font-bold text-slate-500 shrink-0">
                ⌘K
              </kbd>
            </button>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              title="Quick Search (Ctrl+K)"
              className="md:hidden min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111318] text-slate-500"
            >
              <Search size={16} />
            </button>
            <span className={cn('hidden xl:inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0', storePersonality.badgeClass)}>
              <span className={cn('w-1.5 h-1.5 rounded-full', storePersonality.dotClass)} />
              {t(`storeType.${storeTypeLower === 'hybrid' ? 'mix' : storeTypeLower}`, storePersonality.badgeText)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setPedhiCardOpen(true)}
            title={isMandi ? t('pedhi.cardTitle') : t('shop.cardTitle')}
            className="hidden sm:inline-flex items-center gap-1.5 min-h-[40px] px-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-300 tactile-btn"
          >
            <QrCode size={15} /> {t('header.card')}
          </button>

          {/* Single Unified Notification Bell (Stock · Orders & Payments · Announcements) */}
          <NotificationBell
            storeId={store.id}
            authUserId={user.auth_user_id}
            deadStockDays={store.dead_stock_days}
            isOwner={isOwner}
            lowStockItems={lowStockItems}
            priceAlerts={priceAlerts}
            pendingHisaabCount={pendingCount}
            onMarkPriceAlertsRead={markAlertsRead}
            onNavigate={(p) => setPage(p)}
          />

          {/* Circular Theme Wipe */}
          <ThemeWipeButton />

          {/* Sleek Language Dropdown */}
          <LanguageSwitcher />
        </div>
      </header>

      <DigitalPedhiCardModal open={pedhiCardOpen} onClose={() => setPedhiCardOpen(false)} store={store} />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        storeId={store.id}
        isOwner={isOwner}
        navItems={paletteNavItems}
        onNavigate={(p) => {
          playClick();
          setPage(p);
        }}
        onOpenCardModal={() => setPedhiCardOpen(true)}
      />

      {/* Mobile drawer */}
      {drawer && (
        <div className="lg:hidden fixed inset-0 z-40 bg-slate-900/60 backdrop-blur-sm transition-opacity" onMouseDown={(e) => { if (e.target === e.currentTarget) setDrawer(false); }}>
          <div className="absolute inset-y-0 left-0 w-72 bg-white dark:bg-[#161920] shadow-2xl flex flex-col border-r border-slate-200/80 dark:border-[#262b36] animate-slide-in-left">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-[#262b36]">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">{store.shop_name}</p>
                <p className="text-xs text-slate-400 font-mono">{store.store_code}</p>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => {
                      setPage('plan');
                      setDrawer(false);
                    }}
                    className={cn('mt-1.5 px-2 py-0.5 rounded border text-[10px] font-bold inline-flex items-center gap-1', planBadge.className)}
                  >
                    <Crown size={11} />
                    <span>{planBadge.label}</span>
                  </button>
                )}
              </div>
              <button onClick={() => setDrawer(false)} className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                <X size={18} />
              </button>
            </div>
            <nav className="flex-1 px-3 py-3 space-y-3 overflow-y-auto">
              {groupedNav.map((g) => {
                const items = visibleNav.filter((n) => (n.group ?? groupOf(n.key)) === g);
                return (
                  <div key={g}>
                    <p className="px-3.5 pb-1 text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500">{t(GROUP_LABEL_KEYS[g])}</p>
                    <div className="space-y-1">
                      {items.map((n) => {
                        const isActive = page === n.key;
                        return (
                          <button
                            key={n.key}
                            onClick={() => {
                              playClick();
                              setPage(n.key);
                              setDrawer(false);
                            }}
                            className={cn(
                              'w-full min-h-[44px] flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-all duration-150',
                              isActive
                                ? cn(storePersonality.navActiveClass, 'font-semibold')
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1d2129]'
                            )}
                          >
                            {n.icon} {t(n.dictKey)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </nav>
            <button
              onClick={signOut}
              className="flex items-center gap-3 px-6 py-4 text-sm text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 border-t border-slate-100 dark:border-slate-800 transition-colors"
            >
              <LogOut size={18} /> {t('cta.logout')}
            </button>
          </div>
        </div>
      )}

      <main className="lg:pl-60 pb-24 lg:pb-8 overflow-x-hidden">
        <div key={page} className="max-w-6xl mx-auto px-3 sm:px-4 py-4 sm:py-5 animate-page-enter">{children}</div>
      </main>

      {/* Mobile bottom nav: strictly <= 4 tabs dynamically showing enabled modules */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#161920]/95 backdrop-blur-md border-t border-slate-200/80 dark:border-[#262b36] flex min-h-[60px] safe-bottom px-1">
        {mobileItems.map((k) => {
          const item = NAV.find((n) => n.key === k)!;
          const isActive = page === k;
          return (
            <button
              key={k}
              onClick={() => {
                playClick();
                setPage(k);
              }}
              className={cn(
                'relative flex-1 flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium min-h-[56px] justify-center transition-all duration-200 active:scale-95',
                isActive ? 'text-teal-700 dark:text-teal-400 font-bold' : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'
              )}
            >
              {isActive && (
                <motion.span
                  layoutId="ownerBottomNavPill"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-x-2 inset-y-1.5 bg-teal-50 dark:bg-teal-950/50 rounded-lg -z-10"
                />
              )}
              {item.icon}
              <span className="truncate max-w-[74px]">{t(item.dictKey)}</span>
            </button>
          );
        })}
        <button
          onClick={() => setDrawer(true)}
          className="relative flex-1 flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 min-h-[56px] justify-center transition-all duration-200 active:scale-95"
        >
          <Menu size={20} />
          {t('nav.more')}
        </button>
      </nav>

      {/* Floating Global Kiku Voice & Text Khata Assistant */}
      <KikuAssistant onNavigate={setPage} />
    </div>
  );
}
