import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { PlatformBranding } from '../lib/types';

const DEFAULT_BRAND: PlatformBranding = {
  id: null,
  app_name: 'VyaparFlow',
  tagline: 'Smart Mandi & Wholesale Trade Platform',
  logo_url: null,
  primary_color: '#0F766E',
  accent_color: '#D97706',
  support_whatsapp: null,
  support_phone: null,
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
  refreshBrand: () => Promise<void>;
}

const BrandContext = createContext<BrandContextValue>({
  brand: DEFAULT_BRAND,
  loading: false,
  refreshBrand: async () => {},
});

export function BrandProvider({
  children,
  titleSuffix,
}: {
  children: React.ReactNode;
  titleSuffix?: string;
}) {
  const [brand, setBrand] = useState<PlatformBranding>(() => {
    try {
      const cached = localStorage.getItem(STORAGE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as Partial<PlatformBranding>;
        return { ...DEFAULT_BRAND, ...parsed };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_BRAND;
  });
  const [loading, setLoading] = useState(true);

  const refreshBrand = useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('get_platform_branding');
      if (!error && data && typeof data === 'object') {
        const next: PlatformBranding = {
          ...DEFAULT_BRAND,
          ...(data as Partial<PlatformBranding>),
          app_name: (data as Partial<PlatformBranding>).app_name || 'VyaparFlow',
          primary_color: (data as Partial<PlatformBranding>).primary_color || '#0F766E',
          accent_color: (data as Partial<PlatformBranding>).accent_color || '#D97706',
        };
        setBrand(next);
        applyBrandCssVars(next, titleSuffix);
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
      }
    } catch {
      // fallback silently to default / cached branding
    } finally {
      setLoading(false);
    }
  }, [titleSuffix]);

  useEffect(() => {
    applyBrandCssVars(brand, titleSuffix);
  }, [brand, titleSuffix]);

  useEffect(() => {
    void refreshBrand();
    const onFocus = () => {
      void refreshBrand();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshBrand]);

  return (
    <BrandContext.Provider value={{ brand, loading, refreshBrand }}>
      {children}
    </BrandContext.Provider>
  );
}

export function useBrand() {
  return useContext(BrandContext);
}
