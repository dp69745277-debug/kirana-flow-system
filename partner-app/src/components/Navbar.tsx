import React, { useState } from 'react';
import {
  LayoutDashboard,
  Store,
  Wallet,
  LogOut,
  Handshake,
  Menu,
  X,
} from 'lucide-react';
import { usePartnerAuth } from '@/context/PartnerAuthContext';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import { formatCurrency } from '@/lib/format';
import { Badge } from '@/components/ui';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ThemeWipeButton } from '@/components/ThemeWipeButton';
import { PartnerNotificationBell } from '@/components/PartnerNotificationBell';

export type PartnerTab = 'overview' | 'referrals' | 'wallet';

interface NavbarProps {
  activeTab: PartnerTab;
  setActiveTab: (tab: PartnerTab) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ activeTab, setActiveTab }) => {
  const { partner, metrics, logout } = usePartnerAuth();
  const { brand } = useBrand();
  const { t } = useLanguage();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems: Array<{ id: PartnerTab; label: string; hint: string; icon: React.ReactNode }> = [
    {
      id: 'overview',
      label: t('nav.overview'),
      hint: t('nav.overviewHint'),
      icon: <LayoutDashboard className="w-4 h-4" />,
    },
    {
      id: 'referrals',
      label: t('nav.referrals'),
      hint: `${metrics.totalReferred} ${t('nav.storesJoined')}`,
      icon: <Store className="w-4 h-4" />,
    },
    {
      id: 'wallet',
      label: t('nav.wallet'),
      hint: `${formatCurrency(metrics.availableBalance)} ${t('nav.ready')}`,
      icon: <Wallet className="w-4 h-4" />,
    },
  ];

  const handleSelect = (tab: PartnerTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <>
      {/* Desktop Fixed Left Sidebar */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 z-40 w-64 flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
        <div className="px-5 py-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            {brand.logo_url ? (
              <img
                src={brand.logo_url}
                alt={brand.app_name}
                className="w-9 h-9 rounded-xl object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-brand text-white flex items-center justify-center shrink-0">
                <Handshake className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
                {brand.app_name}
              </p>
              <p className="text-[10px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                {t('app.portal')}
              </p>
            </div>
          </div>
          <ThemeWipeButton />
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            {t('app.workspace')}
          </p>
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-left transition-colors ${
                  active
                    ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-900 dark:text-teal-300 border border-teal-200 dark:border-teal-800'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <span className={active ? 'text-teal-700 dark:text-teal-400' : 'text-slate-400'}>
                  {item.icon}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-bold leading-tight">{item.label}</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate mt-0.5 tabular-nums">
                    {item.hint}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          {partner && (
            <div className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                  {partner.name}
                </span>
                <Badge variant={partner.is_active ? 'emerald' : 'amber'} size="sm">
                  {partner.is_active ? 'Active' : 'Paused'}
                </Badge>
              </div>
              <p className="text-[11px] font-mono font-bold text-teal-700 dark:text-teal-400">
                Code: {partner.referral_code}
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={() => void logout()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/60 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            {t('cta.logout')}
          </button>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="lg:hidden sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="px-4 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {brand.logo_url ? (
              <img
                src={brand.logo_url}
                alt={brand.app_name}
                className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-lg bg-brand text-white flex items-center justify-center shrink-0">
                <Handshake className="w-4 h-4" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                {brand.app_name}
              </p>
              <p className="text-[10px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                {t('app.portal')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <PartnerNotificationBell onNavigate={setActiveTab} />
            <ThemeWipeButton />
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              aria-label="Toggle Menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
            {partner && (
              <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs flex items-center justify-between">
                <span className="font-bold text-slate-800 dark:text-slate-100">{partner.name}</span>
                <span className="font-mono font-bold text-teal-700 dark:text-teal-400">
                  {partner.referral_code}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => void logout()}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold text-rose-600 border border-rose-200 dark:border-rose-900"
            >
              <LogOut className="w-3.5 h-3.5" /> {t('cta.logout')}
            </button>
          </div>
        )}
      </header>

      {/* Mobile Bottom Nav Bar */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 px-2 py-1.5 grid grid-cols-3 gap-1">
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-bold transition-colors ${
                active
                  ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {item.icon}
              <span className="mt-0.5 truncate max-w-full px-1">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
