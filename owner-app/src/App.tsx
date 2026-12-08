import { useEffect, useState } from 'react';
import { Store as StoreIcon, LogOut, PlusCircle, AlertCircle } from 'lucide-react';
import { AppProvider, useApp } from '@/context/AppContext';
import { BrandProvider, useBrand } from '@/context/BrandContext';
import { LanguageProvider } from '@/context/LanguageContext';
import Shell from '@/components/Shell';
import type { PageKey } from '@/components/Shell';
import AuthScreen from '@/screens/Auth';
import SuspendedScreen from '@/screens/Suspended';
import MaintenanceScreen from '@/components/MaintenanceScreen';
import { LegalPageScreen, useLegalRoute } from '@/components/LegalPages';
import Dashboard from '@/screens/Dashboard';
import StaffDashboard from '@/screens/StaffDashboard';
import Inventory from '@/screens/Inventory';
import Orders from '@/screens/Orders';
import MandiOrdering from '@/screens/MandiOrdering';
import ConnectedBuyers from '@/screens/ConnectedBuyers';
import DispatchesScreen from '@/screens/Dispatches';
import DriverLiteScreen from '@/screens/DriverLite';
import Customers from '@/screens/Customers';
import Hisaab from '@/screens/Hisaab';
import AgenciesScreen from '@/screens/Agencies';
import DeadStock from '@/screens/DeadStock';
import Reports from '@/screens/Reports';
import Staff from '@/screens/Staff';
import MyPlanScreen from '@/screens/MyPlan';
import Profile from '@/screens/Profile';
import BackupExport from '@/screens/BackupExport';
import { Button, Card } from '@/components/ui';
import WorkspaceLoadingScreen from '@/components/WorkspaceLoadingScreen';

function clearLocalSessionStorage() {
  try {
    const preserve = new Set(['vf_lang', 'vf_theme', 'vf_platform_branding', 'vf_sound_muted']);
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && !preserve.has(k)) {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore storage errors
  }
}

