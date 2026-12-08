import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Mic, MicOff, RotateCcw } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useLanguage } from '@/context/LanguageContext';
import { supabase } from '@/lib/supabase';
import { formatINR } from '@/lib/format';
import type { KhataTransaction, WholesaleCustomer } from '@/lib/types';
import { matchKikuCustomer, parseKikuCommand } from '@/lib/kikuVoice';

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

interface PendingVoiceDraft extends KhataTransaction {
  wholesale_customers?: Pick<WholesaleCustomer, 'name' | 'shop_name'> | null;
}

function getRecognition() {
  const browser = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  return browser.SpeechRecognition || browser.webkitSpeechRecognition || null;
}

function hasWakeWord(text: string) {
  return /^(kiku|कीकू|किकू|किकु)(?=$|[\s,.:;!?])/i.test(text.trim());
}

export function KikuVoiceKhata({ visible, onOpen }: { visible: boolean; onOpen: () => void }) {
  const { store, user, isModuleEnabled } = useApp();
  const { speechLang } = useLanguage();
  const storeId = store?.id;
  const enabled = isModuleEnabled('khata') && isModuleEnabled('kiku_voice');
  const [voiceMode, setVoiceMode] = useState(false);
  const [listening, setListening] = useState(false);
  const [pendingDrafts, setPendingDrafts] = useState<PendingVoiceDraft[]>([]);
  const [status, setStatus] = useState('Say “Kiku” before a command, or tap Speak Command.');
  const [undoEntry, setUndoEntry] = useState<{ id: string; text: string } | null>(null);
  const recognizerRef = useRef<SpeechRecognitionLike | null>(null);
  const undoTimer = useRef<number | null>(null);
  const modeRef = useRef(false);
  const tapModeRef = useRef(false);
  const speechLangRef = useRef(speechLang);
  speechLangRef.current = speechLang;

  const refreshDrafts = useCallback(async () => {
    if (!storeId) return;
    const { data, error } = await supabase.from('khata_transactions').select('*, wholesale_customers(name,shop_name)')
      .eq('store_id', storeId).eq('entry_source', 'kiku_voice').eq('review_status', 'pending_review')
      .order('created_at', { ascending: false });
    if (error) { console.error('Kiku drafts:', error.message); return; }
    setPendingDrafts((data ?? []) as PendingVoiceDraft[]);
  }, [storeId]);

  useEffect(() => { if (visible) void refreshDrafts(); }, [visible, refreshDrafts]);
  useEffect(() => {
    if (!storeId) return;
    const channel = supabase.channel('kiku-voice-drafts-' + storeId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'khata_transactions', filter: 'store_id=eq.' + storeId }, () => {
        void refreshDrafts();
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [refreshDrafts, storeId]);
  useEffect(() => {
    if (!storeId) return;
    const stored = localStorage.getItem('vf_kiku_voice_mode:' + storeId) === 'on';
    setVoiceMode(stored);
  }, [storeId]);
  useEffect(() => {
    modeRef.current = voiceMode;
    if (storeId) localStorage.setItem('vf_kiku_voice_mode:' + storeId, voiceMode ? 'on' : 'off');
  }, [storeId, voiceMode]);

  const announce = useCallback((text: string) => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const spoken = new SpeechSynthesisUtterance(text);
    spoken.lang = speechLangRef.current;
    window.speechSynthesis.speak(spoken);
  }, []);

  const handleCommand = useCallback(async (transcript: string) => {
    if (!storeId || !user) return;
    const [customerResult, inventoryResult, orderResult] = await Promise.all([
      supabase.from('wholesale_customers').select('id,name,shop_name,phone,address,credit_limit,current_khata_balance,is_active,store_id,auth_user_id,created_at').eq('store_id', storeId).eq('is_active', true),
      supabase.from('inventory_items').select('name,current_stock,low_stock_threshold').eq('store_id', storeId).limit(500),
      supabase.from('orders').select('final_total,created_at,status').eq('store_id', storeId).gte('created_at', new Date(new Date().setHours(0, 0, 0, 0)).toISOString()).limit(1000),
    ]);
    if (customerResult.error) { setStatus(customerResult.error.message); return; }
    const activeCustomers = (customerResult.data ?? []) as WholesaleCustomer[];
    const lowStock = (inventoryResult.data ?? []).filter((item) => Number(item.current_stock) <= Number(item.low_stock_threshold)).slice(0, 15);
    const validOrders = (orderResult.data ?? []).filter((order) => order.status !== 'cancelled');
    const contextSummary = `Today sales: ${formatINR(validOrders.reduce((sum, order) => sum + Number(order.final_total || 0), 0))} across ${validOrders.length} orders. Low stock: ${lowStock.length ? lowStock.map((item) => `${item.name} (${item.current_stock} left)`).join(', ') : 'none found'}. Active Khata customers: ${activeCustomers.length}.`;
    const { data: aiData, error: aiError } = await supabase.functions.invoke('kiku-ai', {
      body: { store_id: storeId, transcript, actor_name: user.name, mode: 'voice', context_summary: contextSummary },
    });
    const ai = !aiError && aiData && typeof aiData === 'object'
      ? aiData as { intent?: string; customer_id?: string; amount?: number; answer?: string }
      : null;
    if (ai?.intent === 'business_answer' || ai?.intent === 'unsupported') {
      const answer = ai.answer || 'Kiku is abhi iska jawab nahi de pa raha. Dobara koshish karein.';
      setStatus(answer);
      announce(answer);
      return;
    }
    const fallback = parseKikuCommand(transcript);
    const customer = ai?.customer_id
      ? activeCustomers.find((item) => item.id === ai.customer_id) ?? null
      : fallback ? matchKikuCustomer(fallback.customerQuery, activeCustomers) : null;
    if (!customer) {
      const message = aiError?.message || (aiData as { error?: string } | null)?.error;
      setStatus(fallback ? 'Customer “' + fallback.customerQuery + '” clear match nahi hua. Naam dobara bolein.' : message || 'Kiku command samajh nahi aaya. Customer, amount aur action ke saath phir bolein.');
      return;
    }
    const amount = Number(ai?.amount ?? fallback?.amount);
    const entryType = ai?.intent === 'khata_credit' ? 'credit_payment' : ai?.intent === 'khata_debit' ? 'debit_manual' : fallback?.type;
    if (!Number.isFinite(amount) || amount <= 0 || !entryType) {
      setStatus(aiError?.message || (aiData as { error?: string } | null)?.error || 'Command samajh nahi aaya. Amount aur action dobara bolein.');
      return;
    }
    const { data, error } = await supabase.rpc('add_kiku_voice_entry', {
      p_store_id: storeId,
      p_customer_id: customer.id,
      p_amount: amount,
      p_type: entryType,
      p_transcript: transcript.trim(),
      p_actor_name: user.name,
    });
    if (error) { setStatus(error.message); return; }
    const result = data as { duplicate_skipped?: boolean; entry_id?: string } | null;
    if (result?.duplicate_skipped) {
      setStatus('Duplicate command heard on another device was skipped.');
      announce('Duplicate entry skipped.');
      return;
    }
    if (!result?.entry_id) { setStatus('Voice entry could not be saved. Please try again.'); return; }
    const text = `Added ${formatINR(amount)} to ${customer.name || customer.shop_name}'s khata — Pending Review`;
    setStatus(text);
    announce(text);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    setUndoEntry({ id: result.entry_id, text });
    undoTimer.current = window.setTimeout(() => setUndoEntry(null), 5000);
    await refreshDrafts();
  }, [announce, refreshDrafts, storeId, user]);

  useEffect(() => {
    if (!voiceMode || !enabled) {
      recognizerRef.current?.stop();
      recognizerRef.current = null;
      setListening(false);
      return;
    }
    const SpeechRecognition = getRecognition();
    if (!SpeechRecognition) {
      setStatus('Wake-word mic needs Chrome or an Android browser with Web Speech support.');
      setVoiceMode(false);
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = speechLang;
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const text = event.results[event.results.length - 1]?.[0]?.transcript?.trim() || '';
      if (text && (tapModeRef.current || hasWakeWord(text))) {
        tapModeRef.current = false;
        void handleCommand(text);
      }
    };
    recognition.onerror = (event) => {
      setListening(false);
      if (event.error === 'not-allowed') setStatus('Microphone permission is blocked in browser settings.');
    };
    recognition.onend = () => {
      setListening(false);
      if (modeRef.current && recognizerRef.current === recognition) {
        window.setTimeout(() => {
          try { recognition.start(); setListening(true); } catch { /* browser already listening */ }
        }, 250);
      }
    };
    recognizerRef.current = recognition;
    try { recognition.start(); setListening(true); setStatus('Listening for “Kiku” while the app is open.'); }
    catch { setListening(false); setStatus('Could not start the microphone. Tap Speak Command to retry.'); }
    return () => {
      recognition.onresult = null;
      recognition.stop();
      if (recognizerRef.current === recognition) recognizerRef.current = null;
    };
  }, [enabled, handleCommand, speechLang, storeId, voiceMode]);

  useEffect(() => () => {
    recognizerRef.current?.stop();
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
  }, []);

  function speakCommand() {
    const SpeechRecognition = getRecognition();
    if (!SpeechRecognition) { setStatus('Voice input needs Chrome or an Android browser with Web Speech support.'); return; }
    if (voiceMode && recognizerRef.current) {
      tapModeRef.current = true;
      setStatus('Listening now. Say a customer name, amount, and action.');
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = speechLang;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const text = event.results[0]?.[0]?.transcript?.trim();
      if (text) void handleCommand(text);
    };
    recognition.onerror = (event) => setStatus(event.error === 'not-allowed' ? 'Microphone permission is blocked.' : 'Could not hear that. Tap to try again.');
    recognition.onend = () => setListening(false);
    setListening(true);
    setStatus('Listening now. Say a customer name, amount, and action.');
    try { recognition.start(); } catch { setListening(false); setStatus('Could not start the microphone.'); }
  }

  async function toggleVoiceMode() {
    if (voiceMode) {
      setVoiceMode(false);
      setStatus('Kiku Voice Mode is off.');
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setStatus('Microphone permission needs a secure HTTPS page and a supported browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      setVoiceMode(true);
      setStatus('Kiku is enabled and will listen while this app tab is open.');
    } catch {
      setStatus('Allow microphone access in the browser to enable Kiku.');
    }
  }

  async function undo() {
    if (!undoEntry) return;
    const { error } = await supabase.rpc('undo_kiku_voice_entry', { p_entry_id: undoEntry.id });
    if (error) { setStatus(error.message); return; }
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    setUndoEntry(null);
    setStatus('Voice draft undone. Customer balance was not changed.');
    announce('Voice entry undone.');
    await refreshDrafts();
  }

  if (!enabled || !storeId) return null;
  const goToLedger = () => window.dispatchEvent(new CustomEvent('kiku:open-ledger'));
  return (
    <>
    {voiceMode && !visible && <button type="button" onClick={onOpen} className="fixed bottom-36 right-4 z-40 inline-flex items-center gap-2 rounded-full border border-emerald-300 bg-white/95 px-3 py-2 text-[11px] font-extrabold text-emerald-800 shadow-lg backdrop-blur dark:border-emerald-800 dark:bg-slate-900/95 dark:text-emerald-300 lg:bottom-20 lg:right-6"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />Kiku सुन रहा है</button>}
    {visible && <section className="border-b border-slate-100 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"><BookOpen size={17} /></div>
          <div><p className="text-xs font-extrabold text-slate-900 dark:text-white">Kiku Voice Khata</p><p className="text-[10px] text-slate-500">Hindi · Marathi · Hinglish · English</p></div>
        </div>
        <button type="button" role="switch" aria-checked={voiceMode} onClick={() => void toggleVoiceMode()} className={'relative h-6 w-11 shrink-0 rounded-full ' + (voiceMode ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700')}>
          <span className={'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ' + (voiceMode ? 'translate-x-5' : 'translate-x-0.5')} />
        </button>
      </div>
      <p className="mt-2 text-[10px] leading-relaxed text-slate-500">Kiku Voice Mode (Counter Hands-Free): {voiceMode ? 'listens for “Kiku” while this app screen is open.' : 'off until enabled.'}</p>
      <button type="button" onClick={speakCommand} className={'mt-2.5 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl px-3 text-xs font-extrabold ' + (listening ? 'animate-pulse bg-amber-500 text-slate-950' : 'bg-brand text-white')}>
        {listening ? <MicOff size={15} /> : <Mic size={15} />} {listening ? 'Listening…' : 'Speak Command'}
      </button>
      <p className="mt-2 min-h-8 text-[10px] leading-relaxed text-slate-600 dark:text-slate-300">{status}</p>
      {undoEntry && <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[10px] text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100"><span>{undoEntry.text}</span><button type="button" onClick={() => void undo()} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2 py-1.5 font-extrabold dark:bg-slate-900"><RotateCcw size={12} /> Undo</button></div>}
      <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-slate-800">
        <button type="button" onClick={goToLedger} className="flex w-full items-center justify-between text-left text-[11px] font-extrabold text-slate-800 dark:text-slate-100"><span>Voice Drafts (Pending Review)</span><span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">{pendingDrafts.length}</span></button>
        {pendingDrafts.slice(0, 3).map((draft) => <button key={draft.id} type="button" onClick={goToLedger} className="mt-2 flex w-full items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-2 text-left dark:bg-slate-800/60"><span className="min-w-0 truncate text-[10px] text-slate-600 dark:text-slate-300">{draft.wholesale_customers?.name || draft.wholesale_customers?.shop_name || 'Customer'} · {draft.created_by_name || 'Kiku'}</span><span className="shrink-0 text-[10px] font-extrabold text-amber-700 dark:text-amber-300">{formatINR(draft.amount)}</span></button>)}
      </div>
    </section>}
    </>
  );
}
