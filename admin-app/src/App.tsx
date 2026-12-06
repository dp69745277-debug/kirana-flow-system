import React, { useEffect, useState } from 'react';
import { AdminAuthProvider, useAdminAuth } from '@/context/AdminAuthContext';
import { BrandProvider, useBrand } from '@/context/BrandContext';
import { LanguageProvider } from '@/context/LanguageContext';
import { ToastProvider } from '@/components/ui';
import { Navbar, type NavTab } from '@/components/Navbar';
import { AdminNotificationBell } from '@/components/AdminNotificationBell';
import { CommandPalette } from '@/components/CommandPalette';
import { LoginScreen } from '@/screens/Login';
import { DashboardScreen } from '@/screens/Dashboard';
import { StoresScreen } from '@/screens/Stores';
import { PricingPlansScreen } from '@/screens/PricingPlans';
import { PaymentsScreen } from '@/screens/Payments';
import { PartnersScreen } from '@/screens/Partners';
import { BroadcastsScreen } from '@/screens/Broadcasts';
import { SettingsScreen } from '@/screens/Settings';
import type { Store as StoreModel } from '@/lib/types';
import { Loader2, Search, Store } from 'lucide-react';

function AppContent() {
  const { user, admin, loading } = useAdminAuth();
  const { brand } = useBrand();
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [selectedStore, setSelectedStore] = useState<StoreModel | null>(null);
  const [storeFilter, setStoreFilter] = useState<{ status?: string; type?: string } | undefined>();
  const [paletteOpen, setPaletteOpen] = useState(false);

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

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#FAF9F6] dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        {brand.logo_url ? (
          <img
            src={brand.logo_url}
            alt={brand.app_name}
            className="w-14 h-14 rounded-2xl object-cover shadow-lg mb-4"
          />
        ) : (
          <div className="w-12 h-12 rounded-2xl bg-brand text-white flex items-center justify-center shadow-lg mb-4 animate-bounce">
            <Store className="w-6 h-6" />
          </div>
        )}
        <p className="text-sm font-bold tracking-tight">{brand.app_name} Control Panel</p>
        <p className="text-xs text-slate-400 mt-1 flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Verifying Super Admin Privileges...
        </p>
      </div>
    );
  }

  if (!user || !admin) {
    return <LoginScreen />;
  }

  const handleNavigateToStores = (filter?: { status?: string; type?: string }) => {
    setStoreFilter(filter);
    setActiveTab('stores');
  };

  const handleSelectStoreFromDashboard = (store: StoreModel) => {
    setSelectedStore(store);
    setActiveTab('stores');
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0A0C10] text-slate-900 dark:text-slate-100 transition-colors flex flex-col lg:flex-row">
      <Navbar activeTab={activeTab} onTabChange={setActiveTab} onOpenSearch={() => setPaletteOpen(true)} />

      <main className="flex-1 min-w-0 flex flex-col">
        <div className="hidden lg:flex sticky top-0 z-20 h-14 px-8 items-center justify-between gap-4 bg-white/95 dark:bg-[#111318]/95 backdrop-blur border-b border-slate-200/80 dark:border-white/[0.08]">
          <div className="flex items-center gap-4 min-w-0 flex-1">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400 shrink-0">
              {activeTab === 'dashboard'
                ? 'Overview'
                : activeTab === 'stores'
                ? 'Stores'
                : activeTab === 'pricing'
                ? 'Pricing Plans'
                : activeTab === 'payments'
                ? 'Payments & Gateway'
                : activeTab === 'partners'
                ? 'Partners & Payouts'
                : activeTab === 'broadcasts'
                ? 'Broadcasts'
                : 'System & Brand'}
            </span>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex items-center justify-between gap-3 w-full max-w-xs h-9 px-3 rounded-lg border border-slate-200/90 dark:border-white/[0.08] bg-[#F7F8FA] dark:bg-white/[0.03] text-xs text-slate-400 hover:border-slate-300 dark:hover:border-white/[0.16] transition-colors"
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Search pages, stores…</span>
              </span>
              <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-[#1b1f29] border border-slate-200 dark:border-white/10 text-[10px] font-bold text-slate-500 shrink-0">
                ⌘K
              </kbd>
            </button>
          </div>
          <AdminNotificationBell onNavigate={setActiveTab} />
        </div>

        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          onNavigateTab={setActiveTab}
          onNavigateStoresFilter={handleNavigateToStores}
          onSelectStore={handleSelectStoreFromDashboard}
        />

        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6 flex-1">
        {activeTab === 'dashboard' && (
          <DashboardScreen
            onNavigateToStores={handleNavigateToStores}
            onNavigateToPayments={() => setActiveTab('payments')}
            onNavigateToPricing={() => setActiveTab('pricing')}
            onNavigateToSystem={() => setActiveTab('settings')}
            onSelectStore={handleSelectStoreFromDashboard}
          />
        )}

        {activeTab === 'stores' && (
          <StoresScreen
            initialFilter={storeFilter}
            selectedStore={selectedStore}
            onSelectStore={setSelectedStore}
          />
        )}

        {activeTab === 'pricing' && <PricingPlansScreen />}

        {activeTab === 'payments' && <PaymentsScreen />}

        {activeTab === 'partners' && <PartnersScreen />}

        {activeTab === 'broadcasts' && <BroadcastsScreen />}

        {activeTab === 'settings' && <SettingsScreen />}
        </div>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <BrandProvider titleSuffix="Super Admin">
        <LanguageProvider>
          <AdminAuthProvider>
            <AppContent />
          </AdminAuthProvider>
        </LanguageProvider>
      </BrandProvider>
    </ToastProvider>
  );
}
