import React, { useEffect, useState } from 'react';
import {
  Handshake,
  Phone,
  Lock,
  User,
  Mail,
  Wallet,
  Tag,
  ArrowRight,
  KeyRound,
  MessageSquare,
  CheckCircle2,
  AlertTriangle,
  ArrowLeft,
  Eye,
  EyeOff,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { usePartnerAuth } from '@/context/PartnerAuthContext';
import { useBrand } from '@/context/BrandContext';
import { normalizePhone10 } from '@/lib/format';
import { sendResetOtp, verifyResetOtp, type ServiceMode } from '@/services/otp';
import { Button, Card, Input, Label, Badge, useToast } from '@/components/ui';
import { LegalFooter } from '@/components/LegalPages';
import { ThemeWipeButton } from '@/components/ThemeWipeButton';
import type { PartnerProgramDefaults } from '@/lib/types';

type AuthMode = 'login' | 'signup' | 'forgot';
type ForgotStep = 1 | 2 | 3;

export const AuthScreen: React.FC = () => {
  const { brand } = useBrand();
  const { login, signup } = usePartnerAuth();
  const { toast } = useToast();

  const [mode, setMode] = useState<AuthMode>('login');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Program defaults preview for new signups
  const [defaults, setDefaults] = useState<PartnerProgramDefaults>({
    default_partner_commission_type: 'percent',
    default_partner_commission_value: 20,
    referral_buyer_discount_pct: 0,
  });

  // Login fields
  const [loginPhone, setLoginPhone] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Signup fields
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [upiId, setUpiId] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [password, setPassword] = useState('');

  // Forgot Password fields
  const [forgotStep, setForgotStep] = useState<ForgotStep>(1);
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotChannel, setForgotChannel] = useState<'whatsapp' | 'sms' | 'email'>('whatsapp');
  const [forgotOtp, setForgotOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [otpMode, setOtpMode] = useState<ServiceMode | ''>('');
  const [otpStatusMsg, setOtpStatusMsg] = useState('');

  useEffect(() => {
    supabase.rpc('get_partner_program_defaults').then(({ data, error }) => {
      if (!error && data && typeof data === 'object') {
        const d = data as Partial<PartnerProgramDefaults>;
        setDefaults({
          default_partner_commission_type:
            d.default_partner_commission_type === 'flat' ? 'flat' : 'percent',
          default_partner_commission_value: Number(d.default_partner_commission_value ?? 20),
          referral_buyer_discount_pct: Number(d.referral_buyer_discount_pct ?? 0),
        });
      }
    });
  }, []);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErrorMsg(null);
    if (next === 'forgot') {
      setForgotStep(1);
      setForgotOtp('');
      setNewPassword('');
      setConfirmPassword('');
      setDevOtpHint(null);
      setOtpMode('');
      setOtpStatusMsg('');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await login(loginPhone, loginPassword);
      if (!res.ok) {
        setErrorMsg(res.error || 'Login failed');
      } else {
        toast('Welcome back to Partner Portal!', 'success');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanName = name.trim();
    const digits = normalizePhone10(phone);
    if (!cleanName) {
      setErrorMsg('Please enter your full name');
      return;
    }
    if (digits.length !== 10) {
      setErrorMsg('Please enter a valid 10-digit mobile number');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters');
      return;
    }

    setSubmitting(true);
    try {
      const { data: exists, error: chkErr } = await supabase.rpc('check_user_exists', {
        p_email: email.trim() ? email.trim().toLowerCase() : null,
        p_phone: digits,
        p_scope: 'partner',
      });

      if (!chkErr && exists === true) {
        setErrorMsg(
          'A partner account already exists with this mobile number or email. Please sign in or reset your password.'
        );
        return;
      }

      const res = await signup({
        name: cleanName,
        phone: digits,
        email: email.trim(),
        upiId: upiId.trim(),
        referralCode: referralCode.trim(),
        password,
      });

      if (!res.ok) {
        setErrorMsg(res.error || 'Could not create partner account');
      } else {
        toast('Partner account created! Your referral link is ready.', 'success');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const raw = forgotIdentifier.trim();
    const isEmail = raw.includes('@');
    const digits = normalizePhone10(raw);

    if (!isEmail && digits.length !== 10) {
      setErrorMsg('Enter your registered 10-digit mobile number or email');
      return;
    }

    setSubmitting(true);
    try {
      const { data: exists, error: chkErr } = await supabase.rpc('check_user_exists', {
        p_email: isEmail ? raw.toLowerCase() : null,
        p_phone: isEmail ? null : digits,
        p_scope: 'partner',
      });

      if (chkErr) {
        setErrorMsg(chkErr.message);
        return;
      }
      if (!exists) {
        setErrorMsg('No Partner account found for that mobile number or email.');
        return;
      }

      const channel = isEmail ? 'email' : forgotChannel;
      const otpRes = await sendResetOtp(isEmail ? raw.toLowerCase() : digits, channel);
      if (!otpRes.sent) {
        setErrorMsg(otpRes.message);
        return;
      }

      setOtpMode(otpRes.mode);
      if (otpRes.mode === 'dev' && otpRes.devOtp) {
        setDevOtpHint(otpRes.devOtp);
        setOtpStatusMsg('');
      } else {
        setDevOtpHint(null);
        setOtpStatusMsg(otpRes.message || 'Verification OTP sent to your mobile.');
      }
      setForgotStep(2);
      toast(otpRes.message, 'info');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!forgotOtp.trim()) {
      setErrorMsg('Enter the 6-digit OTP');
      return;
    }

    setSubmitting(true);
    try {
      const raw = forgotIdentifier.trim();
      const target = raw.includes('@') ? raw.toLowerCase() : normalizePhone10(raw);
      const res = await verifyResetOtp(target, forgotOtp.trim());
      if (!res.valid) {
        setErrorMsg(res.message || 'Invalid OTP');
        return;
      }
      setForgotStep(3);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (newPassword.length < 6) {
      setErrorMsg('New password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Passwords do not match');
      return;
    }

    setSubmitting(true);
    try {
      const raw = forgotIdentifier.trim();
      const target = raw.includes('@') ? raw.toLowerCase() : normalizePhone10(raw);

      const { data, error } = await supabase.rpc('reset_user_password_with_otp', {
        p_identifier: target,
        p_new_password: newPassword,
        p_scope: 'partner',
      });

      if (error || !(data as { ok?: boolean } | null)?.ok) {
        setErrorMsg(error?.message || 'Password reset failed');
        return;
      }

      toast('Password updated! Please sign in with your new password.', 'success');
      setLoginPhone(target);
      setLoginPassword('');
      switchMode('login');
    } finally {
      setSubmitting(false);
    }
  };

  const commissionLabel =
    defaults.default_partner_commission_type === 'flat'
      ? `₹${defaults.default_partner_commission_value} flat per paid store`
      : `${defaults.default_partner_commission_value}% commission on paid subscriptions`;

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0F172A] flex flex-col justify-between p-4 sm:p-6">
      <div className="max-w-md w-full mx-auto flex justify-end">
        <ThemeWipeButton />
      </div>

      <div className="w-full max-w-md mx-auto my-auto py-4 space-y-5">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center">
            {brand.logo_url ? (
              <img
                src={brand.logo_url}
                alt={brand.app_name}
                className="w-12 h-12 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 bg-white shadow-sm"
              />
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-brand text-white flex items-center justify-center shadow-sm">
                <Handshake className="w-6 h-6" />
              </div>
            )}
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              {brand.app_name} Partner Portal
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Refer retail stores, wholesalers, and distributors to earn UPI commissions.
            </p>
          </div>
          <div className="flex justify-center pt-1">
            <Badge variant="teal" size="md">
              {commissionLabel}
              {defaults.referral_buyer_discount_pct > 0
                ? ` • ${defaults.referral_buyer_discount_pct}% store discount`
                : ''}
            </Badge>
          </div>
        </div>

        <Card className="p-5 sm:p-6 space-y-5">
          {mode !== 'forgot' && (
            <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                  mode === 'login'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
                }`}
              >
                Partner Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                  mode === 'signup'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
                }`}
              >
                Join Partner Program
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs font-medium text-rose-700 dark:text-rose-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <Label required>Registered Mobile Number</Label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <Input
                    type="tel"
                    inputMode="tel"
                    placeholder="10-digit mobile number"
                    value={loginPhone}
                    onChange={(e) => setLoginPhone(e.target.value)}
                    className="pl-10"
                    required
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Password <span className="text-rose-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                  >
                    Forgot Password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter your password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className="pl-10 pr-10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                variant="primary"
                className="w-full"
                loading={submitting}
                icon={<ArrowRight className="w-4 h-4" />}
              >
                Sign In to Partner Dashboard
              </Button>
            </form>
          )}

          {mode === 'signup' && (
            <form onSubmit={handleSignup} className="space-y-3.5">
              <div>
                <Label required>Full Name</Label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <Input
                    type="text"
                    placeholder="e.g. Ramesh Kulkarni"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="pl-10"
                    required
                  />
                </div>
              </div>

              <div>
                <Label required>Mobile Number (10 digits)</Label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <Input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="9876543210"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    className="pl-10"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label>Email (Optional)</Label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <Input
                      type="email"
                      placeholder="you@email.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="pl-10"
                    />
                  </div>
                </div>

                <div>
                  <Label>UPI ID (For Payouts)</Label>
                  <div className="relative">
                    <Wallet className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <Input
                      type="text"
                      placeholder="name@okaxis"
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                      className="pl-10"
                    />
                  </div>
                </div>
              </div>

              <div>
                <Label>Custom Referral Code (Optional)</Label>
                <div className="relative">
                  <Tag className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <Input
                    type="text"
                    placeholder="e.g. RAMESH20 (auto-generated if blank)"
                    value={referralCode}
                    onChange={(e) =>
                      setReferralCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))
                    }
                    className="pl-10 uppercase font-mono"
                    maxLength={20}
                  />
                </div>
              </div>

              <div>
                <Label required>Password (min 6 characters)</Label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Create a strong password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-10 pr-10"
                    required
                    minLength={6}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                variant="emerald"
                className="w-full"
                loading={submitting}
                icon={<Handshake className="w-4 h-4" />}
              >
                Create Partner Account
              </Button>
            </form>
          )}

          {mode === 'forgot' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Reset Partner Password
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back
                </button>
              </div>

              <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                {[1, 2, 3].map((step) => (
                  <span
                    key={step}
                    className={`flex-1 py-1 rounded-lg text-center border ${
                      forgotStep === step
                        ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300'
                        : forgotStep > step
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400'
                    }`}
                  >
                    {step === 1 ? '1. Account' : step === 2 ? '2. OTP' : '3. Password'}
                  </span>
                ))}
              </div>

              {forgotStep === 1 && (
                <form onSubmit={handleSendResetOtp} className="space-y-3.5">
                  <div>
                    <Label required>Registered Mobile Number or Email</Label>
                    <Input
                      type="text"
                      placeholder="10-digit mobile number or email"
                      value={forgotIdentifier}
                      onChange={(e) => setForgotIdentifier(e.target.value)}
                      required
                    />
                  </div>

                  {!forgotIdentifier.includes('@') && (
                    <div>
                      <Label>Send OTP via</Label>
                      <div className="grid grid-cols-2 gap-2">
                        {(['whatsapp', 'sms'] as const).map((ch) => (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => setForgotChannel(ch)}
                            className={`py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                              forgotChannel === ch
                                ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-700 text-teal-800 dark:text-teal-300'
                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            {ch === 'whatsapp' ? 'WhatsApp' : 'SMS'}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <Button type="submit" variant="primary" className="w-full" loading={submitting}>
                    Send Verification OTP
                  </Button>
                </form>
              )}

              {forgotStep === 2 && (
                <form onSubmit={handleVerifyResetOtp} className="space-y-3.5">
                  {otpMode === 'dev' && devOtpHint ? (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 font-medium flex items-center justify-between gap-2">
                      <span>
                        Dev Test OTP Mode active — use OTP:{' '}
                        <strong className="font-mono">{devOtpHint}</strong>
                      </span>
                      <span className="uppercase text-[10px] font-bold opacity-80">DEV</span>
                    </div>
                  ) : otpStatusMsg ? (
                    <div className="p-3 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-xs text-teal-800 dark:text-teal-200 font-semibold">
                      {otpStatusMsg}
                    </div>
                  ) : null}
                  <div>
                    <Label required>Enter 6-Digit OTP</Label>
                    <Input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="Enter 6-digit OTP"
                      value={forgotOtp}
                      onChange={(e) => setForgotOtp(e.target.value)}
                      className="font-mono text-center tracking-widest text-base"
                      required
                    />
                  </div>
                  <Button type="submit" variant="primary" className="w-full" loading={submitting}>
                    Verify OTP
                  </Button>
                </form>
              )}

              {forgotStep === 3 && (
                <form onSubmit={handleResetPassword} className="space-y-3.5">
                  <div>
                    <Label required>New Password</Label>
                    <Input
                      type="password"
                      minLength={6}
                      placeholder="At least 6 characters"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <Label required>Confirm New Password</Label>
                    <Input
                      type="password"
                      minLength={6}
                      placeholder="Re-enter new password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="emerald"
                    className="w-full"
                    loading={submitting}
                    icon={<CheckCircle2 className="w-4 h-4" />}
                  >
                    Save New Password
                  </Button>
                </form>
              )}
            </div>
          )}
        </Card>
      </div>

      <LegalFooter className="max-w-md mx-auto w-full" />
    </div>
  );
};
