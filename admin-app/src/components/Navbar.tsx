import React from 'react';
import {
  LayoutDashboard,
  Store,
  Tag,
  CreditCard,
  Handshake,
  Megaphone,
  Settings,
  LogOut,
  Menu,
  X,
  Wrench,
  Search,
} from 'lucide-react';
import { useAdminAuth } from '@/context/AdminAuthContext';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import { cn } from '@/components/ui';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ThemeWipeButton } from '@/components/ThemeWipeButton';
import { AdminNotificationBell } from '@/components/AdminNotificationBell';

export type NavTab = 'dashboard' | 'stores' | 'pricing' | 'payments' | 'partners' | 'broadcasts' | 'settings';

interface NavbarProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  onOpenSearch?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ activeTab, onTabChange, onOpenSearch }) => {
  const { admin, signOut } = useAdminAuth();
  const { brand, realtimeStatus } = useBrand();
  const { t } = useLanguage();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  const navItems: Array<{ id: NavTab; label: string; hint: string; icon: React.ReactNode }> = [
    {
      id: 'dashboard',
      label: t('nav.dashboard'),
      hint: t('nav.dashboardHint'),
      icon: <LayoutDashboard className="w-4 h-4" />,
    },
    {
      id: 'stores',
      label: t('nav.stores'),
      hint: t('nav.storesHint'),
      icon: <Store className="w-4 h-4" />,
    },
    {
      id: 'pricing',
      label: t('nav.pricing'),
      hint: t('nav.pricingHint'),
      icon: <Tag className="w-4 h-4" />,
    },
    {
      id: 'payments',
      label: t('nav.payments'),
      hint: t('nav.paymentsHint'),
      icon: <CreditCard className="w-4 h-4" />,
    },
    {
      id: 'partners',
      label: t('nav.partners'),
      hint: t('nav.partnersHint'),
      icon: <Handshake className="w-4 h-4" />,
    },
    {
      id: 'broadcasts',
      label: t('nav.broadcasts'),
      hint: t('nav.broadcastsHint'),
      icon: <Megaphone className="w-4 h-4" />,
    },
    {
      id: 'settings',
      label: t('nav.settings'),
      hint: t('nav.settingsHint'),
      icon: <Settings className="w-4 h-4" />,
    },
  ];

  const anyMaintenance = Boolean(brand.maintenance_owner || brand.maintenance_customer);
  const syncDotClass =
    realtimeStatus === 'connected'
      ? 'bg-emerald-500'
      : realtimeStatus === 'offline'
      ? 'bg-rose-500'
      : 'bg-amber-500';
  const syncLabel =
    realtimeStatus === 'connected'
      ? t('nav.liveSync')
      : realtimeStatus === 'offline'
      ? t('nav.offline')
      : t('nav.syncing');

  return (
    <>
      {/* Desktop Left Sidebar (lg+) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:sticky lg:top-0 lg:h-screen shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200/80 dark:border-slate-800 transition-colors z-30">
        {/* Brand Block */}
        <div className="p-5 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            {brand.logo_url ? (
              <img
                src={brand.logo_url}
                alt={brand.app_name}
                className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-slate-700 bg-white shadow-sm shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-brand flex items-center justify-center text-white shadow-md shrink-0">
                <Store className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-base tracking-tight text-slate-900 dark:text-white truncate">
                  {brand.app_name}
                </span>
              </div>
              <span className="inline-block mt-0.5 bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider border border-emerald-300/40 dark:border-emerald-700/50">
                {t('nav.superAdmin')}
              </span>
            </div>
          </div>

          <p className="text-[11px] text-slate-400 dark:text-slate-500 font-medium mt-2.5 truncate">
            {brand.tagline}
          </p>

          {/* Status Badges */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <div
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/40"
              title="Supabase PostgreSQL Realtime Sync"
            >
              <span className="relative flex h-2 w-2">
                {realtimeStatus === 'connected' && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                )}
                <span className={`relative inline-flex rounded-full h-2 w-2 ${syncDotClass}`}></span>
              </span>
              <span>{syncLabel}</span>
            </div>

            {anyMaintenance && (
              <button
                type="button"
                onClick={() => onTabChange('settings')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300/60 dark:border-amber-700/50 hover:opacity-90"
                title="Maintenance mode is active on one or more apps"
              >
                <Wrench className="w-3 h-3" />
                <span>Maint. ON</span>
              </button>
            )}
          </div>
        </div>

        {/* 5-Tab Vertical Navigation */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={cn(
                  'w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-left transition-all duration-150',
                  active
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 shadow-xs border border-emerald-200/70 dark:border-emerald-800/50'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/60 border border-transparent'
                )}
              >
                <div
                  className={cn(
                    'w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors',
                    active
                      ? 'bg-brand text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  )}
                >
                  {item.icon}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold leading-tight truncate">{item.label}</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate mt-0.5">
                    {item.hint}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>

        {/* Bottom Controls: Theme, Language & Admin Profile */}
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <LanguageSwitcher compact />
            <ThemeWipeButton />
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 font-bold text-xs border border-slate-200 dark:border-slate-700 shrink-0">
                {admin?.name?.charAt(0).toUpperCase() || 'A'}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200 leading-tight truncate">
                  {admin?.name || 'Administrator'}
                </p>
                <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold uppercase tracking-wider truncate">
                  {admin?.role || 'super_admin'}
                </p>
              </div>
            </div>

            <button
              onClick={signOut}
              title="Sign Out"
              className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 transition-colors shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile / Tablet Sticky Header (< lg) */}
      <header className="lg:hidden sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 transition-colors">
        <div className="px-4 h-15 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {brand.logo_url ? (
              <img
                src={brand.logo_url}
                alt={brand.app_name}
                className="w-9 h-9 rounded-xl object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-brand flex items-center justify-center text-white shadow-sm shrink-0">
                <Store className="w-4 h-4" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-sm tracking-tight text-slate-900 dark:text-white truncate">
                  {brand.app_name}
                </span>
                <span className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 text-[9px] font-bold px-1.5 py-0.5 rounded-full uppercase">
                  Admin
                </span>
              </div>
              <p className="text-[10px] text-slate-400 truncate">
                {navItems.find((n) => n.id === activeTab)?.label}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {anyMaintenance && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                Maint ON
              </span>
            )}
            {onOpenSearch && (
              <button
                type="button"
                onClick={onOpenSearch}
                title="Search (Ctrl+K)"
                aria-label="Search"
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Search className="w-4 h-4" />
              </button>
            )}
            <AdminNotificationBell onNavigate={onTabChange} />
            <ThemeWipeButton />
            <button
              onClick={signOut}
              title="Sign Out"
              className="p-2 rounded-xl text-slate-400 hover:text-rose-600"
            >
              <LogOut className="w-4 h-4" />
            </button>
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Toggle Menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 space-y-1 bg-white dark:bg-slate-900">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    onTabChange(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={cn(
                    'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors',
                    active
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  )}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  <span className="ml-auto text-[11px] font-normal text-slate-400">{item.hint}</span>
                </button>
              );
            })}
            <div className="pt-2 px-1 flex items-center justify-between text-xs text-slate-500 border-t border-slate-100 dark:border-slate-800 mt-2">
              <span>
                Signed in as <strong className="text-slate-800 dark:text-slate-200">{admin?.name}</strong>
              </span>
              <LanguageSwitcher compact />
            </div>
          </div>
        )}
      </header>
    </>
  );
};
