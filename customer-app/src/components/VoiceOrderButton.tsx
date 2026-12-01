import { useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function VoiceOrderButton({
  onTranscript,
  className = '',
  compact = false,
}: {
  onTranscript: (text: string) => void;
  className?: string;
  compact?: boolean;
}) {
  const { t, speechLang } = useLanguage();
  const [listening, setListening] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const recRef = useRef<SpeechRecLike | null>(null);

  const toggle = () => {
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setUnsupported(true);
      setTimeout(() => setUnsupported(false), 3000);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = speechLang;
    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const first = event.results?.[0]?.[0]?.transcript?.trim();
      if (first) onTranscript(first);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={toggle}
        title={t('cta.speakOrder')}
        className={`min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl font-bold px-3.5 transition-all tactile-btn ${
          listening
            ? 'bg-amber-600 text-white shadow-lg shadow-amber-500/30 animate-pulse'
            : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700 hover:bg-amber-100'
        } ${className}`}
      >
        {listening ? <MicOff size={18} /> : <Mic size={18} />}
        {!compact && <span className="text-sm">{listening ? t('cta.listening') : t('cta.speakOrder')}</span>}
      </button>
      {unsupported && (
        <span className="text-[11px] font-medium text-rose-600">
          Voice mic needs Chrome / Android WebView
        </span>
      )}
    </div>
  );
}
