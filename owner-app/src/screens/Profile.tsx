import { useEffect, useState } from 'react';
import {
  Copy, Check, Save, CreditCard, ShieldCheck, Eye, EyeOff, QrCode,
  ChevronDown, ChevronUp, Upload, MapPin, Share2, Trash2, AlertTriangle, LockKeyhole,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useLanguage } from '@/context/LanguageContext';
import { supabase } from '@/lib/supabase';
import { Button, Input, Label, Card, Badge, MetricTile, MetricStrip, StatusPill, Modal, useToast, Select } from '@/components/ui';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { DigitalPedhiCardModal } from '@/components/DigitalPedhiCardModal';
import { LegalFooter } from '@/components/LegalPages';
import type { PaymentGatewayProvider, PaymentGatewayMode } from '@/lib/types';
import { getStorePersonality } from '@/lib/storeTheme';
import type { PageKey } from '@/components/Shell';

const TYPE_LABEL: Record<string, string> = {
  retail: 'Retail',
  wholesale: 'Wholesale',
  mix: 'Hybrid',
  hybrid: 'Hybrid',
  mandi: 'Distributor',
};

export default function Profile({ setPage }: { setPage: (page: PageKey) => void }) {
  const { store, user, isOwner, refresh, signOut } = useApp();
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
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showAccountPassword, setShowAccountPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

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
        show('Store photo updated!');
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
    show('Store profile updated!');
    await refresh();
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

  async function saveAccountPassword() {
    if (newPassword.length < 8) return show('Use a password with at least 8 characters.', true);
    if (newPassword !== confirmPassword) return show('The passwords do not match.', true);

    setSavingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword('');
      setConfirmPassword('');
      show('Password set. OTP sign-in will keep working.');
    } catch (err: unknown) {
      show((err as Error).message || 'Could not update the password.', true);
    } finally {
      setSavingPassword(false);
    }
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
        <MetricTile label={t('profile.storeId')} value={store.store_code} raw icon={<Copy size={14} />} tone="slate" accentHex={personality.hex} />
        <MetricTile label={t('profile.storeType')} value={TYPE_LABEL[store.store_type?.toLowerCase() || 'retail'] ?? store.store_type} raw icon={<ShieldCheck size={14} />} tone="teal" accentHex={personality.hex} />
        <MetricTile label={t('profile.gstin')} value={form.gstin || t('profile.notSet')} raw icon={<ShieldCheck size={14} />} tone={form.gstin ? 'green' : 'amber'} accentHex={personality.hex} />
        <MetricTile label={t('profile.upiId')} value={form.upi_id || t('profile.notSet')} raw icon={<CreditCard size={14} />} tone={form.upi_id ? 'green' : 'amber'} accentHex={personality.hex} />
      </MetricStrip>
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t('profile.storeIdReadonly')}</p>
            <p className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              {store.store_code}
              <button onClick={copyCode} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-emerald-600">
                {copied ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />}
              </button>
            </p>
            <p className="text-[11px] text-slate-400">
              {isMandi ? t('profile.shareMandiHint') : t('profile.shareSupportHint')}
            </p>
          </div>
          <div className="text-right flex flex-col items-end gap-2">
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

      {isOwner && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">Backup &amp; Export</h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Download a complete Excel copy or connect your own Google Sheet.</p>
          </div>
          <Button variant="secondary" onClick={() => setPage('backup')}>Open Backup &amp; Export</Button>
        </Card>
      )}

      {isOwner ? (
        <Card className="p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-bold text-slate-900 dark:text-slate-100">
              {t('shop.profileTitle')}
            </h3>
            <label className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
              <Upload size={14} className="text-teal-700 dark:text-teal-400" />
              <span>{uploadingPhoto ? t('profile.uploading') : t('profile.uploadPhoto')}</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => void handlePhotoUpload(e)} disabled={uploadingPhoto} />
            </label>
          </div>

          {form.photo_url && (
            <div className="flex items-center gap-3">
              <img src={form.photo_url} alt={form.shop_name} className="h-14 w-14 rounded-xl object-cover border border-slate-200 dark:border-slate-700 bg-white" />
              <span className="text-xs text-slate-500 dark:text-slate-400">{t('profile.photoHint')}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><Label>{t('profile.ownerName')}</Label><Input value={form.owner_name} onChange={(e) => setForm({ ...form, owner_name: e.target.value })} /></div>
            <div><Label>{t('profile.storeName')}</Label><Input value={form.shop_name} onChange={(e) => setForm({ ...form, shop_name: e.target.value })} /></div>
            {isMandi && (
              <>
                <div><Label>{t('pedhi.marketYard')}</Label><Input placeholder="e.g. Central Wholesale Market" value={form.market_yard} onChange={(e) => setForm({ ...form, market_yard: e.target.value })} /></div>
                <div><Label>{t('pedhi.galaNumber')}</Label><Input placeholder="e.g. Unit No. 142" value={form.gala_number} onChange={(e) => setForm({ ...form, gala_number: e.target.value })} /></div>
              </>
            )}
            <div><Label>{t('profile.city')}</Label><Input placeholder="e.g. Pune" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></div>
            <div><Label>{t('profile.state')}</Label><Input placeholder="e.g. Maharashtra" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} /></div>
            <div><Label>{t('profile.mobileNumber')}</Label><Input inputMode="numeric" maxLength={10} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '') })} /></div>
            <div><Label>{t('profile.whatsappNo')}</Label><Input inputMode="numeric" maxLength={12} value={form.whatsapp_number} onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value.replace(/\D/g, '') })} /></div>
            <div><Label>{t('profile.businessUpi')}</Label><Input value={form.upi_id} onChange={(e) => setForm({ ...form, upi_id: e.target.value })} placeholder="store@upi" /></div>
            <div>
              <Label>{t('profile.mapsPin')}</Label>
              <div className="flex gap-1.5">
                <Input value={form.maps_url} onChange={(e) => setForm({ ...form, maps_url: e.target.value })} placeholder="https://maps.google.com/..." />
                <Button type="button" variant="secondary" onClick={handlePinCurrentGps} title="Use current GPS location" className="shrink-0 px-2.5">
                  <MapPin size={15} />
                </Button>
              </div>
            </div>
            <div className="sm:col-span-2">
              <Label>{isMandi ? t('profile.fullAddress') : t('profile.shopAddress')}</Label>
              <Input
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder={isMandi ? 'Warehouse / complex address...' : 'Unit no., street, landmark...'}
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
              {showMoreDetails ? t('cta.lessDetails') : `${t('cta.moreDetails')} (${t('profile.moreGstinHint')})`}
            </button>

            {showMoreDetails && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 p-3 rounded-xl bg-[#FAF9F6] dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                <div><Label>{t('pedhi.gstin')}</Label><Input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} placeholder="27AAAAA0000A1Z5" /></div>
                <div><Label>{t('profile.deadStockDays')}</Label><Input type="number" value={form.dead_stock_days} onChange={(e) => setForm({ ...form, dead_stock_days: Number(e.target.value) })} /></div>
              </div>
            )}
          </div>

          <Button className="min-h-[48px] px-5 bg-brand text-white font-bold" onClick={() => void save()} disabled={busy}>
            <Save size={16} /> {busy ? t('cta.saving') : t('cta.save')}
          </Button>
        </Card>
      ) : (
        <Card className="p-4 text-sm text-slate-500 dark:text-slate-400">{t('profile.ownerOnlyEdit')}</Card>
      )}

      {isOwner && (
        <Card className="p-4 space-y-3">
          <div className="flex items-start gap-3">
            <LockKeyhole size={18} className="mt-0.5 text-emerald-600" />
            <div>
              <h3 className="font-semibold text-slate-800 dark:text-slate-100">Optional sign-in password</h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                OTP sign-in stays available. Add a password only if you want an extra way to sign in.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>New password</Label>
              <div className="relative">
                <Input
                  type={showAccountPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="pr-11"
                  placeholder="At least 8 characters"
                />
                <button
                  type="button"
                  aria-label={showAccountPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowAccountPassword((value) => !value)}
                  className="absolute inset-y-0 right-2 inline-flex items-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showAccountPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <div>
              <Label>Confirm password</Label>
              <Input
                type={showAccountPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
              />
            </div>
          </div>
          <div>
            <Button onClick={() => void saveAccountPassword()} disabled={savingPassword || !newPassword || !confirmPassword}>
              <LockKeyhole size={15} /> {savingPassword ? 'Saving…' : 'Set password'}
            </Button>
          </div>
        </Card>
      )}

      {isOwner && (
        <Card className="p-4">
          <div className="flex items-center justify-between mb-3 border-b border-slate-100 dark:border-slate-800 pb-2">
            <div>
              <h3 className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <CreditCard size={18} className="text-emerald-600" />
                {t('profile.gatewayTitle')}
              </h3>
            </div>
            <Badge tone={gatewayForm.is_enabled ? 'green' : 'slate'}>
              {gatewayForm.is_enabled ? (gatewayForm.mode === 'live' ? t('profile.gatewayEnabled') : t('profile.gatewayTest')) : t('profile.gatewayDisabled')}
            </Badge>
          </div>

          <div className="space-y-4">
            {/* Provider and Mode selection */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label>{t('profile.gatewayProvider')}</Label>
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
                <Label>{t('profile.gatewayTitle')}</Label>
                <Select
                  value={gatewayForm.is_enabled ? '1' : '0'}
                  onChange={(e) => setGatewayForm({ ...gatewayForm, is_enabled: e.target.value === '1' })}
                >
                  <option value="1">Enabled (Active)</option>
                  <option value="0">Disabled (Manual Only)</option>
                </Select>
              </div>

              <div>
                <Label>{t('profile.gatewayMode')}</Label>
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
              <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-800/60 p-3 text-xs text-emerald-800 dark:text-emerald-200 space-y-1">
                <p className="font-semibold flex items-center gap-1.5">
                  <QrCode size={14} /> {t('profile.manualUpiTitle')}
                </p>
                <p>
                  {t('profile.manualUpiDesc').replace('{upi}', form.upi_id || 'store@upi')}
                </p>
              </div>
            )}

            {gatewayForm.provider === 'custom_upi' && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <ShieldCheck size={14} className="text-emerald-600 dark:text-emerald-400" />
                  {t('profile.customCreds')}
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
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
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
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
                      >
                        {showWebhookSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {gatewayForm.provider === 'razorpay' && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <ShieldCheck size={14} className="text-emerald-600 dark:text-emerald-400" />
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
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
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
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
                      >
                        {showWebhookSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Read-only Webhook URL */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1.5">
              <Label>{t('profile.webhookLabel')}</Label>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={webhookUrl}
                  className="w-full text-xs font-mono bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-600 dark:text-slate-300 truncate"
                />
                <Button variant="secondary" className="!py-2 !px-3 shrink-0 text-xs" onClick={copyWebhookUrl}>
                  {webhookCopied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  {webhookCopied ? t('cta.copied') : t('cta.copy')}
                </Button>
              </div>
              <p className="text-[11px] text-slate-400">{t('profile.webhookHint')}</p>
            </div>

            <Button onClick={saveGateway} disabled={gatewaySaving}>
              <Save size={15} /> {gatewaySaving ? t('cta.saving') : t('profile.saveGateway')}
            </Button>
          </div>
        </Card>
      )}

      <Card className="p-4">
        <h3 className="font-semibold text-slate-800 dark:text-slate-100 mb-3">{t('profile.language')}</h3>
        <LanguageSwitcher />
      </Card>

      <Card className="p-4">
        <h3 className="font-semibold text-slate-800 dark:text-slate-100 mb-2">{t('profile.yourAccount')}</h3>
        <p className="text-sm text-slate-500 dark:text-slate-400">{user.name} · +91 {user.phone} · {user.role === 'owner' ? t('profile.owner') : t('profile.staff')}</p>
        <p className="text-xs text-slate-400 mt-1">{t('profile.loginMethod')}</p>
      </Card>

      {isOwner && (
        <Card className="p-4 border-red-500/25 bg-red-500/[0.03] dark:bg-red-950/15 space-y-3">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 rounded-lg border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
              <AlertTriangle size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t('profile.dangerZone')}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                {t('profile.dangerDesc')}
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
            className="min-h-[42px] px-4 text-xs font-semibold"
          >
            <Trash2 size={15} /> {t('profile.deleteStore')}
          </Button>
        </Card>
      )}

      <Modal
        open={deleteModalOpen}
        onClose={() => !deletingStore && setDeleteModalOpen(false)}
        title="Delete Store Permanently"
      >
        <div className="space-y-4">
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3 text-xs text-rose-800 dark:text-rose-300 leading-relaxed">
            This action is <strong>irreversible</strong>. All orders, inventory, ledger,{isMandi ? ' dispatches, cash handovers,' : ''} staff, and owner auth login accounts for{' '}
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
