import { useCallback, useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  MapPin,
  Phone,
  Truck,
  Package,
  Store as StoreIcon,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { CelebrationCheck } from '@/components/CelebrationCheck';
import type { DispatchStatus, TruckDispatch } from '@/lib/types';

interface DriverDispatchDetail extends TruckDispatch {
  store?: {
    shop_name: string;
    owner_name: string;
    market_yard?: string | null;
    gala_number?: string | null;
    city?: string | null;
    state?: string | null;
    phone?: string | null;
    whatsapp_number?: string | null;
    maps_url?: string | null;
    logo_url?: string | null;
  };
}

async function compressImage(file: File, maxDim = 1024): Promise<Blob> {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0, w, h);
      canvas.toBlob(
        (blob) => {
          URL.revokeObjectURL(url);
          resolve(blob || file);
        },
        'image/jpeg',
        0.78
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

export default function DriverLiteScreen({ driverToken }: { driverToken: string }) {
  const { brand } = useBrand();
  const { t } = useLanguage();
  const [dispatch, setDispatch] = useState<DriverDispatchDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<'load' | 'loc' | 'deliver' | null>(null);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const loadDispatch = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: rpcErr } = await supabase.rpc('get_driver_dispatch', {
      p_driver_token: driverToken,
    });
    if (rpcErr || !data) {
      setError('Dispatch link not found or expired.');
      setDispatch(null);
    } else {
      setDispatch(data as DriverDispatchDetail);
    }
    setLoading(false);
  }, [driverToken]);

  useEffect(() => {
    void loadDispatch();
  }, [loadDispatch]);

  const runUpdate = async (
    nextStatus: DispatchStatus | null,
    loadPhotoUrl: string | null = null,
    liveLocationUrl: string | null = null,
    successMsg = ''
  ) => {
    const { data, error: updErr } = await supabase.rpc('update_driver_dispatch', {
      p_driver_token: driverToken,
      p_status: nextStatus,
      p_load_photo_url: loadPhotoUrl,
      p_live_location_url: liveLocationUrl,
    });
    if (updErr) {
      setError(updErr.message || 'Could not update dispatch');
      return;
    }
    if (data) {
      setDispatch(data as DriverDispatchDetail);
    }
    if (successMsg) {
      setBanner(successMsg);
      setTimeout(() => setBanner(''), 4000);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyAction('load');
    setError('');
    try {
      const compressed = await compressImage(file);
      const path = `${driverToken}/load-${Date.now()}.jpg`;
      const { error: upErr } = await supabase.storage
        .from('dispatch-photos')
        .upload(path, compressed, { contentType: 'image/jpeg', upsert: true });
      if (upErr) throw upErr;
      const { data: pub } = supabase.storage.from('dispatch-photos').getPublicUrl(path);
      await runUpdate('loaded', pub.publicUrl, null, 'Load photo uploaded & Gadi marked Loaded!');
    } catch (err: unknown) {
      setError((err as Error).message || 'Photo upload failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handleShareLocation = () => {
    setBusyAction('loc');
    setError('');
    if (!navigator.geolocation) {
      const manualUrl = window.prompt('Paste Google Maps location link (GPS unavailable):');
      if (manualUrl) {
        void runUpdate('on_the_way', null, manualUrl, 'Live location shared!').finally(() => setBusyAction(null));
      } else {
        setBusyAction(null);
      }
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const mapUrl = `https://maps.google.com/?q=${pos.coords.latitude.toFixed(6)},${pos.coords.longitude.toFixed(6)}`;
        void runUpdate('on_the_way', null, mapUrl, 'GPS Location shared & Marked On The Way!').finally(() =>
          setBusyAction(null)
        );
      },
      () => {
        const manualUrl = window.prompt('Location permission denied. Paste Google Maps link (optional) or press OK to mark On The Way:');
        void runUpdate('on_the_way', null, manualUrl || null, 'Marked On The Way!').finally(() =>
          setBusyAction(null)
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleMarkDelivered = async () => {
    setBusyAction('deliver');
    setError('');
    try {
      await runUpdate('delivered', null, null, 'Delivery Completed!');
    } finally {
      setBusyAction(null);
    }
  };

  const stages: DispatchStatus[] = ['packed', 'loaded', 'on_the_way', 'delivered'];
  const stageIdx = dispatch ? stages.indexOf(dispatch.status) : 0;

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-slate-900 pb-10">
      <header className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-2 safe-top sticky top-0 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          {brand.logo_url ? (
            <img src={brand.logo_url} alt={brand.app_name} className="h-9 w-9 rounded-xl object-cover" />
          ) : (
            <div className="h-9 w-9 rounded-xl bg-brand text-white flex items-center justify-center shrink-0">
              <Truck size={18} />
            </div>
          )}
          <div className="min-w-0">
            <div className="text-sm font-extrabold truncate">{brand.app_name} Driver Lite</div>
            <div className="text-[11px] text-slate-500 truncate">No Login Needed • Live Gadi Link</div>
          </div>
        </div>
        <LanguageSwitcher compact />
      </header>

      <main className="max-w-md mx-auto px-4 pt-4 space-y-4">
        {loading && (
          <div className="py-20 text-center text-slate-500 flex flex-col items-center gap-2">
            <Loader2 className="animate-spin text-teal-700" size={28} />
            <span className="text-sm font-semibold">Loading Gadi slip...</span>
          </div>
        )}

        {error && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-sm text-rose-700 font-semibold flex items-center gap-2">
            <AlertTriangle size={18} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {dispatch && (
          <>
            <CelebrationCheck show={Boolean(banner) || dispatch.status === 'delivered'} title={banner || t('dispatch.delivered')} subtitle={`Bora: ${dispatch.bora_count} • Weight: ${dispatch.weight_kg} kg`} />

            {/* Pedhi & Buyer Details */}
            <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="h-10 w-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                    <StoreIcon size={18} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-teal-700 uppercase">From Mandi Pedhi</div>
                    <div className="text-sm font-extrabold truncate">{dispatch.store?.shop_name}</div>
                    {(dispatch.store?.gala_number || dispatch.store?.market_yard) && (
                      <div className="text-xs text-slate-500 truncate">
                        {[dispatch.store?.gala_number ? `Gala ${dispatch.store.gala_number}` : '', dispatch.store?.market_yard, dispatch.store?.city]
                          .filter(Boolean)
                          .join(', ')}
                      </div>
                    )}
                  </div>
                </div>
                {dispatch.store?.phone && (
                  <a
                    href={`tel:${dispatch.store.phone}`}
                    className="min-h-[44px] min-w-[44px] rounded-xl bg-teal-50 text-teal-800 flex items-center justify-center border border-teal-200"
                  >
                    <Phone size={18} />
                  </a>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs text-slate-400 font-semibold">Deliver To (Buyer)</div>
                  <div className="text-base font-extrabold text-slate-900">{dispatch.customer_name}</div>
                  {dispatch.order_number && (
                    <div className="text-xs font-mono text-slate-500">Order #{dispatch.order_number}</div>
                  )}
                </div>
                {dispatch.customer_phone && (
                  <a
                    href={`tel:${dispatch.customer_phone}`}
                    className="min-h-[48px] px-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold text-xs inline-flex items-center gap-1.5"
                  >
                    <Phone size={15} /> Call Party
                  </a>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className="rounded-xl bg-[#FAF9F6] border border-slate-200 p-2.5 text-center">
                  <div className="text-[11px] text-slate-500">{t('dispatch.bora')}</div>
                  <div className="text-lg font-extrabold text-slate-900">{dispatch.bora_count}</div>
                </div>
                <div className="rounded-xl bg-[#FAF9F6] border border-slate-200 p-2.5 text-center">
                  <div className="text-[11px] text-slate-500">{t('dispatch.weightKg')}</div>
                  <div className="text-lg font-extrabold text-slate-900">{dispatch.weight_kg}</div>
                </div>
                <div className="rounded-xl bg-[#FAF9F6] border border-slate-200 p-2.5 text-center">
                  <div className="text-[11px] text-slate-500">{t('dispatch.totalBhada')}</div>
                  <div className="text-lg font-extrabold text-amber-700">₹{dispatch.total_bhada}</div>
                </div>
              </div>
            </div>

            {/* 4-Stage Visual Tracker */}
            <div className="rounded-2xl bg-white border border-slate-200 p-4">
              <div className="grid grid-cols-4 gap-1.5">
                {stages.map((st, i) => {
                  const done = i <= stageIdx;
                  return (
                    <div key={st} className="text-center flex flex-col items-center">
                      <div
                        className={`h-8 w-8 rounded-full flex items-center justify-center text-xs font-extrabold ${
                          done ? 'bg-brand text-white' : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        {i < stageIdx ? <CheckCircle2 size={15} /> : <Package size={14} />}
                      </div>
                      <span className={`mt-1 text-[11px] font-bold ${done ? 'text-slate-900' : 'text-slate-400'}`}>
                        {t(`dispatch.${st}`)}
                      </span>
                    </div>
                  );
                })}
              </div>
              {dispatch.load_photo_url && (
                <div className="mt-3 rounded-xl overflow-hidden border border-slate-200">
                  <img src={dispatch.load_photo_url} alt="Loaded vehicle" className="w-full max-h-48 object-cover" />
                </div>
              )}
            </div>

            {/* 3 Big Daylight Touch Action Buttons */}
            <div className="space-y-3 pt-1">
              <label className="min-h-[56px] w-full rounded-2xl bg-brand text-white font-extrabold text-base px-4 flex items-center justify-center gap-2.5 shadow-md cursor-pointer tactile-btn">
                {busyAction === 'load' ? <Loader2 size={20} className="animate-spin" /> : <Camera size={20} />}
                <span>{t('dispatch.driverUploadLoad')}</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  disabled={Boolean(busyAction)}
                  onChange={(e) => void handlePhotoUpload(e)}
                />
              </label>

              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={handleShareLocation}
                className="min-h-[56px] w-full rounded-2xl bg-amber-600 text-white font-extrabold text-base px-4 flex items-center justify-center gap-2.5 shadow-md tactile-btn disabled:opacity-60"
              >
                {busyAction === 'loc' ? <Loader2 size={20} className="animate-spin" /> : <MapPin size={20} />}
                <span>{t('dispatch.driverShareLoc')}</span>
              </button>

              <button
                type="button"
                disabled={Boolean(busyAction) || dispatch.status === 'delivered'}
                onClick={() => void handleMarkDelivered()}
                className="min-h-[56px] w-full rounded-2xl bg-emerald-700 text-white font-extrabold text-base px-4 flex items-center justify-center gap-2.5 shadow-md tactile-btn disabled:opacity-50"
              >
                {busyAction === 'deliver' ? <Loader2 size={20} className="animate-spin" /> : <CheckCircle2 size={20} />}
                <span>{dispatch.status === 'delivered' ? t('dispatch.delivered') : t('dispatch.driverMarkDelivered')}</span>
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
