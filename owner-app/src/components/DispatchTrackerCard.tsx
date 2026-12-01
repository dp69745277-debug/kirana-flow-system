import { PackageCheck, Truck, Navigation, CheckCircle2, MapPin, Image as ImageIcon } from 'lucide-react';
import type { DispatchStatus, TruckDispatch } from '../lib/types';
import { useLanguage } from '../context/LanguageContext';

const STAGES: { key: DispatchStatus; icon: typeof PackageCheck }[] = [
  { key: 'packed', icon: PackageCheck },
  { key: 'loaded', icon: Truck },
  { key: 'on_the_way', icon: Navigation },
  { key: 'delivered', icon: CheckCircle2 },
];

export function DispatchTrackerCard({ dispatch }: { dispatch: TruckDispatch }) {
  const { t } = useLanguage();
  const activeIdx = Math.max(
    0,
    STAGES.findIndex((s) => s.key === dispatch.status)
  );

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3.5 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400">
            {dispatch.order_number ? `Order #${dispatch.order_number}` : 'Mandi Truck Dispatch'}
          </div>
          <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100 mt-0.5">
            {dispatch.customer_name} • {t('dispatch.driver')}: {dispatch.driver_name || 'Assigned'}
          </div>
        </div>
        <div className="flex items-center gap-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 px-2.5 py-1 text-xs font-bold text-amber-800 dark:text-amber-300">
          {dispatch.bora_count} {t('dispatch.bora')} • ₹{Number(dispatch.total_bhada || 0).toLocaleString('en-IN')}
        </div>
      </div>

      {/* 4-Stage Visual Stepper */}
      <div className="grid grid-cols-4 gap-1.5 pt-1">
        {STAGES.map(({ key, icon: Icon }, idx) => {
          const done = idx <= activeIdx;
          const current = idx === activeIdx;
          return (
            <div key={key} className="flex flex-col items-center text-center">
              <div
                className={`h-9 w-9 rounded-full flex items-center justify-center transition-all ${
                  done
                    ? current
                      ? 'bg-brand text-white ring-4 ring-teal-500/20'
                      : 'bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                }`}
              >
                <Icon size={16} />
              </div>
              <span
                className={`mt-1 text-[11px] font-bold leading-tight ${
                  done ? 'text-slate-900 dark:text-slate-100' : 'text-slate-400'
                }`}
              >
                {t(`dispatch.${key}`)}
              </span>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300 font-medium">
          <span>{t('dispatch.weightKg')}: <strong>{dispatch.weight_kg} kg</strong></span>
          <span>{t('dispatch.bhadaPerBora')}: <strong>₹{dispatch.bhada_per_bora}</strong></span>
        </div>
        <div className="flex items-center gap-2">
          {dispatch.load_photo_url && (
            <a
              href={dispatch.load_photo_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-200"
            >
              <ImageIcon size={13} /> Load Photo
            </a>
          )}
          {dispatch.live_location_url && (
            <a
              href={dispatch.live_location_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 px-2.5 py-1.5 text-xs font-bold text-teal-800 dark:text-teal-300"
            >
              <MapPin size={13} /> Live Map
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
