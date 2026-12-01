import { useState } from 'react';
import { Store as StoreIcon, ChevronLeft, CheckCircle2, Sparkles, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/context/AppContext';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import { Button, Input, Label, Card, cn, useToast, Spinner, DotGrid, BlurText } from '@/components/ui';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ThemeWipeButton } from '@/components/ThemeWipeButton';
import { ModuleSelectorGrid } from '@/components/SpringSwitch';
import { sendOtp, verifyOtp, MODE as OTP_MODE } from '@/services/otp';
import { DEFAULT_ENABLED_MODULES, type EnabledModules, type Store, type StoreType } from '@/lib/types';
import { seedDemoData } from '@/lib/seed';

const STORE_TYPES: Array<{ value: StoreType; title: string; desc: string; features: string[] }> = [
  {
    value: 'mandi',
    title: 'Mandi / Pedhi Owner',
    desc: 'APMC Market Yard, Bora/Bhada dispatch & Cash-in-Transit OTP',
    features: ['Gala & Market Yard Profile', 'Truck / Gadi Driver Link', 'Cash-in-Transit 4-Digit OTP', 'Digital Pedhi Card'],
  },
  {
    value: 'wholesale',
    title: 'Wholesale',
    desc: 'B2B orders with full retail features',
    features: ['Everything in Retail', 'Wholesale Orders', 'Customer Directory', 'Khata / Udhaar Ledger', 'WhatsApp Invoicing'],
  },
  {
    value: 'mix',
    title: 'Wholesale + Retail (Mix)',
    desc: 'Both models together',
    features: ['All features enabled', 'Manual retail stock-out', 'Automated wholesale order deduction'],
  },
  {
    value: 'retail',
    title: 'Retail',
    desc: 'Counter sales and godown management',
    features: ['Godown & Inventory', 'Daily Hisaab', 'Agencies', 'Dead Stock', 'Reports', 'Staff'],
  },
];

export default function AuthScreen({ onBack }: { onBack?: () => void }) {
  const [mode, setMode] = useState<'login' | 'register' | 'storeType' | 'modules'>('login');
  const [busy, setBusy] = useState(false);
  const { show, node: toastNode } = useToast();
  const { refresh, setStore } = useApp();
  const { brand } = useBrand();
  const { lang, t } = useLanguage();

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

  async function handleRegisterStep1() {
    if (!ownerName.trim() || !shopName.trim() || !address.trim()) return show('Please fill all fields', true);
    if (!/^\d{10}$/.test(phone)) return show('Mobile number must be exactly 10 digits', true);
    if (password.length < 8) return show('Password must be at least 8 characters', true);
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      return show('Password must contain at least one letter and one number', true);
    }
    if (password !== confirm) return show('Passwords do not match', true);

    setBusy(true);
    // Pre-check if phone is already registered in stores before advancing to Step 2
    const { data: existing, error: checkErr } = await supabase
      .from('stores')
      .select('id')
      .eq('phone', phone)
      .maybeSingle();
    setBusy(false);

    if (checkErr && checkErr.code !== 'PGRST116') {
      console.warn('Check error:', checkErr);
    }
    if (existing) {
      return show('This mobile number is already registered. Please login.', true);
    }

    // Advance to Step 2 WITHOUT inserting any premature 'retail' row into stores
    setMode('storeType');
  }

  async function handleSendOtp() {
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
    const cleanType: StoreType = type.toLowerCase().trim() as StoreType;
    if (!['retail', 'wholesale', 'mix', 'mandi'].includes(cleanType)) {
      return show('Invalid store type selected', true);
    }

    setBusy(true);
    setStoreType(cleanType);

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
        enabledModules,
        language: lang,
      }),
    });

    const body = await res.json();
    if (!res.ok) {
      setBusy(false);
      return show(body.error ?? 'Registration failed', true);
    }

    const email = `${phone}@kirana.app`;
    const { error: loginErr } = await supabase.auth.signInWithPassword({ email, password });
    if (loginErr) {
      setBusy(false);
      return show(`Account created, but login failed: ${loginErr.message}`, true);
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

    const { data: updatedStore, error: updateErr } = await supabase
      .from('stores')
      .update({
        store_type: cleanType,
        feature_flags: featureFlags,
        enabled_modules: enabledModules,
        language: lang,
      })
      .eq('phone', phone)
      .select('*')
      .single();

    if (updateErr) {
      console.error('Store type update error:', updateErr);
      show(`Store created, but updating settings returned: ${updateErr.message}`, true);
    }

    if (withDemo) {
      const storeToSeed = updatedStore || (await supabase.from('stores').select('*').eq('phone', phone).maybeSingle()).data;
      if (storeToSeed) {
        const seeded = await seedDemoData(storeToSeed as never);
        if (!seeded.ok) show(seeded.error ?? 'Seed failed', true);
      }
    }

    if (updatedStore) {
      setStore(updatedStore as Store);
    }
    await refresh();

    setBusy(false);
    setRegisteredStoreId('ok');
  }

  async function handleLogin() {
    if (!/^\d{10}$/.test(phone)) return show('Enter your 10-digit mobile number', true);
    if (!password) return show('Enter your password', true);
    setBusy(true);
    const email = `${phone}@kirana.app`;
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) return show(error.message === 'Invalid login credentials' ? 'Wrong mobile number or password' : error.message, true);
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
              <p className="text-xs text-slate-500 mb-4">Owner & staff — mobile number + password</p>
              <div className="space-y-3">
                <div>
                  <Label required>Mobile Number</Label>
                  <Input inputMode="numeric" maxLength={10} placeholder="10-digit mobile" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} />
                </div>
                <div>
                  <Label required>Password</Label>
                  <Input type="password" placeholder="Your password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleLogin()} />
                </div>
                <Button className="w-full min-h-[48px] bg-brand text-white" onClick={handleLogin} disabled={busy}>
                  {busy ? <Spinner label="" /> : 'Login'}
                </Button>
              </div>
              <p className="mt-4 text-center text-sm text-slate-500">
                New store or Mandi Pedhi?{' '}
                <button className="font-semibold text-teal-700 dark:text-teal-400 hover:underline" onClick={() => setMode('register')}>Register now</button>
              </p>
            </div>
          )}

          {mode === 'register' && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                {onBack && <button onClick={onBack} className="p-1 rounded hover:bg-slate-100"><ChevronLeft size={18} /></button>}
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Register Store / Pedhi</h2>
              </div>
              <p className="text-xs text-slate-500 mb-3">Step 1 of 3 — Owner & shop details</p>
              <LanguageSwitcher className="mb-4" />
              <div className="space-y-3">
                <div>
                  <Label required>Owner Full Name</Label>
                  <Input placeholder="e.g. Rajesh Kumar" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
                </div>
                <div>
                  <Label required>Shop / Pedhi Name</Label>
                  <Input placeholder="e.g. Deshmukh Traders" value={shopName} onChange={(e) => setShopName(e.target.value)} />
                </div>
                <div>
                  <Label required>Mobile Number</Label>
                  <div className="flex gap-2">
                    <Input inputMode="numeric" maxLength={10} placeholder="10-digit login ID" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} />
                    <Button type="button" variant="secondary" onClick={() => void handleSendOtp()} className="shrink-0 text-xs min-h-[44px]">
                      {t('auth.sendOtp')}
                    </Button>
                  </div>
                </div>
                {otpBanner && (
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
                  <Label required>Shop Address / Market Yard</Label>
                  <Input placeholder="Shop / Gala & Market Yard" value={address} onChange={(e) => setAddress(e.target.value)} />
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
                <Button className="w-full min-h-[48px] bg-brand text-white" onClick={handleRegisterStep1} disabled={busy}>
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
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Business Type</h2>
              </div>
              <p className="text-xs text-slate-500 mb-4">Step 2 of 3 — choose how your business operates</p>
              <div className="space-y-3">
                {STORE_TYPES.map((st) => (
                  <div
                    key={st.value}
                    onClick={() => {
                      setStoreType(st.value);
                      setMode('modules');
                    }}
                    className={`rounded-xl border p-3.5 cursor-pointer transition-all ${
                      storeType === st.value
                        ? 'border-teal-600 bg-teal-50/50 dark:bg-teal-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-teal-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-slate-100">{st.title}</p>
                        <p className="text-xs text-slate-500">{st.desc}</p>
                      </div>
                      <Button variant="secondary" className="shrink-0 min-h-[42px]">
                        Select →
                      </Button>
                    </div>
                    <ul className="mt-2.5 flex flex-wrap gap-1.5">
                      {st.features.map((f) => (
                        <li key={f} className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] text-slate-600 dark:text-slate-300">{f}</li>
                      ))}
                    </ul>
                  </div>
                ))}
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

              <ModuleSelectorGrid modules={enabledModules} onChange={setEnabledModules} />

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
