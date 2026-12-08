import { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import {
  DEFAULT_ENABLED_MODULES,
  normalizeEnabledModules,
  type Store,
  type WholesaleCustomer,
  type Lang,
  type EnabledModules,
  type ModuleKey,
} from '@/lib/types';

interface CustomerAuthState {
  loading: boolean;
  authLoading: boolean;
  storeLoading: boolean;
  customer: WholesaleCustomer | null;
  store: Store | null;
  lang: Lang;
  setLang: (l: Lang) => void;
  login: (phone: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => void;
  refresh: () => Promise<void>;
  isStoreSuspended: boolean;
  isCustomerInactive: boolean;
  isStoreTypeMismatch: boolean;
  modules: EnabledModules;
  isModuleEnabled: (key: ModuleKey) => boolean;
}

const CustomerAuthContext = createContext<CustomerAuthState | null>(null);

const STORAGE_PHONE_KEY = 'kirana_customer_session_phone';

export function CustomerAuthProvider({ children }: { children: ReactNode }) {
  const [authLoading, setAuthLoading] = useState(true);
  const [storeLoading, setStoreLoading] = useState(true);
  const [customer, setCustomer] = useState<WholesaleCustomer | null>(null);
  const [store, setStore] = useState<Store | null>(null);
  const { brand } = useBrand();
  const { lang, setLang: setGlobalLang } = useLanguage();

  const setLang = useCallback(
    (l: Lang) => {
      setGlobalLang(l);
      if (customer?.id && store?.id) {
        void supabase.rpc('update_customer_language', {
          p_store_id: store.id,
          p_customer_id: customer.id,
          p_phone: customer.phone,
          p_language: l,
        });
      }
    },
    [setGlobalLang, customer?.id, customer?.phone, store?.id]
  );

  const loadCustomerData = useCallback(async (phone: string): Promise<boolean> => {
    try {
      const { data: custRow, error: custErr } = await supabase
        .from('wholesale_customers')
        .select('*')
        .eq('phone', phone)
        .maybeSingle();

      if (custErr || !custRow) {
        setCustomer(null);
        setStore(null);
        return false;
      }

      const { data: storeRow, error: storeErr } = await supabase
        .from('stores')
        .select('*')
        .eq('id', custRow.store_id)
        .maybeSingle();

      if (storeErr || !storeRow) {
        setCustomer(null);
        setStore(null);
        return false;
      }

      if (String(storeRow.store_type || '').toLowerCase() === 'retail') {
        setCustomer(null);
        setStore(null);
        return false;
      }

      setCustomer(custRow as WholesaleCustomer);
      setStore(storeRow as Store);
      if ((custRow as WholesaleCustomer).preferred_language && !localStorage.getItem('vf_lang')) {
        setGlobalLang((custRow as WholesaleCustomer).preferred_language as Lang);
      }
      return true;
    } catch (err) {
      console.error('Error loading customer session:', err);
      return false;
    }
  }, [setGlobalLang]);

  // On mount check stored phone
  useEffect(() => {
    const savedPhone = localStorage.getItem(STORAGE_PHONE_KEY);
    if (!savedPhone) {
      setStoreLoading(false);
      setAuthLoading(false);
      return;
    }

    loadCustomerData(savedPhone).finally(() => {
      setStoreLoading(false);
      setAuthLoading(false);
    });
  }, [loadCustomerData]);

  // Realtime subscription for customer and store changes
  useEffect(() => {
    if (!customer?.id || !store?.id) return;

    const channel = supabase
      .channel(`cust-realtime-${customer.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wholesale_customers', filter: `id=eq.${customer.id}` },
        (payload) => {
          if (payload.new) {
            setCustomer(payload.new as WholesaleCustomer);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stores', filter: `id=eq.${store.id}` },
        (payload) => {
          if (payload.new) {
            setStore(payload.new as Store);
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [customer?.id, store?.id]);

  const login = async (phone: string, password: string): Promise<{ ok: boolean; error?: string }> => {
    const cleanPhone = phone.replace(/\D/g, '');
    if (cleanPhone.length !== 10) {
      return { ok: false, error: 'Please enter a valid 10-digit mobile number' };
    }
    if (!password) {
      return { ok: false, error: 'Please enter your password' };
    }

    try {
      const { data: custRow, error: custErr } = await supabase
        .from('wholesale_customers')
        .select('*')
        .eq('phone', cleanPhone)
        .maybeSingle();

      if (custErr) {
        return { ok: false, error: custErr.message };
      }

      if (!custRow) {
        return { ok: false, error: 'No account found with this mobile number. Contact your wholesaler.' };
      }

      // Password verification: match password_digest or if password_digest is null (initial), allow and update
      if (custRow.password_digest && custRow.password_digest !== password) {
        return { ok: false, error: 'Incorrect password. Please try again or ask your wholesaler.' };
      }

      // If initial null password, set password_digest to password entered
      if (!custRow.password_digest) {
        await supabase
          .from('wholesale_customers')
          .update({ password_digest: password })
          .eq('id', custRow.id);
      }

      const { data: storeRow, error: storeErr } = await supabase
        .from('stores')
        .select('*')
        .eq('id', custRow.store_id)
        .maybeSingle();

      if (storeErr || !storeRow) {
        return { ok: false, error: 'Linked wholesaler store not found' };
      }
      if (String(storeRow.store_type || '').toLowerCase() === 'retail') {
        return { ok: false, error: 'The Customer App portal is for Wholesale, Hybrid, and Mandi stores.' };
      }

      const c = custRow as WholesaleCustomer;
      const s = storeRow as Store;

      setCustomer(c);
      setStore(s);
      localStorage.setItem(STORAGE_PHONE_KEY, cleanPhone);

      return { ok: true };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Login failed';
      return { ok: false, error: msg };
    }
  };

  const signOut = () => {
    localStorage.removeItem(STORAGE_PHONE_KEY);
    setCustomer(null);
    setStore(null);
  };

  const refresh = async () => {
    if (customer?.phone) {
      await loadCustomerData(customer.phone);
    }
  };

  const isStoreSuspended = Boolean(
    store &&
    (store.is_active === false ||
      store.subscription_status === 'suspended' ||
      store.subscription_status === 'expired' ||
      (store.subscription_status === 'trial' &&
        store.trial_ends_at &&
        new Date(store.trial_ends_at).getTime() < Date.now()) ||
      (store.subscription_status === 'active' &&
        store.subscription_ends_at &&
        new Date(store.subscription_ends_at).getTime() < Date.now()))
  );
  const isCustomerInactive = !!customer && customer.is_active === false;
  const loading = authLoading || storeLoading;
  const rawType = store?.store_type?.toString().trim().toLowerCase() ?? '';
  const isStoreTypeMismatch = !!store && !['wholesale', 'mix', 'hybrid', 'mandi'].includes(rawType);
  const customerDefaults = useMemo(
    () => normalizeEnabledModules(brand.default_modules?.customer_app),
    [brand.default_modules?.customer_app]
  );
  const modules = useMemo(() => {
    const storeMods = store ? normalizeEnabledModules(store.enabled_modules) : DEFAULT_ENABLED_MODULES;
    return {
      billing: customerDefaults.billing && storeMods.billing,
      khata: customerDefaults.khata && storeMods.khata,
      godown: customerDefaults.godown && storeMods.godown,
      truck_dispatch: customerDefaults.truck_dispatch && storeMods.truck_dispatch,
      customer_catalog: customerDefaults.customer_catalog && storeMods.customer_catalog,
      voice_order: customerDefaults.voice_order && storeMods.voice_order,
    };
  }, [store, customerDefaults]);
  const isModuleEnabled = useCallback(
    (key: ModuleKey) => {
      if (customerDefaults[key] === false) return false;
      if (key === 'customer_catalog') {
        const raw = store?.enabled_modules as Record<string, unknown> | undefined | null;
        return raw?.customer_catalog === undefined || raw?.customer_catalog === null
          ? true
          : modules.customer_catalog !== false;
      }
      return modules[key] !== false;
    },
    [modules, customerDefaults, store?.enabled_modules]
  );

  return (
    <CustomerAuthContext.Provider
      value={{
        loading,
        authLoading,
        storeLoading,
        customer,
        store,
        lang,
        setLang,
        login,
        signOut,
        refresh,
        isStoreSuspended,
        isCustomerInactive,
        isStoreTypeMismatch,
        modules,
        isModuleEnabled,
      }}
    >
      {children}
    </CustomerAuthContext.Provider>
  );
}

export function useCustomerAuth() {
  const ctx = useContext(CustomerAuthContext);
  if (!ctx) throw new Error('useCustomerAuth must be used within CustomerAuthProvider');
  return ctx;
}
