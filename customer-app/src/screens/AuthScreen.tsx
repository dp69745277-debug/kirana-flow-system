import { useState } from 'react';
import { Store, Phone, Lock, ArrowRight, ShieldCheck } from 'lucide-react';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import { Button, Input, Label, Card, useToast, Spinner, BlurText } from '@/components/ui';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ThemeWipeButton } from '@/components/ThemeWipeButton';
import { sendOtp, verifyOtp, MODE as OTP_MODE } from '@/services/otp';

export function AuthScreen() {
  const { login } = useCustomerAuth();
  const { brand } = useBrand();
  const { t } = useLanguage();
  const { show, node: toastNode } = useToast();

  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [otpBanner, setOtpBanner] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpVerified, setOtpVerified] = useState(false);

  async function handleSendOtp() {
    const res = await sendOtp(phone, 'whatsapp');
    if (!res.sent) return show(res.message, true);
    setOtpBanner(res.devOtp ? `${t('auth.devOtpBanner')}: ${res.devOtp}` : res.message);
    show(res.message);
  }

  async function handleVerifyOtp() {
    const res = await verifyOtp(phone, otpInput);
    if (!res.valid) return show(res.message || 'Invalid OTP', true);
    setOtpVerified(true);
    show('OTP Verified!');
  }

  async function handleSubmit(e?: React.FormEvent) {
    if (e) e.preventDefault();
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

  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#090d16] flex flex-col items-center justify-center p-4 relative">
      <div className="absolute top-4 right-4 z-20 flex items-center gap-2 safe-top">
        <LanguageSwitcher compact />
        <ThemeWipeButton />
      </div>
      {toastNode}

      <div className="w-full max-w-md">
        {/* Top Brand Header */}
        <div className="text-center mb-6">
          {brand.logo_url ? (
            <img src={brand.logo_url} alt={brand.app_name} className="mx-auto w-16 h-16 rounded-2xl object-cover shadow-lg border border-slate-200 bg-white" />
          ) : (
            <div className="mx-auto w-16 h-16 rounded-3xl bg-brand text-white flex items-center justify-center shadow-lg">
              <Store size={32} />
            </div>
          )}
          <BlurText
            as="h1"
            text={brand.app_name}
            delay={80}
            stepDuration={0.28}
            blur={6}
            distance={16}
            animateBy="words"
            direction="top"
            trigger="load"
            className="mt-4 text-2xl font-extrabold text-brand dark:text-teal-400 tracking-tight justify-center"
          />
          <p className="text-sm text-slate-500 mt-1 font-medium">
            {brand.tagline}
          </p>
        </div>

        {/* Login Card */}
        <Card className="p-6 sm:p-7 shadow-xl border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="mb-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Buyer / Retailer Login</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Enter your registered mobile number and password provided by your Mandi Pedhi or Wholesaler.
            </p>
          </div>

          <LanguageSwitcher className="mb-4" />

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
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                    disabled={busy}
                    autoFocus
                  />
                </div>
                <Button type="button" variant="secondary" onClick={() => void handleSendOtp()} className="shrink-0 min-h-[48px] text-xs font-bold">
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
                    <Button type="button" variant="secondary" onClick={() => void handleVerifyOtp()} className="shrink-0 text-xs">
                      {t('auth.verifyOtp')}
                    </Button>
                  </div>
                )}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <Label required>Password</Label>
                <span className="text-[11px] text-slate-400 flex items-center gap-1">
                  <ShieldCheck size={12} className="text-emerald-600" />
                  Set by Pedhi / Wholesaler
                </span>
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
        </Card>

        {/* Security / Wholesale Notice Footer */}
        <p className="mt-5 text-center text-xs text-slate-400 leading-relaxed px-4">
          Accounts are created directly by your Mandi Pedhi or Wholesaler. Need help? Contact your supplier.
        </p>
      </div>
    </div>
  );
}
