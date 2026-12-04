import { Wrench, Clock, RefreshCw, MessageSquare, ShieldCheck, Store } from 'lucide-react';
import { useState } from 'react';
import { useBrand } from '@/context/BrandContext';
import { Button, Card, DotGrid } from '@/components/ui';

export default function MaintenanceScreen() {
  const { brand, refreshBrand } = useBrand();
  const [checking, setChecking] = useState(false);

  const handleCheckAgain = async () => {
    setChecking(true);
    await refreshBrand();
    setTimeout(() => setChecking(false), 350);
  };

  const handleSupportWhatsApp = () => {
    const raw = (brand.support_whatsapp || brand.support_phone || '').replace(/\D/g, '');
    if (!raw) return;
    const phone = raw.startsWith('91') ? raw : `91${raw}`;
    const text = `Namaste! Checking maintenance update for ${brand.app_name}.`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank');
  };

  return (
    <div className="relative min-h-screen bg-[#FAF9F6] dark:bg-[#090d16] flex items-center justify-center p-4 overflow-hidden">
      <DotGrid dotSize={1.5} gap={24} />

      <Card className="relative z-10 w-full max-w-md p-6 sm:p-8 text-center space-y-5 bg-white/95 dark:bg-slate-900 shadow-2xl border-slate-200/80 dark:border-slate-800/80">
        <div className="flex flex-col items-center gap-3">
          {brand.logo_url ? (
            <img
              src={brand.logo_url}
              alt={brand.app_name}
              className="w-14 h-14 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 bg-white shadow-sm"
            />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-brand text-white flex items-center justify-center shadow-lg">
              <Store size={26} />
            </div>
          )}

          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300/60 dark:border-amber-700/50">
            <Wrench size={13} />
            <span>Scheduled System Upgrade</span>
          </div>
        </div>

        <div className="space-y-2">
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            {brand.app_name} Will Be Right Back
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {brand.maintenance_message ||
              'We are upgrading our servers to make your billing & mandi experience faster. All your data is 100% safe!'}
          </p>
        </div>

        {brand.maintenance_eta && (
          <div className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-800 dark:text-emerald-300">
            <Clock size={14} />
            <span>Estimated Recovery Time: {brand.maintenance_eta}</span>
          </div>
        )}

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-start gap-2.5 text-left text-xs text-slate-600 dark:text-slate-300">
          <ShieldCheck size={16} className="text-emerald-600 shrink-0 mt-0.5" />
          <span>
            Your inventory, customer Khata ledger, invoices, and pending orders remain completely safe and untouched. This page unlocks automatically as soon as the update finishes.
          </span>
        </div>

        <div className="space-y-2.5 pt-1">
          <Button
            onClick={() => void handleCheckAgain()}
            disabled={checking}
            className="w-full min-h-[48px] bg-brand text-white font-bold"
          >
            <RefreshCw size={16} className={checking ? 'animate-spin' : ''} />
            <span>{checking ? 'Checking Status…' : 'Check If Back Online'}</span>
          </Button>

          {(brand.support_whatsapp || brand.support_phone) && (
            <Button
              variant="secondary"
              onClick={handleSupportWhatsApp}
              className="w-full min-h-[44px] text-xs font-bold"
            >
              <MessageSquare size={15} className="text-emerald-600" />
              <span>Contact Support on WhatsApp</span>
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}
