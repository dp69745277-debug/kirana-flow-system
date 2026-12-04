import { supabase } from '../lib/supabase';

export type ServiceMode = 'dev' | 'live';
export const MODE: ServiceMode = import.meta.env.VITE_OTP_MODE === 'live' ? 'live' : 'dev';
export const DEV_TEST_OTP = '123456';

export interface SendOtpResult {
  sent: boolean;
  mode: ServiceMode;
  devOtp?: string;
  message: string;
}

export async function sendOtp(
  phone: string,
  channel: 'whatsapp' | 'sms' = 'whatsapp'
): Promise<SendOtpResult> {
  const digits = phone.replace(/\D/g, '').slice(-10);
  if (digits.length < 10) {
    return {
      sent: false,
      mode: MODE,
      message: 'Please enter a valid 10-digit mobile number',
    };
  }

  if (MODE === 'dev') {
    return {
      sent: true,
      mode: 'dev',
      devOtp: DEV_TEST_OTP,
      message: `Test OTP ${DEV_TEST_OTP} generated for +91 ${digits}`,
    };
  }

  const { data, error } = await supabase.functions.invoke('send-otp', {
    body: { phone: digits, channel },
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
    message: data?.message || `OTP sent via ${channel.toUpperCase()}`,
  };
}

export async function verifyOtp(
  phone: string,
  otpCode: string
): Promise<{ valid: boolean; message?: string }> {
  const digits = phone.replace(/\D/g, '').slice(-10);
  const cleanCode = otpCode.trim();

  if (MODE === 'dev') {
    const valid = cleanCode === DEV_TEST_OTP;
    return {
      valid,
      message: valid ? 'OTP verified' : `Invalid OTP. Use Dev Test OTP: ${DEV_TEST_OTP}`,
    };
  }

  const { data, error } = await supabase.functions.invoke('verify-otp', {
    body: { phone: digits, otp: cleanCode },
  });

  return {
    valid: !error && Boolean(data?.valid),
    message: error?.message || data?.message,
  };
}

export async function sendResetOtp(phone: string): Promise<SendOtpResult> {
  return sendOtp(phone, 'whatsapp');
}

export async function verifyResetOtp(
  phone: string,
  otpCode: string
): Promise<{ valid: boolean; message?: string }> {
  return verifyOtp(phone, otpCode);
}
