import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BookOpen,
  CheckCircle2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  X,
  AlertCircle,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useBrand } from '@/context/BrandContext';
import { useLanguage } from '@/context/LanguageContext';
import { supabase } from '@/lib/supabase';
import { formatINR, todayISO } from '@/lib/format';
import {
  matchKikuCustomerDetailed,
  parseKikuCommandDetail,
  type KikuEntryType,
} from '@/lib/kikuVoice';
import type { KhataTransaction, StaffPermissions, WholesaleCustomer } from '@/lib/types';
import type { PageKey } from '@/components/Shell';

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

interface PendingActionChoice {
  customer: WholesaleCustomer;
  amount: number;
  transcript: string;
}

interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  tone?: 'default' | 'success' | 'warning';
  text: string;
  entryId?: string;
  openLedgerCta?: boolean;
  actionChoice?: PendingActionChoice;
}

const EXAMPLE_CHIPS = [
  'Kiku, Ramesh ke khate mein 5000 add kar do',
  'Ramesh ne 2000 jama kiye',
  "Today's sales & low stock",
];

function getRecognition() {
  const browser = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return browser.SpeechRecognition || browser.webkitSpeechRecognition || null;
}

function hasWakeWord(text: string): boolean {
  return /^(?:hey\s+|ok\s+|hi\s+|hello\s+)?(kiku|कीकू|किकू|किकु)(?=$|[\s,.:;!?])/i.test(text.trim());
}

function MascotBotSvg({ wave = false }: { wave?: boolean }) {
  const reduced = useReducedMotion();
  return (
    <svg viewBox="0 0 64 64" className="w-9 h-9 drop-shadow-sm" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="kikuBotGrad" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#14B8A6" />
          <stop offset="100%" stopColor="#0F766E" />
        </linearGradient>
      </defs>
      <line x1="32" y1="6" x2="32" y2="14" stroke="#FBBF24" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="5.5" r="3.5" fill="#FBBF24" />
      <rect x="11" y="13" width="42" height="36" rx="16" fill="url(#kikuBotGrad)" stroke="#CCFBF1" strokeWidth="1.8" />
      <rect x="6.5" y="25" width="5" height="12" rx="2.5" fill="#F59E0B" />
      <rect x="52.5" y="25" width="5" height="12" rx="2.5" fill="#F59E0B" />
      <motion.g
        animate={reduced ? undefined : wave ? { rotate: [0, -18, 16, -12, 0] } : { rotate: [0, -6, 0] }}
        transition={{ duration: wave ? 0.7 : 2.8, repeat: Infinity, repeatDelay: wave ? 0.2 : 2 }}
        style={{ originX: '54px', originY: '48px' }}
      >
        <circle cx="56" cy="46" r="4.2" fill="#FDE68A" stroke="#0F766E" strokeWidth="1.5" />
      </motion.g>
      <rect x="17" y="21" width="30" height="18" rx="9" fill="#0F172A" />
      <motion.g
        animate={reduced ? undefined : { scaleY: [1, 1, 0.1, 1, 1] }}
        transition={{ duration: 4.2, repeat: Infinity, times: [0, 0.9, 0.94, 0.98, 1] }}
        style={{ originY: '29px' }}
      >
        <ellipse cx="26" cy="29.5" rx="2.7" ry="3.3" fill="#5EEAD4" />
        <ellipse cx="38" cy="29.5" rx="2.7" ry="3.3" fill="#5EEAD4" />
      </motion.g>
      <path d="M27.5 34.5C29.3 36.2 34.7 36.2 36.5 34.5" stroke="#34D399" strokeWidth="2" strokeLinecap="round" />
      <path d="M22 50C22 48.5 26 47.5 32 47.5C38 47.5 42 48.5 42 50V53C42 55 37.5 56 32 56C26.5 56 22 55 22 53V50Z" fill="#0F766E" />
    </svg>
  );
}

