import React, { useState, useEffect, useMemo } from 'react';
import {
  CreditCard,
  Plus,
  Search,
  RefreshCw,
  QrCode,
  Save,
  Eye,
  EyeOff,
  Copy,
  Check,
  ShieldCheck,
} from 'lucide-react';
import QRCode from 'qrcode';
import { supabase } from '@/lib/supabase';
import { useAdminAuth } from '@/context/AdminAuthContext';
import type {
  SaasPayment,
  Store as StoreModel,
  GatewayProvider,
  GatewayMode,
} from '@/lib/types';
import { Card, Button, Input, Label, Select, Badge, ClickSpark, useToast } from '@/components/ui';
import { formatCurrency, formatDateTime } from '@/lib/format';
import { RecordPaymentModal } from '@/components/RecordPaymentModal';

type StorePaymentJoin = NonNullable<SaasPayment['store']> & {
  store_type?: string;
  custom_plan_price?: number;
};

export const PaymentsScreen: React.FC = () => {
  const { toast } = useToast();
  const { isSuperAdmin } = useAdminAuth();

  // History state
  const [payments, setPayments] = useState<Array<SaasPayment & { store?: StorePaymentJoin }>>([]);
  const [stores, setStores] = useState<StoreModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [storeTypeFilter, setStoreTypeFilter] = useState('all');
  const [monthFilter, setMonthFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);

  // Platform Gateway Config state
  const [settingsId, setSettingsId] = useState<string>('');
  const [brandName, setBrandName] = useState('VyaparFlow');
  const [previewAmount, setPreviewAmount] = useState(499);
  const [gatewayProvider, setGatewayProvider] = useState<GatewayProvider>('manual_upi');
  const [gatewayEnabled, setGatewayEnabled] = useState(true);
  const [gatewayMode, setGatewayMode] = useState<GatewayMode>('test');
  const [gatewayBaseUrl, setGatewayBaseUrl] = useState('');
  const [gatewayMerchantId, setGatewayMerchantId] = useState('');
  const [gatewayApiKey, setGatewayApiKey] = useState('');
  const [gatewayApiSecret, setGatewayApiSecret] = useState('');
  const [gatewayWebhookSecret, setGatewayWebhookSecret] = useState('');
  const [adminUpiId, setAdminUpiId] = useState('kirana@upi');
  const [savingGateway, setSavingGateway] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');

  const fetchData = async () => {
    try {
      setLoading(true);
      const [payRes, storeRes, setRes] = await Promise.all([
        supabase
          .from('saas_payments')
          .select('*, store:stores(shop_name, store_code, owner_name, phone, store_type, custom_plan_price)')
          .order('created_at', { ascending: false }),
        supabase.from('stores').select('*').order('shop_name'),
        supabase
          .from('platform_settings')
          .select('*')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      if (payRes.error) throw payRes.error;
      if (storeRes.error) throw storeRes.error;

      setPayments((payRes.data as Array<SaasPayment & { store?: StorePaymentJoin }>) || []);
      setStores((storeRes.data as StoreModel[]) || []);

      if (setRes.data) {
        const d = setRes.data;
        setSettingsId(d.id || '');
        setBrandName(d.app_name || d.brand_name || 'VyaparFlow');
        setPreviewAmount(Number(d.default_monthly_price) || 499);
        setGatewayProvider((d.gateway_provider as GatewayProvider) || 'manual_upi');
        setGatewayEnabled(d.gateway_enabled ?? true);
        setGatewayMode((d.gateway_mode as GatewayMode) || 'test');
        setGatewayBaseUrl(d.gateway_base_url || '');
        setGatewayMerchantId(d.gateway_merchant_id || '');
        setGatewayApiKey(d.gateway_api_key || '');
        setGatewayApiSecret(d.gateway_api_secret || '');
        setGatewayWebhookSecret(d.gateway_webhook_secret || '');
        setAdminUpiId(d.admin_upi_id || 'kirana@upi');
      }
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to load payments', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchData();
  }, []);

  useEffect(() => {
    const vpa = adminUpiId.includes('@') ? adminUpiId : `${adminUpiId}@upi`;
    const upiUri = `upi://pay?pa=${encodeURIComponent(vpa)}&pn=${encodeURIComponent(
      brandName
    )}&am=${previewAmount}&cu=INR&tn=${encodeURIComponent('Kirana SaaS Subscription')}`;

    QRCode.toDataURL(upiUri, { width: 180, margin: 1 })
      .then((url) => setQrDataUrl(url))
      .catch(() => {});
  }, [adminUpiId, brandName, previewAmount]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const p of payments) {
      if (p.created_at) set.add(p.created_at.slice(0, 7));
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [payments]);

  const filteredPayments = useMemo(() => {
    return payments.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (storeTypeFilter !== 'all') {
        const st = (p.store?.store_type || '').toLowerCase();
        if (storeTypeFilter === 'hybrid') {
          if (st !== 'mix' && st !== 'hybrid') return false;
        } else if (st !== storeTypeFilter) {
          return false;
        }
      }
      if (monthFilter !== 'all' && !(p.created_at || '').startsWith(monthFilter)) return false;

      if (search.trim()) {
        const q = search.toLowerCase();
        const shop = p.store?.shop_name?.toLowerCase() || '';
        const code = p.store?.store_code?.toLowerCase() || '';
        const utr = (p.utr_number || '').toLowerCase();
        const orderId = (p.gateway_order_id || '').toLowerCase();
        if (!shop.includes(q) && !code.includes(q) && !utr.includes(q) && !orderId.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [payments, statusFilter, storeTypeFilter, monthFilter, search]);

  const totalCollected = filteredPayments
    .filter((p) => p.status === 'success')
    .reduce((acc, p) => acc + (Number(p.amount) || 0), 0);

  const handleSaveGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      toast('Only Super Admin can update gateway settings', 'error');
      return;
    }
    try {
      setSavingGateway(true);
      const payload = {
        gateway_provider: gatewayProvider,
        gateway_enabled: gatewayEnabled,
        gateway_mode: gatewayMode,
        gateway_base_url: gatewayBaseUrl.trim() || null,
        gateway_merchant_id: gatewayMerchantId.trim() || null,
        gateway_api_key: gatewayApiKey.trim() || null,
        gateway_api_secret: gatewayApiSecret.trim() || null,
        gateway_webhook_secret: gatewayWebhookSecret.trim() || null,
        admin_upi_id: adminUpiId.trim() || 'kirana@upi',
        updated_at: new Date().toISOString(),
      };

      const res = settingsId
        ? await supabase.from('platform_settings').update(payload).eq('id', settingsId).select('*').single()
        : await supabase.from('platform_settings').insert(payload).select('*').single();

      if (res.error) throw res.error;
      if (res.data?.id) setSettingsId(res.data.id);
      toast('Platform payment gateway saved!', 'success');
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to save gateway configuration', 'error');
    } finally {
      setSavingGateway(false);
    }
  };

  const webhookUrl = `${import.meta.env.VITE_SUPABASE_URL || 'https://csfcnektkkxgzvinjayn.supabase.co'}/functions/v1/verify-saas-renewal-webhook`;

  const copyWebhook = () => {
    navigator.clipboard.writeText(webhookUrl);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2000);
  };

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight flex flex-wrap items-center gap-2">
            <span>SaaS Subscription Payments & Gateway</span>
            <Badge variant="emerald" size="sm">
              Filtered Total: {formatCurrency(totalCollected)}
            </Badge>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Track SaaS renewals by store type & month, record manual UPI/cash payments, and configure master gateway.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchData()}
            loading={loading}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setModalOpen(true)}
            icon={<Plus className="w-4 h-4" />}
          >
            Record Manual Payment
          </Button>
        </div>
      </div>

      {/* Filter & Search Bar (Search, Store Type, Month, Status) */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Shop, Store Code, UTR, Order..."
              className="pl-9"
            />
          </div>

          <Select value={storeTypeFilter} onChange={(e) => setStoreTypeFilter(e.target.value)}>
            <option value="all">All Store Types</option>
            <option value="retail">Retail</option>
            <option value="wholesale">Wholesale</option>
            <option value="hybrid">Hybrid</option>
            <option value="mandi">Mandi</option>
          </Select>

          <Select value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)}>
            <option value="all">All Months</option>
            {availableMonths.map((ym) => (
              <option key={ym} value={ym}>
                {ym}
              </option>
            ))}
          </Select>

          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">All Payment Statuses</option>
            <option value="success">Successful / Verified</option>
            <option value="pending">Pending Payment</option>
            <option value="failed">Failed / Cancelled</option>
          </Select>
        </div>
      </Card>

      {/* Payments Table */}
      <Card className="overflow-hidden">
        {filteredPayments.length === 0 ? (
          <div className="py-12 text-center text-slate-400 text-xs">
            No payments match the selected filters or search query.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3.5 px-4">Date</th>
                  <th className="py-3.5 px-4">Store</th>
                  <th className="py-3.5 px-4">Type</th>
                  <th className="py-3.5 px-4">Plan & Cycle</th>
                  <th className="py-3.5 px-4">Amount</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4">Gateway / UTR</th>
                  <th className="py-3.5 px-4">Days</th>
                  <th className="py-3.5 px-4">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredPayments.map((pay) => {
                  const st = (pay.store?.store_type || '').toLowerCase();
                  return (
                    <tr key={pay.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4 whitespace-nowrap text-slate-500">
                        {formatDateTime(pay.created_at)}
                      </td>

                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                          {pay.store?.shop_name || 'Deleted Store'}
                        </p>
                        <p className="font-mono text-[11px] text-slate-400">
                          {pay.store?.store_code || '-'}
                        </p>
                      </td>

                      <td className="py-3 px-4">
                        {st ? (
                          <Badge
                            variant={
                              st === 'mandi'
                                ? 'amber'
                                : st === 'wholesale'
                                ? 'blue'
                                : st === 'mix' || st === 'hybrid'
                                ? 'purple'
                                : 'emerald'
                            }
                            size="xs"
                          >
                            {st === 'mix' ? 'hybrid' : st}
                          </Badge>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>

                      <td className="py-3 px-4 capitalize">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {pay.plan_name}
                        </span>
                        <p className="text-[10px] text-slate-400">{pay.billing_cycle}</p>
                      </td>

                      <td className="py-3 px-4 font-bold tabular-nums text-slate-900 dark:text-white text-sm">
                        {formatCurrency(pay.amount)}
                      </td>

                      <td className="py-3 px-4">
                        <Badge
                          variant={
                            pay.status === 'success' ? 'emerald' : pay.status === 'pending' ? 'amber' : 'rose'
                          }
                          size="xs"
                        >
                          {pay.status}
                        </Badge>
                      </td>

                      <td className="py-3 px-4 font-mono text-[11px]">
                        <div>
                          UTR: <strong className="text-slate-800 dark:text-slate-200">{pay.utr_number || '-'}</strong>
                        </div>
                        <div className="text-[10px] text-slate-400 truncate max-w-[120px]">
                          {pay.gateway_order_id}
                        </div>
                      </td>

                      <td className="py-3 px-4 font-bold text-emerald-600 dark:text-emerald-400">
                        +{pay.days_added}d
                      </td>

                      <td className="py-3 px-4 text-slate-500 text-[11px] max-w-xs truncate" title={pay.notes || ''}>
                        {pay.notes || '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Platform Payment Gateway Configuration (UPI / Razorpay / Cashfree) */}
      <form onSubmit={handleSaveGateway}>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="lg:col-span-2 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-emerald-600" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Platform Gateway Configuration (UPI / Razorpay / Cashfree)
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    Master payment collector used when Store Owners pay on expired SaaS paywalls.
                  </p>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={gatewayEnabled}
                  onChange={(e) => setGatewayEnabled(e.target.checked)}
                  className="h-4 w-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
                Gateway Enabled
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label required>Gateway Provider</Label>
                <Select
                  value={gatewayProvider}
                  onChange={(e) => setGatewayProvider(e.target.value as GatewayProvider)}
                >
                  <option value="manual_upi">Manual Direct UPI / Dynamic QR</option>
                  <option value="custom_upi">Custom Indian UPI Gateway</option>
                  <option value="razorpay">Razorpay (Cards, UPI, Netbanking)</option>
                  <option value="cashfree">Cashfree Payments (UPI, Cards, Collect)</option>
                </Select>
              </div>

              <div>
                <Label required>Gateway Mode</Label>
                <Select value={gatewayMode} onChange={(e) => setGatewayMode(e.target.value as GatewayMode)}>
                  <option value="test">Test / Sandbox Mode</option>
                  <option value="live">Live / Production Mode</option>
                </Select>
              </div>
            </div>

            <div>
              <Label required>Admin Master UPI ID (VPA)</Label>
              <Input
                value={adminUpiId}
                onChange={(e) => setAdminUpiId(e.target.value)}
                placeholder="e.g. kirana@upi"
                required
              />
            </div>

            {gatewayProvider === 'custom_upi' && (
              <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <Label>Custom Gateway API Base URL</Label>
                  <Input
                    value={gatewayBaseUrl}
                    onChange={(e) => setGatewayBaseUrl(e.target.value)}
                    placeholder="https://upi.yourdomain.com"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label>Merchant ID / VPA</Label>
                    <Input
                      value={gatewayMerchantId}
                      onChange={(e) => setGatewayMerchantId(e.target.value)}
                      placeholder="Merchant ID"
                    />
                  </div>
                  <div>
                    <Label>API Key</Label>
                    <div className="relative">
                      <Input
                        type={showKey ? 'text' : 'password'}
                        value={gatewayApiKey}
                        onChange={(e) => setGatewayApiKey(e.target.value)}
                        placeholder="API Key"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey(!showKey)}
                        className="absolute right-3 top-2.5 text-slate-400"
                      >
                        {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {(gatewayProvider === 'razorpay' || gatewayProvider === 'cashfree') && (
              <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label required>
                      {gatewayProvider === 'cashfree' ? 'Cashfree App ID' : 'Razorpay Key ID'}
                    </Label>
                    <div className="relative">
                      <Input
                        type={showKey ? 'text' : 'password'}
                        value={gatewayApiKey}
                        onChange={(e) => setGatewayApiKey(e.target.value)}
                        placeholder={gatewayProvider === 'cashfree' ? 'CF_APP_ID' : 'rzp_live_...'}
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey(!showKey)}
                        className="absolute right-3 top-2.5 text-slate-400"
                      >
                        {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <Label required>
                      {gatewayProvider === 'cashfree' ? 'Cashfree Secret Key' : 'Razorpay Key Secret'}
                    </Label>
                    <div className="relative">
                      <Input
                        type={showSecret ? 'text' : 'password'}
                        value={gatewayApiSecret}
                        onChange={(e) => setGatewayApiSecret(e.target.value)}
                        placeholder="Secret key"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSecret(!showSecret)}
                        className="absolute right-3 top-2.5 text-slate-400"
                      >
                        {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
                <div>
                  <Label>Webhook Signing Secret (Optional)</Label>
                  <Input
                    value={gatewayWebhookSecret}
                    onChange={(e) => setGatewayWebhookSecret(e.target.value)}
                    placeholder="Optional webhook signature secret"
                  />
                </div>
              </div>
            )}

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  SaaS Webhook Callback URL:
                </span>
                <button
                  type="button"
                  onClick={copyWebhook}
                  className="p-1 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded flex items-center gap-1"
                >
                  {copiedWebhook ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedWebhook ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <code className="block font-mono text-[11px] p-2 bg-slate-900 text-emerald-400 rounded-lg select-all break-all">
                {webhookUrl}
              </code>
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-[11px] text-slate-400 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                Secrets stay protected inside admin-only `platform_settings`
              </span>
              <ClickSpark>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={savingGateway}
                  disabled={!isSuperAdmin}
                  icon={<Save className="w-3.5 h-3.5" />}
                >
                  Save Gateway Config
                </Button>
              </ClickSpark>
            </div>
          </Card>

          <Card className="p-5 text-center space-y-4 flex flex-col justify-center">
            <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
              <QrCode className="w-4 h-4 text-emerald-600" />
              <span>Master Admin UPI QR Preview</span>
            </div>

            <div className="p-3 bg-white rounded-2xl shadow-inner border border-slate-200 inline-block mx-auto">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="Admin UPI QR" className="w-40 h-40 mx-auto" />
              ) : (
                <div className="w-40 h-40 bg-slate-100 flex items-center justify-center text-xs text-slate-400">
                  Generating QR...
                </div>
              )}
            </div>

            <div className="space-y-1 text-xs">
              <p className="font-bold text-slate-900 dark:text-white font-mono">{adminUpiId}</p>
              <p className="text-slate-400 text-[11px]">
                Provider: <strong className="uppercase text-emerald-600">{gatewayProvider}</strong> ({gatewayMode})
              </p>
            </div>
          </Card>
        </div>
      </form>

      {/* Record Manual Payment Modal */}
      <RecordPaymentModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        stores={stores}
        onPaymentRecorded={() => void fetchData()}
      />
    </div>
  );
};
