import React, { useEffect, useState } from 'react';
import {
  Wallet,
  IndianRupee,
  Save,
  Send,
  RefreshCw,
  CheckCircle2,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { usePartnerAuth } from '@/context/PartnerAuthContext';
import { formatCurrency, formatDateTime } from '@/lib/format';
import { Badge, Button, Card, Input, Label, useToast } from '@/components/ui';

export const WalletScreen: React.FC = () => {
  const { partner, payouts, metrics, dataLoading, refreshData, updatePartnerUpi } = usePartnerAuth();
  const { toast } = useToast();

  const [upiInput, setUpiInput] = useState(partner?.upi_id || '');
  const [savingUpi, setSavingUpi] = useState(false);

  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [submittingPayout, setSubmittingPayout] = useState(false);

  useEffect(() => {
    setUpiInput(partner?.upi_id || '');
  }, [partner?.upi_id]);

  if (!partner) return null;

  const handleSaveUpi = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUpi(true);
    try {
      const res = await updatePartnerUpi(upiInput);
      if (!res.ok) {
        toast(res.error || 'Could not update UPI ID', 'error');
      } else {
        toast('UPI ID updated for future payouts!', 'success');
      }
    } finally {
      setSavingUpi(false);
    }
  };

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partner.is_active) {
      toast('Your partner account is paused. Payout requests are disabled.', 'error');
      return;
    }
    const cleanUpi = (upiInput || partner.upi_id || '').trim();
    if (cleanUpi.length < 3) {
      toast('Please save a valid UPI ID before requesting a payout.', 'error');
      return;
    }

    const amt = Number(withdrawAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast('Enter a valid payout amount greater than ₹0.', 'error');
      return;
    }
    if (amt > metrics.availableBalance) {
      toast(
        `Requested amount exceeds your available balance (${formatCurrency(metrics.availableBalance)}).`,
        'error'
      );
      return;
    }

    setSubmittingPayout(true);
    try {
      // Save updated UPI if partner typed a new one inline before clicking withdraw
      if (cleanUpi !== (partner.upi_id || '').trim()) {
        const upiRes = await updatePartnerUpi(cleanUpi);
        if (!upiRes.ok) {
          toast(upiRes.error || 'Invalid UPI ID', 'error');
          return;
        }
      }

      const { error } = await supabase.from('partner_payouts').insert({
        partner_id: partner.id,
        amount: Math.round(amt * 100) / 100,
        upi_id: cleanUpi,
        status: 'requested',
      });

      if (error) {
        toast(error.message || 'Could not submit payout request', 'error');
        return;
      }

      setWithdrawAmount('');
      toast('Payout request submitted! Admin will remit via UPI shortly.', 'success');
      await refreshData();
    } finally {
      setSubmittingPayout(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Wallet &amp; UPI Payouts
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Manage your UPI ID, withdraw available commissions, and track Admin UTR settlements.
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

      {/* Wallet KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 sm:p-5">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Available to Withdraw
          </p>
          <p className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
            {formatCurrency(metrics.availableBalance)}
          </p>
        </Card>

        <Card className="p-4 sm:p-5">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Total Commission Earned
          </p>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
            {formatCurrency(metrics.totalEarned)}
          </p>
        </Card>

        <Card className="p-4 sm:p-5">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Pending Payout Requests
          </p>
          <p className="text-2xl font-extrabold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
            {formatCurrency(metrics.pendingPayoutsTotal)}
          </p>
        </Card>

        <Card className="p-4 sm:p-5">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Settled to Bank / UPI
          </p>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
            {formatCurrency(metrics.totalPaidOut)}
          </p>
        </Card>
      </div>

      {/* UPI Settings + Request Payout */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="p-5 sm:p-6">
          <form onSubmit={handleSaveUpi} className="space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <Wallet className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Payout UPI Details
                </h2>
                <p className="text-[11px] text-slate-400">
                  Admin settles requested withdrawals directly to this UPI ID.
                </p>
              </div>
            </div>

            <div>
              <Label required>Your UPI ID</Label>
              <Input
                type="text"
                placeholder="e.g. ramesh98@okicici or 9876543210@ybl"
                value={upiInput}
                onChange={(e) => setUpiInput(e.target.value)}
                required
              />
            </div>

            <Button
              type="submit"
              variant="outline"
              loading={savingUpi}
              icon={<Save className="w-4 h-4" />}
            >
              Save UPI ID
            </Button>
          </form>
        </Card>

        <Card className="p-5 sm:p-6">
          <form onSubmit={handleRequestPayout} className="space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <IndianRupee className="w-4 h-4 text-emerald-600" />
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Request Payout Withdrawal
                </h2>
                <p className="text-[11px] text-slate-400">
                  Maximum withdrawable now: {formatCurrency(metrics.availableBalance)}
                </p>
              </div>
            </div>

            {!partner.is_active && (
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Account paused — withdrawals locked until reactivated.
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Withdrawal Amount (₹) <span className="text-rose-500">*</span>
                </label>
                {metrics.availableBalance > 0 && (
                  <button
                    type="button"
                    onClick={() => setWithdrawAmount(String(metrics.availableBalance))}
                    className="text-[11px] font-bold text-teal-700 dark:text-teal-400 hover:underline"
                  >
                    Use Max ({formatCurrency(metrics.availableBalance)})
                  </button>
                )}
              </div>
              <Input
                type="number"
                min={1}
                step="0.01"
                max={metrics.availableBalance > 0 ? metrics.availableBalance : undefined}
                placeholder={
                  metrics.availableBalance > 0
                    ? `Enter up to ${metrics.availableBalance}`
                    : 'No available balance yet'
                }
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                className="font-bold tabular-nums"
                disabled={!partner.is_active || metrics.availableBalance <= 0}
                required
              />
            </div>

            <Button
              type="submit"
              variant="emerald"
              className="w-full"
              loading={submittingPayout}
              disabled={!partner.is_active || metrics.availableBalance <= 0}
              icon={<Send className="w-4 h-4" />}
            >
              Submit Payout Request
            </Button>
          </form>
        </Card>
      </div>

      {/* Payout History */}
      <Card className="overflow-hidden">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Payout Settlement History ({payouts.length})
          </h2>
          <p className="text-[11px] text-slate-400">
            Track requested withdrawals and verified UPI / UTR payment references from Admin.
          </p>
        </div>

        {payouts.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No payout requests submitted yet. Once your referrals subscribe, request your UPI withdrawal above!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                  <th className="px-5 py-3">Requested</th>
                  <th className="px-5 py-3 text-right">Amount</th>
                  <th className="px-5 py-3">UPI ID</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">UTR / Reference</th>
                  <th className="px-5 py-3">Paid Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {payouts.map((po) => (
                  <tr key={po.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                    <td className="px-5 py-3.5 text-slate-600 dark:text-slate-300">
                      {formatDateTime(po.requested_at)}
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums font-extrabold text-slate-900 dark:text-white">
                      {formatCurrency(po.amount)}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-slate-700 dark:text-slate-200">
                      {po.upi_id}
                    </td>
                    <td className="px-5 py-3.5">
                      {po.status === 'paid' && (
                        <Badge variant="emerald" size="sm">
                          <CheckCircle2 className="w-3 h-3" /> Paid
                        </Badge>
                      )}
                      {po.status === 'requested' && (
                        <Badge variant="amber" size="sm">
                          <Clock className="w-3 h-3" /> Pending Review
                        </Badge>
                      )}
                      {po.status === 'rejected' && (
                        <Badge variant="rose" size="sm">
                          Rejected
                        </Badge>
                      )}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-slate-700 dark:text-slate-200">
                      {po.transaction_ref || '-'}
                    </td>
                    <td className="px-5 py-3.5 text-slate-500 dark:text-slate-400">
                      {po.paid_at ? formatDateTime(po.paid_at) : '-'}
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