function buildLocalBusinessAnswer(params: {
  query: string;
  appName: string;
  todaySales: number;
  todayOrdersCount: number;
  lowStockNames: string[];
  activeCustomers: WholesaleCustomer[];
  totalPendingKhata: number;
  isRetail: boolean;
}): string {
  const q = params.query.toLowerCase();
  if (q.includes('truck') || q.includes('dispatch')) {
    return 'Open "Dispatch" to generate a zero-login Driver Link with load photos, 4-stage tracking, and live GPS location.';
  }
  if (q.includes('card') || q.includes('qr')) {
    return 'Tap "Card" in the top header or inside "Settings" to share your Business Card + UPI QR on WhatsApp.';
  }
  if (q.includes('stock') || q.includes('inventory') || q.includes('item')) {
    return params.lowStockNames.length > 0
      ? `Low stock (${params.lowStockNames.length} items): ${params.lowStockNames.slice(0, 6).join(', ')}.`
      : 'All inventory items are currently above their low-stock threshold.';
  }
  if (
    q.includes('sale') ||
    q.includes('today') ||
    q.includes('hisaab') ||
    q.includes('summary') ||
    q.includes('balance') ||
    q.includes('khata') ||
    q.includes('ledger') ||
    q.includes('pending') ||
    q.includes('udhaar')
  ) {
    const parts: string[] = [];
    if (!params.isRetail) {
      parts.push(`Today's order sales: ${formatINR(params.todaySales)} (${params.todayOrdersCount} orders).`);
    } else {
      parts.push(`Today's recorded sales: ${formatINR(params.todaySales)}.`);
    }
    parts.push(
      `Total Khata due across ${params.activeCustomers.length} customers: ${formatINR(params.totalPendingKhata)}.`
    );
    if (params.lowStockNames.length > 0) {
      parts.push(`Low stock: ${params.lowStockNames.slice(0, 4).join(', ')}.`);
    }
    parts.push('Tip: Say or type "Ramesh ke khate mein 5000 add kar do" or "Ramesh ne 2000 jama kiye" to save a Khata entry.');
    return parts.join(' ');
  }
  return `${params.appName} Kiku Assistant is ready! Type or speak a Khata command like "Ramesh ke khate mein 5000 add kar do" or "Ramesh ne 2000 jama kiye".`;
}

