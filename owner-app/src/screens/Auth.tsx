import { useEffect, useState } from 'react';
import {
  Store as StoreIcon,
  ChevronLeft,
  CheckCircle2,
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  ShoppingBag,
  Package,
  Warehouse,
  Layers,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/context/AppContext';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import { Button, Input, Label, Card, useToast, Spinner, DotGrid, BlurText } from '@/components/ui';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ThemeWipeButton } from '@/components/ThemeWipeButton';
import { ModuleSelectorGrid } from '@/components/SpringSwitch';
import { sendOtp, verifyOtp, MODE as OTP_MODE } from '@/services/otp';
import {
  DEFAULT_ENABLED_MODULES,
  defaultModulesForStoreType,
  normalizeEnabledModules,
  type EnabledModules,
  type Store,
  type StoreType,
} from '@/lib/types';
import { seedDemoData } from '@/lib/seed';

const STORE_TYPES: Array<{ value: StoreType; labelKey: string; icon: typeof StoreIcon }> = [
  { value: 'retail', labelKey: 'storeType.retail', icon: ShoppingBag },
  { value: 'wholesale', labelKey: 'storeType.wholesale', icon: Package },
  { value: 'mandi', labelKey: 'storeType.mandi', icon: Warehouse },
  { value: 'mix', labelKey: 'storeType.mix', icon: Layers },
];

export default function AuthScreen({
  onBack,
  initialMode = 'login',
}: {
  onBack?: () => void;
  initialMode?: 'login' | 'register';
}) {
  const [mode, setMode] = useState<'login' | 'register' | 'storeType' | 'modules'>(initialMode);
  const [busy, setBusy] = useState(false);
  const { show, node: toastNode } = useToast();
  const { refresh, setStore, setCompletingSignup } = useApp();
  const { brand } = useBrand();
  const { lang, t } = useLanguage();

  // Duplicate check & inline error state
  const [duplicateExists, setDuplicateExists] = useState(false);
  const [checkingDuplicate, setCheckingDuplicate] = useState(false);
  const [checkError, setCheckError] = useState('');
  const [loginError, setLoginError] = useState('');

  // OTP Dev helper state
  const [otpBanner, setOtpBanner] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpVerified, setOtpVerified] = useState(false);

  // register fields
  const [ownerName, setOwnerName] = useState('');
  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [storeType, setStoreType] = useState<StoreType>('mandi');
  const [enabledModules, setEnabledModules] = useState<EnabledModules>(DEFAULT_ENABLED_MODULES);
  const [registeredStoreId, setRegisteredStoreId] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  async function runDuplicateCheck(targetPhone: string): Promise<{ exists: boolean; error?: string }> {
    const clean = targetPhone.replace(/\D/g, '');
    if (clean.length !== 10) {
      setDuplicateExists(false);
      setCheckError('');
      return { exists: false };
    }
    setCheckingDuplicate(true);
    setCheckError('');
    try {
      const { data, error } = await supabase.rpc('check_user_exists', {
        p_email: `${clean}@kirana.app`,
        p_phone: clean,
      });
      if (error) {
        const msg = error.message || 'Could not verify mobile number availability';
        setDuplicateExists(false);
        setCheckError(msg);
        return { exists: false, error: msg };
      }
      const exists = Boolean(data);
      setDuplicateExists(exists);
      return { exists };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to check registration status';
      setDuplicateExists(false);
      setCheckError(msg);
      return { exists: false, error: msg };
    } finally {
      setCheckingDuplicate(false);
    }
  }

  // Instant duplicate account check right after 10 digits are entered during signup
  useEffect(() => {
    if (mode !== 'register') return;
    if (phone.length === 10) {
      void runDuplicateCheck(phone);
    } else {
      setDuplicateExists(false);
      setCheckError('');
    }
  }, [phone, mode]);

  async function handleRegisterStep1() {
    if (!ownerName.trim() || !shopName.trim() || !address.trim()) return show('Please fill all fields', true);
    if (!/^\d{10}$/.test(phone)) return show('Mobile number must be exactly 10 digits', true);
    if (password.length < 8) return show('Password must be at least 8 characters', true);
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      return show('Password must contain at least one letter and one number', true);
    }
    if (password !== confirm) return show('Passwords do not match', true);

    setBusy(true);
    const result = await runDuplicateCheck(phone);
    setBusy(false);

    if (result.error) {
      return show(result.error, true);
    }
    if (result.exists) {
      return show('This email or mobile number is already registered.', true);
    }

    setMode('storeType');
  }

  async function handleSendOtp() {
    if (!/^\d{10}$/.test(phone)) return show('Enter a valid 10-digit mobile number', true);
    const result = await runDuplicateCheck(phone);
    if (result.error) {
      return show(result.error, true);
    }
    if (result.exists) {
      return show('This email or mobile number is already registered.', true);
    }
    const res = await sendOtp(phone, 'whatsapp');
    if (!res.sent) return show(res.message, true);
    setOtpBanner(res.devOtp ? `${t('auth.devOtpBanner')}: ${res.devOtp}` : res.message);
    show(res.message);
  }

  async function handleVerifyOtpCode() {
    const res = await verifyOtp(phone, otpInput);
    if (!res.valid) return show(res.message || 'Invalid OTP', true);
    setOtpVerified(true);
    show('Mobile verified via OTP!');
  }

  async function handleCompleteSignup(type: StoreType, withDemo: boolean) {
    const raw = (type ?? '').toString().toLowerCase().trim();
    const cleanType: StoreType = (raw === 'hybrid' ? 'mix' : raw) as StoreType;
    if (!['retail', 'wholesale', 'mix', 'mandi'].includes(cleanType)) {
      return show('Invalid store type selected', true);
    }

    const finalModules = normalizeEnabledModules(enabledModules, cleanType);
    setBusy(true);
    setStoreType(cleanType);
    setCompletingSignup(true);

    try {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/signup-owner`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({
          ownerName: ownerName.trim(),
          shopName: shopName.trim(),
          phone: phone.trim(),
          address: address.trim(),
          password,
          storeType: cleanType,
          store_type: cleanType,
          type: cleanType,
          enabledModules: finalModules,
          enabled_modules: finalModules,
          language: lang,
        }),
      });

      const body = await res.json();
      if (!res.ok) {
        setCompletingSignup(false);
        setBusy(false);
        return show(body.error ?? 'Registration failed', true);
      }

      const email = `${phone}@kirana.app`;
      if (body?.session?.access_token && body?.session?.refresh_token) {
        const { error: sessErr } = await supabase.auth.setSession({
          access_token: body.session.access_token,
          refresh_token: body.session.refresh_token,
        });
        if (sessErr) {
          const { error: loginErr } = await supabase.auth.signInWithPassword({ email, password });
          if (loginErr) {
            setCompletingSignup(false);
            setBusy(false);
            return show(`Account created, but login failed: ${loginErr.message}`, true);
          }
        }
      } else {
        const { error: loginErr } = await supabase.auth.signInWithPassword({ email, password });
        if (loginErr) {
          setCompletingSignup(false);
          setBusy(false);
          return show(`Account created, but login failed: ${loginErr.message}`, true);
        }
      }

      const isWholesale = cleanType === 'wholesale' || cleanType === 'mix' || cleanType === 'mandi';
      const featureFlags: Record<string, boolean | number> = {
        retail_module: true,
        godown_inventory: true,
        daily_hisaab: true,
        agencies: true,
        dead_stock_tracker: true,
        reports: true,
        staff_module: true,
        wholesale_module: isWholesale,
        wholesale_orders: isWholesale,
        customer_directory: isWholesale,
        khata_ledger: isWholesale,
        whatsapp_reminders: isWholesale,
        customer_app_accounts: isWholesale,
        pdf_exports: true,
        max_staff_limit: 10,
      };

      // Primary atomic persistence via SECURITY DEFINER RPC (handles stale Edge Functions cleanly)
      let confirmedStore: Store | null = null;
      const { data: rpcStore, error: rpcErr } = await supabase.rpc('finalize_owner_signup', {
        p_store_type: cleanType,
        p_enabled_modules: finalModules,
        p_language: lang,
      });

      if (!rpcErr && rpcStore) {
        confirmedStore = rpcStore as Store;
      } else {
        // Direct authenticated owner table update fallback
        const { data: updatedStore, error: updateErr } = await supabase
          .from('stores')
          .update({
            store_type: cleanType,
            feature_flags: featureFlags,
            enabled_modules: finalModules,
            language: lang,
          })
          .eq('phone', phone)
          .select('*')
          .single();

        if (!updateErr && updatedStore) {
          confirmedStore = updatedStore as Store;
        } else {
          // Retry without enabled_modules in case older schema lacks that column
          const { data: fallbackStore, error: fallbackErr } = await supabase
            .from('stores')
            .update({
              store_type: cleanType,
              feature_flags: featureFlags,
              language: lang,
            })
            .eq('phone', phone)
            .select('*')
            .single();

          if (fallbackErr || !fallbackStore) {
            const errMsg = rpcErr?.message || updateErr?.message || fallbackErr?.message || 'Failed to set store type';
            show(`Account created, but failed setting store type (${cleanType}): ${errMsg}`, true);
          } else {
            confirmedStore = { ...(fallbackStore as Store), enabled_modules: finalModules };
          }
        }
      }

      if (withDemo) {
        const storeToSeed = confirmedStore || (await supabase.from('stores').select('*').eq('phone', phone).maybeSingle()).data;
        if (storeToSeed) {
          const seeded = await seedDemoData(storeToSeed as never);
          if (!seeded.ok) show(seeded.error ?? 'Seed failed', true);
        }
      }

      if (confirmedStore) {
        setStore(confirmedStore);
      }
      await refresh();

      setBusy(false);
      setRegisteredStoreId('ok');
      setTimeout(() => {
        setCompletingSignup(false);
      }, 900);
    } catch (err: unknown) {
      setCompletingSignup(false);
      setBusy(false);
      show(err instanceof Error ? err.message : 'Signup failed', true);
    }
  }

  async function handleLogin() {
    setLoginError('');
    if (!/^\d{10}$/.test(phone)) {
      const msg = 'Enter your 10-digit mobile number';
      setLoginError(msg);
      return show(msg, true);
    }
    if (!password) {
      const msg = 'Enter your password';
      setLoginError(msg);
      return show(msg, true);
    }
    setBusy(true);
    const email = `${phone}@kirana.app`;
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data?.user) {
      setBusy(false);
      const msg =
        error?.message === 'Invalid login credentials'
          ? 'Wrong mobile number or password'
          : error?.message || 'Sign in failed';
      setLoginError(msg);
      return show(msg, true);
    }

    // Verify account actually links to an active store_users record before entering app
    const { data: linkRow } = await supabase
      .from('store_users')
      .select('id, store_id')
      .eq('auth_user_id', data.user.id)
      .eq('is_active', true)
      .maybeSingle();

    if (!linkRow) {
      await supabase.auth.signOut();
      setBusy(false);
      const msg = 'No active store or staff profile is linked to this number. Please register a new store or contact your owner.';
      setLoginError(msg);
      return show(msg, true);
    }

    setBusy(false);
  }

  if (registeredStoreId) {
    return (
      <div className="relative min-h-screen bg-slate-50 dark:bg-[#090d16] flex items-center justify-center p-4 overflow-hidden">
        <DotGrid dotSize={1.5} gap={24} />
        {toastNode}
        <Card className="relative z-10 p-8 max-w-md text-center shadow-xl border-slate-200/80 dark:border-slate-800/80">
          <CheckCircle2 className="mx-auto text-emerald-600 mb-3 animate-bounce" size={44} />
          <BlurText
            as="h1"
            text="Store created!"
            delay={70}
            stepDuration={0.26}
            blur={5}
            distance={12}
            trigger="load"
            className="text-xl font-bold text-emerald-700 dark:text-emerald-400 justify-center"
          />
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Loading your dashboard…</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-[#FAF9F6] dark:bg-[#090d16] flex flex-col items-center justify-center p-4 overflow-hidden">
      <div className="absolute top-4 right-4 z-20 flex items-center gap-2 safe-top">
        <LanguageSwitcher compact />
        <ThemeWipeButton />
      </div>
      <DotGrid dotSize={1.5} gap={24} />
      {toastNode}
      <div className="relative z-10 w-full max-w-md animate-fade-in">
        <div className="text-center mb-6">
          {brand.logo_url ? (
            <img src={brand.logo_url} alt={brand.app_name} className="mx-auto w-16 h-16 rounded-2xl object-cover shadow-lg border border-slate-200 bg-white" />
          ) : (
            <div className="relative mx-auto w-14 h-14 rounded-2xl bg-brand text-white flex items-center justify-center shadow-lg ring-4 ring-teal-500/10">
              <StoreIcon size={28} />
            </div>
          )}
          <BlurText
            as="h1"
            text={brand.app_name}
            delay={90}
            stepDuration={0.28}
            blur={6}
            distance={16}
            animateBy="words"
            direction="top"
            trigger="load"
            className="mt-3 text-2xl font-extrabold text-brand dark:text-teal-400 justify-center tracking-tight"
          />
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {brand.tagline}
          </p>
        </div>

        <Card className="p-5 sm:p-6 shadow-xl border-slate-200/80 dark:border-slate-800/80 backdrop-blur-xs">
          {mode === 'login' && (
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Login</h2>
              <p className="text-xs text-slate-500 mb-4">Owner & staff mobile login</p>
              {loginError && (
                <div className="mb-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                  <span>{loginError}</span>
                </div>
              )}
              <div className="space-y-3">
                <div>
                  <Label required>Mobile Number</Label>
                  <Input
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="10-digit mobile"
                    value={phone}
                    onChange={(e) => {
                      setLoginError('');
                      setPhone(e.target.value.replace(/\D/g, ''));
                    }}
                  />
                </div>
                <div>
                  <Label required>Password</Label>
                  <Input
                    type="password"
                    placeholder="Your password"
                    value={password}
                    onChange={(e) => {
                      setLoginError('');
                      setPassword(e.target.value);
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && void handleLogin()}
                  />
                </div>
                <Button className="w-full min-h-[48px] bg-brand text-white" onClick={() => void handleLogin()} disabled={busy}>
                  {busy ? <Spinner label="" /> : 'Login'}
                </Button>
              </div>
              <p className="mt-4 text-center text-sm text-slate-500">
                New business?{' '}
                <button
                  className="font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                  onClick={() => {
                    setLoginError('');
                    setDuplicateExists(false);
                    setMode('register');
                  }}
                >
                  Register now
                </button>
              </p>
            </div>
          )}

          {mode === 'register' && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                {onBack && <button onClick={onBack} className="p-1 rounded hover:bg-slate-100"><ChevronLeft size={18} /></button>}
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Create Account</h2>
              </div>
              <p className="text-xs text-slate-500 mb-3">Step 1 of 3 — Business details</p>
              <div className="space-y-3">
                <div>
                  <Label required>Mobile Number</Label>
                  <div className="flex gap-2">
                    <Input inputMode="numeric" maxLength={10} placeholder="10-digit mobile" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} />
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => void handleSendOtp()}
                      disabled={duplicateExists || checkingDuplicate}
                      className="shrink-0 text-xs min-h-[44px]"
                    >
                      {checkingDuplicate ? 'Checking…' : t('auth.sendOtp')}
                    </Button>
                  </div>
                </div>

                {duplicateExists && (
                  <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 p-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                      <AlertTriangle size={16} className="text-amber-600 shrink-0" />
                      <span>This email or mobile number is already registered.</span>
                    </div>
                    <Button
                      type="button"
                      onClick={() => {
                        setDuplicateExists(false);
                        setCheckError('');
                        setLoginError('');
                        setMode('login');
                      }}
                      className="min-h-[38px] px-3 bg-brand text-white text-xs font-bold"
                    >
                      Sign In Instead
                    </Button>
                  </div>
                )}

                {checkError && !duplicateExists && (
                  <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-start gap-2">
                    <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                    <span>{checkError}</span>
                  </div>
                )}

                {!duplicateExists && otpBanner && (
                  <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-amber-900 dark:text-amber-200">
                      <span>{otpBanner} ({OTP_MODE.toUpperCase()})</span>
                      {otpVerified && <span className="text-emerald-700 inline-flex items-center gap-1"><ShieldCheck size={13} /> Verified</span>}
                    </div>
                    {!otpVerified && (
                      <div className="flex gap-2">
                        <Input
                          inputMode="numeric"
                          maxLength={6}
                          placeholder="Enter OTP"
                          value={otpInput}
                          onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
                        />
                        <Button type="button" variant="secondary" onClick={() => void handleVerifyOtpCode()} className="shrink-0 text-xs">
                          {t('auth.verifyOtp')}
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <Label required>Owner Name</Label>
                  <Input placeholder="Full name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
                </div>
                <div>
                  <Label required>Store Name</Label>
                  <Input placeholder="Business name" value={shopName} onChange={(e) => setShopName(e.target.value)} />
                </div>
                <div>
                  <Label required>Address</Label>
                  <Input placeholder="City / Market address" value={address} onChange={(e) => setAddress(e.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label required>Password</Label>
                    <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
                  </div>
                  <div>
                    <Label required>Confirm</Label>
                    <Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                  </div>
                </div>
                <Button className="w-full min-h-[48px] bg-brand text-white" onClick={() => void handleRegisterStep1()} disabled={busy || duplicateExists}>
                  {busy ? 'Checking…' : 'Continue'}
                </Button>
              </div>
              <p className="mt-4 text-center text-sm text-slate-500">
                Already registered?{' '}
                <button className="font-semibold text-teal-700 dark:text-teal-400 hover:underline" onClick={() => setMode('login')}>Login</button>
              </p>
            </div>
          )}

          {mode === 'storeType' && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <button onClick={() => setMode('register')} className="p-1 rounded hover:bg-slate-100"><ChevronLeft size={18} /></button>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Store Type</h2>
              </div>
              <p className="text-xs text-slate-500 mb-4">Step 2 of 3 — Select your model</p>
              <div className="grid grid-cols-2 gap-3">
                {STORE_TYPES.map((st) => {
                  const Icon = st.icon;
                  const active = storeType === st.value;
                  return (
                    <button
                      key={st.value}
                      type="button"
                      onClick={() => {
                        setStoreType(st.value);
                        setEnabledModules(defaultModulesForStoreType(st.value));
                        setMode('modules');
                      }}
                      className={`min-h-[96px] rounded-2xl border p-4 flex flex-col items-center justify-center gap-2.5 transition-all tactile-btn ${
                        active
                          ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/40 text-brand'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-teal-400'
                      }`}
                    >
                      <div className={`h-10 w-10 rounded-xl flex items-center justify-center ${active ? 'bg-brand text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
                        <Icon size={20} />
                      </div>
                      <span className="text-sm font-extrabold">{t(st.labelKey)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {mode === 'modules' && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <button onClick={() => setMode('storeType')} className="p-1 rounded hover:bg-slate-100"><ChevronLeft size={18} /></button>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">{t('modules.title')}</h2>
              </div>
              <p className="text-xs text-slate-500 mb-4">Step 3 of 3 — {t('modules.subtitle')}</p>

              <ModuleSelectorGrid modules={enabledModules} onChange={setEnabledModules} storeType={storeType} />

              <div className="mt-4 space-y-2">
                <Button
                  className="w-full min-h-[48px] bg-brand text-white font-bold"
                  onClick={() => void handleCompleteSignup(storeType, false)}
                  disabled={busy}
                >
                  {busy ? 'Creating Account…' : 'Create My Account'}
                </Button>
                <button
                  type="button"
                  onClick={() => void handleCompleteSignup(storeType, true)}
                  disabled={busy}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline disabled:opacity-50"
                >
                  <Sparkles size={14} /> Create + Load Sample Demo Data
                </button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
