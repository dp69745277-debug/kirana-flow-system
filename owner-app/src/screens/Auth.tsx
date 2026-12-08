import { useEffect, useState } from 'react';
import {
  Store as StoreIcon,
  ChevronLeft,
  CheckCircle2,
  ShieldCheck,
  AlertTriangle,
  ShoppingBag,
  Package,
  Warehouse,
  Layers,
  KeyRound,
  IndianRupee,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/context/AppContext';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import { Button, Input, Label, useToast, Spinner, BlurText } from '@/components/ui';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ThemeWipeButton } from '@/components/ThemeWipeButton';
import { LegalFooter } from '@/components/LegalPages';
import { sendOtp, verifyOtp, sendResetOtp, verifyResetOtp, type ServiceMode } from '@/services/otp';
import {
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
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(initialMode);
  const [registerStep, setRegisterStep] = useState(0);
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [loginMethod, setLoginMethod] = useState<'otp' | 'password'>('otp');
  const [loginOtpSent, setLoginOtpSent] = useState(false);
  const [loginOtpInput, setLoginOtpInput] = useState('');
  const [loginOtpMode, setLoginOtpMode] = useState<ServiceMode | ''>('');
  const [loginOtpMessage, setLoginOtpMessage] = useState('');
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
  const [loginSuccess, setLoginSuccess] = useState('');

  // Forgot Password state
  const [forgotStep, setForgotStep] = useState<'identifier' | 'otp' | 'password'>('identifier');
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetOtpInput, setResetOtpInput] = useState('');
  const [resetOtpBanner, setResetOtpBanner] = useState('');
  const [resetOtpMode, setResetOtpMode] = useState<ServiceMode | ''>('');
  const [resetOtpStatus, setResetOtpStatus] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [resetError, setResetError] = useState('');

  // OTP state
  const [otpSent, setOtpSent] = useState(false);
  const [otpMode, setOtpMode] = useState<ServiceMode | ''>('');
  const [otpStatusMsg, setOtpStatusMsg] = useState('');
  const [otpBanner, setOtpBanner] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpVerified, setOtpVerified] = useState(false);

  // register fields
  const [ownerName, setOwnerName] = useState('');
  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const fromUrl = new URLSearchParams(window.location.search).get('ref');
    if (fromUrl && fromUrl.trim()) {
      const clean = fromUrl.trim().toUpperCase();
      try {
        localStorage.setItem('vf_referral_code', clean);
      } catch {
        // ignore storage errors
      }
      return clean;
    }
    try {
      return (localStorage.getItem('vf_referral_code') || '').trim().toUpperCase();
    } catch {
      return '';
    }
  });
  const [referralInfo, setReferralInfo] = useState<{
    checked: boolean;
    valid: boolean;
    partnerName?: string;
    discountPct?: number;
    message?: string;
  } | null>(null);
  const [storeType, setStoreType] = useState<StoreType>('mandi');
  const [registeredStoreId, setRegisteredStoreId] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    const clean = referralCode.trim().toUpperCase();
    if (!clean) {
      setReferralInfo(null);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const { data } = await supabase.rpc('validate_referral_code', { p_code: clean });
        if (!active || !data) return;
        if (data.valid) {
          setReferralInfo({
            checked: true,
            valid: true,
            partnerName: data.partner_name,
            discountPct: Number(data.discount_pct || 0),
          });
        } else {
          setReferralInfo({
            checked: true,
            valid: false,
            message: data.reason || 'Referral code not found',
          });
        }
      } catch {
        // ignore offline checks
      }
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [referralCode]);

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

  function continueFromNames() {
    if (!shopName.trim() || !ownerName.trim()) return show('Enter both your shop name and owner name.', true);
    setRegisterStep(3);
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
    const res = await sendOtp(phone, 'whatsapp', 'signup');
    if (!res.sent) return show(res.message, true);
    setOtpSent(true);
    setOtpVerified(false);
    setRegisterStep(1);
    setOtpMode(res.mode);
    if (res.mode === 'dev' && res.devOtp) {
      setOtpBanner(`${t('auth.devOtpBanner')}: ${res.devOtp}`);
      setOtpStatusMsg('');
    } else {
      setOtpBanner('');
      setOtpStatusMsg(res.message || `OTP sent to +91 ${phone}`);
    }
    show(res.message);
  }

  async function handleVerifyOtpCode() {
    const res = await verifyOtp(phone, otpInput, 'signup');
    if (!res.valid) return show(res.message || 'Invalid OTP', true);
    setOtpVerified(true);
    setRegisterStep(2);
    show('Mobile verified. Continue with your shop details.');
  }

  async function handleCompleteSignup(type: StoreType) {
    const raw = (type ?? '').toString().toLowerCase().trim();
    const cleanType: StoreType = (raw === 'hybrid' ? 'mix' : raw) as StoreType;
    const requiredFields: Array<[string, string]> = [
      ['phone', phone.trim()],
      ['owner_name', ownerName.trim()],
      ['shop_name', shopName.trim()],
      ['store_type', raw],
      ['city', city.trim()],
      ['state', state.trim()],
    ];
    const missingField = requiredFields.find(([, value]) => !value)?.[0];
    if (missingField) return show(`Missing required field: ${missingField}`, true);
    if (!/^\d{10}$/.test(phone.trim())) return show('phone must be exactly 10 digits', true);
    if (!['retail', 'wholesale', 'mix', 'mandi'].includes(cleanType)) {
      return show('Invalid store_type selected', true);
    }

    setBusy(true);
    setStoreType(cleanType);
    setCompletingSignup(true);

    try {
      if (!otpVerified) throw new Error('Verify your mobile number before creating your store.');
      if (!city.trim() || !state.trim()) throw new Error('Enter both your city and state.');
      const cleanRef = referralCode.trim().toUpperCase();
      if (cleanRef && referralInfo?.checked && !referralInfo.valid) {
        throw new Error('The referral code is invalid. Correct it or remove it to continue.');
      }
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
          address: [city.trim(), state.trim()].join(', '),
          city: city.trim(),
          state: state.trim(),
          referralCode: cleanRef,
          storeType: cleanType,
          store_type: cleanType,
          type: cleanType,
          language: lang,
        }),
      });

      const body = await res.json();
      if (!res.ok) {
        setCompletingSignup(false);
        setBusy(false);
        return show(body.error ?? 'Registration failed', true);
      }

      let confirmedStore: Store | null = null;
      if (body?.session?.access_token && body?.session?.refresh_token) {
        const { error: sessErr } = await supabase.auth.setSession({
          access_token: body.session.access_token,
          refresh_token: body.session.refresh_token,
        });
        if (sessErr) {
          throw new Error(`Store created, but sign-in failed: ${sessErr.message}`);
        }
      } else {
        throw new Error('Store created, but the secure sign-in session was missing. Sign in with a fresh OTP.');
      }

      // Link referral code cleanly if present
      if (cleanRef) {
        await supabase.rpc('link_store_referral', { p_referral_code: cleanRef });
        try {
          localStorage.removeItem('vf_referral_code');
        } catch {
          // ignore
        }
      }

      const { data: createdStore, error: storeFetchError } = await supabase.from('stores').select('*').eq('phone', phone).single();
      if (storeFetchError || !createdStore) throw new Error(storeFetchError?.message ?? 'Store was created but could not be loaded.');
      confirmedStore = createdStore as Store;
      const seeded = await seedDemoData(confirmedStore);
      if (!seeded.ok) show(seeded.error ?? 'Sample data could not be loaded. You can start by adding your first item.', true);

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

  async function handleLoginSendOtp() {
    setLoginError('');
    if (!/^\d{10}$/.test(phone)) return setLoginError('Enter your 10-digit mobile number.');
    setBusy(true);
    try {
      const { data: exists, error } = await supabase.rpc('check_user_exists', {
        p_email: `${phone}@kirana.app`, p_phone: phone, p_scope: 'owner',
      });
      if (error) throw error;
      if (!exists) throw new Error('No active Owner or Staff account found for this mobile number.');
      const result = await sendOtp(phone, 'whatsapp', 'login');
      if (!result.sent) throw new Error(result.message);
      setLoginOtpSent(true);
      setLoginOtpInput('');
      setLoginOtpMode(result.mode);
      setLoginOtpMessage(result.mode === 'dev' && result.devOtp ? `Test OTP: ${result.devOtp}` : result.message);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Could not send login OTP.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLoginVerifyOtp() {
    setLoginError('');
    setBusy(true);
    try {
      const verified = await verifyOtp(phone, loginOtpInput, 'login');
      if (!verified.valid) throw new Error(verified.message || 'Invalid or expired OTP.');
      const { data, error } = await supabase.functions.invoke('signup-owner', {
        body: { action: 'otp_login', phone },
      });
      if (error || !data?.token_hash) throw new Error(data?.error || error?.message || 'Could not create a secure login session.');
      const { data: sessionData, error: sessionError } = await supabase.auth.verifyOtp({
        token_hash: String(data.token_hash), type: 'magiclink',
      });
      if (sessionError || !sessionData.user) throw new Error(sessionError?.message || 'Could not start your session.');
      const { data: linked } = await supabase.from('store_users').select('id').eq('auth_user_id', sessionData.user.id).eq('is_active', true).maybeSingle();
      if (!linked) {
        await supabase.auth.signOut();
        throw new Error('No active store or staff profile is linked to this number.');
      }
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'OTP sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  function openForgotMode() {
    setLoginError('');
    setLoginSuccess('');
    setResetError('');
    setResetIdentifier(phone);
    setResetOtpInput('');
    setResetOtpBanner('');
    setResetOtpMode('');
    setResetOtpStatus('');
    setResetNewPassword('');
    setResetConfirmPassword('');
    setForgotStep('identifier');
    setMode('forgot');
  }

  async function handleForgotSendOtp() {
    setResetError('');
    const raw = resetIdentifier.trim();
    const isEmail = raw.includes('@');
    const digits = raw.replace(/\D/g, '').slice(-10);

    if (!raw || (!isEmail && digits.length !== 10)) {
      setResetError('Enter your registered 10-digit mobile number or email.');
      return;
    }

    setBusy(true);
    try {
      const { data: exists, error: checkErr } = await supabase.rpc('check_user_exists', {
        p_email: isEmail ? raw.toLowerCase() : `${digits}@kirana.app`,
        p_phone: isEmail ? null : digits,
        p_scope: 'owner',
      });
      if (checkErr) throw checkErr;
      if (!exists) {
        setResetError('No Owner or Staff account found matching this number/email.');
        return;
      }

      const otpRes = await sendResetOtp(isEmail ? raw.toLowerCase() : digits);
      if (!otpRes.sent) {
        setResetError(otpRes.message || 'Could not send OTP.');
        return;
      }
      setResetOtpMode(otpRes.mode);
      if (otpRes.mode === 'dev' && otpRes.devOtp) {
        setResetOtpBanner(`Test OTP: ${otpRes.devOtp}`);
        setResetOtpStatus('');
      } else {
        setResetOtpBanner('');
        setResetOtpStatus(otpRes.message || 'Verification OTP sent.');
      }
      setResetOtpInput('');
      setForgotStep('otp');
    } catch (err: unknown) {
      setResetError(err instanceof Error ? err.message : 'Account verification failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotVerifyOtp() {
    setResetError('');
    setBusy(true);
    try {
      const res = await verifyResetOtp(resetIdentifier, resetOtpInput);
      if (!res.valid) {
        setResetError(res.message || 'Invalid OTP code');
        return;
      }
      setForgotStep('password');
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotCompleteReset() {
    setResetError('');
    if (resetNewPassword.length < 6) {
      setResetError('Password must be at least 6 characters.');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setResetError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.rpc('reset_user_password_with_otp', {
        p_identifier: resetIdentifier.trim(),
        p_new_password: resetNewPassword,
        p_scope: 'owner',
      });
      if (error) throw error;

      const digits = resetIdentifier.replace(/\D/g, '').slice(-10);
      if (digits.length === 10) setPhone(digits);
      setPassword('');
      setLoginSuccess('Password updated! Please log in with your new password.');
      setMode('login');
      show('Password reset successful!');
    } catch (err: unknown) {
      setResetError(err instanceof Error ? err.message : 'Failed to reset password');
    } finally {
      setBusy(false);
    }
  }

  if (registeredStoreId) {
    return (
      <div className="min-h-screen bg-white dark:bg-[#0F1115] flex items-center justify-center p-4">
        {toastNode}
        <div className="w-full max-w-md border border-slate-200 dark:border-[#262b36] bg-white dark:bg-[#161920] p-8 text-center">
          <CheckCircle2 className="mx-auto text-emerald-600 mb-3" size={44} />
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
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-white dark:bg-[#0F1115]">
      {/* Left brand panel — desktop only */}
      <aside className="hidden lg:flex w-[46%] xl:w-[48%] shrink-0 flex-col justify-between bg-[#0A1F1D] text-white p-10 xl:p-14 relative overflow-hidden">
        <div className="flex items-center gap-3">
          {brand.logo_url ? (
            <img src={brand.logo_url} alt={brand.app_name} className="w-10 h-10 rounded-lg object-cover border border-white/20 bg-white" />
          ) : (
            <div className="w-10 h-10 rounded-lg bg-[#0F766E] flex items-center justify-center">
              <StoreIcon size={20} />
            </div>
          )}
          <div>
            <p className="font-bold tracking-tight leading-tight">{brand.app_name}</p>
            <p className="text-xs text-white/60 leading-tight">{brand.tagline}</p>
          </div>
        </div>

        <div className="max-w-md">
          <h1 className="text-3xl xl:text-4xl font-bold tracking-tight leading-[1.2]">
            The complete ledger for B2B trade.
          </h1>
          <p className="mt-4 text-sm text-white/70 leading-relaxed">
            Inventory, credit ledger, daybook, dispatch and billing in one fast workspace.
          </p>
          <div className="mt-8 grid grid-cols-3 border border-white/15 divide-x divide-white/15">
            <div className="p-4">
              <p className="text-xl font-bold tabular-nums">₹4.2Cr+</p>
              <p className="text-[11px] text-white/60 mt-0.5">Daily ledger volume</p>
            </div>
            <div className="p-4">
              <p className="text-xl font-bold tabular-nums">12,000+</p>
              <p className="text-[11px] text-white/60 mt-0.5">Stores &amp; distributors</p>
            </div>
            <div className="p-4">
              <p className="text-xl font-bold tabular-nums">99.9%</p>
              <p className="text-[11px] text-white/60 mt-0.5">Uptime, always on</p>
            </div>
          </div>
        </div>

        <ul className="space-y-3 text-sm text-white/80">
          <li className="flex items-center gap-3"><ShieldCheck size={16} className="text-emerald-400 shrink-0" /> Fast Order &amp; Dispatch</li>
          <li className="flex items-center gap-3"><IndianRupee size={16} className="text-emerald-400 shrink-0" /> Live Credit Ledger</li>
          <li className="flex items-center gap-3"><Warehouse size={16} className="text-emerald-400 shrink-0" /> Instant UPI &amp; Invoices</li>
        </ul>
      </aside>

      {/* Right form column */}
      <main className="flex-1 flex flex-col items-center justify-center p-4 sm:p-8 relative">
        <div className="absolute top-4 right-4 z-20 flex items-center gap-2 safe-top">
          <LanguageSwitcher compact />
          <ThemeWipeButton />
        </div>
        {toastNode}
        <div className="w-full max-w-md">
          <div className="text-center mb-6 lg:hidden">
            {brand.logo_url ? (
              <img src={brand.logo_url} alt={brand.app_name} className="mx-auto w-14 h-14 rounded-xl object-cover border border-slate-200 bg-white" />
            ) : (
              <div className="mx-auto w-12 h-12 rounded-xl bg-brand text-white flex items-center justify-center">
                <StoreIcon size={24} />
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
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{brand.tagline}</p>
          </div>

          <div className="hidden lg:block mb-5">
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              {mode === 'login' ? 'Sign In' : mode === 'forgot' ? 'Reset Password' : 'Create your store'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              {mode === 'login'
                ? 'Owner & staff login with 10-digit mobile number'
                : mode === 'forgot'
                ? 'Verify your registered mobile or email'
                : `Step ${registerStep < 2 ? '1' : registerStep - 1} of 4 — ${['Mobile number', 'Verify OTP', 'Shop details', 'Business type', 'Location'][registerStep]}`}
            </p>
          </div>

          <div className="border border-slate-200 dark:border-[#262b36] bg-white dark:bg-[#161920] p-5 sm:p-6">
          {mode === 'login' && (
            <div>
              <div className="lg:hidden mb-4">
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Sign In</h2>
                <p className="text-xs text-slate-500">Owner &amp; staff mobile login</p>
              </div>
              {loginSuccess && (
                <div className="mb-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
                  <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
                  <span>{loginSuccess}</span>
                </div>
              )}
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
                      setLoginSuccess('');
                      setPhone(e.target.value.replace(/\D/g, ''));
                      setLoginOtpSent(false);
                      setLoginOtpInput('');
                    }}
                  />
                </div>
                {loginMethod === 'password' ? (
                  <>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <Label required>Password</Label>
                        <button type="button" onClick={openForgotMode} className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline">Forgot Password?</button>
                      </div>
                      <Input type="password" placeholder="Your password" value={password} onChange={(e) => { setLoginError(''); setPassword(e.target.value); }} onKeyDown={(e) => e.key === 'Enter' && void handleLogin()} />
                    </div>
                    <Button className="w-full min-h-[48px] bg-brand text-white" onClick={() => void handleLogin()} disabled={busy}>{busy ? <Spinner label="" /> : 'Login with Password'}</Button>
                    <button type="button" onClick={() => setLoginMethod('otp')} className="w-full text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline">Sign in with OTP instead</button>
                  </>
                ) : (
                  <>
                    {loginOtpSent && <div className={`rounded-xl border p-3 text-xs font-semibold ${loginOtpMode === 'dev' ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-slate-50 border-slate-200 text-slate-700 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-200'}`}>{loginOtpMessage}</div>}
                    {loginOtpSent && <Input aria-label="6-digit login OTP" inputMode="numeric" maxLength={6} placeholder="6-digit OTP" value={loginOtpInput} onChange={(e) => setLoginOtpInput(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && void handleLoginVerifyOtp()} />}
                    <Button className="w-full min-h-[48px] bg-brand text-white" onClick={() => void (loginOtpSent ? handleLoginVerifyOtp() : handleLoginSendOtp())} disabled={busy || (loginOtpSent && loginOtpInput.length < 4)}>{busy ? <Spinner label="" /> : loginOtpSent ? 'Verify OTP & Sign In' : 'Send Login OTP'}</Button>
                    {loginOtpSent && <button type="button" onClick={() => void handleLoginSendOtp()} disabled={busy} className="w-full text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline">Resend OTP</button>}
                    <button type="button" onClick={() => setLoginMethod('password')} className="w-full text-xs font-semibold text-slate-500 hover:underline">Use password instead</button>
                  </>
                )}
              </div>
              <p className="mt-4 text-center text-sm text-slate-500">
                New business?{' '}
                <button
                  className="font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                  onClick={() => {
                    setLoginError('');
                    setLoginSuccess('');
                    setDuplicateExists(false);
                    setRegisterStep(0);
                    setLoginMethod('otp');
                    setMode('register');
                  }}
                >
                  Register now
                </button>
              </p>
            </div>
          )}

          {mode === 'forgot' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  <ChevronLeft size={16} /> Back to Login
                </button>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  Step {forgotStep === 'identifier' ? '1' : forgotStep === 'otp' ? '2' : '3'} of 3
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                  <KeyRound size={18} />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Reset Password</h2>
                  <p className="text-xs text-slate-500">
                    {forgotStep === 'identifier' && 'Verify your registered mobile number or email'}
                    {forgotStep === 'otp' && 'Enter the verification OTP code'}
                    {forgotStep === 'password' && 'Create a new password for your store'}
                  </p>
                </div>
              </div>

              {resetError && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                  <span>{resetError}</span>
                </div>
              )}

              {forgotStep === 'identifier' && (
                <div className="space-y-3">
                  <div>
                    <Label required>10-Digit Mobile Number or Email</Label>
                    <Input
                      placeholder="e.g. 98XXXXXXXX"
                      value={resetIdentifier}
                      onChange={(e) => setResetIdentifier(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && void handleForgotSendOtp()}
                      autoFocus
                    />
                  </div>
                  <Button
                    className="w-full min-h-[48px] bg-brand text-white font-bold"
                    onClick={() => void handleForgotSendOtp()}
                    disabled={busy}
                  >
                    {busy ? <Spinner label="" /> : 'Verify & Send OTP'}
                  </Button>
                </div>
              )}

              {forgotStep === 'otp' && (
                <div className="space-y-3">
                  {resetOtpMode === 'dev' && resetOtpBanner ? (
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 p-3 flex items-center justify-between text-xs font-bold text-amber-900 dark:text-amber-200">
                      <span>{resetOtpBanner}</span>
                      <span className="uppercase text-[10px] opacity-75">DEV</span>
                    </div>
                  ) : resetOtpStatus ? (
                    <div className="rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 p-3 text-xs font-semibold text-teal-800 dark:text-teal-200">
                      {resetOtpStatus}
                    </div>
                  ) : null}
                  <div>
                    <Label required>Enter 6-Digit OTP</Label>
                    <Input
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="6-digit OTP"
                      value={resetOtpInput}
                      onChange={(e) => setResetOtpInput(e.target.value.replace(/\D/g, ''))}
                      onKeyDown={(e) => e.key === 'Enter' && void handleForgotVerifyOtp()}
                      autoFocus
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      className="flex-1 min-h-[48px] bg-brand text-white font-bold"
                      onClick={() => void handleForgotVerifyOtp()}
                      disabled={busy || resetOtpInput.length < 4}
                    >
                      {busy ? <Spinner label="" /> : 'Verify OTP'}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-h-[48px] text-xs font-bold"
                      onClick={() => void handleForgotSendOtp()}
                      disabled={busy}
                    >
                      Resend
                    </Button>
                  </div>
                </div>
              )}

              {forgotStep === 'password' && (
                <div className="space-y-3">
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 size={15} className="shrink-0" />
                    <span>OTP verified! Enter your new password below.</span>
                  </div>
                  <div>
                    <Label required>New Password (min 6 chars)</Label>
                    <Input
                      type="password"
                      placeholder="New password"
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      autoFocus
                    />
                  </div>
                  <div>
                    <Label required>Confirm New Password</Label>
                    <Input
                      type="password"
                      placeholder="Confirm password"
                      value={resetConfirmPassword}
                      onChange={(e) => setResetConfirmPassword(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && void handleForgotCompleteReset()}
                    />
                  </div>
                  <Button
                    className="w-full min-h-[48px] bg-brand text-white font-bold"
                    onClick={() => void handleForgotCompleteReset()}
                    disabled={busy}
                  >
                    {busy ? <Spinner label="" /> : 'Reset Password & Back to Login'}
                  </Button>
                </div>
              )}
            </div>
          )}

          {mode === 'register' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <button type="button" onClick={() => registerStep === 0 ? setMode('login') : setRegisterStep((step) => Math.max(0, step - 1))} className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
                  <ChevronLeft size={17} /> {registerStep === 0 ? 'Back to sign in' : 'Back'}
                </button>
                <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800 dark:bg-teal-950/50 dark:text-teal-200">
                  Step {registerStep < 2 ? 1 : registerStep - 1} of 4
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-label={'Step ' + (registerStep < 2 ? 1 : registerStep - 1) + ' of 4'}>
                <div className="h-full rounded-full bg-brand transition-all" style={{ width: String(registerStep < 2 ? 25 : (registerStep - 1) * 25) + '%' }} />
              </div>

              {registerStep === 0 && (
                <div className="space-y-4">
                  <div><h2 className="text-xl font-extrabold text-slate-900 dark:text-white">Your mobile number</h2><p className="mt-1 text-sm text-slate-500">We’ll verify it before creating your store account.</p></div>
                  <div><Label required>10-digit mobile number</Label><div className="flex items-center rounded-xl border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-900"><span className="pr-2 text-sm font-semibold text-slate-500">+91</span><Input className="border-0 px-1 shadow-none focus:ring-0" inputMode="numeric" maxLength={10} placeholder="98765 43210" value={phone} onChange={(e) => { setPhone(e.target.value.replace(/\D/g, '')); setOtpSent(false); setOtpVerified(false); setOtpInput(''); }} autoFocus /></div></div>
                  {duplicateExists && <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">This number is already registered. <button type="button" onClick={() => { setMode('login'); setLoginMethod('otp'); }} className="font-bold underline">Sign in instead</button></div>}
                  {checkError && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{checkError}</p>}
                  <Button className="w-full min-h-[50px] bg-brand text-white font-bold" onClick={() => void handleSendOtp()} disabled={busy || checkingDuplicate || duplicateExists || phone.length !== 10}>{busy || checkingDuplicate ? 'Checking number…' : 'Continue with OTP'}</Button>
                </div>
              )}

              {registerStep === 1 && (
                <div className="space-y-4">
                  <div><h2 className="text-xl font-extrabold text-slate-900 dark:text-white">Verify your number</h2><p className="mt-1 text-sm text-slate-500">Enter the code sent to +91 {phone}.</p></div>
                  {otpBanner && <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">{otpBanner} (DEV)</div>}
                  {otpStatusMsg && <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">{otpStatusMsg}</div>}
                  <div><Label required>6-digit verification code</Label><Input autoFocus inputMode="numeric" maxLength={6} placeholder="Enter OTP" value={otpInput} onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && void handleVerifyOtpCode()} /></div>
                  <Button className="w-full min-h-[50px] bg-brand text-white font-bold" onClick={() => void handleVerifyOtpCode()} disabled={busy || otpInput.length < 4}>{busy ? 'Verifying…' : 'Verify & Continue'}</Button>
                  <button type="button" onClick={() => void handleSendOtp()} disabled={busy} className="w-full py-2 text-sm font-semibold text-teal-700 hover:underline dark:text-teal-400">Resend code</button>
                </div>
              )}

              {registerStep === 2 && (
                <div className="space-y-4">
                  <div><h2 className="text-xl font-extrabold text-slate-900 dark:text-white">Tell us about your shop</h2><p className="mt-1 text-sm text-slate-500">We’ll set up your workspace with the right tools.</p></div>
                  <div><Label required>Shop name</Label><Input autoFocus placeholder="e.g. Patel Kirana & General Store" value={shopName} onChange={(e) => setShopName(e.target.value)} /></div>
                  <div><Label required>Owner name</Label><Input placeholder="Your full name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && continueFromNames()} /></div>
                  <Button className="w-full min-h-[50px] bg-brand text-white font-bold" onClick={continueFromNames}>Continue</Button>
                </div>
              )}

              {registerStep === 3 && (
                <div className="space-y-4">
                  <div><h2 className="text-xl font-extrabold text-slate-900 dark:text-white">What kind of business?</h2><p className="mt-1 text-sm text-slate-500">Choose the closest fit. You can configure features later.</p></div>
                  <div className="grid grid-cols-2 gap-3">
                    {[STORE_TYPES[0], STORE_TYPES[1], STORE_TYPES[3], STORE_TYPES[2]].map((st) => {
                      const Icon = st.icon;
                      const active = storeType === st.value;
                      const activeClasses = 'border-teal-600 bg-teal-50 text-brand ring-2 ring-teal-500/30 dark:bg-teal-950/40';
                      const idleClasses = 'border-slate-200 bg-white text-slate-800 hover:border-teal-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100';
                      return <button key={st.value} type="button" onClick={() => setStoreType(st.value)} aria-pressed={active} className={'min-h-[112px] rounded-2xl border p-4 flex flex-col items-center justify-center gap-2 transition-all tactile-btn ' + (active ? activeClasses : idleClasses)}><span className={'h-11 w-11 rounded-xl flex items-center justify-center ' + (active ? 'bg-brand text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300')}><Icon size={21} /></span><span className="text-sm font-extrabold">{t(st.labelKey)}</span></button>;
                    })}
                  </div>
                  <Button className="w-full min-h-[50px] bg-brand text-white font-bold" onClick={() => setRegisterStep(4)}>Continue</Button>
                </div>
              )}

              {registerStep === 4 && (
                <div className="space-y-4">
                  <div><h2 className="text-xl font-extrabold text-slate-900 dark:text-white">Where is your shop?</h2><p className="mt-1 text-sm text-slate-500">Your location helps personalize your business workspace.</p></div>
                  <div><Label required>City</Label><Input autoFocus placeholder="City or town" value={city} onChange={(e) => setCity(e.target.value)} /></div>
                  <div><Label required>State</Label><Input placeholder="State" value={state} onChange={(e) => setState(e.target.value)} /></div>
                  <div><Label>Referral code <span className="font-normal text-slate-400">(optional)</span></Label><Input placeholder="Partner code" value={referralCode} onChange={(e) => setReferralCode(e.target.value.toUpperCase())} className="uppercase font-mono" />{referralInfo && <p className={'mt-1 text-xs ' + (referralInfo.valid ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400')}>{referralInfo.valid ? 'Referred by ' + referralInfo.partnerName + (referralInfo.discountPct ? ' (' + referralInfo.discountPct + '% discount)' : '') : referralInfo.message}</p>}</div>
                  <p className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 dark:bg-slate-900 dark:text-slate-300">Your secure sign-in uses mobile OTP. No password is needed to get started.</p>
                  <Button className="w-full min-h-[50px] bg-brand text-white font-bold" onClick={() => void handleCompleteSignup(storeType)} disabled={busy || !city.trim() || !state.trim()}>{busy ? 'Creating your store…' : 'Create my store'}</Button>
                </div>
              )}
              <p className="pt-1 text-center text-xs text-slate-500">Already have an account? <button type="button" className="font-semibold text-teal-700 hover:underline dark:text-teal-400" onClick={() => setMode('login')}>Sign in</button></p>
            </div>
          )}
          </div>
          <LegalFooter className="mt-4" />
        </div>
      </main>
    </div>
  );
}