export function KikuAssistant({ onNavigate }: { onNavigate?: (page: PageKey) => void }) {
  const { store, user, isOwner, isModuleEnabled } = useApp();
  const { brand } = useBrand();
  const { speechLang } = useLanguage();
  const reduced = useReducedMotion();

  const storeId = store?.id;
  const isRetail = store?.store_type?.toLowerCase() === 'retail';
  const voiceFeatureEnabled = isModuleEnabled('kiku_voice');
  const khataFeatureEnabled = isRetail || isModuleEnabled('khata');
  const canUseKhata =
    khataFeatureEnabled && (isOwner || !!(user?.permissions as StaffPermissions | undefined)?.can_view_khata);

  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [input, setInput] = useState('');
  const [voiceMode, setVoiceMode] = useState(false);
  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [pendingDrafts, setPendingDrafts] = useState<PendingVoiceDraft[]>([]);
  const [undoEntry, setUndoEntry] = useState<{ id: string; text: string; secondsLeft: number } | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'kiku-welcome',
      role: 'assistant',
      text: 'Namaste! I am Kiku. Speak or type any Khata entry from any screen — e.g. "Ramesh ke khate mein 5000 add kar do" or "Ramesh ne 2000 jama kiye".',
    },
  ]);

  const recognizerRef = useRef<SpeechRecognitionLike | null>(null);
  const undoIntervalRef = useRef<number | null>(null);
  const modeRef = useRef(false);
  const tapModeRef = useRef(false);
  const busyRef = useRef(false);
  const speechLangRef = useRef(speechLang);
  speechLangRef.current = speechLang;
  const scrollEndRef = useRef<HTMLDivElement>(null);

  const appendMessage = useCallback((msg: Omit<ChatMessage, 'id'>) => {
    setMessages((prev) => [
      ...prev.slice(-30),
      { ...msg, id: `k-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` },
    ]);
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);
    }
  }, [open, messages.length, processing]);

  const refreshDrafts = useCallback(async () => {
    if (!storeId) return;
    const { data, error } = await supabase
      .from('khata_transactions')
      .select('*, wholesale_customers(name,shop_name)')
      .eq('store_id', storeId)
      .eq('entry_source', 'kiku_voice')
      .eq('review_status', 'pending_review')
      .order('created_at', { ascending: false });
    if (error) {
      console.error('Kiku drafts:', error.message);
      return;
    }
    setPendingDrafts((data ?? []) as PendingVoiceDraft[]);
  }, [storeId]);

  useEffect(() => {
    if (!storeId) return;
    void refreshDrafts();
    const channel = supabase
      .channel(`kiku-voice-drafts-${storeId}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'khata_transactions', filter: `store_id=eq.${storeId}` },
        () => {
          void refreshDrafts();
        }
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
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
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const spoken = new SpeechSynthesisUtterance(text);
      spoken.lang = speechLangRef.current;
      window.speechSynthesis.speak(spoken);
    } catch {
      // ignore synthesis errors
    }
  }, []);

  const startUndoCountdown = useCallback((entryId: string, text: string) => {
    if (undoIntervalRef.current) window.clearInterval(undoIntervalRef.current);
    setUndoEntry({ id: entryId, text, secondsLeft: 5 });
    undoIntervalRef.current = window.setInterval(() => {
      setUndoEntry((prev) => {
        if (!prev || prev.id !== entryId) return null;
        if (prev.secondsLeft <= 1) {
          if (undoIntervalRef.current) {
            window.clearInterval(undoIntervalRef.current);
            undoIntervalRef.current = null;
          }
          return null;
        }
        return { ...prev, secondsLeft: prev.secondsLeft - 1 };
      });
    }, 1000);
  }, []);

  const saveKhataEntry = useCallback(
    async (customer: WholesaleCustomer, amount: number, entryType: KikuEntryType, transcript: string) => {
      if (!storeId || !user) return;
      const custLabel = isRetail ? customer.name : customer.shop_name || customer.name;
      const { data, error } = await supabase.rpc('add_kiku_voice_entry', {
        p_store_id: storeId,
        p_customer_id: customer.id,
        p_amount: amount,
        p_type: entryType,
        p_transcript: transcript.trim(),
        p_actor_name: user.name,
      });
      if (error) {
        appendMessage({ role: 'assistant', tone: 'warning', text: error.message });
        return;
      }

      const result = data as { duplicate_skipped?: boolean; entry_id?: string } | null;
      if (result?.duplicate_skipped) {
        const msg = `Skipped duplicate command for ${custLabel} (${formatINR(amount)}) within 15 seconds.`;
        appendMessage({ role: 'assistant', tone: 'warning', text: msg });
        announce('Duplicate entry skipped.');
        return;
      }
      if (!result?.entry_id) {
        appendMessage({
          role: 'assistant',
          tone: 'warning',
          text: 'Entry could not be saved. Please try again.',
        });
        return;
      }

      const actionLabel = entryType === 'credit_payment' ? 'Payment (Jama)' : 'Credit (Udhaar)';
      const confirmText = `Saved ${formatINR(amount)} ${actionLabel} for ${custLabel} — Pending Review in Ledger.`;
      appendMessage({
        role: 'assistant',
        tone: 'success',
        text: confirmText,
        entryId: result.entry_id,
        openLedgerCta: true,
      });
      announce(confirmText);
      startUndoCountdown(result.entry_id, confirmText);
      await refreshDrafts();
      window.dispatchEvent(
        new CustomEvent('kiku:khata-updated', {
          detail: { storeId, customerId: customer.id, entryId: result.entry_id },
        })
      );
    },
    [announce, appendMessage, isRetail, refreshDrafts, startUndoCountdown, storeId, user]
  );

  const handleCommand = useCallback(
    async (rawText: string, source: 'voice' | 'text' = 'text') => {
      const clean = rawText.trim();
      if (!clean || !storeId || !user || busyRef.current) return;

      busyRef.current = true;
      setProcessing(true);
      if (source === 'text') setInput('');
      appendMessage({
        role: 'user',
        text: source === 'voice' ? `🎤 ${clean}` : clean,
      });

      try {
        const todayIso = new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
        const todayDate = todayISO();

        const [customerResult, inventoryResult, orderResult, hisaabResult] = await Promise.all([
          supabase
            .from('wholesale_customers')
            .select(
              'id,name,shop_name,phone,address,credit_limit,current_khata_balance,is_active,store_id,auth_user_id,created_at'
            )
            .eq('store_id', storeId)
            .eq('is_active', true),
          supabase.from('inventory_items').select('name,current_stock,low_stock_threshold').eq('store_id', storeId).limit(500),
          supabase
            .from('orders')
            .select('final_total,created_at,status')
            .eq('store_id', storeId)
            .gte('created_at', todayIso)
            .limit(1000),
          supabase
            .from('daily_hisaab')
            .select('cash_sales,upi_sales,auto_khata_sales')
            .eq('store_id', storeId)
            .eq('hisaab_date', todayDate)
            .maybeSingle(),
        ]);

        if (customerResult.error) {
          appendMessage({ role: 'assistant', tone: 'warning', text: customerResult.error.message });
          return;
        }

        const activeCustomers = (customerResult.data ?? []) as WholesaleCustomer[];
        const lowStock = (inventoryResult.data ?? []).filter(
          (item) => Number(item.current_stock) <= Number(item.low_stock_threshold)
        );
        const validOrders = (orderResult.data ?? []).filter((order) => order.status !== 'cancelled');
        const hisaabRow = hisaabResult.data as {
          cash_sales?: number;
          upi_sales?: number;
          auto_khata_sales?: number;
        } | null;
        const orderSalesTotal = validOrders.reduce((sum, order) => sum + Number(order.final_total || 0), 0);
        const hisaabTotal = hisaabRow
          ? Number(hisaabRow.cash_sales || 0) +
            Number(hisaabRow.upi_sales || 0) +
            Number(hisaabRow.auto_khata_sales || 0)
          : 0;
        const todaySalesTotal = isRetail ? hisaabTotal : orderSalesTotal || hisaabTotal;
        const totalPendingKhata = activeCustomers.reduce(
          (sum, c) => sum + Number(c.current_khata_balance || 0),
          0
        );
        const lowStockNames = lowStock.slice(0, 15).map((item) => `${item.name} (${item.current_stock} left)`);
        const contextSummary = `Today sales: ${formatINR(todaySalesTotal)}${
          isRetail ? '' : ` across ${validOrders.length} orders`
        }. Low stock: ${lowStockNames.length ? lowStockNames.join(', ') : 'none found'}. Active Khata customers: ${
          activeCustomers.length
        }. Total Khata receivable: ${formatINR(totalPendingKhata)}.`;

        const localParsed = parseKikuCommandDetail(clean);
        const localMatch = localParsed.customerQuery
          ? matchKikuCustomerDetailed(localParsed.customerQuery, activeCustomers)
          : { customer: null, ambiguous: [] as WholesaleCustomer[], score: 0 };

        // 1) Try kiku-ai Edge Function (uses server-side gemini_api_key if set), with a clean timeout so fallback is immediate on failure
        let ai: { intent?: string; customer_id?: string; amount?: number; answer?: string } | null = null;
        let aiErrorMsg: string | null = null;
        try {
          const invokePromise = supabase.functions.invoke('kiku-ai', {
            body: { store_id: storeId, transcript: clean, actor_name: user.name, mode: source, context_summary: contextSummary },
          });
          const timeoutPromise = new Promise<never>((_, reject) =>
            window.setTimeout(() => reject(new Error('kiku-ai timeout')), 6500)
          );
          const { data: aiData, error: aiError } = (await Promise.race([invokePromise, timeoutPromise])) as {
            data: unknown;
            error: { message?: string } | null;
          };
          if (aiError) {
            aiErrorMsg = aiError.message || null;
          } else if (aiData && typeof aiData === 'object') {
            ai = aiData as { intent?: string; customer_id?: string; amount?: number; answer?: string };
          }
        } catch (err) {
          aiErrorMsg = err instanceof Error ? err.message : null;
        }

        // If AI parsed a valid khata_debit / khata_credit, execute immediately
        if (ai && (ai.intent === 'khata_debit' || ai.intent === 'khata_credit')) {
          const aiCustomer = ai.customer_id
            ? activeCustomers.find((c) => c.id === ai!.customer_id) ?? localMatch.customer
            : localMatch.customer;
          const aiAmount = Number(ai.amount ?? localParsed.amount);
          const entryType: KikuEntryType = ai.intent === 'khata_credit' ? 'credit_payment' : 'debit_manual';

          if (!canUseKhata) {
            appendMessage({
              role: 'assistant',
              tone: 'warning',
              text: 'Khata access is required to save Ledger entries.',
            });
            return;
          }
          if (aiCustomer && Number.isFinite(aiAmount) && aiAmount > 0) {
            await saveKhataEntry(aiCustomer, aiAmount, entryType, clean);
            return;
          }
        }

        // If AI gave a genuine business answer AND local parser didn't extract a Khata customer + amount
        if (ai?.intent === 'business_answer' && ai.answer && !(localMatch.customer && localParsed.amount)) {
          appendMessage({ role: 'assistant', text: ai.answer });
          announce(ai.answer);
          return;
        }

        // 2) Immediate Local Multi-Language Regex + Fuzzy Customer Fallback (works without Gemini key)
        if (localMatch.ambiguous.length > 1) {
          const names = localMatch.ambiguous
            .map((c) => (isRetail ? c.name : c.shop_name || c.name))
            .join(', ');
          const msg = `Multiple customers matched "${localParsed.rawCustomerDisplay}": ${names}. Please say or type the full name.`;
          appendMessage({ role: 'assistant', tone: 'warning', text: msg });
          return;
        }

        if (localMatch.customer) {
          if (!canUseKhata) {
            appendMessage({
              role: 'assistant',
              tone: 'warning',
              text: 'Khata access is required to save Ledger entries.',
            });
            return;
          }
          const custLabel = isRetail
            ? localMatch.customer.name
            : localMatch.customer.shop_name || localMatch.customer.name;
          if (!localParsed.amount || localParsed.amount <= 0) {
            appendMessage({
              role: 'assistant',
              tone: 'warning',
              text: `Found customer "${custLabel}", but the amount is missing. Try: "${custLabel} ke khate mein 500 add kar do".`,
            });
            return;
          }
          if (!localParsed.type || localParsed.ambiguousAction) {
            appendMessage({
              role: 'assistant',
              tone: 'default',
              text: `Select action for ${custLabel} (${formatINR(localParsed.amount)}):`,
              actionChoice: {
                customer: localMatch.customer,
                amount: localParsed.amount,
                transcript: clean,
              },
            });
            return;
          }
          await saveKhataEntry(localMatch.customer, localParsed.amount, localParsed.type, clean);
          return;
        }

        // Customer phrase was extracted but NOT found in store's Khata list
        if (localParsed.customerQuery && (localParsed.amount || localParsed.type)) {
          const display = localParsed.rawCustomerDisplay || localParsed.customerQuery;
          const msg = `Customer '${display}' not found — please add them in Khata first.`;
          appendMessage({
            role: 'assistant',
            tone: 'warning',
            text: msg,
            openLedgerCta: canUseKhata,
          });
          announce(msg);
          return;
        }

        // Amount + action extracted but no customer name
        if (localParsed.amount && localParsed.type && !localParsed.customerQuery) {
          appendMessage({
            role: 'assistant',
            tone: 'warning',
            text: `Amount ${formatINR(localParsed.amount)} detected, but customer name is missing. Please include the customer name.`,
          });
          return;
        }

        // If AI had an unsupported reply with no customer/amount, use AI's friendly text or local business reply
        if (ai?.intent === 'unsupported' && ai.answer) {
          appendMessage({ role: 'assistant', text: ai.answer });
          announce(ai.answer);
          return;
        }

        const localReply = buildLocalBusinessAnswer({
          query: clean,
          appName: brand.app_name,
          todaySales: todaySalesTotal,
          todayOrdersCount: validOrders.length,
          lowStockNames,
          activeCustomers,
          totalPendingKhata,
          isRetail,
        });
        if (aiErrorMsg && /khata access|active member/i.test(aiErrorMsg)) {
          appendMessage({ role: 'assistant', tone: 'warning', text: aiErrorMsg });
          return;
        }
        appendMessage({ role: 'assistant', text: localReply });
      } finally {
        busyRef.current = false;
        setProcessing(false);
      }
    },
    [announce, appendMessage, brand.app_name, canUseKhata, isRetail, saveKhataEntry, storeId, user]
  );

  // Continuous wake-word listening loop (runs globally on EVERY tab when enabled)
  useEffect(() => {
    if (!voiceMode || !voiceFeatureEnabled || !storeId) {
      recognizerRef.current?.stop();
      recognizerRef.current = null;
      setListening(false);
      return;
    }
    const SpeechRecognition = getRecognition();
    if (!SpeechRecognition) {
      appendMessage({
        role: 'assistant',
        tone: 'warning',
        text: 'Hands-free wake word needs Chrome or an Android browser with Web Speech support.',
      });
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
        void handleCommand(text, 'voice');
      }
    };
    recognition.onerror = (event) => {
      setListening(false);
      if (event.error === 'not-allowed') {
        appendMessage({
          role: 'assistant',
          tone: 'warning',
          text: 'Microphone permission is blocked in browser settings.',
        });
        setVoiceMode(false);
      }
    };
    recognition.onend = () => {
      setListening(false);
      if (modeRef.current && recognizerRef.current === recognition) {
        window.setTimeout(() => {
          try {
            recognition.start();
            setListening(true);
          } catch {
            // browser already listening
          }
        }, 250);
      }
    };
    recognizerRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
    }
    return () => {
      recognition.onresult = null;
      recognition.stop();
      if (recognizerRef.current === recognition) recognizerRef.current = null;
    };
  }, [appendMessage, handleCommand, speechLang, storeId, voiceFeatureEnabled, voiceMode]);

  useEffect(
    () => () => {
      recognizerRef.current?.stop();
      if (undoIntervalRef.current) window.clearInterval(undoIntervalRef.current);
    },
    []
  );

  function speakCommand() {
    const SpeechRecognition = getRecognition();
    if (!SpeechRecognition) {
      appendMessage({
        role: 'assistant',
        tone: 'warning',
        text: 'Voice input needs Chrome or an Android browser with Web Speech support. You can also type commands below.',
      });
      return;
    }
    if (voiceMode && recognizerRef.current) {
      tapModeRef.current = true;
      setListening(true);
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = speechLang;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const text = event.results[0]?.[0]?.transcript?.trim();
      if (text) void handleCommand(text, 'voice');
    };
    recognition.onerror = (event) => {
      setListening(false);
      appendMessage({
        role: 'assistant',
        tone: 'warning',
        text:
          event.error === 'not-allowed'
            ? 'Microphone permission is blocked in browser settings.'
            : 'Could not hear clearly. Tap Mic to try again or type your command.',
      });
    };
    recognition.onend = () => setListening(false);
    setListening(true);
    try {
      recognition.start();
    } catch {
      setListening(false);
      appendMessage({
        role: 'assistant',
        tone: 'warning',
        text: 'Could not start the microphone. Please type your command or check mic permissions.',
      });
    }
  }

  async function toggleVoiceMode() {
    if (voiceMode) {
      setVoiceMode(false);
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      appendMessage({
        role: 'assistant',
        tone: 'warning',
        text: 'Hands-free mic requires a secure HTTPS connection and supported browser.',
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      setVoiceMode(true);
      appendMessage({
        role: 'assistant',
        text: 'Hands-free mode enabled! Say "Kiku, Ramesh ke khate mein 5000 add kar do" from any screen.',
      });
    } catch {
      appendMessage({
        role: 'assistant',
        tone: 'warning',
        text: 'Allow microphone access in your browser to turn on hands-free Kiku listening.',
      });
    }
  }

  async function undoEntryAction(entryId: string) {
    const { error } = await supabase.rpc('undo_kiku_voice_entry', { p_entry_id: entryId });
    if (error) {
      appendMessage({ role: 'assistant', tone: 'warning', text: error.message });
      return;
    }
    if (undoIntervalRef.current) {
      window.clearInterval(undoIntervalRef.current);
      undoIntervalRef.current = null;
    }
    setUndoEntry(null);
    appendMessage({
      role: 'assistant',
      tone: 'default',
      text: 'Entry undone. Customer ledger balance was not changed.',
    });
    announce('Entry undone.');
    await refreshDrafts();
    window.dispatchEvent(new CustomEvent('kiku:khata-updated', { detail: { storeId, entryId, undone: true } }));
  }

  const goToLedger = () => {
    if (onNavigate) onNavigate('customers');
    else window.dispatchEvent(new CustomEvent('kiku:open-ledger'));
  };

  if (!storeId || !user || !voiceFeatureEnabled) return null;

  return (
    <>
      {/* Global 5-second Undo Confirmation Toast (visible on ANY tab even when drawer is closed) */}
      {!open && undoEntry && (
        <div className="fixed bottom-36 right-3 sm:right-5 lg:bottom-24 lg:right-6 z-40 max-w-xs rounded-2xl border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 p-3 shadow-xl flex items-center gap-2.5">
          <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
          <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 leading-snug">{undoEntry.text}</p>
          <button
            type="button"
            onClick={() => void undoEntryAction(undoEntry.id)}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-100 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-800 px-2.5 py-1.5 text-[11px] font-extrabold text-amber-900 dark:text-amber-200 hover:bg-amber-200"
          >
            <RotateCcw size={12} /> Undo ({undoEntry.secondsLeft}s)
          </button>
        </div>
      )}

      {/* Wake-word indicator pill when hands-free is on & drawer closed */}
      {voiceMode && !open && !undoEntry && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-36 right-4 z-40 inline-flex items-center gap-2 rounded-full border border-emerald-300 bg-white/95 px-3 py-1.5 text-[11px] font-extrabold text-emerald-800 shadow-lg backdrop-blur dark:border-emerald-800 dark:bg-slate-900/95 dark:text-emerald-300 lg:bottom-22 lg:right-6"
        >
          <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
          Kiku listening
        </button>
      )}

      {/* Kiku Floating Assistant Drawer */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            className="fixed bottom-36 right-3 sm:right-5 lg:bottom-24 lg:right-6 z-50 w-[min(94vw,390px)] rounded-3xl border border-teal-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[76vh]"
          >
            {/* Header */}
            <div className="px-4 py-3 bg-brand text-white flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                  <MascotBotSvg wave />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-extrabold truncate">Kiku Assistant</span>
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[9px] font-extrabold uppercase tracking-wider">
                      Live
                    </span>
                  </div>
                  <p className="text-[10px] text-teal-100 truncate">Voice &amp; Text Khata · All Screens</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  role="switch"
                  aria-checked={voiceMode}
                  aria-label="Toggle hands-free Kiku listening"
                  title="Hands-free 'Kiku' wake word"
                  onClick={() => void toggleVoiceMode()}
                  className={
                    'relative h-5 w-9 rounded-full transition-colors ' +
                    (voiceMode ? 'bg-emerald-400' : 'bg-white/25')
                  }
                >
                  <span
                    className={
                      'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ' +
                      (voiceMode ? 'translate-x-4' : 'translate-x-0.5')
                    }
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close Kiku Assistant"
                  className="p-1.5 rounded-xl hover:bg-white/15 text-white/90"
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            {/* Hands-free + Pending Drafts Status Strip */}
            <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[10px] shrink-0">
              <span className="text-slate-600 dark:text-slate-300 font-medium truncate">
                {listening ? (
                  <span className="text-amber-600 dark:text-amber-400 font-bold">🎤 Listening… speak now</span>
                ) : voiceMode ? (
                  <span className="text-emerald-700 dark:text-emerald-400 font-bold">Hands-free active (say “Kiku…”)</span>
                ) : (
                  'Hindi · Marathi · Hinglish · English'
                )}
              </span>
              {canUseKhata && (
                <button
                  type="button"
                  onClick={() => {
                    goToLedger();
                    setOpen(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 font-bold text-slate-700 dark:text-slate-200 hover:border-teal-400 shrink-0"
                >
                  <BookOpen size={11} />
                  <span>{pendingDrafts.length > 0 ? `${pendingDrafts.length} Pending` : 'Open Ledger'}</span>
                </button>
              )}
            </div>

            {/* Quick Example Chips */}
            <div className="px-3.5 py-2 flex flex-wrap gap-1.5 bg-[#FAF9F6] dark:bg-slate-950/40 border-b border-slate-100 dark:border-slate-800 shrink-0">
              {EXAMPLE_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={processing}
                  onClick={() => void handleCommand(chip, 'text')}
                  className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-white dark:bg-slate-800 border border-teal-200 dark:border-slate-700 text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-slate-700 transition-colors inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <Sparkles size={11} className="text-amber-600 shrink-0" />
                  <span className="truncate max-w-[220px]">{chip}</span>
                </button>
              ))}
            </div>

            {/* 5-second Active Undo Banner inside drawer */}
            {undoEntry && (
              <div className="mx-3 mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-2.5 text-[11px] text-amber-950 dark:text-amber-100 shrink-0">
                <span className="font-semibold leading-snug">{undoEntry.text}</span>
                <button
                  type="button"
                  onClick={() => void undoEntryAction(undoEntry.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 px-2.5 py-1.5 font-extrabold text-amber-900 dark:text-amber-200"
                >
                  <RotateCcw size={12} /> Undo ({undoEntry.secondsLeft}s)
                </button>
              </div>
            )}

            {/* Chat History */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-[#FAF9F6] dark:bg-slate-950/30">
              {messages.map((m) => (
                <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line ${
                      m.role === 'user'
                        ? 'bg-brand text-white font-semibold rounded-br-sm'
                        : m.tone === 'success'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100 rounded-bl-sm'
                          : m.tone === 'warning'
                            ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-100 rounded-bl-sm'
                            : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-bl-sm shadow-2xs'
                    }`}
                  >
                    <div className="flex items-start gap-1.5">
                      {m.tone === 'success' && (
                        <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      )}
                      {m.tone === 'warning' && (
                        <AlertCircle size={14} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      )}
                      <span>{m.text}</span>
                    </div>

                    {m.actionChoice && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void saveKhataEntry(
                              m.actionChoice!.customer,
                              m.actionChoice!.amount,
                              'debit_manual',
                              m.actionChoice!.transcript
                            )
                          }
                          className="rounded-lg bg-amber-600 text-white px-2.5 py-1.5 text-[11px] font-bold hover:bg-amber-700"
                        >
                          + Give Credit ({formatINR(m.actionChoice.amount)})
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void saveKhataEntry(
                              m.actionChoice!.customer,
                              m.actionChoice!.amount,
                              'credit_payment',
                              m.actionChoice!.transcript
                            )
                          }
                          className="rounded-lg bg-emerald-600 text-white px-2.5 py-1.5 text-[11px] font-bold hover:bg-emerald-700"
                        >
                          − Receive Payment ({formatINR(m.actionChoice.amount)})
                        </button>
                      </div>
                    )}

                    {m.openLedgerCta && (
                      <button
                        type="button"
                        onClick={() => {
                          goToLedger();
                          setOpen(false);
                        }}
                        className="mt-2 inline-flex items-center gap-1 rounded-lg bg-white/90 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:underline"
                      >
                        <BookOpen size={11} /> Open Ledger
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {processing && (
                <div className="flex justify-start">
                  <div className="rounded-2xl rounded-bl-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs text-slate-500 dark:text-slate-400">
                    Understanding &amp; saving…
                  </div>
                </div>
              )}
              <div ref={scrollEndRef} />
            </div>

            {/* Pending Voice Drafts quick list (up to 2 rows) */}
            {pendingDrafts.length > 0 && canUseKhata && (
              <div className="px-3 py-2 border-t border-slate-100 dark:border-slate-800 bg-amber-50/40 dark:bg-amber-950/15 space-y-1 shrink-0">
                <div className="flex items-center justify-between text-[10px] font-extrabold text-amber-800 dark:text-amber-300">
                  <span>Pending Review in Ledger ({pendingDrafts.length})</span>
                  <button
                    type="button"
                    onClick={() => {
                      goToLedger();
                      setOpen(false);
                    }}
                    className="underline"
                  >
                    Review all
                  </button>
                </div>
                {pendingDrafts.slice(0, 2).map((draft) => (
                  <button
                    key={draft.id}
                    type="button"
                    onClick={() => {
                      goToLedger();
                      setOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg bg-white dark:bg-slate-800/80 border border-amber-200/70 dark:border-amber-900/50 px-2.5 py-1.5 text-left"
                  >
                    <span className="min-w-0 truncate text-[10px] font-medium text-slate-700 dark:text-slate-200">
                      {isRetail
                        ? draft.wholesale_customers?.name || 'Customer'
                        : draft.wholesale_customers?.shop_name || draft.wholesale_customers?.name || 'Customer'}{' '}
                      · {draft.type === 'credit_payment' ? 'Jama' : 'Udhaar'}
                    </span>
                    <span className="shrink-0 text-[10px] font-extrabold text-amber-700 dark:text-amber-300">
                      {formatINR(draft.amount)}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Command Input + Mic Bar */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleCommand(input, 'text');
              }}
              className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2 shrink-0"
            >
              <button
                type="button"
                onClick={speakCommand}
                disabled={processing}
                title="Speak Khata command"
                aria-label="Speak command"
                className={
                  'min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center shrink-0 transition-colors ' +
                  (listening
                    ? 'animate-pulse bg-amber-500 text-slate-950'
                    : 'bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60')
                }
              >
                {listening ? <MicOff size={17} /> : <Mic size={17} />}
              </button>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={processing}
                placeholder="Type or tap mic: Ramesh 5000 add..."
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <button
                type="submit"
                disabled={processing || !input.trim()}
                aria-label="Send command"
                className="min-h-[42px] min-w-[42px] rounded-xl bg-brand text-white flex items-center justify-center tactile-btn shadow-sm disabled:opacity-50"
              >
                <Send size={16} />
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Global Floating Mascot Trigger Button */}
      <div className="fixed bottom-20 right-4 lg:bottom-6 lg:right-6 z-40">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          aria-label="Open Kiku Assistant"
          className="relative min-h-[54px] min-w-[54px] rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg hover:shadow-xl flex items-center justify-center p-1.5 cursor-pointer transition-shadow"
        >
          <MascotBotSvg wave={hovered || open} />
          {pendingDrafts.length > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-slate-950 text-[10px] font-extrabold flex items-center justify-center shadow">
              {pendingDrafts.length}
            </span>
          )}
          {voiceMode && (
            <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900" />
          )}
        </button>
      </div>
    </>
  );
}
