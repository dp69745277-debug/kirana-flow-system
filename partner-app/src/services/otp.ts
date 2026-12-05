import { supabase } from '@/lib/supabase';

export type ServiceMode = 'dev' | 'live';
export const MODE: ServiceMode = import.meta.env.VITE_OTP_MODE === 'live' ? 'live' : 'dev';
export const DEV_TEST_OTP = '123456';

export interface SendOtpResult {
  sent: boolean;
  mode: ServiceMode;
  devOtp?: string;
  message: string;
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
      mode: MODE,
      message: 'Please enter a valid 10-digit mobile number or email',
    };
  }

  if (MODE === 'dev') {
    const label = isEmail ? raw : `+91 ${digits}`;
    return {
      sent: true,
      mode: 'dev',
      devOtp: DEV_TEST_OTP,
      message: `Test OTP ${DEV_TEST_OTP} generated for ${label}`,
    };
  }

  const { data, error } = await supabase.functions.invoke('send-otp', {
    body: {
      phone: isEmail ? undefined : digits,
      email: isEmail ? raw.toLowerCase() : undefined,
      channel: isEmail ? 'email' : channel,
    },
  });

  if (error || data?.error) {
    return {
      sent: false,
      mode: 'live',
      message: error?.message || data?.error || 'Failed to send OTP',
    };
  }

  return {
    sent: true,
    mode: 'live',
    message: data?.message || 'Verification OTP sent',
  };
}

export async function verifyResetOtp(
  identifier: string,
  otpCode: string
): Promise<{ valid: boolean; message?: string }> {
  const raw = identifier.trim();
  const isEmail = raw.includes('@');
  const digits = raw.replace(/\D/g, '').slice(-10);
  const cleanCode = otpCode.trim();

  if (MODE === 'dev') {
    const valid = cleanCode === DEV_TEST_OTP;
    return {
      valid,
      message: valid ? 'OTP verified' : `Invalid OTP. Use Dev Test OTP: ${DEV_TEST_OTP}`,
    };
  }

  const { data, error } = await supabase.functions.invoke('verify-otp', {
    body: {
      phone: isEmail ? undefined : digits,
      email: isEmail ? raw.toLowerCase() : undefined,
      otp: cleanCode,
    },
  });

  if (error || !data?.valid) {
    return {
      valid: false,
      message: error?.message || data?.message || 'OTP verification failed',
    };
  }

  return { valid: true };
}
