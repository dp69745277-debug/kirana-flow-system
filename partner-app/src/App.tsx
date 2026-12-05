import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { BrandProvider } from '@/context/BrandContext';
import { PartnerAuthProvider, usePartnerAuth } from '@/context/PartnerAuthContext';
import { ToastProvider } from '@/components/ui';
import { Navbar, type PartnerTab } from '@/components/Navbar';
import { AuthScreen } from '@/screens/AuthScreen';
import { DashboardScreen } from '@/screens/DashboardScreen';
import { ReferralsScreen } from '@/screens/ReferralsScreen';
import { WalletScreen } from '@/screens/WalletScreen';
import { LegalFooter, LegalPageScreen, useLegalRoute } from '@/components/LegalPages';

const PartnerAppContent: React.FC = () => {
  const { session, partner, loading } = usePartnerAuth();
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
      <ToastProvider>
        <PartnerAuthProvider>
          <PartnerAppContent />
        </PartnerAuthProvider>
      </ToastProvider>
    </BrandProvider>
  );
}

export default App;
