import type { Lang } from './types';

export const LANG_META: { code: Lang; label: string; native: string; short: string; speechLang: string }[] = [
  { code: 'en', label: 'English', native: 'English', short: 'EN', speechLang: 'en-IN' },
  { code: 'mr', label: 'Marathi', native: 'मराठी', short: 'म', speechLang: 'mr-IN' },
  { code: 'hi', label: 'Hindi', native: 'हिंदी', short: 'हि', speechLang: 'hi-IN' },
  { code: 'hinglish', label: 'Hinglish', native: 'Hinglish', short: 'HG', speechLang: 'en-IN' },
];

export const DICTIONARY: Record<Lang, Record<string, string>> = {
  en: {
    'brand.settingsTitle': 'Brand & App Name Settings',
    'brand.appName': 'App Name',
    'brand.tagline': 'Platform Tagline',
    'brand.logo': 'Platform Logo (Supabase Storage)',
    'brand.primaryColor': 'Primary Theme Color',
    'brand.accentColor': 'Accent Color',
    'brand.supportWa': 'Support WhatsApp',
    'brand.save': 'Publish White-Label Branding',
    'modules.title': 'Modular Feature Overrides',
    'storeType.mandi': 'Mandi / Pedhi Owner',
  },
  mr: {
    'brand.settingsTitle': 'ब्रँड आणि अ‍ॅप नाव सेटिंग्ज',
    'brand.appName': 'अ‍ॅपचे नाव',
    'brand.tagline': 'टॅगलाइन',
    'brand.logo': 'अ‍ॅप लोगो',
    'brand.primaryColor': 'मुख्य रंग',
    'brand.accentColor': 'अ‍ॅक्सेंट रंग',
    'brand.supportWa': 'सपोर्ट WhatsApp',
    'brand.save': 'ब्रँडिंग लाईव्ह अपडेट करा',
    'modules.title': 'मॉड्युलर फीचर्स नियंत्रण',
    'storeType.mandi': 'मंडी / पेढी मालक',
  },
  hi: {
    'brand.settingsTitle': 'ब्रांड और ऐप नाम सेटिंग्स',
    'brand.appName': 'ऐप का नाम',
    'brand.tagline': 'टैगलाइन',
    'brand.logo': 'ऐप लोगो',
    'brand.primaryColor': 'प्राइमरी रंग',
    'brand.accentColor': 'एक्सेंट रंग',
    'brand.supportWa': 'सपोर्ट WhatsApp',
    'brand.save': 'ब्रांडिंग लाइव सेव करें',
    'modules.title': 'मॉड्यूलर फीचर कंट्रोल',
    'storeType.mandi': 'मंडी / पेढ़ी मालिक',
  },
  hinglish: {
    'brand.settingsTitle': 'Brand & App Name Settings',
    'brand.appName': 'App Name',
    'brand.tagline': 'Platform Tagline',
    'brand.logo': 'Platform Logo',
    'brand.primaryColor': 'Primary Theme Color',
    'brand.accentColor': 'Accent Color',
    'brand.supportWa': 'Support WhatsApp',
    'brand.save': 'Branding Live Save Karein',
    'modules.title': 'Modular Feature Control',
    'storeType.mandi': 'Mandi / Pedhi Malik',
  },
};

export function translateKey(lang: Lang, key: string, fallback?: string): string {
  return DICTIONARY[lang]?.[key] ?? DICTIONARY.en[key] ?? fallback ?? key;
}
