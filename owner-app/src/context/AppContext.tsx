import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { useLanguage } from '@/context/LanguageContext';
import {
  DEFAULT_ENABLED_MODULES,
  normalizeEnabledModules,
  type Store,
  type StoreUser,
  type Lang,
  type FeatureFlags,
  type EnabledModules,
  type ModuleKey,
} from '@/lib/types';

interface AppState {
  loading: boolean;
  authLoading: boolean;
  storeLoading: boolean;
  storeLookupComplete: boolean;
  storeLoadError: string | null;
  session: Session | null;
  store: Store | null;
  setStore: (s: Store | null) => void;
  user: StoreUser | null;
  lang: Lang;
  setLang: (l: Lang) => void;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
  completingSignup: boolean;
  setCompletingSignup: (v: boolean) => void;
  hasFeature: (key: string) => boolean;
  modules: EnabledModules;
  isModuleEnabled: (key: ModuleKey) => boolean;
  updateModules: (next: EnabledModules) => Promise<{ error?: string }>;
  isOwner: boolean;
}

const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [authLoading, setAuthLoading] = useState(true);
  const [storeLoading, setStoreLoading] = useState(true);
  const [storeLookupComplete, setStoreLookupComplete] = useState(false);
  const [storeLoadError, setStoreLoadError] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [store, setStore] = useState<Store | null>(null);
  const [user, setUser] = useState<StoreUser | null>(null);
  const [completingSignup, setCompletingSignup] = useState(false);
  const authUserIdRef = useRef<string | null>(null);
  const loadSequenceRef = useRef(0);
  const { lang, setLang: setGlobalLang } = useLanguage();

  const loadForSession = useCallback(async (s: Session | null, force = false) => {
    const sequence = ++loadSequenceRef.current;
    const nextAuthUserId = s?.user.id ?? null;
    const authUserChanged = nextAuthUserId !== authUserIdRef.current;
    authUserIdRef.current = nextAuthUserId;
    setSession(s);
    setAuthLoading(false);
    if (!s?.user) {
      setStore(null);
      setUser(null);
      setStoreLoadError(null);
      setStoreLookupComplete(true);
      setStoreLoading(false);
      return;
    }

    if (authUserChanged || force) {
      setStoreLoading(true);
      setStoreLookupComplete(false);
      setStoreLoadError(null);
      setStore(null);
      setUser(null);
    }

    try {
      const { data: userRow, error: userError } = await supabase
        .from('store_users')
        .select('*')
        .eq('auth_user_id', s.user.id)
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (sequence !== loadSequenceRef.current) return;
      if (userError) throw userError;
      if (!userRow) {
        setStore(null);
        setUser(null);
        setStoreLookupComplete(true);
        setStoreLoadError(null);
        return;
      }

      const { data: storeRow, error: storeError } = await supabase
        .from('stores')
        .select('*')
        .eq('id', userRow.store_id)
        .maybeSingle();
      if (sequence !== loadSequenceRef.current) return;
      if (storeError) throw storeError;

      if (storeRow) {
        const rawType = (storeRow.store_type ?? 'retail').toString().trim().toLowerCase();
        const mappedType = rawType === 'hybrid' ? 'mix' : rawType;
        storeRow.store_type = (['retail', 'wholesale', 'mix', 'mandi'].includes(mappedType) ? mappedType : 'retail') as Store['store_type'];
        const isWholesale =
          storeRow.store_type === 'wholesale' ||
          storeRow.store_type === 'mix' ||
          storeRow.store_type === 'mandi';
        if (isWholesale) {
          storeRow.feature_flags = {
            retail_module: true,
            godown_inventory: true,
            daily_hisaab: true,
            agencies: true,
            dead_stock_tracker: true,
            reports: true,
            staff_module: true,
            wholesale_module: true,
            wholesale_orders: true,
            customer_directory: true,
            khata_ledger: true,
            whatsapp_reminders: true,
            customer_app_accounts: true,
            pdf_exports: true,
            max_staff_limit: 10,
            ...(storeRow.feature_flags ?? {}),
          };
        }
        storeRow.enabled_modules = normalizeEnabledModules(storeRow.enabled_modules, storeRow.store_type);
      }

      setUser((storeRow ? userRow : null) as StoreUser | null);
      setStore((storeRow as Store) ?? null);
      setStoreLookupComplete(true);
      setStoreLoadError(null);
      if (storeRow?.language && !localStorage.getItem('vf_lang')) {
        setGlobalLang((storeRow.language as Lang) ?? 'en');
      }
    } catch (err: unknown) {
      if (sequence === loadSequenceRef.current) {
        setStore(null);
        setUser(null);
        setStoreLookupComplete(false);
        setStoreLoadError(err instanceof Error ? err.message : 'Could not load your store workspace.');
      }
    } finally {
      if (sequence === loadSequenceRef.current) {
        setStoreLoading(false);
        setAuthLoading(false);
      }
    }
  }, [setGlobalLang]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      void loadForSession(data.session ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      void (async () => {
        await loadForSession(s);
      })();
    });
    return () => sub.subscription.unsubscribe();
  }, [loadForSession]);

  const setLang = useCallback(
    (l: Lang) => {
      setGlobalLang(l);
      if (store) {
        setStore((prev) => (prev ? { ...prev, language: l } : prev));
        void supabase.from('stores').update({ language: l }).eq('id', store.id);
      }
    },
    [store, setGlobalLang]
  );

  const refresh = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    await loadForSession(data.session ?? null, true);
  }, [loadForSession]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setStore(null);
    setUser(null);
  }, []);

  const flags: FeatureFlags = store?.feature_flags ?? {};
  const normalizedStoreType = store?.store_type?.toLowerCase() ?? '';
  const isWholesale =
    normalizedStoreType === 'wholesale' ||
    normalizedStoreType === 'mix' ||
    normalizedStoreType === 'mandi';

  const hasFeature = useCallback(
    (key: string) => {
      if (
        isWholesale &&
        (key === 'wholesale_module' ||
          key === 'wholesale_orders' ||
          key === 'customer_directory' ||
          key === 'khata_ledger')
      ) {
        return flags[key] !== false;
      }
      return flags[key] === true || flags[key] === undefined;
    },
    [flags, isWholesale]
  );

  const modules = useMemo(
    () => (store ? normalizeEnabledModules(store.enabled_modules, store.store_type) : DEFAULT_ENABLED_MODULES),
    [store]
  );

  const isModuleEnabled = useCallback(
    (key: ModuleKey) => {
      if (key === 'truck_dispatch' && store?.store_type?.toLowerCase() !== 'mandi') return false;
      return modules[key] !== false;
    },
    [modules, store?.store_type]
  );

  const updateModules = useCallback(
    async (next: EnabledModules): Promise<{ error?: string }> => {
      if (!store) return { error: 'No active store' };
      const clean = normalizeEnabledModules(next, store.store_type);
      setStore((prev) => (prev ? { ...prev, enabled_modules: clean } : prev));
      const { error } = await supabase
        .from('stores')
        .update({ enabled_modules: clean })
        .eq('id', store.id);
      if (error) {
        return { error: error.message };
      }
      return {};
    },
    [store]
  );

  const isOwner = user?.role === 'owner';
  const loading = authLoading || storeLoading;

  return (
    <AppContext.Provider
      value={{
        loading,
        authLoading,
        storeLoading,
        storeLookupComplete,
        storeLoadError,
        session,
        store,
        setStore,
        user,
        lang,
        setLang,
        refresh,
        signOut,
        completingSignup,
        setCompletingSignup,
        hasFeature,
        modules,
        isModuleEnabled,
        updateModules,
        isOwner,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}
