import React, { useState } from 'react';
import {
  Copy,
  Check,
  Share2,
  Store,
  CheckCircle2,
  IndianRupee,
  Wallet,
  RefreshCw,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react';
import { usePartnerAuth } from '@/context/PartnerAuthContext';
import { useBrand } from '@/context/BrandContext';
import { formatCurrency, formatDate } from '@/lib/format';
import { Badge, Button, Card, useToast } from '@/components/ui';
import type { PartnerTab } from '@/components/Navbar';

const REFERRAL_BASE_URL = 'https://kirana-demo-d.vercel.app';

export const DashboardScreen: React.FC<{ onNavigate: (tab: PartnerTab) => void }> = ({
  onNavigate,
}) => {
  const { partner, commissions, defaults, metrics, dataLoading, refreshData } = usePartnerAuth();
  const { brand } = useBrand();
  const { toast } = useToast();

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  if (!partner) return null;

  const referralLink = `${REFERRAL_BASE_URL}/?ref=${encodeURIComponent(partner.referral_code)}`;
  const effectiveType = partner.commission_type ?? defaults.default_partner_commission_type;
  const effectiveValue =
    partner.commission_value !== null && partner.commission_value !== undefined
      ? Number(partner.commission_value)
      : defaults.default_partner_commission_value;
  const rateBadge =
    effectiveType === 'flat'
      ? `₹${effectiveValue} Flat / Paid Store`
      : `${effectiveValue}% per Paid Subscription`;

  const copyText = async (text: string, type: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1800);
        toast('Referral code copied!', 'success');
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1800);
        toast('Shareable referral link copied!', 'success');
      }
    } catch {
      toast('Could not copy automatically — please copy manually', 'error');
    }
  };

  const shareWhatsApp = () => {
    const discountLine =
      defaults.referral_buyer_discount_pct > 0
        ? ` Use my referral code *${partner.referral_code}* during signup for *${defaults.referral_buyer_discount_pct}% OFF* on your first plan!`
        : ` Use my referral code *${partner.referral_code}* during signup.`;
    const msg = `Namaste! Start managing your Kirana, Wholesale, or Mandi business digitally with ${brand.app_name} — Billing, Khata Ledger, Inventory & B2B Orders.${discountLine}\n\nJoin with my link: ${referralLink}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Partner Overview
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Share your link with store owners and earn automatic commissions when they upgrade.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          loading={dataLoading}
          onClick={() => void refreshData()}
          icon={<RefreshCw className="w-3.5 h-3.5" />}
        >
          Refresh
        </Button>
      </div>

      {!partner.is_active && (
        <div className="flex items-start gap-2.5 p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Partner account paused:</strong> New referrals and payout requests are temporarily disabled by the Platform Admin. Contact support for assistance.
          </div>
        </div>
      )}

      {/* Referral Sharing Card */}
      <Card className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Your Active Commission Plan
            </p>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
              Invite Stores &amp; Earn {effectiveType === 'flat' ? `₹${effectiveValue}` : `${effectiveValue}%`}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="teal">{rateBadge}</Badge>
            {defaults.referral_buyer_discount_pct > 0 && (
              <Badge variant="emerald">Buyer gets {defaults.referral_buyer_discount_pct}% Off</Badge>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          {/* Code Box */}
          <div className="lg:col-span-4 space-y-1.5">
            <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
              Your Referral Code
            </span>
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <span className="font-mono text-base font-extrabold tracking-wider text-teal-800 dark:text-teal-300 select-all">
                {partner.referral_code}
              </span>
              <button
                type="button"
                onClick={() => void copyText(partner.referral_code, 'code')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCode ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          {/* Share Link Box */}
          <div className="lg:col-span-5 space-y-1.5">
            <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
              Shareable Store Signup Link
            </span>
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate select-all">
                {referralLink}
              </span>
              <button
                type="button"
                onClick={() => void copyText(referralLink, 'link')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 shrink-0"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedLink ? 'Copied' : 'Copy Link'}
              </button>
            </div>
          </div>

          {/* WhatsApp Share */}
          <div className="lg:col-span-3">
            <Button
              type="button"
              variant="emerald"
              className="w-full"
              onClick={shareWhatsApp}
              disabled={!partner.is_active}
              icon={<Share2 className="w-4 h-4" />}
            >
              Share on WhatsApp
            </Button>
          </div>
        </div>
      </Card>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card className="p-4 sm:p-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Total Referred Stores
            </p>
            <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
              {metrics.totalReferred}
            </p>
            <p className="text-[11px] text-slate-400 mt-1">Signed up with your code</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
            <Store className="w-5 h-5" />
          </div>
        </Card>

        <Card className="p-4 sm:p-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Paid Active Stores
            </p>
            <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
              {metrics.paidStores}
            </p>
            <p className="text-[11px] text-slate-400 mt-1">Converted subscriptions</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </Card>

        <Card className="p-4 sm:p-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Total Commission Earned
            </p>
            <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
              {formatCurrency(metrics.totalEarned)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1">
              {commissions.length} paid renewal{commissions.length === 1 ? '' : 's'}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
            <IndianRupee className="w-5 h-5" />
          </div>
        </Card>

        <Card className="p-4 sm:p-5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Available Wallet Balance
            </p>
            <p className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
              {formatCurrency(metrics.availableBalance)}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('wallet')}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline mt-1"
            >
              Withdraw to UPI <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
        </Card>
      </div>

      {/* Recent Commission Earnings */}
      <Card className="overflow-hidden">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Recent Commission Credits
            </h2>
            <p className="text-[11px] text-slate-400">
              Automatically credited whenever a referred store pays for a subscription.
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => onNavigate('referrals')}>
            View All Stores
          </Button>
        </div>

        {commissions.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No commissions credited yet. Share your link above with Kirana, Wholesale, or Mandi owners to get started!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                  <th className="px-5 py-3">Store</th>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3 text-right">Subscription Paid</th>
                  <th className="px-5 py-3 text-right">Your Commission</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {commissions.slice(0, 6).map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                    <td className="px-5 py-3.5 font-semibold text-slate-900 dark:text-slate-100">
                      {c.store_name_snapshot || 'Referred Store'}
                    </td>
                    <td className="px-5 py-3.5 text-slate-500 dark:text-slate-400">
                      {formatDate(c.created_at)}
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums text-slate-600 dark:text-slate-300">
                      {formatCurrency(c.order_amount)}
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                      +{formatCurrency(c.commission_amount)}
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge variant={c.status === 'paid' || c.status === 'approved' ? 'emerald' : 'amber'} size="sm">
                        {c.status === 'approved' ? 'Credited' : c.status === 'paid' ? 'Paid' : 'Pending'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
