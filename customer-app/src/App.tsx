import { useState, useEffect } from 'react';
import { CustomerAuthProvider, useCustomerAuth } from '@/context/CustomerAuthContext';
import { BrandProvider, useBrand } from '@/context/BrandContext';
import { LanguageProvider } from '@/context/LanguageContext';
import { CartProvider } from '@/context/CartContext';
import { Navbar } from '@/components/Navbar';
import { BottomNav } from '@/components/BottomNav';
import { AiMascotHelper } from '@/components/AiMascotHelper';
import { AuthScreen } from '@/screens/AuthScreen';
import { SuspendedScreen } from '@/screens/SuspendedScreen';
import { MaintenanceScreen } from '@/components/MaintenanceScreen';
import { LegalPageScreen, useLegalRoute } from '@/components/LegalPages';
import { ShopScreen } from '@/screens/ShopScreen';
import { CartScreen } from '@/screens/CartScreen';
import { OrdersScreen } from '@/screens/OrdersScreen';
import { KhataScreen } from '@/screens/KhataScreen';
import { ProfileScreen } from '@/screens/ProfileScreen';
import { Spinner } from '@/components/ui';
import { supabase } from '@/lib/supabase';

type CustomerTab = 'shop' | 'cart' | 'orders' | 'khata' | 'profile';

function MainApp() {
  const {
    loading,
    customer,
    store,
    isStoreSuspended,
    isCustomerInactive,
    isStoreTypeMismatch,
  } = useCustomerAuth();
  const { brand } = useBrand();
  const [legalRoute, navigateLegal] = useLegalRoute();

  const [activeTab, setActiveTab] = useState<CustomerTab>('shop');
  const [selectedOrderIdForTracking, setSelectedOrderIdForTracking] = useState<string | null>(null);
  const [activeOrderCount, setActiveOrderCount] = useState<number>(0);

  // Poll / Realtime active order count for nav badge
  useEffect(() => {
    if (!customer?.id) {
      setActiveOrderCount(0);
      return;
    }

    async function fetchActiveCount() {
      const { count } = await supabase
        .from('orders')
        .select('*', { count: 'exact', head: true })
        .eq('customer_id', customer!.id)
        .in('status', ['placed', 'seen', 'packed', 'out_for_delivery', 'ready_for_pickup']);

      setActiveOrderCount(count || 0);
    }

    void fetchActiveCount();

    const channel = supabase
      .channel(`badge-orders-${customer.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders', filter: `customer_id=eq.${customer.id}` },
        () => {
          void fetchActiveCount();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [customer?.id]);

  useEffect(() => {
    const custDefaults = brand.default_modules?.customer_app;
    if (custDefaults?.customer_catalog === false && (activeTab === 'shop' || activeTab === 'cart')) {
      setActiveTab('orders');
    } else if (custDefaults?.khata === false && activeTab === 'khata') {
      setActiveTab('orders');
    }
  }, [brand.default_modules?.customer_app, activeTab]);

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

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF9F6] dark:bg-[#090d16]">
        <Spinner label={`Loading ${brand.app_name} Buyer Portal...`} />
      </div>
    );
  }

  // Live Super Admin Maintenance Mode Lock
  if (brand.maintenance_customer) {
    return <MaintenanceScreen />;
  }

  // If not logged in, show Auth
  if (!customer || !store) {
    return <AuthScreen />;
  }

  // Kill Switch & Store Check Validations
  if (isStoreSuspended) {
    return <SuspendedScreen reason="store_suspended" />;
  }

  if (isCustomerInactive) {
    return <SuspendedScreen reason="customer_inactive" />;
  }

  if (isStoreTypeMismatch) {
    return <SuspendedScreen reason="store_type_mismatch" />;
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#090d16] flex flex-col selection:bg-teal-600 selection:text-white w-full overflow-x-hidden">
      {/* Top Sticky App Bar */}
      <Navbar activeTab={activeTab} onSelectTab={(tab) => setActiveTab(tab as typeof activeTab)} />

      <div className="flex-1 flex max-w-7xl w-full mx-auto overflow-x-hidden">
        {/* Left Sidebar on Desktop */}
        <BottomNav
          activeTab={activeTab}
          onSelectTab={(tab) => {
            setActiveTab(tab as typeof activeTab);
            if (tab !== 'orders') setSelectedOrderIdForTracking(null);
          }}
          activeOrderCount={activeOrderCount}
        />

        {/* Main Content Area */}
        <main key={activeTab} className="flex-1 min-w-0 p-3 sm:p-5 lg:p-6 max-w-5xl w-full overflow-x-hidden animate-page-enter">
          {activeTab === 'shop' && (
            <ShopScreen
              onNavigateToTab={(tab) => setActiveTab(tab as typeof activeTab)}
              onOpenOrderTracker={(orderId) => {
                setSelectedOrderIdForTracking(orderId);
                setActiveTab('orders');
              }}
            />
          )}

          {activeTab === 'cart' && (
            <CartScreen
              onNavigateToTab={(tab) => setActiveTab(tab as typeof activeTab)}
              onOrderCompleted={(orderNum) => {
                setActiveTab('orders');
              }}
            />
          )}

          {activeTab === 'orders' && (
            <OrdersScreen
              onNavigateToTab={(tab) => setActiveTab(tab as typeof activeTab)}
              selectedOrderIdFromShop={selectedOrderIdForTracking}
            />
          )}

          {activeTab === 'khata' && (
            <KhataScreen
              onOpenOrderFromKhata={(orderId) => {
                setSelectedOrderIdForTracking(orderId);
                setActiveTab('orders');
              }}
            />
          )}

          {activeTab === 'profile' && (
            <ProfileScreen onNavigateToTab={(tab) => setActiveTab(tab as typeof activeTab)} />
          )}
        </main>
      </div>
      <AiMascotHelper />
    </div>
  );
}

export default function App() {
  return (
    <BrandProvider titleSuffix="Buyer">
      <LanguageProvider>
        <CustomerAuthProvider>
          <CartProvider>
            <MainApp />
          </CartProvider>
        </CustomerAuthProvider>
      </LanguageProvider>
    </BrandProvider>
  );
}
