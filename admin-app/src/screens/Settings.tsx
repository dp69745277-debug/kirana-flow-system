import React, { useState, useEffect } from 'react';
import {
  Save,
  RefreshCw,
  Palette,
  Upload,
  Store as StoreIcon,
  Wrench,
  ShieldAlert,
  ShoppingBag,
  Clock,
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  Smartphone,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAdminAuth } from '@/context/AdminAuthContext';
import { useBrand } from '@/context/BrandContext';
import { DefaultModulesCard } from '@/components/DefaultModulesCard';
import { DatabaseBackupCleanup } from '@/components/DatabaseBackupCleanup';
import { GeminiApiKeyCard } from '@/components/GeminiApiKeyCard';
import { AdminsScreen } from '@/screens/Admins';
import type { OtpProvider } from '@/lib/types';
import {
  Card,
  Button,
  Input,
  Label,
  Select,
  Textarea,
  Badge,
  ClickSpark,
  useToast,
} from '@/components/ui';

type SystemSubTab = 'brand_maintenance' | 'admins';

export const SettingsScreen: React.FC = () => {
  const { toast } = useToast();
  const { isSuperAdmin } = useAdminAuth();
  const { refreshBrand } = useBrand();

  const [subTab, setSubTab] = useState<SystemSubTab>('brand_maintenance');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishingMaint, setPublishingMaint] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  // White-label Branding state
  const [id, setId] = useState<string>('');
  const [appName, setAppName] = useState('VyaparFlow');
  const [tagline, setTagline] = useState('Smart B2B & Wholesale Trade Platform');
  const [logoUrl, setLogoUrl] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#0F766E');
  const [accentColor, setAccentColor] = useState('#D97706');
  const [supportPhone, setSupportPhone] = useState('9876543210');
  const [supportWhatsapp, setSupportWhatsapp] = useState('9876543210');
  const [supportEmail, setSupportEmail] = useState('support@vyaparflow.in');
  const [officeAddress, setOfficeAddress] = useState('Wholesale Market Hub, Office No. 12, Maharashtra, India');
  const [defaultTrialDays, setDefaultTrialDays] = useState(7);

  // Web Maintenance Mode state
  const [maintenanceOwner, setMaintenanceOwner] = useState(false);
  const [maintenanceCustomer, setMaintenanceCustomer] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState(
    'We are upgrading our servers to make your billing & wholesale experience even faster. All your data is 100% safe!'
  );
  const [maintenanceEta, setMaintenanceEta] = useState('30 mins');

  // OTP Gateway Settings state (API key stays write-only; never pulled to client)
  const [otpProvider, setOtpProvider] = useState<OtpProvider>('dev');
  const [otpGatewayUrl, setOtpGatewayUrl] = useState('');
  const [otpGatewayApiKey, setOtpGatewayApiKey] = useState('');
  const [showOtpApiKey, setShowOtpApiKey] = useState(false);
  const [hasOtpApiKey, setHasOtpApiKey] = useState(false);
  const [otpApiKeyHint, setOtpApiKeyHint] = useState<string | null>(null);
  const [clearOtpKey, setClearOtpKey] = useState(false);
  const [savingOtp, setSavingOtp] = useState(false);

  const fetchSettings = async () => {
    try {
      setLoading(true);
      const [settingsRes, otpRes] = await Promise.all([
        supabase
          .from('platform_settings')
          .select(
            'id, app_name, brand_name, tagline, logo_url, primary_color, accent_color, support_phone, support_whatsapp, support_email, office_address, default_trial_days, maintenance_owner, maintenance_customer, maintenance_message, maintenance_eta, updated_at'
          )
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase.rpc('admin_get_otp_settings'),
      ]);

      const { data, error } = settingsRes;
      if (error && error.code !== 'PGRST116') throw error;

      if (data) {
        setId(data.id);
        setAppName(data.app_name || data.brand_name || 'VyaparFlow');
        setTagline(data.tagline || 'Smart B2B & Wholesale Trade Platform');
        setLogoUrl(data.logo_url || '');
        setPrimaryColor(data.primary_color || '#0F766E');
        setAccentColor(data.accent_color || '#D97706');
        setSupportPhone(data.support_phone || '9876543210');
        setSupportWhatsapp(data.support_whatsapp || '9876543210');
        setSupportEmail(data.support_email || 'support@vyaparflow.in');
        setOfficeAddress(data.office_address || 'Wholesale Market Hub, Office No. 12, Maharashtra, India');
        setDefaultTrialDays(Number(data.default_trial_days) || 7);

        setMaintenanceOwner(Boolean(data.maintenance_owner));
        setMaintenanceCustomer(Boolean(data.maintenance_customer));
        setMaintenanceMessage(
          data.maintenance_message ||
            'We are upgrading our servers to make your billing & wholesale experience even faster. All your data is 100% safe!'
        );
        setMaintenanceEta(data.maintenance_eta || '30 mins');
      }

      if (!otpRes.error && otpRes.data && typeof otpRes.data === 'object') {
        const cfg = otpRes.data as {
          settings_id?: string | null;
          otp_provider?: string | null;
          otp_gateway_url?: string | null;
          has_api_key?: boolean;
          api_key_hint?: string | null;
        };
        if (cfg.settings_id) setId(cfg.settings_id);
        const prov = cfg.otp_provider;
        setOtpProvider(
          prov === 'sms_gateway' || prov === 'whatsapp_cloud' ? prov : 'dev'
        );
        setOtpGatewayUrl(cfg.otp_gateway_url || '');
        setHasOtpApiKey(Boolean(cfg.has_api_key));
        setOtpApiKeyHint(cfg.api_key_hint || null);
        setOtpGatewayApiKey('');
        setClearOtpKey(false);
      }
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to load platform settings', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchSettings();
  }, []);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isSuperAdmin) {
      toast('Only Super Admin can upload platform logo', 'error');
      return;
    }
    try {
      setUploadingLogo(true);
      const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
      const path = `platform/logo-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('pedhi-assets').upload(path, file, { upsert: true });
      if (upErr) throw upErr;
      const { data: urlData } = supabase.storage.from('pedhi-assets').getPublicUrl(path);
      if (urlData?.publicUrl) {
        setLogoUrl(urlData.publicUrl);
        toast('Logo uploaded! Click Save to publish live.', 'success');
      }
    } catch (err: unknown) {
      toast((err as Error).message || 'Logo upload failed', 'error');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handlePublishMaintenance = async (
    nextOwner = maintenanceOwner,
    nextCustomer = maintenanceCustomer
  ) => {
    if (!isSuperAdmin) {
      toast('Only Super Admin can toggle Web Maintenance Mode', 'error');
      return;
    }
    try {
      setPublishingMaint(true);
      const payload = {
        maintenance_owner: nextOwner,
        maintenance_customer: nextCustomer,
        maintenance_message:
          maintenanceMessage.trim() ||
          'We are upgrading our servers to make your billing & wholesale experience even faster. All your data is 100% safe!',
        maintenance_eta: maintenanceEta.trim() || null,
        updated_at: new Date().toISOString(),
      };

      const res = id
        ? await supabase.from('platform_settings').update(payload).eq('id', id).select('id').single()
        : await supabase.from('platform_settings').insert(payload).select('id').single();

      if (res.error) throw res.error;
      if (res.data?.id) setId(res.data.id);

      await refreshBrand();
      toast(
        nextOwner || nextCustomer
          ? 'Maintenance Mode updated live across target apps!'
          : 'All apps are back online live!',
        'success'
      );
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to update maintenance state', 'error');
    } finally {
      setPublishingMaint(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      toast('Only Super Admin (is_super_admin = true) can modify system settings', 'error');
      return;
    }
    try {
      setSaving(true);

      const cleanAppName = (appName || 'VyaparFlow').trim();
      const payload = {
        app_name: cleanAppName,
        brand_name: cleanAppName,
        tagline: tagline.trim() || 'Smart B2B & Wholesale Trade Platform',
        logo_url: logoUrl.trim() || null,
        primary_color: primaryColor || '#0F766E',
        accent_color: accentColor || '#D97706',
        support_phone: supportPhone.trim(),
        support_whatsapp: supportWhatsapp.trim(),
        support_email: supportEmail.trim() || 'support@vyaparflow.in',
        office_address: officeAddress.trim() || 'Wholesale Market Hub, Office No. 12, Maharashtra, India',
        default_trial_days: Math.max(1, Number(defaultTrialDays) || 7),
        maintenance_owner: maintenanceOwner,
        maintenance_customer: maintenanceCustomer,
        maintenance_message:
          maintenanceMessage.trim() ||
          'We are upgrading our servers to make your billing & wholesale experience even faster. All your data is 100% safe!',
        maintenance_eta: maintenanceEta.trim() || null,
        updated_at: new Date().toISOString(),
      };

      const res = id
        ? await supabase.from('platform_settings').update(payload).eq('id', id).select('id').single()
        : await supabase.from('platform_settings').insert(payload).select('id').single();

      if (res.error) throw res.error;

      if (res.data?.id) setId(res.data.id);
      await refreshBrand();
      toast('Platform branding & maintenance controls published live!', 'success');
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to save system settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveOtpSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      toast('Only Super Admin can update OTP Gateway Settings', 'error');
      return;
    }

    const cleanUrl = otpGatewayUrl.trim();
    if (otpProvider === 'sms_gateway' && !/^https?:\/\/.+/i.test(cleanUrl)) {
      toast('Enter a valid http:// or https:// Gateway Endpoint URL for SMS Gateway', 'error');
      return;
    }
    if (otpProvider === 'whatsapp_cloud' && cleanUrl && !/^https?:\/\/.+/i.test(cleanUrl)) {
      toast('Enter a valid https:// WhatsApp Cloud API endpoint URL', 'error');
      return;
    }

    try {
      setSavingOtp(true);
      const { data, error } = await supabase.rpc('admin_save_otp_settings', {
        p_otp_provider: otpProvider,
        p_otp_gateway_url: cleanUrl || null,
        p_otp_gateway_api_key: otpGatewayApiKey.trim() || null,
        p_clear_api_key: clearOtpKey && !otpGatewayApiKey.trim(),
      });

      if (error) throw error;

      if (data && typeof data === 'object') {
        const cfg = data as {
          settings_id?: string | null;
          otp_provider?: string | null;
          otp_gateway_url?: string | null;
          has_api_key?: boolean;
          api_key_hint?: string | null;
        };
        if (cfg.settings_id) setId(cfg.settings_id);
        setOtpProvider(
          cfg.otp_provider === 'sms_gateway' || cfg.otp_provider === 'whatsapp_cloud'
            ? cfg.otp_provider
            : 'dev'
        );
        setOtpGatewayUrl(cfg.otp_gateway_url || '');
        setHasOtpApiKey(Boolean(cfg.has_api_key));
        setOtpApiKeyHint(cfg.api_key_hint || null);
      }

      setOtpGatewayApiKey('');
      setClearOtpKey(false);
      setShowOtpApiKey(false);
      toast('OTP Gateway settings saved securely!', 'success');
    } catch (err: unknown) {
      toast((err as Error).message || 'Failed to save OTP settings', 'error');
    } finally {
      setSavingOtp(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      {/* Header Bar + Sub-Tab Pills */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <span>Settings</span>
            <Badge variant={maintenanceOwner || maintenanceCustomer ? 'amber' : 'emerald'} size="sm">
              {maintenanceOwner || maintenanceCustomer ? 'Maintenance ON' : 'All Apps Online'}
            </Badge>
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setSubTab('brand_maintenance')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                subTab === 'brand_maintenance'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Brand &amp; Maintenance
            </button>
            <button
              type="button"
              onClick={() => setSubTab('admins')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors inline-flex items-center gap-1.5 ${
                subTab === 'admins'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Platform Admins
            </button>
          </div>

          {subTab === 'brand_maintenance' && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void fetchSettings()}
              loading={loading}
              icon={<RefreshCw className="w-3.5 h-3.5" />}
            >
              Refresh
            </Button>
          )}
        </div>
      </div>

      {subTab === 'admins' ? (
        <AdminsScreen />
      ) : (
        <div className="space-y-6">
        <form onSubmit={handleSave} className="space-y-6">
          {/* 1. Live Web Maintenance Mode */}
          <Card className="p-5 sm:p-6 space-y-4 border-amber-200/80 dark:border-amber-900/50">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center">
                  <Wrench className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Maintenance Mode
                  </h2>
                </div>
              </div>

              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                <ShieldCheck className="w-3.5 h-3.5" />
                Super Admin Always Stays Online
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Owner / Staff Toggle */}
              <div
                className={`p-4 rounded-2xl border flex items-center justify-between gap-3 transition-colors ${
                  maintenanceOwner
                    ? 'bg-amber-50/80 border-amber-300 dark:bg-amber-950/40 dark:border-amber-700'
                    : 'bg-slate-50/70 border-slate-200 dark:bg-slate-800/40 dark:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                    <StoreIcon className={`w-5 h-5 ${maintenanceOwner ? 'text-amber-600' : 'text-emerald-600'}`} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      Owner &amp; Staff Web App
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {maintenanceOwner ? 'Locked — showing maintenance notice' : 'Online — normal store operations'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={maintenanceOwner}
                  onClick={() => {
                    const next = !maintenanceOwner;
                    setMaintenanceOwner(next);
                    void handlePublishMaintenance(next, maintenanceCustomer);
                  }}
                  disabled={publishingMaint}
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                    maintenanceOwner ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow transition ${
                      maintenanceOwner ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Customer Storefront Toggle */}
              <div
                className={`p-4 rounded-2xl border flex items-center justify-between gap-3 transition-colors ${
                  maintenanceCustomer
                    ? 'bg-amber-50/80 border-amber-300 dark:bg-amber-950/40 dark:border-amber-700'
                    : 'bg-slate-50/70 border-slate-200 dark:bg-slate-800/40 dark:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                    <ShoppingBag className={`w-5 h-5 ${maintenanceCustomer ? 'text-amber-600' : 'text-emerald-600'}`} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      Customer Storefront App
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {maintenanceCustomer ? 'Locked — showing maintenance notice' : 'Online — buyer ordering open'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={maintenanceCustomer}
                  onClick={() => {
                    const next = !maintenanceCustomer;
                    setMaintenanceCustomer(next);
                    void handlePublishMaintenance(maintenanceOwner, next);
                  }}
                  disabled={publishingMaint}
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                    maintenanceCustomer ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow transition ${
                      maintenanceCustomer ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <Label>Maintenance Message</Label>
                <Textarea
                  rows={2}
                  value={maintenanceMessage}
                  onChange={(e) => setMaintenanceMessage(e.target.value)}
                  placeholder="Enter a clear, reassuring message explaining why the portal is paused..."
                />
              </div>
              <div>
                <Label className="flex items-center gap-1">
                  <Clock className="w-3 h-3 text-slate-400" /> Estimated Back Time (ETA)
                </Label>
                <Input
                  value={maintenanceEta}
                  onChange={(e) => setMaintenanceEta(e.target.value)}
                  placeholder="e.g. 30 mins or 6:00 PM IST"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2 w-full"
                  loading={publishingMaint}
                  onClick={() => void handlePublishMaintenance(maintenanceOwner, maintenanceCustomer)}
                >
                  Update Message &amp; ETA Live
                </Button>
              </div>
            </div>
          </Card>

          {/* 2. Platform White-Label Branding */}
          <Card className="p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Palette className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Platform Branding
                  </h2>
                </div>
              </div>
              <Badge variant={isSuperAdmin ? 'emerald' : 'amber'} size="xs">
                {isSuperAdmin ? 'Super Admin Live' : 'Read-Only'}
              </Badge>
            </div>

            {/* Live Preview Strip */}
            <div
              className="rounded-2xl p-4 text-white flex items-center justify-between gap-3 shadow-sm"
              style={{ background: `linear-gradient(135deg, ${primaryColor}, #064e3b)` }}
            >
              <div className="flex items-center gap-3 min-w-0">
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt={appName}
                    className="w-11 h-11 rounded-xl object-cover bg-white border border-white/30"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                    <StoreIcon className="w-5 h-5" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-base font-extrabold truncate">{appName || 'VyaparFlow'}</div>
                  <div className="text-xs text-white/80 truncate">{tagline}</div>
                </div>
              </div>
              <span
                className="px-2.5 py-1 rounded-full text-[11px] font-bold text-slate-950 shrink-0"
                style={{ backgroundColor: accentColor }}
              >
                Accent Preview
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label required>Platform App Name</Label>
                <Input
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  placeholder="e.g. VyaparFlow"
                  required
                />
              </div>
              <div>
                <Label>Tagline</Label>
                <Input
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder="Smart B2B & Wholesale Trade Platform"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <Label>Primary Theme Color</Label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="h-10 w-12 rounded-lg border border-slate-200 cursor-pointer bg-white"
                  />
                  <Input
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>
              <div>
                <Label>Accent Color</Label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="h-10 w-12 rounded-lg border border-slate-200 cursor-pointer bg-white"
                  />
                  <Input
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="font-mono"
                  />
                </div>
              </div>
              <div>
                <Label>Platform Logo (Storage)</Label>
                <label className="min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center gap-2 text-xs font-bold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                  <Upload className="w-3.5 h-3.5 text-teal-600" />
                  <span>{uploadingLogo ? 'Uploading...' : 'Upload Logo Image'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleLogoUpload}
                    disabled={uploadingLogo}
                  />
                </label>
              </div>
            </div>

            <div>
              <Label>Logo Image URL (Optional)</Label>
              <Input
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://... or auto-filled after upload"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>
                <Label required>Support Phone</Label>
                <Input value={supportPhone} onChange={(e) => setSupportPhone(e.target.value)} required />
              </div>
              <div>
                <Label required>Support WhatsApp Number</Label>
                <Input value={supportWhatsapp} onChange={(e) => setSupportWhatsapp(e.target.value)} required />
              </div>
              <div>
                <Label required>Support &amp; Grievance Email</Label>
                <Input
                  type="email"
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                  placeholder="support@vyaparflow.in"
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <Label>Registered Operating Address (For Legal &amp; Contact Page)</Label>
                <Input
                  value={officeAddress}
                  onChange={(e) => setOfficeAddress(e.target.value)}
                  placeholder="Office No., Market / Warehouse, City, State, PIN"
                />
              </div>
              <div>
                <Label required>Fallback Default Trial Days</Label>
                <Input
                  type="number"
                  min={1}
                  value={defaultTrialDays}
                  onChange={(e) => setDefaultTrialDays(Number(e.target.value))}
                  required
                />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <ClickSpark>
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={saving}
                  disabled={!isSuperAdmin}
                  icon={<Save className="w-4 h-4" />}
                >
                  Save System &amp; Brand Settings
                </Button>
              </ClickSpark>
            </div>
          </Card>
        </form>

        {/* 3. OTP Gateway Settings */}
        <form onSubmit={handleSaveOtpSettings}>
          <Card className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    OTP Gateway Settings
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Controls live server-side OTP delivery across Owner, Customer, Partner &amp; Admin portals
                  </p>
                </div>
              </div>

              <Badge
                variant={
                  otpProvider === 'sms_gateway'
                    ? 'emerald'
                    : otpProvider === 'whatsapp_cloud'
                    ? 'blue'
                    : 'amber'
                }
                size="xs"
              >
                {otpProvider === 'sms_gateway'
                  ? 'Custom SMS Gateway'
                  : otpProvider === 'whatsapp_cloud'
                  ? 'WhatsApp Cloud API'
                  : 'Dev Mode (In-App)'}
              </Badge>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <Label required>OTP Provider</Label>
                <Select
                  value={otpProvider}
                  onChange={(e) => setOtpProvider(e.target.value as OtpProvider)}
                  disabled={!isSuperAdmin}
                >
                  <option value="dev">Dev Mode (In-App)</option>
                  <option value="sms_gateway">Custom SMS Gateway</option>
                  <option value="whatsapp_cloud">WhatsApp Cloud API</option>
                </Select>
              </div>

              <div>
                <Label required={otpProvider === 'sms_gateway'}>
                  Gateway Endpoint URL
                </Label>
                <Input
                  type="url"
                  value={otpGatewayUrl}
                  onChange={(e) => setOtpGatewayUrl(e.target.value)}
                  disabled={!isSuperAdmin}
                  placeholder={
                    otpProvider === 'whatsapp_cloud'
                      ? 'https://graph.facebook.com/v21.0/PHONE_ID/messages'
                      : 'https://xxxx.trycloudflare.com/send-sms'
                  }
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                    <KeyRound className="w-3 h-3 text-slate-400" />
                    <span>Gateway API Key</span>
                  </label>
                  {hasOtpApiKey && !clearOtpKey && (
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                      Saved {otpApiKeyHint ? `(${otpApiKeyHint})` : ''}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <Input
                    type={showOtpApiKey ? 'text' : 'password'}
                    value={otpGatewayApiKey}
                    onChange={(e) => {
                      setOtpGatewayApiKey(e.target.value);
                      if (e.target.value.trim()) setClearOtpKey(false);
                    }}
                    disabled={!isSuperAdmin}
                    className="pr-10"
                    autoComplete="new-password"
                    placeholder={
                      clearOtpKey
                        ? 'Saved key will be cleared on Save'
                        : hasOtpApiKey
                        ? `Stored (${otpApiKeyHint || '••••'}) — leave blank to keep`
                        : 'Enter gateway secret / Bearer token'
                    }
                  />
                  <button
                    type="button"
                    onClick={() => setShowOtpApiKey((s) => !s)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    aria-label="Toggle API key visibility"
                  >
                    {showOtpApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {hasOtpApiKey && !otpGatewayApiKey.trim() && (
                  <button
                    type="button"
                    onClick={() => setClearOtpKey((v) => !v)}
                    className="mt-1 text-[11px] font-semibold text-slate-500 hover:text-rose-600"
                  >
                    {clearOtpKey ? 'Undo clear saved API key' : 'Clear saved API key'}
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                API keys are stored write-only inside admin-protected{' '}
                <code className="font-mono text-[10px]">platform_settings</code> and never sent to client browsers.
              </span>
              <ClickSpark>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={savingOtp}
                  disabled={!isSuperAdmin}
                  icon={<Save className="w-3.5 h-3.5" />}
                >
                  Save OTP Settings
                </Button>
              </ClickSpark>
            </div>
          </Card>
        </form>

        <GeminiApiKeyCard isSuperAdmin={isSuperAdmin} />
        <DatabaseBackupCleanup isSuperAdmin={isSuperAdmin} />

        {/* 4. Default Modules by Type */}
        <DefaultModulesCard
          settingsId={id}
          isSuperAdmin={isSuperAdmin}
          onSettingsId={(nextId) => setId(nextId)}
          onSaved={refreshBrand}
        />
        </div>
      )}
    </div>
  );
};
