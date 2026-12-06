import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  FileText,
  RefreshCw,
  Mail,
  Phone,
  MessageSquare,
  MapPin,
  Clock,
  Handshake,
} from 'lucide-react';
import { useBrand } from '@/context/BrandContext';
import { Card } from '@/components/ui';

export type LegalRoute = '/privacy-policy' | '/terms' | '/refund-policy' | '/contact';

const LEGAL_TABS: Array<{ route: LegalRoute; label: string; shortLabel: string }> = [
  { route: '/privacy-policy', label: 'Privacy Policy', shortLabel: 'Privacy' },
  { route: '/terms', label: 'Terms & Conditions', shortLabel: 'Terms' },
  { route: '/refund-policy', label: 'Refund & Cancellation', shortLabel: 'Refund' },
  { route: '/contact', label: 'Contact & Grievance', shortLabel: 'Contact' },
];

export function detectLegalRoute(pathname?: string): LegalRoute | null {
  if (typeof window === 'undefined' && !pathname) return null;
  const raw = (pathname ?? window.location.pathname).replace(/\/+$/, '') || '/';
  const found = LEGAL_TABS.find((t) => t.route === raw);
  return found ? found.route : null;
}

export function navigateToLegalRoute(route: LegalRoute | null) {
  if (typeof window === 'undefined') return;
  const nextPath = route ?? '/';
  if (window.location.pathname !== nextPath) {
    window.history.pushState({}, '', nextPath);
  }
  window.dispatchEvent(new Event('vf:legal-route'));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export function useLegalRoute(): [LegalRoute | null, (route: LegalRoute | null) => void] {
  const [route, setRoute] = useState<LegalRoute | null>(() => detectLegalRoute());

  useEffect(() => {
    const sync = () => setRoute(detectLegalRoute());
    window.addEventListener('popstate', sync);
    window.addEventListener('vf:legal-route', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('vf:legal-route', sync);
    };
  }, []);

  return [route, navigateToLegalRoute];
}

export function LegalFooter({ className = '' }: { className?: string }) {
  const { brand } = useBrand();
  const year = new Date().getFullYear();

  return (
    <footer className={`pt-4 pb-2 text-center space-y-1.5 ${className}`}>
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
        {LEGAL_TABS.map((item, idx) => (
          <span key={item.route} className="inline-flex items-center gap-2">
            {idx > 0 && <span className="text-slate-300 dark:text-slate-700">•</span>}
            <a
              href={item.route}
              onClick={(e) => {
                e.preventDefault();
                navigateToLegalRoute(item.route);
              }}
              className="font-medium hover:text-teal-700 dark:hover:text-teal-400 hover:underline transition-colors"
            >
              {item.shortLabel}
            </a>
          </span>
        ))}
      </div>
      <p className="text-[11px] text-slate-400 dark:text-slate-500">
        © {year} {brand.app_name}. All rights reserved.
      </p>
    </footer>
  );
}

export function LegalPageScreen({
  route,
  onNavigate,
  onBack,
}: {
  route: LegalRoute;
  onNavigate: (r: LegalRoute) => void;
  onBack: () => void;
}) {
  const { brand } = useBrand();
  const appName = brand.app_name || 'VyaparFlow';
  const supportEmail = brand.support_email || 'support@vyaparflow.in';
  const supportPhone = brand.support_phone || brand.support_whatsapp || '+91 98765 43210';
  const rawWa = (brand.support_whatsapp || brand.support_phone || '').replace(/\D/g, '');
  const waPhone = rawWa ? (rawWa.startsWith('91') ? rawWa : `91${rawWa}`) : '';
  const officeAddress =
    brand.office_address || 'Wholesale Market Hub, Office No. 12, Maharashtra, India';

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {brand.logo_url ? (
              <img
                src={brand.logo_url}
                alt={appName}
                className="w-8 h-8 rounded-lg object-cover border border-slate-200 bg-white shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-lg bg-brand text-white flex items-center justify-center shrink-0">
                <Handshake size={16} />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {appName} Partner Portal
              </p>
              <p className="text-[11px] text-slate-500 truncate">Policies &amp; Partner Support</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors shrink-0"
          >
            <ArrowLeft size={14} /> Back to Portal
          </button>
        </div>

        <div className="max-w-4xl mx-auto px-4 pb-2.5 flex items-center gap-1.5 overflow-x-auto">
          {LEGAL_TABS.map((tab) => {
            const active = route === tab.route;
            return (
              <a
                key={tab.route}
                href={tab.route}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(tab.route);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors ${
                  active
                    ? 'bg-brand text-white border-transparent'
                    : 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </a>
            );
          })}
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 sm:py-8 space-y-6">
        {route === '/privacy-policy' && (
          <Card className="p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-4">
              <ShieldCheck size={22} className="text-teal-700 dark:text-teal-400 shrink-0" />
              <div>
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Privacy Policy</h1>
                <p className="text-xs text-slate-500">Effective for {appName} Merchant &amp; Partner Portals</p>
              </div>
            </div>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">1. Information We Collect</h2>
              <p>
                When you join the {appName} Partner &amp; Referral Program, we collect your name, 10-digit mobile number, optional email, UPI ID for commission payouts, referral code attribution, and payout UTR transaction records.
              </p>
            </section>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">2. Financial &amp; Payment Security</h2>
              <p>
                {appName} does <strong>not</strong> store bank passwords, card numbers, CVV codes, or UPI PINs. Partner payout settlements are remitted solely via UPI / NEFT to the verified UPI handle you configure in your Wallet settings.
              </p>
            </section>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">3. India DPDP Act Compliance</h2>
              <p>
                In accordance with India&apos;s Digital Personal Data Protection (DPDP) Act, 2023, referral tracking shares only aggregated store conversion status and commission amounts with the referring partner — referred merchants&apos; private bills, customer Credit Ledger, and inventory stay strictly private.
              </p>
            </section>
          </Card>
        )}

        {route === '/terms' && (
          <Card className="p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-4">
              <FileText size={22} className="text-teal-700 dark:text-teal-400 shrink-0" />
              <div>
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Terms &amp; Conditions</h1>
                <p className="text-xs text-slate-500">Affiliate &amp; Partner Program Rules</p>
              </div>
            </div>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">1. Referral Eligibility &amp; Commissions</h2>
              <p>
                Partners earn commissions solely on verified paid SaaS subscription payments completed by eligible stores registered through their unique referral link or referral code. Self-referrals, automated bot signups, or disputed/refunded transactions do not qualify for commission payout.
              </p>
            </section>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">2. Commission Rates &amp; Payout Verification</h2>
              <p>
                Commission percentages or flat rewards are determined by active platform defaults or partner-specific overrides configured by {appName}. Admin reviews payout requests and settles eligible balances directly to the partner&apos;s UPI ID with a recorded UTR reference.
              </p>
            </section>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">3. Account Suspension &amp; Compliance</h2>
              <p>
                {appName} reserves the right to pause or terminate any partner account engaged in misleading claims, spam, unauthorized trademark bidding, or commission manipulation.
              </p>
            </section>
          </Card>
        )}

        {route === '/refund-policy' && (
          <Card className="p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-4">
              <RefreshCw size={22} className="text-teal-700 dark:text-teal-400 shrink-0" />
              <div>
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  Refund &amp; Cancellation Policy
                </h1>
                <p className="text-xs text-slate-500">Subscription Billing &amp; Commission Adjustments</p>
              </div>
            </div>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">1. Referred Store Refunds &amp; Chargebacks</h2>
              <p>
                Referred stores receive transparent 7-day duplicate/failed debit refund protection on paid SaaS renewals. In the event a referred merchant transaction is refunded or charged back, any associated affiliate commission is adjusted or cancelled before payout.
              </p>
            </section>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">2. Payout Settlement Timeline</h2>
              <p>
                Requested partner payouts are verified against available settled wallet balance and remitted via UPI within <strong>2–5 business days</strong>.
              </p>
            </section>
          </Card>
        )}

        {route === '/contact' && (
          <Card className="p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-4">
              <Mail size={22} className="text-teal-700 dark:text-teal-400 shrink-0" />
              <div>
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  Contact &amp; Grievance Support
                </h1>
                <p className="text-xs text-slate-500">Reach {appName} Partner Operations &amp; Compliance Desk</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <Mail size={13} /> Support &amp; Grievance Email
                </div>
                <a
                  href={`mailto:${supportEmail}`}
                  className="font-bold text-teal-700 dark:text-teal-400 hover:underline break-all block"
                >
                  {supportEmail}
                </a>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <Phone size={13} /> Phone &amp; WhatsApp Desk
                </div>
                <p className="font-bold text-slate-900 dark:text-white">{supportPhone}</p>
                {waPhone && (
                  <a
                    href={`https://wa.me/${waPhone}?text=${encodeURIComponent(`Namaste ${appName} Partner Desk, I need help with my partner account.`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline mt-1"
                  >
                    <MessageSquare size={13} /> Chat on WhatsApp
                  </a>
                )}
              </div>

              <div className="sm:col-span-2 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <MapPin size={13} /> Registered Operating Address
                </div>
                <p className="font-semibold text-slate-800 dark:text-slate-200">{officeAddress}</p>
              </div>

              <div className="sm:col-span-2 p-4 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30 flex items-center gap-3">
                <Clock size={18} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
                <div className="text-xs text-slate-700 dark:text-slate-300">
                  <strong>Response SLA:</strong> Partner payout and account queries are resolved within{' '}
                  <strong>24–48 business hours</strong> (Monday–Saturday, 9:30 AM – 7:00 PM IST).
                </div>
              </div>
            </div>
          </Card>
        )}

        <LegalFooter />
      </main>
    </div>
  );
}
