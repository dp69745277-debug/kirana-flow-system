import { supabase } from '@/lib/supabase';

export type ServiceMode = 'dev' | 'sms_gateway' | 'whatsapp_cloud';
export type OtpPurpose = 'login' | 'signup' | 'reset_password';

export interface SendOtpResult {
  sent: boolean;
  mode: ServiceMode;
  devOtp?: string;
  message: string;
}

async function extractInvokeError(
  error: unknown,
  data: Record<string, unknown> | null
): Promise<string> {
  if (typeof data?.error === 'string' && data.error) return data.error;
  if (typeof data?.message === 'string' && data.message) return data.message;
  if (error && typeof error === 'object') {
    const errObj = error as {
      message?: string;
      context?: { json?: () => Promise<Record<string, unknown>> };
    };
    if (errObj.context && typeof errObj.context.json === 'function') {
      try {
        const body = await errObj.context.json();
        if (typeof body?.error === 'string' && body.error) return body.error;
        if (typeof body?.message === 'string' && body.message) return body.message;
      } catch {
        // ignore JSON parse failure on error context
      }
    }
    if (errObj.message) return errObj.message;
  }
  return '';
}

function normalizeServerMode(raw?: unknown): ServiceMode {
  if (raw === 'sms_gateway' || raw === 'whatsapp_cloud') return raw;
  return 'dev';
}

export async function sendOtp(
  phone: string,
  channel: 'whatsapp' | 'sms' = 'whatsapp',
  purpose: OtpPurpose = 'login'
): Promise<SendOtpResult> {
  const digits = phone.replace(/\D/g, '').slice(-10);
  if (digits.length < 10) {
    return {
      sent: false,
      mode: 'dev',
      message: 'Please enter a valid 10-digit mobile number',
    };
  }

  const { data, error } = await supabase.functions.invoke('send-otp', {
    body: { phone: digits, channel, purpose },
  });

  const payload = (data && typeof data === 'object' ? data : null) as Record<string, unknown> | null;
  const serverMode = normalizeServerMode(payload?.mode);

  if (error || !payload?.ok) {
    const msg = (await extractInvokeError(error, payload)) || 'Failed to send OTP';
    return {
      sent: false,
      mode: serverMode,
      message: msg,
    };
  }

  const devOtp =
    serverMode === 'dev' && typeof payload.dev_otp === 'string' && payload.dev_otp
      ? payload.dev_otp
      : undefined;

  return {
    sent: true,
    mode: serverMode,
    devOtp,
    message:
      typeof payload.message === 'string' && payload.message
        ? payload.message
        : `OTP sent for +91 ${digits}`,
  };
}

export async function verifyOtp(
  phone: string,
  otpCode: string,
  purpose: OtpPurpose = 'login'
): Promise<{ valid: boolean; verified?: boolean; message?: string }> {
  const digits = phone.replace(/\D/g, '').slice(-10);
  const cleanCode = otpCode.trim();

  if (digits.length < 10 || !cleanCode) {
    return {
      valid: false,
      verified: false,
      message: 'Enter a valid 10-digit mobile number and OTP',
    };
  }

  const { data, error } = await supabase.functions.invoke('verify-otp', {
    body: { phone: digits, otp: cleanCode, purpose },
  });

  const payload = (data && typeof data === 'object' ? data : null) as Record<string, unknown> | null;
  const isVerified = !error && Boolean(payload?.verified ?? payload?.valid);

  if (!isVerified) {
    const msg = (await extractInvokeError(error, payload)) || 'OTP verification failed';
    return {
      valid: false,
      verified: false,
      message: msg,
    };
  }

  return {
    valid: true,
    verified: true,
    message: typeof payload?.message === 'string' ? payload.message : 'OTP verified',
  };
}

export async function sendResetOtp(
  identifier: string,
  channel: 'whatsapp' | 'sms' | 'email' = 'whatsapp'
): Promise<SendOtpResult> {
  const raw = identifier.trim();
  const isEmail = raw.includes('@');
  const digits = raw.replace(/\D/g, '').slice(-10);

  if (!isEmail && digits.length < 10) {
    return {
      sent: false,
      mode: 'dev',
      message: 'Please enter a valid email or 10-digit mobile number',
    };
  }

  const { data, error } = await supabase.functions.invoke('send-otp', {
    body: {
      phone: isEmail ? undefined : digits,
      email: isEmail ? raw.toLowerCase() : undefined,
      channel: isEmail ? 'email' : channel,
      purpose: 'reset_password' satisfies OtpPurpose,
    },
  });

  const payload = (data && typeof data === 'object' ? data : null) as Record<string, unknown> | null;
  const serverMode = normalizeServerMode(payload?.mode);

  if (error || !payload?.ok) {
    const msg = (await extractInvokeError(error, payload)) || 'Failed to send OTP';
    return {
      sent: false,
      mode: serverMode,
      message: msg,
    };
  }

  const devOtp =
    serverMode === 'dev' && typeof payload.dev_otp === 'string' && payload.dev_otp
      ? payload.dev_otp
      : undefined;

  return {
    sent: true,
    mode: serverMode,
    devOtp,
    message:
      typeof payload.message === 'string' && payload.message
        ? payload.message
        : 'Verification OTP sent',
  };
}

export async function verifyResetOtp(
  identifier: string,
  otpCode: string
): Promise<{ valid: boolean; verified?: boolean; message?: string }> {
  const raw = identifier.trim();
  const isEmail = raw.includes('@');
  const digits = raw.replace(/\D/g, '').slice(-10);
  const cleanCode = otpCode.trim();

  if ((!isEmail && digits.length < 10) || !cleanCode) {
    return {
      valid: false,
      verified: false,
      message: 'Please enter a valid email or 10-digit mobile number and OTP',
    };
  }

  const { data, error } = await supabase.functions.invoke('verify-otp', {
    body: {
      phone: isEmail ? undefined : digits,
      email: isEmail ? raw.toLowerCase() : undefined,
      otp: cleanCode,
      purpose: 'reset_password' satisfies OtpPurpose,
    },
  });

  const payload = (data && typeof data === 'object' ? data : null) as Record<string, unknown> | null;
  const isVerified = !error && Boolean(payload?.verified ?? payload?.valid);

  if (!isVerified) {
    const msg = (await extractInvokeError(error, payload)) || 'OTP verification failed';
    return {
      valid: false,
      verified: false,
      message: msg,
    };
  }

  return {
    valid: true,
    verified: true,
    message: typeof payload?.message === 'string' ? payload.message : 'OTP verified',
  };
}
