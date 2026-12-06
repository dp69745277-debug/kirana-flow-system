import { useEffect, useState } from 'react';
import { BadgeCheck, Check, Copy, MapPin, MessageCircle, Phone, QrCode, Store as StoreIcon } from 'lucide-react';
import { Modal } from './ui';
import { useBrand } from '../context/BrandContext';
import { useLanguage } from '../context/LanguageContext';
import type { Store } from '../lib/types';
import { buildUpiPaymentUri, generateQrDataUrl } from '../services/payments';
import { buildPedhiCardShareText, sendWhatsAppMessage } from '../services/whatsapp';

export function DigitalPedhiCardModal({
  open,
  onClose,
  store,
  catalogUrl,
}: {
  open: boolean;
  onClose: () => void;
  store: Store;
  catalogUrl?: string;
}) {
  const { brand } = useBrand();
  const { lang, t } = useLanguage();
  const [qrUrl, setQrUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const isMandi = store.store_type?.toLowerCase() === 'mandi';
  const cleanUpi = (store.upi_id || '').trim();
  const hasValidUpi = cleanUpi.length >= 3 && cleanUpi.includes('@');

  const upiPayload = hasValidUpi
    ? buildUpiPaymentUri({
        upiId: cleanUpi,
        payeeName: store.shop_name,
        note: `${isMandi ? 'Distributor' : 'Store'} ${store.store_code}`,
      })
    : '';

  useEffect(() => {
    if (!open || !hasValidUpi || !upiPayload) {
      setQrUrl('');
      return;
    }
    void generateQrDataUrl(upiPayload).then(setQrUrl);
  }, [open, hasValidUpi, upiPayload]);

  const locationLine = [
    isMandi && store.gala_number ? `Unit ${store.gala_number}` : '',
    isMandi ? store.market_yard || '' : '',
    store.city || '',
    store.state || '',
  ]
    .filter(Boolean)
    .join(', ');

  const shareText = buildPedhiCardShareText({
    appName: brand.app_name,
    store,
    lang,
    catalogUrl,
  });

  const handleCopy = async () => {
    await navigator.clipboard.writeText(shareText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <Modal open={open} onClose={onClose} title={isMandi ? t('pedhi.cardTitle') : t('shop.cardTitle')} size="md">
      <div className="space-y-4">
        <div
          className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 shadow-lg bg-[#FAF9F6] dark:bg-slate-900"
        >
          <div
            className="p-4 text-white flex items-center gap-3.5"
            style={{
              background: `linear-gradient(135deg, ${brand.primary_color}, #064e3b)`,
            }}
          >
            {store.photo_url ? (
              <img
                src={store.photo_url}
                alt={store.shop_name}
                className="h-16 w-16 rounded-2xl object-cover border-2 border-white/40 bg-white shrink-0"
              />
            ) : (
              <div className="h-16 w-16 rounded-2xl bg-white/15 border border-white/30 flex items-center justify-center shrink-0">
                <StoreIcon size={28} />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="inline-flex items-center gap-1 rounded-full bg-amber-500/90 text-slate-950 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide">
                <BadgeCheck size={12} /> {isMandi ? t('pedhi.verified') : t('shop.verified')}
              </div>
              <h3 className="text-lg font-extrabold truncate mt-1">{store.shop_name}</h3>
              <p className="text-xs text-white/85 truncate">
                {store.owner_name} • Code: <span className="font-mono font-bold">{store.store_code}</span>
              </p>
            </div>
          </div>

          <div className="p-4 space-y-3">
            {(locationLine || store.address) && (
              <div className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-200">
                <MapPin size={16} className="text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">{locationLine || store.address}</div>
                  {store.maps_url && (
                    <a
                      href={store.maps_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-bold text-teal-700 dark:text-teal-400 underline"
                    >
                      Open Google Maps Pin →
                    </a>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5">
                <div className="text-slate-400">{t('pedhi.whatsapp')}</div>
                <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 flex items-center gap-1">
                  <Phone size={12} className="text-teal-600" /> {store.whatsapp_number || store.phone}
                </div>
              </div>
              <div className="rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5">
                <div className="text-slate-400">{t('pedhi.upi')}</div>
                <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                  {store.upi_id || 'Set in Profile'}
                </div>
              </div>
            </div>

            {store.gstin && (
              <div className="text-xs text-slate-500 font-mono bg-white dark:bg-slate-800 rounded-xl px-3 py-2 border border-slate-200 dark:border-slate-700">
                GSTIN: <span className="font-bold text-slate-800 dark:text-slate-200">{store.gstin}</span>
              </div>
            )}

            <div className="flex flex-col items-center justify-center rounded-2xl bg-white p-3 border border-slate-200">
              {hasValidUpi && qrUrl ? (
                <>
                  <img src={qrUrl} alt="Payment UPI QR" className="w-40 h-40 object-contain" />
                  <span className="text-[11px] font-bold text-slate-600 mt-1 text-center">
                    {t('pedhi.scanToPay')}
                  </span>
                </>
              ) : (
                <div className="py-5 px-3 flex flex-col items-center justify-center text-center text-slate-400">
                  <QrCode size={42} className="text-slate-300" />
                  <span className="text-xs font-semibold text-slate-500 mt-2">
                    {t('pedhi.noUpiQr')}
                  </span>
                </div>
              )}
            </div>

            <div className="text-[10px] text-center text-slate-400 font-semibold">
              Powered by {brand.app_name}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void sendWhatsAppMessage({ text: shareText })}
            className="min-h-[48px] w-full rounded-xl bg-brand text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-sm tactile-btn"
          >
            <MessageCircle size={18} /> {t('pedhi.shareWhatsApp')}
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="min-h-[48px] w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-sm inline-flex items-center justify-center gap-2 tactile-btn"
          >
            {copied ? <Check size={17} className="text-emerald-600" /> : <Copy size={17} />}
            {copied ? 'Copied!' : t('pedhi.copyLink')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
