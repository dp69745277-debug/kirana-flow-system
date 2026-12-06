import { supabase } from '../lib/supabase';
import type { Lang, Store } from '../lib/types';

export type ServiceMode = 'dev' | 'live';
export const MODE: ServiceMode = import.meta.env.VITE_WHATSAPP_MODE === 'live' ? 'live' : 'dev';

export function formatWhatsAppNumber(phone?: string | null): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

export function buildWhatsAppUrl(phone: string | null | undefined, text: string): string {
  const clean = formatWhatsAppNumber(phone);
  const encoded = encodeURIComponent(text);
  return clean ? `https://wa.me/${clean}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildCashHandoverWhatsAppText(params: {
  appName: string;
  buyerShop: string;
  driverName: string;
  amount: number;
  otpCode: string;
  lang: Lang;
}): string {
  const { appName, buyerShop, driverName, amount, otpCode, lang } = params;
  const amt = Math.round(amount).toLocaleString('en-IN');
  if (lang === 'mr') {
    return [
      `*${appName} — कॅश हँडओव्हर OTP*`,
      `ग्राहक: ${buyerShop}`,
      `ड्रायव्हर: ${driverName} कडे *₹${amt}* रोख दिले आहेत.`,
      `कॅश मिळाल्यावर *${otpCode}* हा ४-अंकी OTP टाकून पुष्टी करा.`,
    ].join('\n');
  }
  if (lang === 'hi') {
    return [
      `*${appName} — कैश हैंडओवर OTP*`,
      `पार्टी: ${buyerShop}`,
      `ड्राइवर: ${driverName} को *₹${amt}* नकद दिए गए हैं।`,
      `कैश मिलने पर 4-अंक का OTP *${otpCode}* डालकर कन्फर्म करें।`,
    ].join('\n');
  }
  return [
    `*${appName} — Cash-in-Transit Handover OTP*`,
    `Buyer: ${buyerShop}`,
    `Cash Given: *₹${amt}* to Driver *${driverName}*`,
    `Verify on receipt with 4-Digit OTP: *${otpCode}*`,
  ].join('\n');
}

export function buildPedhiCardShareText(params: {
  appName: string;
  store: Store;
  lang: Lang;
}): string {
  const { appName, store, lang } = params;
  const isMandi = store?.store_type?.toLowerCase() === 'mandi';
  const locationParts = [
    isMandi && store.gala_number ? `Unit ${store.gala_number}` : '',
    isMandi ? store.market_yard || '' : '',
    store.city || '',
    store.state || '',
  ]
    .filter(Boolean)
    .join(', ');

  if (lang === 'mr') {
    return [
      `*${store.shop_name}* — ${isMandi ? 'प्रमाणित मंडी पेढी' : 'प्रमाणित व्यापारी दुकान'} (${appName})`,
      `मालक: ${store.owner_name}`,
      locationParts ? `पत्ता: ${locationParts}` : '',
      `संपर्क: ${store.whatsapp_number || store.phone}`,
      store.upi_id ? `UPI: ${store.upi_id}` : '',
      store.maps_url ? `मॅप: ${store.maps_url}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `*${store.shop_name}* — ${isMandi ? 'Verified Distributor' : 'Verified Trade Store'} (${appName})`,
    `Owner: ${store.owner_name}`,
    locationParts ? `Location: ${locationParts}` : store.address ? `Address: ${store.address}` : '',
    `Phone / WhatsApp: ${store.whatsapp_number || store.phone}`,
    store.upi_id ? `Business UPI: ${store.upi_id}` : '',
    store.maps_url ? `Maps: ${store.maps_url}` : '',
    `Store Code: ${store.store_code}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export async function sendWhatsAppMessage(params: {
  phone?: string | null;
  text: string;
  templateName?: string;
  templateVars?: Record<string, string>;
}): Promise<{ opened: boolean; mode: ServiceMode }> {
  if (MODE === 'live' && params.templateName) {
    try {
      const { error } = await supabase.functions.invoke('send-whatsapp-template', {
        body: {
          to: formatWhatsAppNumber(params.phone),
          templateName: params.templateName,
          variables: params.templateVars ?? {},
          fallbackText: params.text,
        },
      });
      if (!error) return { opened: true, mode: 'live' };
    } catch {
      // fall back safely
    }
  }

  window.open(buildWhatsAppUrl(params.phone, params.text), '_blank', 'noopener,noreferrer');
  return { opened: true, mode: MODE };
}
