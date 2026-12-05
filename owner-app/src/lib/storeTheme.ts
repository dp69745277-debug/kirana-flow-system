export type NormalizedStoreKind = 'retail' | 'wholesale' | 'hybrid' | 'mandi';

export interface StorePersonality {
  key: NormalizedStoreKind;
  label: string;
  badgeText: string;
  focusText: string;
  hex: string;
  badgeClass: string;
  navActiveClass: string;
  bannerClass: string;
  dotClass: string;
}

export function normalizeStoreKind(storeType?: string | null): NormalizedStoreKind {
  const clean = (storeType || 'retail').toLowerCase().trim();
  if (clean === 'mix' || clean === 'hybrid') return 'hybrid';
  if (clean === 'wholesale' || clean === 'mandi' || clean === 'retail') return clean;
  return 'retail';
}

const PERSONALITIES: Record<NormalizedStoreKind, StorePersonality> = {
  retail: {
    key: 'retail',
    label: 'Retail',
    badgeText: 'Retail · Quick POS',
    focusText: 'Quick POS Billing & Daily Counter',
    hex: '#059669',
    badgeClass:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    navActiveClass:
      'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-500/25',
    bannerClass:
      'border-emerald-200/90 dark:border-emerald-900/70 bg-emerald-50/50 dark:bg-emerald-950/20',
    dotClass: 'bg-[#059669]',
  },
  wholesale: {
    key: 'wholesale',
    label: 'Wholesale',
    badgeText: 'Wholesale · Bulk B2B',
    focusText: 'Bulk Orders & Party Ledger',
    hex: '#2563EB',
    badgeClass:
      'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
    navActiveClass:
      'bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 border border-blue-500/25',
    bannerClass:
      'border-blue-200/90 dark:border-blue-900/70 bg-blue-50/50 dark:bg-blue-950/20',
    dotClass: 'bg-[#2563EB]',
  },
  hybrid: {
    key: 'hybrid',
    label: 'Hybrid',
    badgeText: 'Hybrid · Retail + Wholesale',
    focusText: 'Dual Counter POS & Wholesale Storefront',
    hex: '#0F766E',
    badgeClass:
      'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800',
    navActiveClass:
      'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 border border-teal-500/25',
    bannerClass:
      'border-teal-200/90 dark:border-teal-900/70 bg-teal-50/50 dark:bg-teal-950/20',
    dotClass: 'bg-[#0F766E]',
  },
  mandi: {
    key: 'mandi',
    label: 'Mandi',
    badgeText: 'Mandi · Pedhi & Dispatch',
    focusText: 'Pedhi Operations, Connected Buyers & Truck Dispatch',
    hex: '#B45309',
    badgeClass:
      'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    navActiveClass:
      'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300 border border-amber-500/30',
    bannerClass:
      'border-amber-200/90 dark:border-amber-900/70 bg-amber-50/50 dark:bg-amber-950/20',
    dotClass: 'bg-[#B45309]',
  },
};

export function getStorePersonality(storeType?: string | null): StorePersonality {
  return PERSONALITIES[normalizeStoreKind(storeType)];
}
