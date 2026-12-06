import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { PlatformBranding } from '../lib/types';

export type RealtimeSyncState = 'connecting' | 'connected' | 'reconnecting' | 'offline';

const DEFAULT_BRAND: PlatformBranding = {
  id: null,
  app_name: 'VyaparFlow',
  tagline: 'Smart B2B & Wholesale Trade Platform',
  logo_url: null,
  primary_color: '#0F766E',
  accent_color: '#D97706',
  support_whatsapp: null,
  support_phone: null,
  support_email: 'support@vyaparflow.in',
  office_address: 'Wholesale Market Hub, Office No. 12, Maharashtra, India',
  maintenance_owner: false,
  maintenance_customer: false,
  maintenance_message:
    'We are upgrading our servers to make your billing & wholesale experience even faster. All your data is 100% safe!',
  maintenance_eta: '30 mins',
};

const STORAGE_KEY = 'vf_platform_branding';

function hexToRgbTriplet(hex: string, fallback = '15 118 110'): string {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r} ${g} ${b}`;
}

function applyBrandCssVars(brand: PlatformBranding, titleSuffix?: string) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--brand-primary', brand.primary_color || '#0F766E');
  root.style.setProperty('--brand-accent', brand.accent_color || '#D97706');
  root.style.setProperty('--brand-primary-rgb', hexToRgbTriplet(brand.primary_color || '#0F766E'));
  root.style.setProperty('--brand-accent-rgb', hexToRgbTriplet(brand.accent_color || '#D97706', '217 119 6'));
  document.title = titleSuffix ? `${brand.app_name} — ${titleSuffix}` : brand.app_name;
}

interface BrandContextValue {
  brand: PlatformBranding;
  loading: boolean;
  realtimeStatus: RealtimeSyncState;
  lastSyncedAt: string | null;
  refreshBrand: () => Promise<void>;
}

const BrandContext = createContext<BrandContextValue>({
  brand: DEFAULT_BRAND,
  loading: false,
  realtimeStatus: 'connecting',
  lastSyncedAt: null,
  refreshBrand: async () => {},
});

export function BrandProvider({
  children,
  titleSuffix = 'Super Admin',
}: {
  children: React.ReactNode;
  titleSuffix?: string;
}) {
  const [brand, setBrand] = useState<PlatformBranding>(() => {
    try {
      const cached = localStorage.getItem(STORAGE_KEY);
      if (cached) return { ...DEFAULT_BRAND, ...(JSON.parse(cached) as Partial<PlatformBranding>) };
    } catch {
      // ignore
    }
    return DEFAULT_BRAND;
  });
  const [loading, setLoading] = useState(true);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeSyncState>('connecting');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const commitBrand = useCallback(
    (partial: Partial<PlatformBranding>) => {
      setBrand((prev) => {
        const next: PlatformBranding = {
          ...prev,
          ...partial,
          app_name: partial.app_name || prev.app_name || 'VyaparFlow',
          tagline: partial.tagline || prev.tagline || 'Smart B2B & Wholesale Trade Platform',
          primary_color: partial.primary_color || prev.primary_color || '#0F766E',
          accent_color: partial.accent_color || prev.accent_color || '#D97706',
        };
        applyBrandCssVars(next, titleSuffix);
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      setLastSyncedAt(new Date().toISOString());
    },
    [titleSuffix]
  );

  const refreshBrand = useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('get_platform_branding');
      if (!error && data && typeof data === 'object') {
        commitBrand(data as Partial<PlatformBranding>);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [commitBrand]);

  useEffect(() => {
    applyBrandCssVars(brand, titleSuffix);
  }, [brand, titleSuffix]);

  useEffect(() => {
    void refreshBrand();

    const channel = supabase
      .channel(`admin_platform_runtime_sync_${Date.now()}_${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'platform_runtime_status' },
        (payload) => {
          if (payload.new && typeof payload.new === 'object') {
            commitBrand(payload.new as Partial<PlatformBranding>);
          } else {
            void refreshBrand();
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setRealtimeStatus('connected');
          setLastSyncedAt(new Date().toISOString());
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setRealtimeStatus('reconnecting');
        } else if (status === 'CLOSED') {
          setRealtimeStatus('offline');
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [refreshBrand, commitBrand]);

  return (
    <BrandContext.Provider value={{ brand, loading, realtimeStatus, lastSyncedAt, refreshBrand }}>
      {children}
    </BrandContext.Provider>
  );
}

export function useBrand() {
  return useContext(BrandContext);
}
