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
  Store as StoreIcon,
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
    brand.office_address || 'APMC Market Yard, Office No. 12, Maharashtra, India';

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
                <StoreIcon size={16} />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{appName}</p>
              <p className="text-[11px] text-slate-500 truncate">Buyer Portal Policies &amp; Support</p>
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
          <Card className="p-6 sm:p-8 space-y-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-4">
              <ShieldCheck size={22} className="text-teal-700 dark:text-teal-400 shrink-0" />
              <div>
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Privacy Policy</h1>
                <p className="text-xs text-slate-500">DPDP Compliant Privacy Notice for {appName}</p>
              </div>
            </div>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">1. Data We Collect</h2>
              <p>
                For wholesale &amp; retail buyers using {appName}, we store your buyer phone number, shop name, delivery address, B2B order items, Khata ledger entries, and UPI/order reference IDs solely to process orders with your connected Wholesaler or Mandi Pedhi.
              </p>
            </section>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">2. Zero Sensitive Payment Credentials Stored</h2>
              <p>
                {appName} never stores card numbers, CVV details, bank passwords, or UPI PINs. Online payments happen directly via your chosen UPI app or authorized payment gateways over encrypted HTTPS.
              </p>
            </section>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">3. India DPDP Act Compliance</h2>
              <p>
                In compliance with the Digital Personal Data Protection (DPDP) Act, 2023, your ledger and order history are visible only to you and your connected supplier. Contact our Grievance Desk below for corrections or removal requests.
              </p>
            </section>
          </Card>
        )}

        {route === '/terms' && (
          <Card className="p-6 sm:p-8 space-y-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-4">
              <FileText size={22} className="text-teal-700 dark:text-teal-400 shrink-0" />
              <div>
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Terms &amp; Conditions</h1>
                <p className="text-xs text-slate-500">Buyer Portal Terms of Use</p>
              </div>
            </div>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">1. Authorized B2B Ordering</h2>
              <p>
                Orders placed through {appName} represent direct trade transactions between you and your connected Kirana Wholesaler or Mandi Pedhi. Keep your login password and delivery OTPs confidential.
              </p>
            </section>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">2. Taxes, Billing &amp; Khata Settlements</h2>
              <p>
                Both buyer and supplier remain independently responsible for verifying invoice rates, weights, GST/tax compliance, and Khata credit balances recorded on the platform.
              </p>
            </section>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">3. Account Access &amp; Suspension</h2>
              <p>
                Suppliers or platform administrators may pause or revoke portal access in cases of overdue balances, policy violations, or account security concerns.
              </p>
            </section>
          </Card>
        )}

        {route === '/refund-policy' && (
          <Card className="p-6 sm:p-8 space-y-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-4">
              <RefreshCw size={22} className="text-teal-700 dark:text-teal-400 shrink-0" />
              <div>
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Refund &amp; Cancellation Policy</h1>
                <p className="text-xs text-slate-500">Subscription &amp; Payment Dispute Guidelines</p>
              </div>
            </div>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">1. Order Cancellations</h2>
              <p>
                Goods ordered from a wholesaler or Mandi Pedhi are subject to fulfillment before truck loading or dispatch. Contact your connected store directly using the Phone/WhatsApp buttons in Profile before dispatch.
              </p>
            </section>

            <section className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <h2 className="font-bold text-slate-900 dark:text-white">2. Platform SaaS Refunds &amp; 7-Day Window</h2>
              <p>
                For merchant SaaS subscriptions on {appName}, Monthly, Quarterly, and Yearly plans may be cancelled anytime prior to the next billing cycle. Verified duplicate debits or failed gateway charges are eligible for a full refund within 7 days of payment, settled back to the source method in 5–7 working days.
              </p>
            </section>
          </Card>
        )}

        {route === '/contact' && (
          <Card className="p-6 sm:p-8 space-y-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-4">
              <Mail size={22} className="text-teal-700 dark:text-teal-400 shrink-0" />
              <div>
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Contact &amp; Grievance Support</h1>
                <p className="text-xs text-slate-500">Official Support Channels for {appName}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <Mail size={13} /> Support &amp; Grievance Email
                </div>
                <a href={`mailto:${supportEmail}`} className="font-bold text-teal-700 dark:text-teal-400 hover:underline break-all block">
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
                    href={`https://wa.me/${waPhone}?text=${encodeURIComponent(`Namaste ${appName} Support, I need assistance.`)}`}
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
                  <strong>Response SLA:</strong> Support requests and grievances are reviewed and answered within <strong>24–48 business hours</strong>.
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
