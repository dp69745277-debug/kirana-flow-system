import { useState } from 'react';
import {
  User,
  Store,
  Phone,
  MapPin,
  LogOut,
  Globe,
  QrCode,
  CreditCard,
  MessageCircle,
  ArrowRight,
} from 'lucide-react';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import { formatINR, telLink, waLink } from '@/lib/format';
import { t as legacyT } from '@/lib/i18n';
import { Button, Card, Badge } from '@/components/ui';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { DigitalPedhiCardModal } from '@/components/DigitalPedhiCardModal';
import { LegalFooter } from '@/components/LegalPages';

export function ProfileScreen({
  onNavigateToTab,
}: {
  onNavigateToTab: (tab: string) => void;
}) {
  const { customer, store, lang, signOut } = useCustomerAuth();
  const { brand } = useBrand();
  const { t } = useLanguage();
  const [cardOpen, setCardOpen] = useState(false);

  if (!customer || !store) return null;

  const isMandi = store.store_type?.toLowerCase() === 'mandi';
  const balance = Number(customer.current_khata_balance || 0);
  const storeLocation = [
    isMandi && store.gala_number ? `Unit ${store.gala_number}` : '',
    isMandi ? store.market_yard || '' : '',
    store.city || '',
    store.state || '',
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="space-y-4 pb-28 md:pb-8 max-w-2xl">
      {/* Customer Profile Header Card */}
      <Card className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="h-14 w-14 rounded-2xl bg-brand text-white flex items-center justify-center shrink-0 shadow-sm">
              <User size={26} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  {customer.name}
                </h2>
                <Badge tone="green">{t('activeBadge')}</Badge>
              </div>
              <p className="text-sm font-semibold text-teal-800 dark:text-teal-300 truncate">
                {customer.shop_name}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateToTab('khata')}
            className="text-right shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
          >
            <span className="text-[10px] font-bold uppercase text-slate-400 block">
              {legacyT('due', lang)}
            </span>
            <span className={`text-sm font-extrabold tabular-nums ${balance > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
              {formatINR(balance)}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/60 p-3">
            <span className="text-slate-500 dark:text-slate-400 block text-[11px]">{t('phoneLabel')}</span>
            <span className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 inline-flex items-center gap-1.5">
              <Phone size={13} className="text-teal-700 dark:text-teal-400" /> +91 {customer.phone}
            </span>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/60 p-3">
            <span className="text-slate-500 dark:text-slate-400 block text-[11px]">{t('creditLimit')}</span>
            <span className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 inline-flex items-center gap-1.5 tabular-nums">
              <CreditCard size={13} className="text-teal-700 dark:text-teal-400" />
              {customer.credit_limit > 0 ? formatINR(customer.credit_limit) : t('noLimitSet')}
            </span>
          </div>
          <div className="sm:col-span-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/60 p-3">
            <span className="text-slate-500 dark:text-slate-400 block text-[11px]">{t('addressLabel')}</span>
            <span className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5 inline-flex items-start gap-1.5">
              <MapPin size={13} className="text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
              <span>{customer.address || '—'}</span>
            </span>
          </div>
        </div>
      </Card>

      {/* Connected Store Details */}
      <Card className="p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Store size={19} />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {t('connectedStore')}
              </p>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100 truncate">
                {store.shop_name}
              </h3>
            </div>
          </div>
          <span className="font-mono text-xs font-extrabold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
            {store.store_code}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div>
            <span className="text-slate-500 dark:text-slate-400 block text-[11px]">{t('ownerLabel')}</span>
            <span className="font-bold text-slate-800 dark:text-slate-100">{store.owner_name}</span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block text-[11px]">{t('upiIdLabel')}</span>
            <span className="font-bold text-slate-800 dark:text-slate-100 truncate block">
              {store.upi_id || t('notSetLabel')}
            </span>
          </div>
          {(storeLocation || store.address) && (
            <div className="sm:col-span-2">
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">{t('storeAddressLabel')}</span>
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {storeLocation || store.address}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          {store.phone && (
            <>
              <a
                href={telLink(store.phone)}
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Phone size={14} className="text-emerald-600" /> {t('callStore')}
              </a>
              <a
                href={waLink(
                  store.whatsapp_number || store.phone,
                  `Namaste ${store.shop_name}, I am ${customer.shop_name} (${customer.phone}).`
                )}
                target="_blank"
                rel="noreferrer"
                className="min-h-[42px] px-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs font-bold text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1.5"
              >
                <MessageCircle size={14} /> {t('whatsappWholesaler')}
              </a>
            </>
          )}
          <Button
            type="button"
            variant="secondary"
            onClick={() => setCardOpen(true)}
            className="min-h-[42px] text-xs font-bold"
          >
            <QrCode size={14} /> {isMandi ? t('pedhi.cardTitle') : t('shop.cardTitle')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onNavigateToTab('shop')}
            className="min-h-[42px] ml-auto text-xs font-bold text-teal-700 dark:text-teal-300"
          >
            {t('browseCatalog')} <ArrowRight size={14} />
          </Button>
        </div>
      </Card>

      {/* Language & Sign Out */}
      <Card className="p-5 space-y-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
            <Globe size={15} className="text-teal-700 dark:text-teal-400" />
            <span>{t('language')}</span>
          </div>
          <LanguageSwitcher />
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
          <Button
            type="button"
            variant="secondary"
            onClick={signOut}
            className="w-full min-h-[48px] text-rose-600 border-rose-200 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/40 font-bold"
          >
            <LogOut size={16} />
            <span>{legacyT('logout', lang)}</span>
          </Button>
          <p className="mt-2 text-center text-[11px] text-slate-400">{brand.app_name}</p>
        </div>
      </Card>

      <LegalFooter />

      <DigitalPedhiCardModal open={cardOpen} onClose={() => setCardOpen(false)} store={store} />
    </div>
  );
}
