import { useState } from 'react';
import { Store as StoreIcon, CreditCard, ShoppingCart, QrCode } from 'lucide-react';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import { useCart } from '@/context/CartContext';
import { formatINR } from '@/lib/format';
import { t as legacyT } from '@/lib/i18n';
import { cn } from './ui';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ThemeWipeButton } from '@/components/ThemeWipeButton';
import { CustomerNotificationBell } from '@/components/CustomerNotificationBell';
import { DigitalPedhiCardModal } from '@/components/DigitalPedhiCardModal';

export function Navbar({
  activeTab,
  onSelectTab,
}: {
  activeTab: string;
  onSelectTab: (tab: string) => void;
}) {
  const { customer, store, lang } = useCustomerAuth();
  const { brand } = useBrand();
  const { t } = useLanguage();
  const { totalItemsCount } = useCart();
  const [pedhiModalOpen, setPedhiModalOpen] = useState(false);

  const isMandi = store?.store_type?.toLowerCase() === 'mandi';
  const balance = customer?.current_khata_balance ?? 0;

  return (
    <header className="sticky top-0 z-40 bg-white dark:bg-[#0F1115] border-b border-slate-200 dark:border-[#262b36] safe-top">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-3">
        {/* Left: Dynamic Brand + Connected Store Info (tap to open Profile) */}
        <button
          type="button"
          onClick={() => onSelectTab('profile')}
          className="flex items-center gap-2 sm:gap-3 min-w-0 text-left cursor-pointer"
        >
          {brand.logo_url ? (
            <img src={brand.logo_url} alt={brand.app_name} className="w-9 h-9 rounded-lg object-cover shrink-0 border border-slate-200 bg-white" />
          ) : (
            <div className="w-9 h-9 rounded-lg bg-brand text-white flex items-center justify-center shrink-0">
              <StoreIcon size={18} />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <h1 className="text-xs sm:text-base font-extrabold text-slate-900 dark:text-slate-100 truncate">
                {store?.shop_name || brand.app_name}
              </h1>
              <span className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-bold bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800 rounded-md">
                {brand.app_name}
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate font-medium">
              {customer?.shop_name} • <span className="text-slate-400 dark:text-slate-500">{customer?.name}</span>
            </p>
          </div>
        </button>

        {/* Right: Store Card + Khata Pill + Bell + Theme + Language + Desktop Cart */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {store && (
            <button
              type="button"
              onClick={() => setPedhiModalOpen(true)}
              title={isMandi ? t('pedhi.cardTitle') : 'Business Card'}
              className="min-h-[40px] px-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-bold inline-flex items-center gap-1 tabular-nums"
            >
              <QrCode size={15} />
              <span className="hidden sm:inline">{t('nav.card')}</span>
            </button>
          )}

          <button
            onClick={() => onSelectTab('khata')}
            className={cn(
              'min-h-[40px] flex items-center gap-1 px-2 sm:px-3 py-1 rounded-xl text-[11px] sm:text-xs font-semibold border transition-all cursor-pointer shrink-0',
              balance > 0
                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-800'
                : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
            )}
            title="View Ledger Statement & Pay"
          >
            <CreditCard size={12} className={balance > 0 ? 'text-amber-600' : 'text-emerald-600'} />
            <span className="truncate">
              {legacyT('due', lang)}: <strong className="font-bold">{formatINR(balance)}</strong>
            </span>
          </button>

          {store && customer && (
            <CustomerNotificationBell
              storeId={store.id}
              customerId={customer.id}
              phone={customer.phone}
              khataBalance={balance}
              onNavigateTab={onSelectTab}
            />
          )}

          <ThemeWipeButton />

          <LanguageSwitcher />

          <button
            onClick={() => onSelectTab('cart')}
            className={cn(
              'relative p-2 rounded-xl border transition-colors cursor-pointer hidden md:flex items-center justify-center',
              activeTab === 'cart'
                ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            )}
            title="Shopping Cart"
          >
            <ShoppingCart size={18} />
            {totalItemsCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-600 text-white text-[11px] font-bold flex items-center justify-center shadow-sm">
                {totalItemsCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {store && (
        <DigitalPedhiCardModal open={pedhiModalOpen} onClose={() => setPedhiModalOpen(false)} store={store} />
      )}
    </header>
  );
}
