import { useEffect, useState } from 'react';
import {
  Copy, Check, Save, CreditCard, ShieldCheck, Eye, EyeOff, QrCode,
  ChevronDown, ChevronUp, Upload, MapPin, Share2, Trash2, AlertTriangle,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useLanguage } from '@/context/LanguageContext';
import { supabase } from '@/lib/supabase';
import { Button, Input, Label, Card, Badge, MetricTile, MetricStrip, StatusPill, Modal, useToast, Select } from '@/components/ui';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ModuleSelectorGrid } from '@/components/SpringSwitch';
import { DigitalPedhiCardModal } from '@/components/DigitalPedhiCardModal';
import { LegalFooter } from '@/components/LegalPages';
import type { EnabledModules, PaymentGatewayProvider, PaymentGatewayMode } from '@/lib/types';
import { getStorePersonality } from '@/lib/storeTheme';

const TYPE_LABEL: Record<string, string> = {
  retail: 'Retail',
  wholesale: 'Wholesale',
  mix: 'Hybrid',
  hybrid: 'Hybrid',
  mandi: 'Mandi',
};

export default function Profile() {
  const { store, user, isOwner, refresh, signOut, modules, updateModules } = useApp();
  const { t } = useLanguage();
  const { show, node: toastNode } = useToast();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [confirmStoreName, setConfirmStoreName] = useState('');
  const [deletingStore, setDeletingStore] = useState(false);
  const [webhookCopied, setWebhookCopied] = useState(false);
  const [showApiSecret, setShowApiSecret] = useState(false);
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [gatewaySaving, setGatewaySaving] = useState(false);

  const [form, setForm] = useState({
    owner_name: store?.owner_name ?? '',
    shop_name: store?.shop_name ?? '',
    phone: store?.phone ?? '',
    whatsapp_number: store?.whatsapp_number ?? store?.phone ?? '',
    address: store?.address ?? '',
    market_yard: store?.market_yard ?? '',
    gala_number: store?.gala_number ?? '',
    city: store?.city ?? '',
    state: store?.state ?? '',
    maps_url: store?.maps_url ?? '',
    photo_url: store?.photo_url ?? '',
    upi_id: store?.upi_id ?? '',
    gstin: store?.gstin ?? '',
    dead_stock_days: store?.dead_stock_days ?? 10,
  });

  const [gatewayForm, setGatewayForm] = useState({
    provider: 'manual_upi' as PaymentGatewayProvider,
    is_enabled: false,
    mode: 'test' as PaymentGatewayMode,
    api_base_url: '',
    merchant_id: '',
    api_key: '',
    api_secret: '',
    webhook_secret: '',
  });

  const webhookUrl = `${import.meta.env.VITE_SUPABASE_URL || 'https://csfcnektkkxgzvinjayn.supabase.co'}/functions/v1/verify-payment-webhook`;

  useEffect(() => {
    if (!isOwner || !store) return;
    async function loadGateway() {
      const { data } = await supabase
        .from('store_payment_gateways')
        .select('*')
        .eq('store_id', store!.id)
        .maybeSingle();

      if (data) {
        setGatewayForm({
          provider: (data.provider as PaymentGatewayProvider) || 'manual_upi',
          is_enabled: !!data.is_enabled,
          mode: (data.mode as PaymentGatewayMode) || 'test',
          api_base_url: data.api_base_url || '',
          merchant_id: data.merchant_id || '',
          api_key: data.api_key || '',
          api_secret: data.api_secret || '',
          webhook_secret: data.webhook_secret || '',
        });
      }
    }
    void loadGateway();
  }, [isOwner, store]);

  if (!store) return null;
  if (!user) return null;

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !store) return;
    setUploadingPhoto(true);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const path = `stores/${store.id}/pedhi-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('pedhi-assets').upload(path, file, { upsert: true });
      if (upErr) throw upErr;
      const { data: pub } = supabase.storage.from('pedhi-assets').getPublicUrl(path);
      if (pub?.publicUrl) {
        setForm((prev) => ({ ...prev, photo_url: pub.publicUrl }));
        await supabase.from('stores').update({ photo_url: pub.publicUrl }).eq('id', store.id);
        await refresh();
        show('Pedhi photo updated!');
      }
    } catch (err: unknown) {
      show((err as Error).message || 'Photo upload failed', true);
    } finally {
      setUploadingPhoto(false);
    }
  }

  function handlePinCurrentGps() {
    if (!navigator.geolocation) return show('GPS not supported on this device', true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const url = `https://maps.google.com/?q=${pos.coords.latitude.toFixed(6)},${pos.coords.longitude.toFixed(6)}`;
        setForm((prev) => ({ ...prev, maps_url: url }));
        show('Location pin captured! Click Save Changes to persist.');
      },
      () => show('Unable to get GPS location', true)
    );
  }

  async function save() {
    setBusy(true);
    const storeIsMandi = store!.store_type?.toLowerCase() === 'mandi';
    const { error } = await supabase.from('stores').update({
      owner_name: form.owner_name.trim(),
      shop_name: form.shop_name.trim(),
      phone: form.phone.trim(),
      whatsapp_number: form.whatsapp_number.trim() || form.phone.trim(),
      address: form.address.trim() || null,
      market_yard: storeIsMandi ? form.market_yard.trim() || null : null,
      gala_number: storeIsMandi ? form.gala_number.trim() || null : null,
      city: form.city.trim() || null,
      state: form.state.trim() || null,
      maps_url: form.maps_url.trim() || null,
      photo_url: form.photo_url.trim() || null,
      upi_id: form.upi_id.trim() || null,
      gstin: form.gstin.trim() || null,
      dead_stock_days: Number(form.dead_stock_days) || 10,
    }).eq('id', store!.id);
    setBusy(false);
    if (error) return show(error.message, true);
    show(storeIsMandi ? 'Pedhi profile updated!' : 'Shop profile updated!');
    await refresh();
  }

  async function handleModulesChange(next: EnabledModules) {
    const res = await updateModules(next);
    if (res.error) show(res.error, true);
    else show('Modules updated live!');
  }

  async function saveGateway() {
    setGatewaySaving(true);
    const { error } = await supabase.from('store_payment_gateways').upsert({
      store_id: store!.id,
      provider: gatewayForm.provider,
      is_enabled: gatewayForm.is_enabled,
      mode: gatewayForm.mode,
      api_base_url: gatewayForm.api_base_url.trim() || null,
      merchant_id: gatewayForm.merchant_id.trim() || null,
      api_key: gatewayForm.api_key.trim() || null,
      api_secret: gatewayForm.api_secret.trim() || null,
      webhook_secret: gatewayForm.webhook_secret.trim() || null,
    }, { onConflict: 'store_id' });
    setGatewaySaving(false);
    if (error) return show(error.message, true);
    show('Payment Gateway Settings updated');
  }

  function copyWebhookUrl() {
    void navigator.clipboard.writeText(webhookUrl);
    setWebhookCopied(true);
    setTimeout(() => setWebhookCopied(false), 1500);
  }

  function copyCode() {
    void navigator.clipboard.writeText(store!.store_code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const isMandi = store?.store_type?.toLowerCase() === 'mandi';
  const personality = getStorePersonality(store?.store_type?.toLowerCase());

  return (
    <div className="space-y-4 max-w-2xl">
      {toastNode}
      <MetricStrip>
        <MetricTile label="Store ID" value={store.store_code} icon={<Copy size={14} />} tone="slate" accentHex={personality.hex} />
        <MetricTile label="Store Type" value={TYPE_LABEL[store.store_type?.toLowerCase() || 'retail'] ?? store.store_type} icon={<ShieldCheck size={14} />} tone="teal" accentHex={personality.hex} />
        <MetricTile label="GSTIN" value={form.gstin || 'Not set'} icon={<ShieldCheck size={14} />} tone={form.gstin ? 'green' : 'amber'} accentHex={personality.hex} />
        <MetricTile label="UPI ID" value={form.upi_id || 'Not set'} icon={<CreditCard size={14} />} tone={form.upi_id ? 'green' : 'amber'} accentHex={personality.hex} />
      </MetricStrip>
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-500">Store ID (read-only)</p>
            <p className="text-xl font-bold text-slate-900 flex items-center gap-2">
              {store.store_code}
              <button onClick={copyCode} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-emerald-600">
                {copied ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />}
              </button>
            </p>
            <p className="text-[11px] text-slate-400">
              {isMandi ? 'Share this Store ID with buyers to connect' : 'Share this Store ID with suppliers or support'}
            </p>
          </div>
          <div className="text-right flex flex-col items-end gap-2">
            <div>
              <p className="text-xs font-medium text-slate-500">Store Type</p>
              <Badge tone="teal" className="mt-1">
                {TYPE_LABEL[store.store_type?.toLowerCase() || 'retail'] ?? store.store_type}
              </Badge>
            </div>
            <Button
              type="button"
              onClick={() => setCardModalOpen(true)}
              className="min-h-[48px] px-4 bg-brand text-white font-bold shadow-sm tactile-btn"
            >
              <Share2 size={16} /> {isMandi ? t('cta.shareCard') : t('cta.shareShopCard')}
            </Button>
          </div>
        </div>
      </Card>

      <DigitalPedhiCardModal open={cardModalOpen} onClose={() => setCardModalOpen(false)} store={store} />

      {isOwner ? (
        <Card className="p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-bold text-slate-900 dark:text-slate-100">
              {isMandi ? 'Pedhi Profile' : t('shop.profileTitle')}
            </h3>
            <label className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-50">
              <Upload size={14} className="text-teal-700" />
              <span>{uploadingPhoto ? 'Uploading…' : 'Upload Photo'}</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => void handlePhotoUpload(e)} disabled={uploadingPhoto} />
            </label>
          </div>

          {form.photo_url && (
            <div className="flex items-center gap-3">
              <img src={form.photo_url} alt={form.shop_name} className="h-14 w-14 rounded-xl object-cover border border-slate-200 bg-white" />
              <span className="text-xs text-slate-500">Shown on your Digital Card & buyer catalog</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><Label>Owner Name</Label><Input value={form.owner_name} onChange={(e) => setForm({ ...form, owner_name: e.target.value })} /></div>
            <div><Label>Store Name</Label><Input value={form.shop_name} onChange={(e) => setForm({ ...form, shop_name: e.target.value })} /></div>
            {isMandi && (
              <>
                <div><Label>Market Yard</Label><Input placeholder="e.g. Gultekdi Market Yard" value={form.market_yard} onChange={(e) => setForm({ ...form, market_yard: e.target.value })} /></div>
                <div><Label>Gala / Shop No.</Label><Input placeholder="e.g. Gala No. 142" value={form.gala_number} onChange={(e) => setForm({ ...form, gala_number: e.target.value })} /></div>
              </>
            )}
            <div><Label>City</Label><Input placeholder="e.g. Pune" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></div>
            <div><Label>State</Label><Input placeholder="e.g. Maharashtra" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} /></div>
            <div><Label>Mobile Number</Label><Input inputMode="numeric" maxLength={10} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '') })} /></div>
            <div><Label>WhatsApp Business No.</Label><Input inputMode="numeric" maxLength={12} value={form.whatsapp_number} onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value.replace(/\D/g, '') })} /></div>
            <div><Label>Business UPI ID</Label><Input value={form.upi_id} onChange={(e) => setForm({ ...form, upi_id: e.target.value })} placeholder={isMandi ? 'pedhi@upi' : 'shop@upi'} /></div>
            <div>
              <Label>Google Maps Pin</Label>
              <div className="flex gap-1.5">
                <Input value={form.maps_url} onChange={(e) => setForm({ ...form, maps_url: e.target.value })} placeholder="https://maps.google.com/..." />
                <Button type="button" variant="secondary" onClick={handlePinCurrentGps} title="Use current GPS location" className="shrink-0 px-2.5">
                  <MapPin size={15} />
                </Button>
              </div>
            </div>
            <div className="sm:col-span-2">
              <Label>{isMandi ? 'Full Address' : 'Shop Address'}</Label>
              <Input
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder={isMandi ? 'Mandi complex address...' : 'Shop no., street, landmark...'}
              />
            </div>
          </div>

          {/* Progressive Disclosure for Advanced/Optional Metadata */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowMoreDetails((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline py-1"
            >
              {showMoreDetails ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              {showMoreDetails ? t('cta.lessDetails') : `${t('cta.moreDetails')} (GSTIN & Alert Settings)`}
            </button>

            {showMoreDetails && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 p-3 rounded-xl bg-[#FAF9F6] dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                <div><Label>{t('pedhi.gstin')}</Label><Input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} placeholder="27AAAAA0000A1Z5" /></div>
                <div><Label>Default Dead Stock Days</Label><Input type="number" value={form.dead_stock_days} onChange={(e) => setForm({ ...form, dead_stock_days: Number(e.target.value) })} /></div>
              </div>
            )}
          </div>

          <Button className="min-h-[48px] px-5 bg-brand text-white font-bold" onClick={() => void save()} disabled={busy}>
            <Save size={16} /> {busy ? 'Saving…' : t('cta.save')}
          </Button>
        </Card>
      ) : (
        <Card className="p-4 text-sm text-slate-500">Only the owner can edit shop details.</Card>
      )}

      {isOwner && (
        <Card className="p-4 space-y-3">
          <div>
            <h3 className="font-bold text-slate-900 dark:text-slate-100">{t('modules.title')}</h3>
            <p className="text-xs text-slate-500 mt-0.5">{t('modules.subtitle')}</p>
          </div>
          <ModuleSelectorGrid modules={modules} onChange={(next) => void handleModulesChange(next)} storeType={store.store_type} />
        </Card>
      )}

      {isOwner && (
        <Card className="p-4">
          <div className="flex items-center justify-between mb-3 border-b border-slate-100 pb-2">
            <div>
              <h3 className="font-semibold text-slate-800 flex items-center gap-2">
                <CreditCard size={18} className="text-emerald-600" />
                Payment Gateway Settings
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">Configure automated UPI QR, Custom Gateways & Razorpay</p>
            </div>
            <Badge tone={gatewayForm.is_enabled ? 'green' : 'slate'}>
              {gatewayForm.is_enabled ? (gatewayForm.mode === 'live' ? 'Live' : 'Test Mode') : 'Disabled'}
            </Badge>
          </div>

          <div className="space-y-4">
            {/* Provider and Mode selection */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label>Gateway Provider</Label>
                <Select
                  value={gatewayForm.provider}
                  onChange={(e) => setGatewayForm({ ...gatewayForm, provider: e.target.value as PaymentGatewayProvider })}
                >
                  <option value="manual_upi">Manual UPI Only</option>
                  <option value="custom_upi">Custom UPI Gateway</option>
                  <option value="razorpay">Razorpay Gateway</option>
                </Select>
              </div>

              <div>
                <Label>Gateway Status</Label>
                <Select
                  value={gatewayForm.is_enabled ? '1' : '0'}
                  onChange={(e) => setGatewayForm({ ...gatewayForm, is_enabled: e.target.value === '1' })}
                >
                  <option value="1">Enabled (Active)</option>
                  <option value="0">Disabled (Manual Only)</option>
                </Select>
              </div>

              <div>
                <Label>Environment Mode</Label>
                <Select
                  value={gatewayForm.mode}
                  onChange={(e) => setGatewayForm({ ...gatewayForm, mode: e.target.value as PaymentGatewayMode })}
                  disabled={!gatewayForm.is_enabled}
                >
                  <option value="test">Test / Sandbox</option>
                  <option value="live">Production / Live</option>
                </Select>
              </div>
            </div>

            {/* Provider Specific Configuration */}
            {gatewayForm.provider === 'manual_upi' && (
              <div className="rounded-lg bg-emerald-50/70 border border-emerald-100 p-3 text-xs text-emerald-800 space-y-1">
                <p className="font-semibold flex items-center gap-1.5">
                  <QrCode size={14} /> Manual UPI Mode
                </p>
                <p>
                  Staff and Customers will pay directly to your shop UPI ID ({form.upi_id || 'store@upi'}).
                  Payments are verified manually by staff before order completion.
                </p>
              </div>
            )}

            {gatewayForm.provider === 'custom_upi' && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <ShieldCheck size={14} className="text-emerald-600" />
                  Custom Gateway API Credentials
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <Label required>API Base URL</Label>
                    <Input
                      placeholder="https://api.custom-gateway.com"
                      value={gatewayForm.api_base_url}
                      onChange={(e) => setGatewayForm({ ...gatewayForm, api_base_url: e.target.value })}
                    />
                    <p className="text-[11px] text-slate-400 mt-1">Leave empty to use standardized NPCI direct dynamic UPI QR</p>
                  </div>

                  <div>
                    <Label required>Merchant ID / UPI VPA</Label>
                    <Input
                      placeholder="merchant123 or merchant@bank"
                      value={gatewayForm.merchant_id}
                      onChange={(e) => setGatewayForm({ ...gatewayForm, merchant_id: e.target.value })}
                    />
                  </div>

                  <div>
                    <Label>API Key</Label>
                    <Input
                      placeholder="key_live_..."
                      value={gatewayForm.api_key}
                      onChange={(e) => setGatewayForm({ ...gatewayForm, api_key: e.target.value })}
                    />
                  </div>

                  <div>
                    <Label>API Secret (Server-side Only)</Label>
                    <div className="relative">
                      <Input
                        type={showApiSecret ? 'text' : 'password'}
                        placeholder="••••••••••••"
                        value={gatewayForm.api_secret}
                        onChange={(e) => setGatewayForm({ ...gatewayForm, api_secret: e.target.value })}
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiSecret(!showApiSecret)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                      >
                        {showApiSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <Label>Webhook Secret</Label>
                    <div className="relative">
                      <Input
                        type={showWebhookSecret ? 'text' : 'password'}
                        placeholder="••••••••••••"
                        value={gatewayForm.webhook_secret}
                        onChange={(e) => setGatewayForm({ ...gatewayForm, webhook_secret: e.target.value })}
                      />
                      <button
                        type="button"
                        onClick={() => setShowWebhookSecret(!showWebhookSecret)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                      >
                        {showWebhookSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {gatewayForm.provider === 'razorpay' && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <ShieldCheck size={14} className="text-emerald-600" />
                  Razorpay API Credentials
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label required>Razorpay Key ID</Label>
                    <Input
                      placeholder="rzp_test_... or rzp_live_..."
                      value={gatewayForm.api_key}
                      onChange={(e) => setGatewayForm({ ...gatewayForm, api_key: e.target.value })}
                    />
                  </div>

                  <div>
                    <Label required>Razorpay Key Secret (Server-side Only)</Label>
                    <div className="relative">
                      <Input
                        type={showApiSecret ? 'text' : 'password'}
                        placeholder="••••••••••••"
                        value={gatewayForm.api_secret}
                        onChange={(e) => setGatewayForm({ ...gatewayForm, api_secret: e.target.value })}
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiSecret(!showApiSecret)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                      >
                        {showApiSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <Label>Webhook Secret</Label>
                    <div className="relative">
                      <Input
                        type={showWebhookSecret ? 'text' : 'password'}
                        placeholder="••••••••••••"
                        value={gatewayForm.webhook_secret}
                        onChange={(e) => setGatewayForm({ ...gatewayForm, webhook_secret: e.target.value })}
                      />
                      <button
                        type="button"
                        onClick={() => setShowWebhookSecret(!showWebhookSecret)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                      >
                        {showWebhookSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Read-only Webhook URL */}
            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-1.5">
              <Label>Webhook Callback URL (Paste in your Gateway Dashboard)</Label>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={webhookUrl}
                  className="w-full text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 text-slate-600 truncate"
                />
                <Button variant="secondary" className="!py-2 !px-3 shrink-0 text-xs" onClick={copyWebhookUrl}>
                  {webhookCopied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  {webhookCopied ? 'Copied' : 'Copy'}
                </Button>
              </div>
              <p className="text-[11px] text-slate-400">Receives instant confirmation for UPI QR and payment links.</p>
            </div>

            <Button onClick={saveGateway} disabled={gatewaySaving}>
              <Save size={15} /> {gatewaySaving ? 'Saving…' : 'Save Gateway Settings'}
            </Button>
          </div>
        </Card>
      )}

      <Card className="p-4">
        <h3 className="font-semibold text-slate-800 dark:text-slate-100 mb-3">Language</h3>
        <LanguageSwitcher />
      </Card>

      <Card className="p-4">
        <h3 className="font-semibold text-slate-800 dark:text-slate-100 mb-2">Your Account</h3>
        <p className="text-sm text-slate-500">{user.name} · +91 {user.phone} · {user.role === 'owner' ? 'Owner' : 'Staff'}</p>
        <p className="text-xs text-slate-400 mt-1">Logged in with mobile number + password</p>
      </Card>

      {isOwner && (
        <Card className="p-4 border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={18} className="text-rose-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-sm text-rose-800 dark:text-rose-300">Danger Zone</h3>
              <p className="text-xs text-rose-700/80 dark:text-rose-400/80 mt-0.5">
                Permanently delete this store, all orders, inventory, ledger entries, staff accounts, and login credentials. Your phone number can be re-registered immediately afterwards.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="danger"
            onClick={() => {
              setConfirmStoreName('');
              setDeleteModalOpen(true);
            }}
            className="min-h-[48px] font-bold"
          >
            <Trash2 size={16} /> Delete Store Permanently
          </Button>
        </Card>
      )}

      <Modal
        open={deleteModalOpen}
        onClose={() => !deletingStore && setDeleteModalOpen(false)}
        title="Delete Store Permanently"
        size="md"
      >
        <div className="space-y-4">
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3 text-xs text-rose-800 dark:text-rose-300 leading-relaxed">
            This action is <strong>irreversible</strong>. All orders, inventory, khata ledger,{isMandi ? ' dispatches, cash handovers,' : ''} staff, and owner auth login accounts for{' '}
            <strong>{store.shop_name}</strong> will be permanently erased.
          </div>

          <div>
            <Label required>Type exact store name to confirm: {store.shop_name}</Label>
            <Input
              value={confirmStoreName}
              onChange={(e) => setConfirmStoreName(e.target.value)}
              placeholder={store.shop_name}
              disabled={deletingStore}
            />
          </div>

          <div className="flex gap-2 justify-end pt-1">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setDeleteModalOpen(false)}
              disabled={deletingStore}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={deletingStore || confirmStoreName.trim() !== store.shop_name.trim()}
              onClick={async () => {
                setDeletingStore(true);
                try {
                  const { error: rpcErr } = await supabase.rpc('delete_store_permanently', {
                    p_store_id: store.id,
                  });
                  if (rpcErr) throw rpcErr;
                  try {
                    await supabase.auth.signOut({ scope: 'local' });
                  } catch {
                    // ignore if auth session was already removed server-side
                  }
                  await signOut().catch(() => {});
                  try {
                    localStorage.clear();
                  } catch {
                    // ignore
                  }
                  window.location.href = '/login';
                } catch (err: unknown) {
                  setDeletingStore(false);
                  show((err as Error).message || 'Could not delete store permanently', true);
                }
              }}
            >
              <Trash2 size={15} /> {deletingStore ? 'Deleting Everything…' : 'Confirm Permanent Delete'}
            </Button>
          </div>
        </div>
      </Modal>

      <LegalFooter className="pt-2" />
    </div>
  );
}
