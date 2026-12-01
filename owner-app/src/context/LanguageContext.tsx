import React, { createContext, useCallback, useContext, useState } from 'react';
import type { Lang } from '../lib/types';
import { LANG_META, translateKey } from '../lib/dictionaries';

const STORAGE_KEY = 'vf_lang';

function readInitialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'mr' || saved === 'hi' || saved === 'hinglish') {
      return saved;
    }
  } catch {
    // ignore
  }
  return 'en';
}

interface LanguageContextValue {
  lang: Lang;
  setLang: (next: Lang) => void;
  t: (key: string, fallback?: string) => string;
  speechLang: string;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'en',
  setLang: () => {},
  t: (k, f) => f ?? k,
  speechLang: 'en-IN',
});

export function LanguageProvider({
  children,
  onLanguageChange,
}: {
  children: React.ReactNode;
  onLanguageChange?: (lang: Lang) => void | Promise<void>;
}) {
  const [lang, setLangState] = useState<Lang>(readInitialLang);

  const setLang = useCallback(
    (next: Lang) => {
      setLangState(next);
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // ignore
      }
      if (onLanguageChange) {
        void onLanguageChange(next);
      }
    },
    [onLanguageChange]
  );

  const t = useCallback((key: string, fallback?: string) => translateKey(lang, key, fallback), [lang]);
  const speechLang = LANG_META.find((m) => m.code === lang)?.speechLang ?? 'en-IN';

  return (
    <LanguageContext.Provider value={{ lang, setLang, t, speechLang }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