function Router() {
  const { loading, storeLoading, storeLookupComplete, storeLoadError, refresh, session, store, completingSignup, hasFeature, isOwner, isModuleEnabled, signOut } = useApp();
  const { brand } = useBrand();
  const [legalRoute, navigateLegal] = useLegalRoute();
  const [page, setPage] = useState<PageKey>('dashboard');
  const [authStartMode, setAuthStartMode] = useState<'login' | 'register'>('login');
  const [signingOutOrphan, setSigningOutOrphan] = useState(false);
  const [scanBillRequested, setScanBillRequested] = useState(false);
  const [cfReturnPending, setCfReturnPending] = useState<boolean>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('cf_order_id')
  );

  useEffect(() => {
    const openLedger = () => setPage('customers');
    window.addEventListener('kiku:open-ledger', openLedger);
    return () => window.removeEventListener('kiku:open-ledger', openLedger);
  }, []);

  // Public no-login Legal & Policy routes (Privacy, Terms, Refund, Contact)
  if (legalRoute) {
    return (
      <LegalPageScreen
        route={legalRoute}
        onNavigate={(r) => navigateLegal(r)}
        onBack={() => navigateLegal(null)}
      />
    );
  }

  if (loading || storeLoading) return <WorkspaceLoadingScreen appName={brand.app_name} logoUrl={brand.logo_url} primaryColor={brand.primary_color} />;
  if (brand.maintenance_owner) return <MaintenanceScreen />;
  if (!session || completingSignup) return <AuthScreen initialMode={authStartMode} />;
  const hasCfOrderId =
    cfReturnPending &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('cf_order_id');
  const isBlockedOrExpired = store && (
    !store.is_active ||
    store.subscription_status === 'expired' ||
    store.subscription_status === 'suspended' ||
    (store.subscription_status === 'trial' && store.trial_ends_at && new Date(store.trial_ends_at).getTime() < Date.now()) ||
    (store.subscription_status === 'active' && store.subscription_ends_at && new Date(store.subscription_ends_at).getTime() < Date.now())
  );
  if (isBlockedOrExpired || (store && hasCfOrderId)) {
    return <SuspendedScreen onUnlocked={() => setCfReturnPending(false)} />;
  }

  if (session && storeLoadError) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#090d16] flex items-center justify-center p-4">
        <Card className="w-full max-w-md space-y-4 p-6 text-center">
          <AlertCircle size={28} className="mx-auto text-amber-600" />
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">Could not load your workspace</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">{storeLoadError}</p>
          <Button onClick={() => void refresh()} className="w-full">Try again</Button>
        </Card>
      </div>
    );
  }

  if (session && !storeLookupComplete) return <WorkspaceLoadingScreen appName={brand.app_name} logoUrl={brand.logo_url} primaryColor={brand.primary_color} />;

  const handleSignOutAndReset = async (targetMode: 'login' | 'register') => {
    setSigningOutOrphan(true);
    setAuthStartMode(targetMode);
    await signOut();
    clearLocalSessionStorage();
    if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
      window.history.replaceState(null, '', '/login');
    }
    setSigningOutOrphan(false);
  };

  if (!store) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#090d16] flex items-center justify-center p-4">
        <Card className="w-full max-w-md p-6 sm:p-8 text-center space-y-5 shadow-xl border-slate-200 dark:border-slate-800">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-600 flex items-center justify-center">
            <AlertCircle size={28} />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
              No Active Store Linked
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              This account is not linked to an active store or your staff access was removed.
            </p>
          </div>
          <div className="space-y-2.5 pt-1">
            <Button
              onClick={() => void handleSignOutAndReset('login')}
              disabled={signingOutOrphan}
              className="w-full min-h-[48px] bg-brand text-white font-bold"
            >
              <LogOut size={17} />
              <span>{signingOutOrphan ? 'Signing Out…' : 'Sign Out & Back to Login'}</span>
            </Button>
            <Button
              variant="secondary"
              onClick={() => void handleSignOutAndReset('register')}
              disabled={signingOutOrphan}
              className="w-full min-h-[48px] font-bold"
            >
              <PlusCircle size={17} />
              <span>Register a New Store</span>
            </Button>
          </div>
          <p className="text-[11px] text-slate-400 flex items-center justify-center gap-1">
            <StoreIcon size={12} /> {brand.app_name}
          </p>
        </Card>
      </div>
    );
  }

  const storeTypeLower = store.store_type?.toLowerCase() ?? 'retail';
  const isRetail = storeTypeLower === 'retail';
  const isMandi = storeTypeLower === 'mandi';
  const isBuyerType = !isMandi && ['retail', 'wholesale', 'mix', 'hybrid'].includes(storeTypeLower);
  const wholesaleOk = !isRetail && hasFeature('wholesale_module');
  if (page === 'orders' && (!wholesaleOk || (!isModuleEnabled('billing') && !isModuleEnabled('customer_catalog')))) setPage('dashboard');
  if (page === 'mandi' && (!isBuyerType || storeTypeLower === 'retail' || !isModuleEnabled('distributors'))) setPage('dashboard');
  if (page === 'buyers' && !isMandi) setPage('dashboard');
  if (page === 'dispatches' && !isModuleEnabled('truck_dispatch')) setPage('dashboard');
  if (page === 'agencies' && !isModuleEnabled('suppliers')) setPage('dashboard');
  if (page === 'inventory' && !isModuleEnabled('godown')) setPage('dashboard');
  if (page === 'deadstock' && !isModuleEnabled('godown')) setPage('dashboard');
  if (page === 'customers' && !isRetail && !isModuleEnabled('khata')) setPage('dashboard');
  if (page === 'staff' && (!isOwner || !isModuleEnabled('staff'))) setPage('dashboard');
  if (page === 'plan' && !isOwner) setPage('dashboard');
  if (page === 'hisaab' && (!isOwner || (!isModuleEnabled('billing') && !isModuleEnabled('khata')))) setPage('dashboard');
  if (page === 'reports' && (!isOwner || !isModuleEnabled('reports'))) setPage('dashboard');
  if (page === 'backup' && !isOwner) setPage('dashboard');

  const screens: Record<PageKey, React.ReactNode> = {
    dashboard: isOwner ? <Dashboard setPage={setPage} onScanPurchaseBill={() => { setScanBillRequested(true); setPage('inventory'); }} /> : <StaffDashboard setPage={setPage} />,
    inventory: <Inventory openScannerOnMount={scanBillRequested} onScannerCloseRequest={() => setScanBillRequested(false)} />,
    orders: <Orders />,
    mandi: <MandiOrdering />,
    buyers: <ConnectedBuyers />,
    dispatches: <DispatchesScreen />,
    customers: <Customers />,
    hisaab: <Hisaab />,
    agencies: <AgenciesScreen />,
    deadstock: <DeadStock />,
    reports: <Reports />,
    staff: <Staff />,
    plan: <MyPlanScreen />,
    profile: <Profile setPage={setPage} />,
    backup: <BackupExport />,
  };

  return (
    <Shell page={page} setPage={setPage}>
      {screens[page]}
    </Shell>
  );
}

function getDriverTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname.match(/^\/driver\/([0-9a-fA-F-]{36})\/?$/);
  return match ? match[1] : null;
}

export default function App() {
  const driverToken = getDriverTokenFromUrl();

  if (driverToken) {
    return (
      <BrandProvider titleSuffix="Driver Lite">
        <LanguageProvider>
          <DriverLiteScreen driverToken={driverToken} />
        </LanguageProvider>
      </BrandProvider>
    );
  }

  return (
    <BrandProvider>
      <LanguageProvider>
        <AppProvider>
          <Router />
        </AppProvider>
      </LanguageProvider>
    </BrandProvider>
  );
}
