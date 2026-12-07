import { useState } from 'react';
import { Store, Phone, Lock, ArrowRight, ShieldCheck, ArrowLeft, KeyRound, CheckCircle2 } from 'lucide-react';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import { supabase } from '@/lib/supabase';
import { Button, Input, Label, useToast, Spinner } from '@/components/ui';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ThemeWipeButton } from '@/components/ThemeWipeButton';
import { LegalFooter } from '@/components/LegalPages';
import { sendOtp, verifyOtp, sendResetOtp, verifyResetOtp, type ServiceMode } from '@/services/otp';

export function AuthScreen() {
  const { login } = useCustomerAuth();
  const { brand } = useBrand();
  const { t } = useLanguage();
  const { show, node: toastNode } = useToast();

  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpMode, setOtpMode] = useState<ServiceMode | ''>('');
  const [otpBanner, setOtpBanner] = useState('');
  const [otpStatusMsg, setOtpStatusMsg] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpVerified, setOtpVerified] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');

  // Forgot Password flow
  const [forgotMode, setForgotMode] = useState(false);
  const [forgotStep, setForgotStep] = useState<'identifier' | 'otp' | 'password'>('identifier');
  const [resetPhone, setResetPhone] = useState('');
  const [resetOtpInput, setResetOtpInput] = useState('');
  const [resetOtpMode, setResetOtpMode] = useState<ServiceMode | ''>('');
  const [resetOtpBanner, setResetOtpBanner] = useState('');
  const [resetOtpStatus, setResetOtpStatus] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetError, setResetError] = useState('');

  async function handleSendOtp() {
    const res = await sendOtp(phone, 'whatsapp', 'login');
    if (!res.sent) return show(res.message, true);
    setOtpSent(true);
    setOtpVerified(false);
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

  async function handleVerifyOtp() {
    const res = await verifyOtp(phone, otpInput, 'login');
    if (!res.valid) return show(res.message || 'Invalid OTP', true);
    setOtpVerified(true);
    show('OTP Verified!');
  }

  async function handleSubmit(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setSuccessMsg('');
    if (!/^\d{10}$/.test(phone)) {
      show('Enter a valid 10-digit mobile number', true);
      return;
    }
    if (!password) {
      show('Enter your password', true);
      return;
    }

    setBusy(true);
    const res = await login(phone, password);
    setBusy(false);

    if (!res.ok) {
      show(res.error || 'Login failed', true);
    }
  }

  function openForgot() {
    setResetError('');
    setSuccessMsg('');
    setResetPhone(phone);
    setResetOtpInput('');
    setResetOtpMode('');
    setResetOtpBanner('');
    setResetOtpStatus('');
    setNewPassword('');
    setConfirmPassword('');
    setForgotStep('identifier');
    setForgotMode(true);
  }

  async function handleResetSendOtp(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setResetError('');
    const digits = resetPhone.replace(/\D/g, '').slice(-10);
    if (digits.length !== 10) {
      setResetError('Enter your registered 10-digit mobile number.');
      return;
    }

    setBusy(true);
    try {
      const { data: exists, error: checkErr } = await supabase.rpc('check_user_exists', {
        p_email: null,
        p_phone: digits,
        p_scope: 'customer',
      });
      if (checkErr) throw checkErr;
      if (!exists) {
        setResetError('No registered buyer account found with this mobile number.');
        return;
      }

      const otpRes = await sendResetOtp(digits);
      if (!otpRes.sent) {
        setResetError(otpRes.message || 'Could not send OTP.');
        return;
      }

      setResetOtpMode(otpRes.mode);
      if (otpRes.mode === 'dev' && otpRes.devOtp) {
        setResetOtpBanner(`${t('auth.devOtpBanner')}: ${otpRes.devOtp}`);
        setResetOtpStatus('');
      } else {
        setResetOtpBanner('');
        setResetOtpStatus(otpRes.message || `OTP sent to +91 ${digits}`);
      }
      setResetOtpInput('');
      setForgotStep('otp');
    } catch (err: unknown) {
      setResetError(err instanceof Error ? err.message : 'Account verification failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setResetError('');
    setBusy(true);
    try {
      const res = await verifyResetOtp(resetPhone, resetOtpInput);
      if (!res.valid) {
        setResetError(res.message || 'Invalid OTP');
        return;
      }
      setForgotStep('password');
    } finally {
      setBusy(false);
    }
  }

  async function handleCompletePasswordReset(e: React.FormEvent) {
    e.preventDefault();
    setResetError('');

    if (newPassword.length < 6) {
      setResetError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const digits = resetPhone.replace(/\D/g, '').slice(-10);
      const { error } = await supabase.rpc('reset_user_password_with_otp', {
        p_identifier: digits,
        p_new_password: newPassword,
        p_scope: 'customer',
      });
      if (error) throw error;

      setPhone(digits);
      setPassword('');
      setForgotMode(false);
      setSuccessMsg('Password updated! Sign in with your new password.');
      show('Password updated successfully!');
    } catch (err: unknown) {
      setResetError(err instanceof Error ? err.message : 'Failed to reset password');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex bg-white dark:bg-[#0F1115]">
      {/* Left brand panel — desktop only */}
      <aside className="hidden lg:flex w-[46%] xl:w-[48%] shrink-0 flex-col justify-between bg-[#0A1F1D] text-white p-10 xl:p-14">
        <div className="flex items-center gap-3">
          {brand.logo_url ? (
            <img src={brand.logo_url} alt={brand.app_name} className="w-10 h-10 rounded-lg object-cover border border-white/20 bg-white" />
          ) : (
            <div className="w-10 h-10 rounded-lg bg-[#0F766E] flex items-center justify-center">
              <Store size={20} />
            </div>
          )}
          <div>
            <p className="font-bold tracking-tight leading-tight">{brand.app_name}</p>
            <p className="text-xs text-white/60 leading-tight">{brand.tagline}</p>
          </div>
        </div>

        <div className="max-w-md">
          <h1 className="text-3xl xl:text-4xl font-bold tracking-tight leading-[1.2]">
            Order from your supplier in seconds.
          </h1>
          <p className="mt-4 text-sm text-white/70 leading-relaxed">
            Browse live inventory, place bulk orders, and settle your credit ledger from one app.
          </p>
          <div className="mt-8 grid grid-cols-3 border border-white/15 divide-x divide-white/15">
            <div className="p-4">
              <p className="text-xl font-bold tabular-nums">₹4.2Cr+</p>
              <p className="text-[11px] text-white/60 mt-0.5">Monthly order volume</p>
            </div>
            <div className="p-4">
              <p className="text-xl font-bold tabular-nums">12,000+</p>
              <p className="text-[11px] text-white/60 mt-0.5">Connected buyers</p>
            </div>
            <div className="p-4">
              <p className="text-xl font-bold tabular-nums">99.9%</p>
              <p className="text-[11px] text-white/60 mt-0.5">Live uptime</p>
            </div>
          </div>
        </div>

        <ul className="space-y-3 text-sm text-white/80">
          <li className="flex items-center gap-3"><ShieldCheck size={16} className="text-emerald-400 shrink-0" /> Fast Order &amp; Dispatch</li>
          <li className="flex items-center gap-3"><Phone size={16} className="text-emerald-400 shrink-0" /> Live Credit Ledger</li>
          <li className="flex items-center gap-3"><CheckCircle2 size={16} className="text-emerald-400 shrink-0" /> Instant UPI &amp; Invoices</li>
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
          {/* Mobile-only brand header */}
          <div className="text-center mb-6 lg:hidden">
            {brand.logo_url ? (
              <img src={brand.logo_url} alt={brand.app_name} className="mx-auto w-14 h-14 rounded-xl object-cover border border-slate-200 bg-white" />
            ) : (
              <div className="mx-auto w-12 h-12 rounded-xl bg-brand text-white flex items-center justify-center">
                <Store size={24} />
              </div>
            )}
            <h1 className="mt-3 text-2xl font-extrabold text-brand tracking-tight">{brand.app_name}</h1>
            <p className="text-sm text-slate-500 mt-1 font-medium">{brand.tagline}</p>
          </div>

          <div className="hidden lg:block mb-5">
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              {forgotMode ? 'Reset Password' : 'Buyer Sign In'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              {forgotMode
                ? 'Verify your registered mobile number via OTP'
                : 'Sign in with the mobile number registered by your supplier'}
            </p>
          </div>

          <div className="border border-slate-200 dark:border-[#262b36] bg-white dark:bg-[#161920] p-5 sm:p-6">
          {!forgotMode ? (
            <>
              <div className="mb-4 lg:hidden">
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Buyer Sign In</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sign in with the mobile number registered by your supplier.
                </p>
              </div>

              <LanguageSwitcher className="mb-4 lg:hidden" />

              {successMsg && (
                <div className="mb-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 size={15} className="shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <Label required>10-Digit Mobile Number</Label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                        <Phone size={16} />
                      </div>
                      <Input
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        placeholder="e.g. 9811122233"
                        className="pl-10 min-h-[48px]"
                        value={phone}
                        onChange={(e) => {
                          setPhone(e.target.value.replace(/\D/g, ''));
                          setOtpSent(false);
                          setOtpVerified(false);
                          setOtpBanner('');
                          setOtpStatusMsg('');
                          setOtpInput('');
                        }}
                        disabled={busy}
                        autoFocus
                      />
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => void handleSendOtp()}
                      className="shrink-0 min-h-[48px] text-xs font-bold"
                    >
                      {t('auth.sendOtp')}
                    </Button>
                  </div>
                </div>

                {otpSent && (
                  <div
                    className={`rounded-xl border p-3 space-y-2 ${
                      otpMode === 'dev' && otpBanner
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700'
                        : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div
                      className={`flex items-center justify-between text-xs font-bold ${
                        otpMode === 'dev' && otpBanner
                          ? 'text-amber-900 dark:text-amber-200'
                          : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <span>
                        {otpMode === 'dev' && otpBanner
                          ? `${otpBanner} (DEV)`
                          : otpStatusMsg || 'Enter the 6-digit verification OTP'}
                      </span>
                      {otpVerified && (
                        <span className="text-emerald-700 inline-flex items-center gap-1">
                          <ShieldCheck size={13} /> Verified
                        </span>
                      )}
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
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => void handleVerifyOtp()}
                          className="shrink-0 text-xs"
                        >
                          {t('auth.verifyOtp')}
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <Label required>Password</Label>
                    <button
                      type="button"
                      onClick={openForgot}
                      className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                    >
                      Forgot Password?
                    </button>
                  </div>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Lock size={16} />
                    </div>
                    <Input
                      type="password"
                      placeholder="Enter your password"
                      className="pl-10 min-h-[48px]"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={busy}
                    />
                  </div>
                </div>

                <Button
                  type="submit"
                  className="w-full mt-2 font-bold min-h-[48px] bg-brand text-white text-base tactile-btn"
                  disabled={busy || phone.length !== 10 || !password}
                >
                  {busy ? (
                    <div className="flex items-center gap-2">
                      <Spinner label="" />
                      <span>Logging in...</span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-center gap-2">
                      <span>Login to Shop</span>
                      <ArrowRight size={18} />
                    </div>
                  )}
                </Button>
              </form>
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setForgotMode(false)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  <ArrowLeft size={15} /> Back to Login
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
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Reset Buyer Password</h2>
                  <p className="text-xs text-slate-500">
                    {forgotStep === 'identifier' && 'Verify your registered mobile number'}
                    {forgotStep === 'otp' && 'Enter the 6-digit OTP code'}
                    {forgotStep === 'password' && 'Set a new password (min 6 characters)'}
                  </p>
                </div>
              </div>

              {resetError && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  {resetError}
                </div>
              )}

              {forgotStep === 'identifier' && (
                <form onSubmit={handleResetSendOtp} className="space-y-4">
                  <div>
                    <Label required>Registered 10-Digit Mobile Number</Label>
                    <Input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      placeholder="e.g. 9811122233"
                      className="min-h-[48px]"
                      value={resetPhone}
                      onChange={(e) => setResetPhone(e.target.value.replace(/\D/g, ''))}
                      autoFocus
                    />
                  </div>
                  <Button
                    type="submit"
                    className="w-full min-h-[48px] bg-brand text-white font-bold"
                    disabled={busy || resetPhone.length !== 10}
                  >
                    {busy ? <Spinner label="" /> : 'Verify & Send OTP'}
                  </Button>
                </form>
              )}

              {forgotStep === 'otp' && (
                <form onSubmit={handleResetVerifyOtp} className="space-y-4">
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
                      placeholder="Enter 6-digit OTP"
                      className="min-h-[48px]"
                      value={resetOtpInput}
                      onChange={(e) => setResetOtpInput(e.target.value.replace(/\D/g, ''))}
                      autoFocus
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="submit"
                      className="flex-1 min-h-[48px] bg-brand text-white font-bold"
                      disabled={busy || resetOtpInput.length < 4}
                    >
                      {busy ? <Spinner label="" /> : 'Verify OTP'}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-h-[48px] text-xs font-bold"
                      onClick={() => void handleResetSendOtp()}
                      disabled={busy}
                    >
                      Resend
                    </Button>
                  </div>
                </form>
              )}

              {forgotStep === 'password' && (
                <form onSubmit={handleCompletePasswordReset} className="space-y-4">
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 size={15} className="shrink-0" />
                    <span>OTP verified for +91 {resetPhone}</span>
                  </div>
                  <div>
                    <Label required>New Password</Label>
                    <Input
                      type="password"
                      placeholder="Minimum 6 characters"
                      className="min-h-[48px]"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      autoFocus
                    />
                  </div>
                  <div>
                    <Label required>Confirm New Password</Label>
                    <Input
                      type="password"
                      placeholder="Re-enter password"
                      className="min-h-[48px]"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                    />
                  </div>
                  <Button
                    type="submit"
                    className="w-full min-h-[48px] bg-brand text-white font-bold"
                    disabled={busy}
                  >
                    {busy ? <Spinner label="" /> : 'Reset Password & Login'}
                  </Button>
                </form>
              )}
            </div>
          )}
          </div>
        </div>

        {/* Security / Wholesale Notice Footer */}
        <p className="mt-5 text-center text-xs text-slate-500 leading-relaxed px-4 max-w-md">
          Accounts are created by your Distributor or Wholesaler. Need help? Contact your supplier.
        </p>
        <LegalFooter className="mt-2" />
      </main>
    </div>
  );
}
