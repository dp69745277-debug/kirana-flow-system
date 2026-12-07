import React, { useState } from 'react';
import {
  ShieldCheck,
  Lock,
  User,
  Eye,
  EyeOff,
  ArrowRight,
  ArrowLeft,
  KeyRound,
  CheckCircle2,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAdminAuth } from '@/context/AdminAuthContext';
import { useBrand } from '@/context/BrandContext';
import { sendResetOtp, verifyResetOtp, type ServiceMode } from '@/services/otp';
import { Button, Input, Label, Card, Badge, BlurText } from '@/components/ui';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ThemeWipeButton } from '@/components/ThemeWipeButton';

type ForgotStep = 'identifier' | 'otp' | 'password';

export const LoginScreen: React.FC = () => {
  const { signIn } = useAdminAuth();
  const { brand } = useBrand();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Forgot Password state
  const [forgotMode, setForgotMode] = useState(false);
  const [forgotStep, setForgotStep] = useState<ForgotStep>('identifier');
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpBanner, setOtpBanner] = useState('');
  const [otpServerMode, setOtpServerMode] = useState<ServiceMode | ''>('');
  const [otpStatusText, setOtpStatusText] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const openForgot = () => {
    setError(null);
    setSuccessNotice(null);
    setResetError(null);
    setResetIdentifier(identifier.trim());
    setOtpInput('');
    setOtpBanner('');
    setOtpServerMode('');
    setOtpStatusText('');
    setNewPassword('');
    setConfirmPassword('');
    setForgotStep('identifier');
    setForgotMode(true);
  };

  const closeForgot = () => {
    setForgotMode(false);
    setResetError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessNotice(null);
    setLoading(true);

    const res = await signIn(identifier, password);
    setLoading(false);

    if (!res.success) {
      setError(res.error || 'Failed to authenticate');
    }
  };

  const handleSendResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);
    const raw = resetIdentifier.trim();
    const isEmail = raw.includes('@');
    const digits = raw.replace(/\D/g, '').slice(-10);

    if (!raw || (!isEmail && digits.length !== 10)) {
      setResetError('Enter your registered Super Admin email or 10-digit mobile number.');
      return;
    }

    setResetBusy(true);
    try {
      const { data: exists, error: checkErr } = await supabase.rpc('check_user_exists', {
        p_email: isEmail ? raw.toLowerCase() : null,
        p_phone: isEmail ? null : digits,
        p_scope: 'admin',
      });

      if (checkErr) throw checkErr;
      if (!exists) {
        setResetError('No active Platform Admin account found for this email or mobile number.');
        return;
      }

      const otpRes = await sendResetOtp(isEmail ? raw.toLowerCase() : digits);
      if (!otpRes.sent) {
        setResetError(otpRes.message || 'Could not send OTP.');
        return;
      }

      setOtpServerMode(otpRes.mode);
      if (otpRes.mode === 'dev' && otpRes.devOtp) {
        setOtpBanner(`Test OTP: ${otpRes.devOtp}`);
        setOtpStatusText('');
      } else {
        setOtpBanner('');
        setOtpStatusText(otpRes.message || 'Verification OTP sent to your registered mobile.');
      }
      setOtpInput('');
      setForgotStep('otp');
    } catch (err: unknown) {
      setResetError((err as Error).message || 'Could not verify admin account');
    } finally {
      setResetBusy(false);
    }
  };

  const handleVerifyResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetBusy(true);
    try {
      const res = await verifyResetOtp(resetIdentifier, otpInput);
      if (!res.valid) {
        setResetError(res.message || 'Invalid OTP code');
        return;
      }
      setForgotStep('password');
    } finally {
      setResetBusy(false);
    }
  };

  const handleCompletePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);

    if (newPassword.length < 6) {
      setResetError('Password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError('New password and Confirm password do not match.');
      return;
    }

    setResetBusy(true);
    try {
      const { error: rpcErr } = await supabase.rpc('reset_user_password_with_otp', {
        p_identifier: resetIdentifier.trim(),
        p_new_password: newPassword,
        p_scope: 'admin',
      });

      if (rpcErr) throw rpcErr;

      setIdentifier(resetIdentifier.trim());
      setPassword('');
      setForgotMode(false);
      setSuccessNotice('Password updated successfully! Sign in with your new password.');
    } catch (err: unknown) {
      setResetError((err as Error).message || 'Failed to update password');
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center items-center p-4 sm:p-6 bg-[#F8FAFC] dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 relative">
      <div className="absolute top-4 right-4 z-20 flex items-center gap-2">
        <LanguageSwitcher compact />
        <ThemeWipeButton />
      </div>

      <div className="w-full max-w-md space-y-6 relative z-10">
        {/* Header Icon & Title */}
        <div className="text-center space-y-2">
          {brand.logo_url ? (
            <img
              src={brand.logo_url}
              alt={brand.app_name}
              className="w-16 h-16 rounded-2xl object-cover mx-auto shadow-lg border border-slate-200 bg-white mb-1"
            />
          ) : (
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-brand text-white shadow-lg mb-1">
              <ShieldCheck className="w-7 h-7" />
            </div>
          )}
          <BlurText
            as="h1"
            text={`${brand.app_name} Super Admin`}
            delay={80}
            stepDuration={0.28}
            blur={6}
            distance={16}
            animateBy="words"
            direction="top"
            trigger="load"
            className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white justify-center"
          />
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
            {brand.tagline}
          </p>
        </div>

        {/* Auth Card */}
        <Card className="p-6 sm:p-8 bg-white dark:bg-slate-900 shadow-sm border border-slate-200 dark:border-slate-800">
          {!forgotMode ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex items-center justify-between pb-1">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Admin Authentication
                </span>
                <Badge variant="emerald" size="xs">
                  Protected Portal
                </Badge>
              </div>

              {successNotice && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{successNotice}</span>
                </div>
              )}

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-medium">
                  {error}
                </div>
              )}

              <div>
                <Label required>Email or 10-Digit Mobile</Label>
                <div className="relative">
                  <Input
                    type="text"
                    placeholder="Enter email or 10-digit mobile"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className="pl-9 font-medium"
                    autoFocus
                    required
                  />
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                </div>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                  Enter your registered admin email or mobile number.
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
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
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter your admin password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-9 pr-10 font-medium"
                    required
                  />
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full mt-2 min-h-[48px]"
                loading={loading}
                icon={<ArrowRight className="w-4 h-4" />}
              >
                Sign In to Super Admin
              </Button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-1">
                <button
                  type="button"
                  onClick={closeForgot}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to Login
                </button>
                <Badge variant="amber" size="xs">
                  OTP Recovery ({forgotStep === 'identifier' ? '1/3' : forgotStep === 'otp' ? '2/3' : '3/3'})
                </Badge>
              </div>

              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Reset Super Admin Password
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    {forgotStep === 'identifier' && 'Step 1: Verify your registered admin email or mobile.'}
                    {forgotStep === 'otp' && 'Step 2: Enter the 6-digit OTP sent to verify ownership.'}
                    {forgotStep === 'password' && 'Step 3: Choose a new password (min 6 characters).'}
                  </p>
                </div>
              </div>

              {resetError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 font-medium">
                  {resetError}
                </div>
              )}

              {forgotStep === 'identifier' && (
                <form onSubmit={handleSendResetOtp} className="space-y-4">
                  <div>
                    <Label required>Registered Email or 10-Digit Mobile</Label>
                    <Input
                      type="text"
                      placeholder="admin@domain.com or 98XXXXXXXX"
                      value={resetIdentifier}
                      onChange={(e) => setResetIdentifier(e.target.value)}
                      autoFocus
                      required
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    className="w-full min-h-[48px]"
                    loading={resetBusy}
                  >
                    Verify Account &amp; Send OTP
                  </Button>
                </form>
              )}

              {forgotStep === 'otp' && (
                <form onSubmit={handleVerifyResetOtp} className="space-y-4">
                  {otpServerMode === 'dev' && otpBanner ? (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
                      <span>{otpBanner}</span>
                      <span className="uppercase text-[10px] opacity-80">DEV</span>
                    </div>
                  ) : otpStatusText ? (
                    <div className="p-3 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-xs font-semibold text-teal-800 dark:text-teal-200">
                      {otpStatusText}
                    </div>
                  ) : null}

                  <div>
                    <Label required>Enter 6-Digit OTP</Label>
                    <Input
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="Enter 6-digit OTP"
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
                      autoFocus
                      required
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      className="flex-1 min-h-[48px]"
                      loading={resetBusy}
                    >
                      Verify OTP
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      onClick={handleSendResetOtp}
                      disabled={resetBusy}
                    >
                      Resend
                    </Button>
                  </div>
                </form>
              )}

              {forgotStep === 'password' && (
                <form onSubmit={handleCompletePasswordReset} className="space-y-4">
                  <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>OTP Verified for {resetIdentifier}</span>
                  </div>

                  <div>
                    <Label required>New Password (min 6 chars)</Label>
                    <div className="relative">
                      <Input
                        type={showNewPassword ? 'text' : 'password'}
                        placeholder="Enter new password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="pr-10"
                        autoFocus
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword(!showNewPassword)}
                        className="absolute right-3 top-3 text-slate-400"
                      >
                        {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <Label required>Confirm New Password</Label>
                    <Input
                      type={showNewPassword ? 'text' : 'password'}
                      placeholder="Re-enter new password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                    />
                  </div>

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    className="w-full min-h-[48px]"
                    loading={resetBusy}
                  >
                    Update Password &amp; Login
                  </Button>
                </form>
              )}
            </div>
          )}
        </Card>

        {/* Security Footer */}
        <div className="text-center text-[11px] text-slate-400 dark:text-slate-600 flex items-center justify-center gap-2">
          <span>Row Level Security (RLS) Active</span>
          <span>•</span>
          <span>PostgreSQL 17</span>
          <span>•</span>
          <span>Role: Super Admin</span>
        </div>
      </div>
    </div>
  );
};
