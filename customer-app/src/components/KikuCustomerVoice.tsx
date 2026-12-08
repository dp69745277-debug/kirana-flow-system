import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { useLanguage } from '@/context/LanguageContext';

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function recognitionConstructor() {
  const browser = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  return browser.SpeechRecognition || browser.webkitSpeechRecognition || null;
}

export function KikuCustomerVoice({ visible }: { visible: boolean }) {
  const { customer, store } = useCustomerAuth();
  const { speechLang } = useLanguage();
  const [voiceMode, setVoiceMode] = useState(false);
  const [listening, setListening] = useState(false);
  const [status, setStatus] = useState('Tap the mic to hear your latest Khata balance.');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const modeRef = useRef(false);
  const balanceRef = useRef(Number(customer?.current_khata_balance || 0));
  const storeNameRef = useRef(store?.shop_name || 'the store');
  balanceRef.current = Number(customer?.current_khata_balance || 0);
  storeNameRef.current = store?.shop_name || 'the store';

  useEffect(() => {
    if (!store?.id) return;
    setVoiceMode(localStorage.getItem('vf_customer_kiku_mode:' + store.id) === 'on');
  }, [store?.id]);
  useEffect(() => {
    if (store?.id) localStorage.setItem('vf_customer_kiku_mode:' + store.id, voiceMode ? 'on' : 'off');
  }, [store?.id, voiceMode]);

  function speakBalance() {
    const balance = balanceRef.current;
    const text = balance > 0
      ? 'Your pending Khata balance with ' + storeNameRef.current + ' is ' + Math.round(balance) + ' rupees. Only verified entries are shown here.'
      : 'Your Khata balance is clear. Only verified entries are shown here.';
    setStatus(text);
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = speechLang;
      window.speechSynthesis.speak(utterance);
    }
  }

  useEffect(() => {
    modeRef.current = voiceMode;
    if (!voiceMode) {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      setListening(false);
      return;
    }
    const Recognition = recognitionConstructor();
    if (!Recognition) {
      setStatus('Wake-word mic needs Chrome or an Android browser with Web Speech support.');
      setVoiceMode(false);
      return;
    }
    const recognition = new Recognition();
    recognition.lang = speechLang;
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const text = event.results[event.results.length - 1]?.[0]?.transcript || '';
      if (/(kiku|कीकू|किकू|किकु|khata|ledger|balance|खाता|बैलेंस)/i.test(text)) speakBalance();
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => {
      setListening(false);
      if (modeRef.current && recognitionRef.current === recognition) {
        window.setTimeout(() => {
          try { recognition.start(); setListening(true); } catch { /* browser already listening */ }
        }, 250);
      }
    };
    recognitionRef.current = recognition;
    try { recognition.start(); setListening(true); setStatus('Kiku listens while this app screen is open. Ask about your Khata.'); }
    catch { setListening(false); setStatus('Could not start the microphone. Tap Speak My Balance to retry.'); }
    return () => {
      recognition.onresult = null;
      recognition.stop();
      if (recognitionRef.current === recognition) recognitionRef.current = null;
    };
  }, [speechLang, voiceMode]);

  useEffect(() => () => recognitionRef.current?.stop(), []);

  function tapSpeak() {
    const Recognition = recognitionConstructor();
    if (!Recognition) { setStatus('Voice input needs Chrome or an Android browser with Web Speech support.'); return; }
    if (voiceMode && recognitionRef.current) { setStatus('Ask Kiku about your Khata balance.'); return; }
    const recognition = new Recognition();
    recognition.lang = speechLang;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = () => speakBalance();
    recognition.onerror = () => setStatus('Could not hear that. Tap to try again.');
    recognition.onend = () => setListening(false);
    setListening(true);
    try { recognition.start(); setStatus('Listening… ask Kiku about your Khata.'); }
    catch { setListening(false); setStatus('Could not start the microphone.'); }
  }

  if (!visible || !customer || !store) return null;
  return (
    <section className="border-b border-slate-100 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-3">
        <div><p className="text-xs font-extrabold text-slate-900 dark:text-white">Kiku Khata Assistant</p><p className="text-[10px] text-slate-500">Your verified ledger, read aloud</p></div>
        <button type="button" role="switch" aria-checked={voiceMode} onClick={() => setVoiceMode((value) => !value)} className={'relative h-6 w-11 shrink-0 rounded-full ' + (voiceMode ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700')}><span className={'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ' + (voiceMode ? 'translate-x-5' : 'translate-x-0.5')} /></button>
      </div>
      <p className="mt-2 text-[10px] text-slate-500">Hands-free mode listens for Khata questions while the app is open.</p>
      <button type="button" onClick={tapSpeak} className={'mt-2.5 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl px-3 text-xs font-extrabold ' + (listening ? 'animate-pulse bg-amber-500 text-slate-950' : 'bg-brand text-white')}>{listening ? <MicOff size={15} /> : <Mic size={15} />} Speak My Balance</button>
      <p className="mt-2 text-[10px] leading-relaxed text-slate-600 dark:text-slate-300">{status}</p>
    </section>
  );
}
