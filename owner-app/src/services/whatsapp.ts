import { supabase } from '../lib/supabase';
import type { Lang, Store, TruckDispatch } from '../lib/types';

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

export function buildPedhiCardShareText(params: {
  appName: string;
  store: Store;
  lang: Lang;
  catalogUrl?: string;
}): string {
  const { appName, store, lang, catalogUrl } = params;
  const isMandi = store.store_type?.toLowerCase() === 'mandi';
  const isRetail = store.store_type?.toLowerCase() === 'retail';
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
      `*${store.shop_name}* — ${isMandi ? 'प्रमाणित मंडी पेढी' : isRetail ? 'प्रमाणित किराणा दुकान' : 'प्रमाणित व्यापारी दुकान'} (${appName})`,
      `मालक: ${store.owner_name}`,
      locationParts ? `पत्ता: ${locationParts}` : store.address ? `पत्ता: ${store.address}` : '',
      `संपर्क: ${store.whatsapp_number || store.phone}`,
      store.upi_id ? `UPI ID: ${store.upi_id}` : '',
      store.maps_url ? `मॅप: ${store.maps_url}` : '',
      !isRetail && catalogUrl ? `ऑर्डर लिंक: ${catalogUrl} (कोड: ${store.store_code})` : `स्टोअर कोड: ${store.store_code}`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (lang === 'hi') {
    return [
      `*${store.shop_name}* — ${isMandi ? 'वेरिफाइड मंडी पेढ़ी' : isRetail ? 'वेरिफाइड रिटेल स्टोर' : 'वेरिफाइड व्यापार स्टोर'} (${appName})`,
      `मालिक: ${store.owner_name}`,
      locationParts ? `पता: ${locationParts}` : store.address ? `पता: ${store.address}` : '',
      `फ़ोन: ${store.whatsapp_number || store.phone}`,
      store.upi_id ? `UPI ID: ${store.upi_id}` : '',
      store.maps_url ? `लोकेशन: ${store.maps_url}` : '',
      !isRetail && catalogUrl ? `ऑर्डर लिंक: ${catalogUrl} (कोड: ${store.store_code})` : `स्टोर कोड: ${store.store_code}`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `*${store.shop_name}* — ${isMandi ? 'Verified Distributor' : isRetail ? 'Verified Retail Store' : 'Verified Trade Store'} (${appName})`,
    `Owner: ${store.owner_name}`,
    locationParts ? `Location: ${locationParts}` : store.address ? `Address: ${store.address}` : '',
    `Phone / WhatsApp: ${store.whatsapp_number || store.phone}`,
    store.upi_id ? `Business UPI: ${store.upi_id}` : '',
    store.maps_url ? `Maps: ${store.maps_url}` : '',
    !isRetail && catalogUrl ? `Buyer Catalog: ${catalogUrl} (Code: ${store.store_code})` : `Store Code: ${store.store_code}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildDriverLiteShareText(params: {
  appName: string;
  shopName: string;
  dispatch: TruckDispatch;
  driverUrl: string;
  lang: Lang;
}): string {
  const { appName, shopName, dispatch, driverUrl, lang } = params;
  if (lang === 'mr') {
    return [
      `नमस्कार ${dispatch.driver_name || 'ड्रायव्हर'} जी,`,
      `*${shopName}* (${appName}) तर्फे गाडी लोड तपशील:`,
      `ग्राहक: ${dispatch.customer_name}`,
      `पोती: ${dispatch.bora_count} | वजन: ${dispatch.weight_kg} kg | भाडे: ₹${dispatch.total_bhada}`,
      `फोटो अपलोड आणि डिलिव्हरी अपडेट करण्यासाठी खालील लिंक उघडा (लॉगिनची गरज नाही):`,
      driverUrl,
    ].join('\n');
  }
  if (lang === 'hi') {
    return [
      `नमस्ते ${dispatch.driver_name || 'ड्राइवर'} जी,`,
      `*${shopName}* (${appName}) की गाड़ी लोड जानकारी:`,
      `ग्राहक: ${dispatch.customer_name}`,
      `बोरा: ${dispatch.bora_count} | वजन: ${dispatch.weight_kg} kg | भाड़ा: ₹${dispatch.total_bhada}`,
      `लोड फोटो डालने व डिलीवरी अपडेट के लिए यह लिंक खोलें (लॉगिन की जरूरत नहीं):`,
      driverUrl,
    ].join('\n');
  }
  return [
    `Hello ${dispatch.driver_name || 'Driver'},`,
    `Dispatch from *${shopName}* (${appName}):`,
    `Party: ${dispatch.customer_name}`,
    `Bags/Units: ${dispatch.bora_count} | Weight: ${dispatch.weight_kg} kg | Freight: ₹${dispatch.total_bhada}`,
    `Open Driver Link to upload load photo & mark delivered (No login needed):`,
    driverUrl,
  ].join('\n');
}

export function buildKhataReminderText(params: {
  appName: string;
  shopName: string;
  customerName: string;
  balance: number;
  upiId?: string | null;
  lang: Lang;
}): string {
  const { appName, shopName, customerName, balance, upiId, lang } = params;
  const amt = Math.round(balance).toLocaleString('en-IN');
  if (lang === 'mr') {
    return [
      `नमस्कार *${customerName}*,`,
      `*${shopName}* कडील तुमची थकबाकी *₹${amt}* आहे.`,
      upiId ? `UPI ने पेमेंट करा: ${upiId}` : '',
      `— ${appName}`,
    ]
      .filter(Boolean)
      .join('\n');
  }
  if (lang === 'hi') {
    return [
      `नमस्ते *${customerName}*,`,
      `*${shopName}* में आपका बकाया खाता *₹${amt}* है।`,
      upiId ? `UPI पर भुगतान करें: ${upiId}` : '',
      `— ${appName}`,
    ]
      .filter(Boolean)
      .join('\n');
  }
  return [
    `Hello *${customerName}*,`,
    `Friendly reminder from *${shopName}*: Pending Ledger balance is *₹${amt}*.`,
    upiId ? `Pay via UPI: ${upiId}` : '',
    `— ${appName}`,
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
      // fall back safely to wa.me intent
    }
  }

  const url = buildWhatsAppUrl(params.phone, params.text);
  window.open(url, '_blank', 'noopener,noreferrer');
  return { opened: true, mode: MODE };
}
