import { Globe } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { LANG_META } from '../lib/dictionaries';
import type { Lang } from '../lib/types';

export function LanguageSwitcher({
  compact = false,
  className = '',
}: {
  compact?: boolean;
  className?: string;
}) {
  const { lang, setLang } = useLanguage();

  if (compact) {
    return (
      <div className={`inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 p-0.5 shadow-2xs ${className}`}>
        <Globe size={13} className="ml-1.5 mr-1 text-teal-700 dark:text-teal-400 shrink-0" />
        {LANG_META.map((item) => {
          const active = lang === item.code;
          return (
            <button
              key={item.code}
              type="button"
              onClick={() => setLang(item.code)}
              title={item.label}
              className={`min-h-[34px] px-2 py-1 rounded-lg text-[11px] font-bold transition-all active:scale-95 ${
                active
                  ? 'bg-brand text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {item.short}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className={`grid grid-cols-2 sm:grid-cols-4 gap-2 ${className}`}>
      {LANG_META.map((item: { code: Lang; label: string; native: string }) => {
        const active = lang === item.code;
        return (
          <button
            key={item.code}
            type="button"
            onClick={() => setLang(item.code)}
            className={`min-h-[48px] px-3 py-2 rounded-xl border text-left transition-all active:scale-[0.97] flex items-center justify-between ${
              active
                ? 'bg-brand text-white border-transparent shadow-sm'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-teal-400'
            }`}
          >
            <div>
              <div className="text-sm font-bold leading-tight">{item.native}</div>
              <div className={`text-[10px] ${active ? 'text-white/80' : 'text-slate-400'}`}>{item.label}</div>
            </div>
            {active && <span className="h-2 w-2 rounded-full bg-amber-300" />}
          </button>
        );
      })}
    </div>
  );
}
