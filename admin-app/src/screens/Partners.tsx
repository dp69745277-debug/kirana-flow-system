import React, { useEffect, useMemo, useState } from 'react';
import {
  Handshake,
  RefreshCw,
  Save,
  CheckCircle2,
  XCircle,
  Power,
  Edit3,
  IndianRupee,
  Users,
  Wallet,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAdminAuth } from '@/context/AdminAuthContext';
import type { Partner, PartnerCommission, PartnerPayout } from '@/lib/types';
import {
  Card,
  Button,
  Input,
  Label,
  Select,
  Badge,
  Modal,
  useToast,
} from '@/components/ui';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format';

interface ReferredStoreSummary {
  id: string;
  shop_name: string;
  referred_by_partner_id: string | null;
  subscription_status: string;
  is_active: boolean;
}

export const PartnersScreen: React.FC = () => {
  const { toast } = useToast();
  const { isSuperAdmin } = useAdminAuth();

  const [loading, setLoading] = useState(true);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [commissions, setCommissions] = useState<PartnerCommission[]>([]);
  const [payouts, setPayouts] = useState<PartnerPayout[]>([]);
  const [referredStores, setReferredStores] = useState<ReferredStoreSummary[]>([]);

  // Global defaults state
  const [settingsId, setSettingsId] = useState<string>('');
  const [defaultCommType, setDefaultCommType] = useState<'percent' | 'flat'>('percent');
  const [defaultCommValue, setDefaultCommValue] = useState<number>(20);
  const [referralDiscountPct, setReferralDiscountPct] = useState<number>(0);
  const [savingDefaults, setSavingDefaults] = useState(false);

  // Edit Partner Commission modal state
  const [editingPartner, setEditingPartner] = useState<Partner | null>(null);
  const [useCustomRate, setUseCustomRate] = useState(false);
  const [customType, setCustomType] = useState<'percent' | 'flat'>('percent');
  const [customValue, setCustomValue] = useState<number>(20);
  const [savingPartnerRate, setSavingPartnerRate] = useState(false);

  // Mark Paid modal state
  const [payingPayout, setPayingPayout] = useState<PartnerPayout | null>(null);
  const [utrRef, setUtrRef] = useState('');
  const [processingPayout, setProcessingPayout] = useState(false);

  const fetchAll = async () => {
    try {
      setLoading(true);
      const [pRes, cRes, payRes, sRes, setRes] = await Promise.all([
        supabase.from('partners').select('*').order('created_at', { ascending: false }),
        supabase.from('partner_commissions').select('*').order('created_at', { ascending: false }),
        supabase
          .from('partner_payouts')
          .select('*, partner:partners(name, phone, referral_code, upi_id)')
          .order('requested_at', { ascending: false }),
        supabase
          .from('stores')
          .select('id, shop_name, referred_by_partner_id, subscription_status, is_active')
          .not('referred_by_partner_id', 'is', null),
        supabase
          .from('platform_settings')
          .select('id, default_partner_commission_type, default_partner_commission_value, referral_buyer_discount_pct')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      if (pRes.error) throw pRes.error;
      if (cRes.error) throw cRes.error;
      if (payRes.error) throw payRes.error;

      setPartners((pRes.data as Partner[]) || []);
      setCommissions((cRes.data as PartnerCommission[]) || []);
      setPayouts((payRes.data as PartnerPayout[]) || []);
      setReferredStores((sRes.data as ReferredStoreSummary[]) || []);

      if (setRes.data) {
        setSettingsId(setRes.data.id || '');
        setDefaultCommType(
          setRes.data.default_partner_commission_type === 'flat' ? 'flat' : 'percent'
        );
        setDefaultCommValue(Number(setRes.data.default_partner_commission_value ?? 20));
        setReferralDiscountPct(Number(setRes.data.referral_buyer_discount_pct ?? 0));
      }
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to load partner program data', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAll();
  }, []);

  const partnerMetrics = useMemo(() => {
    const map: Record<
      string,
      { referred: number; paidStores: number; totalEarned: number; paidOut: number; available: number }
    > = {};

    for (const p of partners) {
      map[p.id] = { referred: 0, paidStores: 0, totalEarned: 0, paidOut: 0, available: 0 };
    }

    for (const s of referredStores) {
      if (!s.referred_by_partner_id || !map[s.referred_by_partner_id]) continue;
      map[s.referred_by_partner_id].referred += 1;
      if (s.subscription_status === 'active' && s.is_active) {
        map[s.referred_by_partner_id].paidStores += 1;
      }
    }

    for (const c of commissions) {
      if (!map[c.partner_id]) continue;
      if (c.status === 'approved' || c.status === 'paid') {
        map[c.partner_id].totalEarned += Number(c.commission_amount || 0);
      }
    }

    for (const po of payouts) {
      if (!map[po.partner_id]) continue;
      if (po.status === 'paid' || po.status === 'requested') {
        map[po.partner_id].paidOut += Number(po.amount || 0);
      }
    }

    for (const id of Object.keys(map)) {
      map[id].available = Math.max(0, map[id].totalEarned - map[id].paidOut);
    }

    return map;
  }, [partners, referredStores, commissions, payouts]);

  const pendingPayouts = payouts.filter((p) => p.status === 'requested');

  const handleSaveGlobalDefaults = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      toast('Only Super Admin can change global commission defaults', 'error');
      return;
    }
    try {
      setSavingDefaults(true);
      const payload = {
        default_partner_commission_type: defaultCommType,
        default_partner_commission_value: Math.max(0, Number(defaultCommValue) || 0),
        referral_buyer_discount_pct: Math.min(100, Math.max(0, Number(referralDiscountPct) || 0)),
        updated_at: new Date().toISOString(),
      };
      const res = settingsId
        ? await supabase.from('platform_settings').update(payload).eq('id', settingsId)
        : await supabase.from('platform_settings').insert(payload);

      if (res.error) throw res.error;
      toast('Global partner commission defaults saved!', 'success');
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to save global defaults', 'error');
    } finally {
      setSavingDefaults(false);
    }
  };

  const openPartnerRateModal = (p: Partner) => {
    setEditingPartner(p);
    const hasCustom = Boolean(p.commission_type && p.commission_value !== null && p.commission_value !== undefined);
    setUseCustomRate(hasCustom);
    setCustomType(p.commission_type === 'flat' ? 'flat' : defaultCommType);
    setCustomValue(
      p.commission_value !== null && p.commission_value !== undefined
        ? Number(p.commission_value)
        : defaultCommValue
    );
  };

  const handleSavePartnerRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPartner) return;
    try {
      setSavingPartnerRate(true);
      const payload = useCustomRate
        ? { commission_type: customType, commission_value: Math.max(0, Number(customValue) || 0) }
        : { commission_type: null, commission_value: null };

      const { error } = await supabase
        .from('partners')
        .update(payload)
        .eq('id', editingPartner.id);

      if (error) throw error;

      setPartners((prev) =>
        prev.map((p) => (p.id === editingPartner.id ? { ...p, ...payload } : p))
      );
      toast(`Updated commission rate for ${editingPartner.name}`, 'success');
      setEditingPartner(null);
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to update partner commission', 'error');
    } finally {
      setSavingPartnerRate(false);
    }
  };

  const handleTogglePartnerActive = async (partner: Partner) => {
    try {
      const next = !partner.is_active;
      const { error } = await supabase
        .from('partners')
        .update({ is_active: next })
        .eq('id', partner.id);
      if (error) throw error;
      setPartners((prev) => prev.map((p) => (p.id === partner.id ? { ...p, is_active: next } : p)));
      toast(next ? `Activated partner ${partner.name}` : `Paused partner ${partner.name}`, 'info');
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to toggle partner status', 'error');
    }
  };

  const handleMarkPayoutPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingPayout) return;
    if (!utrRef.trim()) {
      toast('Enter UPI/UTR transaction reference before confirming payout', 'error');
      return;
    }
    try {
      setProcessingPayout(true);
      const paidAt = new Date().toISOString();
      const { error } = await supabase
        .from('partner_payouts')
        .update({
          status: 'paid',
          transaction_ref: utrRef.trim(),
          paid_at: paidAt,
        })
        .eq('id', payingPayout.id);

      if (error) throw error;

      setPayouts((prev) =>
        prev.map((po) =>
          po.id === payingPayout.id
            ? { ...po, status: 'paid', transaction_ref: utrRef.trim(), paid_at: paidAt }
            : po
        )
      );
      toast('Payout marked as Paid!', 'success');
      setPayingPayout(null);
      setUtrRef('');
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to confirm payout', 'error');
    } finally {
      setProcessingPayout(false);
    }
  };

  const handleRejectPayout = async (payout: PartnerPayout) => {
    try {
      const { error } = await supabase
        .from('partner_payouts')
        .update({ status: 'rejected' })
        .eq('id', payout.id);
      if (error) throw error;
      setPayouts((prev) => prev.map((p) => (p.id === payout.id ? { ...p, status: 'rejected' } : p)));
      toast('Payout request rejected and balance returned to partner wallet', 'info');
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to reject payout', 'error');
    }
  };

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight flex flex-wrap items-center gap-2">
            <span>Partners, Referrals &amp; Payouts</span>
            {pendingPayouts.length > 0 && (
              <Badge variant="amber" size="sm">
                {pendingPayouts.length} Payouts Pending
              </Badge>
            )}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Configure affiliate commissions, review referred store conversions, and settle partner UPI payouts.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void fetchAll()}
          loading={loading}
          icon={<RefreshCw className="w-3.5 h-3.5" />}
        >
          Refresh
        </Button>
      </div>

      {/* 1. Global Commission Settings */}
      <Card className="p-5 sm:p-6">
        <form onSubmit={handleSaveGlobalDefaults} className="space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <IndianRupee className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Global Commission &amp; Referral Defaults
              </h2>
              <p className="text-[11px] text-slate-400">
                Applied automatically whenever a partner does not have a custom commission override.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <Label required>Commission Type</Label>
              <Select
                value={defaultCommType}
                onChange={(e) => setDefaultCommType(e.target.value as 'percent' | 'flat')}
              >
                <option value="percent">Percentage (% of Order)</option>
                <option value="flat">Flat Amount (₹ per Paid Sub)</option>
              </Select>
            </div>

            <div>
              <Label required>
                Default Rate ({defaultCommType === 'percent' ? '%' : '₹'})
              </Label>
              <Input
                type="number"
                min={0}
                max={defaultCommType === 'percent' ? 100 : undefined}
                value={defaultCommValue}
                onChange={(e) => setDefaultCommValue(Number(e.target.value))}
                className="font-bold tabular-nums"
                required
              />
            </div>

            <div>
              <Label>Referred Store First-Order Discount (%)</Label>
              <Input
                type="number"
                min={0}
                max={100}
                value={referralDiscountPct}
                onChange={(e) => setReferralDiscountPct(Number(e.target.value))}
                className="font-bold tabular-nums"
              />
            </div>

            <div>
              <Button
                type="submit"
                variant="primary"
                className="w-full"
                loading={savingDefaults}
                disabled={!isSuperAdmin}
                icon={<Save className="w-4 h-4" />}
              >
                Save Defaults
              </Button>
            </div>
          </div>
        </form>
      </Card>

      {/* 2. Payout Requests */}
      <Card className="overflow-hidden">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-emerald-600" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Partner Payout Requests ({payouts.length})
              </h2>
              <p className="text-[11px] text-slate-400">
                Verify UPI ID, transfer funds, and mark Paid with your UTR reference.
              </p>
            </div>
          </div>
        </div>

        {payouts.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            No partner payout requests yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Requested</th>
                  <th className="py-3 px-4">Partner</th>
                  <th className="py-3 px-4">UPI ID</th>
                  <th className="py-3 px-4">Amount</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">UTR / Ref</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {payouts.map((po) => (
                  <tr key={po.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-4 whitespace-nowrap text-slate-500">
                      {formatDateTime(po.requested_at)}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-bold text-slate-900 dark:text-slate-100">{po.partner?.name || 'Partner'}</p>
                      <p className="text-[11px] text-slate-400 font-mono">
                        {po.partner?.phone} · {po.partner?.referral_code}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-slate-700 dark:text-slate-300">
                      {po.upi_id}
                    </td>
                    <td className="py-3 px-4 font-bold tabular-nums text-sm text-slate-900 dark:text-white">
                      {formatCurrency(po.amount)}
                    </td>
                    <td className="py-3 px-4">
                      <Badge
                        variant={
                          po.status === 'paid' ? 'emerald' : po.status === 'requested' ? 'amber' : 'rose'
                        }
                        size="xs"
                      >
                        {po.status}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {po.transaction_ref || '-'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {po.status === 'requested' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="xs"
                            variant="primary"
                            onClick={() => {
                              setPayingPayout(po);
                              setUtrRef('');
                            }}
                            icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                          >
                            Mark Paid
                          </Button>
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => void handleRejectPayout(po)}
                            className="text-rose-600 border-rose-200 hover:bg-rose-50"
                            icon={<XCircle className="w-3.5 h-3.5" />}
                          >
                            Reject
                          </Button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {po.paid_at ? `Paid ${formatDate(po.paid_at)}` : 'Settled'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* 3. Registered Partners List */}
      <Card className="overflow-hidden">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Registered Affiliate Partners ({partners.length})
              </h2>
              <p className="text-[11px] text-slate-400">
                Manage partner accounts, custom commission overrides, and referral performance.
              </p>
            </div>
          </div>
        </div>

        {partners.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            No partners registered yet. Partners can register directly via your Partner App.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Partner</th>
                  <th className="py-3 px-4">Referral Code</th>
                  <th className="py-3 px-4">Commission Rate</th>
                  <th className="py-3 px-4">Referrals</th>
                  <th className="py-3 px-4">Earned / Avail</th>
                  <th className="py-3 px-4 text-center">Active</th>
                  <th className="py-3 px-4 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {partners.map((p) => {
                  const m = partnerMetrics[p.id] || {
                    referred: 0,
                    paidStores: 0,
                    totalEarned: 0,
                    available: 0,
                  };
                  const hasCustom = p.commission_type && p.commission_value !== null && p.commission_value !== undefined;
                  const effType = p.commission_type || defaultCommType;
                  const effVal =
                    p.commission_value !== null && p.commission_value !== undefined
                      ? Number(p.commission_value)
                      : defaultCommValue;

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-900 dark:text-slate-100">{p.name}</p>
                        <p className="text-[11px] text-slate-400 font-mono">
                          {p.phone} {p.email ? `· ${p.email}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-mono font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200">
                          {p.referral_code}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {effType === 'flat' ? `${formatCurrency(effVal)} flat` : `${effVal}%`}
                        </span>
                        <p className="text-[10px] text-slate-400">
                          {hasCustom ? 'Custom Override' : 'Global Default'}
                        </p>
                      </td>
                      <td className="py-3 px-4 tabular-nums">
                        <span className="font-bold text-slate-900 dark:text-white">{m.referred} stores</span>
                        <p className="text-[10px] text-emerald-600 dark:text-emerald-400">
                          {m.paidStores} paid active
                        </p>
                      </td>
                      <td className="py-3 px-4 tabular-nums">
                        <p className="font-bold text-slate-900 dark:text-white">
                          {formatCurrency(m.totalEarned)}
                        </p>
                        <p className="text-[10px] text-teal-700 dark:text-teal-400">
                          Avail: {formatCurrency(m.available)}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => void handleTogglePartnerActive(p)}
                          className={`p-1.5 rounded-lg border transition-colors ${
                            p.is_active
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-600 dark:bg-emerald-950/60 dark:border-emerald-700'
                              : 'bg-rose-50 border-rose-300 text-rose-600 dark:bg-rose-950/60 dark:border-rose-700'
                          }`}
                          title={p.is_active ? 'Pause Partner' : 'Activate Partner'}
                        >
                          <Power className="w-4 h-4" />
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => openPartnerRateModal(p)}
                          icon={<Edit3 className="w-3.5 h-3.5" />}
                        >
                          Rate
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Edit Custom Partner Rate Modal */}
      <Modal
        isOpen={Boolean(editingPartner)}
        onClose={() => setEditingPartner(null)}
        title={`Commission Rate — ${editingPartner?.name || ''}`}
        size="sm"
      >
        <form onSubmit={handleSavePartnerRate} className="space-y-4">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={useCustomRate}
              onChange={(e) => setUseCustomRate(e.target.checked)}
              className="h-4 w-4 rounded text-emerald-600"
            />
            <span>Use Custom Commission Override (unchecked = Global Default)</span>
          </label>

          {useCustomRate && (
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <Label>Type</Label>
                <Select
                  value={customType}
                  onChange={(e) => setCustomType(e.target.value as 'percent' | 'flat')}
                >
                  <option value="percent">Percent (%)</option>
                  <option value="flat">Flat (₹)</option>
                </Select>
              </div>
              <div>
                <Label>Value</Label>
                <Input
                  type="number"
                  min={0}
                  max={customType === 'percent' ? 100 : undefined}
                  value={customValue}
                  onChange={(e) => setCustomValue(Number(e.target.value))}
                  required
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditingPartner(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={savingPartnerRate}>
              Save Commission
            </Button>
          </div>
        </form>
      </Modal>

      {/* Mark Payout Paid Modal */}
      <Modal
        isOpen={Boolean(payingPayout)}
        onClose={() => setPayingPayout(null)}
        title="Confirm Partner UPI Payout"
        size="sm"
      >
        <form onSubmit={handleMarkPayoutPaid} className="space-y-4">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
            <p>
              <strong>Partner:</strong> {payingPayout?.partner?.name} ({payingPayout?.partner?.phone})
            </p>
            <p>
              <strong>Transfer Amount:</strong>{' '}
              <span className="font-bold text-emerald-600">{formatCurrency(payingPayout?.amount || 0)}</span>
            </p>
            <p>
              <strong>Partner UPI ID:</strong> <span className="font-mono">{payingPayout?.upi_id}</span>
            </p>
          </div>

          <div>
            <Label required>Bank / UPI UTR Transaction Reference</Label>
            <Input
              value={utrRef}
              onChange={(e) => setUtrRef(e.target.value)}
              placeholder="e.g. 432910583211"
              autoFocus
              required
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setPayingPayout(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={processingPayout}>
              Confirm &amp; Mark Paid
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
