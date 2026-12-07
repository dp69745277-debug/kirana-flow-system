import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { BrandProvider } from '@/context/BrandContext';
import { LanguageProvider, useLanguage } from '@/context/LanguageContext';
import { PartnerAuthProvider, usePartnerAuth } from '@/context/PartnerAuthContext';
import { ToastProvider } from '@/components/ui';
import { Navbar, type PartnerTab } from '@/components/Navbar';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { PartnerNotificationBell } from '@/components/PartnerNotificationBell';
import { AuthScreen } from '@/screens/AuthScreen';
import { DashboardScreen } from '@/screens/DashboardScreen';
import { ReferralsScreen } from '@/screens/ReferralsScreen';
import { WalletScreen } from '@/screens/WalletScreen';
import { LegalFooter, LegalPageScreen, useLegalRoute } from '@/components/LegalPages';

const PartnerAppContent: React.FC = () => {
  const { session, partner, loading } = usePartnerAuth();
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<PartnerTab>('overview');
  const [legalRoute, navigateLegal] = useLegalRoute();

  if (legalRoute) {
    return (
      <LegalPageScreen
        route={legalRoute}
        onNavigate={(r) => navigateLegal(r)}
        onBack={() => navigateLegal(null)}
      />
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3 text-slate-500 dark:text-slate-400">
          <Loader2 className="w-7 h-7 animate-spin text-teal-600" />
          <p className="text-xs font-semibold">Loading Partner Portal...</p>
        </div>
      </div>
    );
  }

  if (!session || !partner) {
    return <AuthScreen />;
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] text-slate-900 dark:text-slate-100">
      <Navbar activeTab={activeTab} setActiveTab={setActiveTab} />

      <main className="lg:pl-64 pb-20 lg:pb-8">
        <div className="hidden lg:flex sticky top-0 z-30 h-14 px-8 items-center justify-between bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
            {activeTab === 'overview' ? t('nav.overview') : activeTab === 'referrals' ? t('nav.referrals') : t('nav.wallet')}
          </span>
          <div className="flex items-center gap-3">
            <span className="px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-[11px] font-mono font-bold text-teal-800 dark:text-teal-300">
              {partner.referral_code}
            </span>
            <LanguageSwitcher />
            <PartnerNotificationBell onNavigate={setActiveTab} />
          </div>
        </div>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
          {activeTab === 'overview' && <DashboardScreen onNavigate={setActiveTab} />}
          {activeTab === 'referrals' && <ReferralsScreen />}
          {activeTab === 'wallet' && <WalletScreen />}
          <LegalFooter className="border-t border-slate-200/70 dark:border-slate-800/80 mt-8" />
        </div>
      </main>
    </div>
  );
};

export function App() {
  return (
    <BrandProvider titleSuffix="Partner Portal">
      <LanguageProvider>
        <ToastProvider>
          <PartnerAuthProvider>
            <PartnerAppContent />
          </PartnerAuthProvider>
        </ToastProvider>
      </LanguageProvider>
    </BrandProvider>
  );
}

export default App;
