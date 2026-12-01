import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Sparkles, X, Send, MessageSquareText } from 'lucide-react';
import { useBrand } from '../context/BrandContext';

interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
}

const STARTER_CHIPS = [
  'How do I track a truck?',
  'How does Khata work?',
  'How do I share my Digital Card?',
];

function buildPlaceholderReply(query: string, appName: string): string {
  const q = query.toLowerCase();
  if (q.includes('truck') || q.includes('dispatch')) {
    return `${appName} AI Guide — Ready to connect: Open "Dispatch" to generate a zero-login Driver Link with 4-stage tracking (Packed → Loaded → On The Way → Delivered), load photos, and live GPS location.`;
  }
  if (q.includes('khata') || q.includes('ledger') || q.includes('otp')) {
    return `${appName} AI Guide — Ready to connect: Open "Ledger" to record credits/udhaar, export PDF statements, or verify 4-digit Cash-in-Transit OTPs under Dispatch to credit Khata automatically.`;
  }
  if (q.includes('card') || q.includes('qr')) {
    return `${appName} AI Guide — Ready to connect: Tap "Card" in the top bar or inside "Settings" to view and share your Digital Business Card + UPI QR directly via WhatsApp.`;
  }
  return `AI Guide — Ready to connect. Live AI answers for "${query}" will activate here once your AI backend endpoint is connected.`;
}

function MascotBotSvg({ wave = false }: { wave?: boolean }) {
  const reduced = useReducedMotion();
  return (
    <svg viewBox="0 0 64 64" className="w-9 h-9 drop-shadow-sm" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="vfBotGrad" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#14B8A6" />
          <stop offset="100%" stopColor="#0F766E" />
        </linearGradient>
      </defs>
      {/* Antenna sparkle */}
      <line x1="32" y1="6" x2="32" y2="14" stroke="#FBBF24" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="5.5" r="3.5" fill="#FBBF24" />
      {/* Rounded Head Capsule */}
      <rect x="11" y="13" width="42" height="36" rx="16" fill="url(#vfBotGrad)" stroke="#CCFBF1" strokeWidth="1.8" />
      {/* Side Ear Nodes */}
      <rect x="6.5" y="25" width="5" height="12" rx="2.5" fill="#F59E0B" />
      <rect x="52.5" y="25" width="5" height="12" rx="2.5" fill="#F59E0B" />
      {/* Friendly Wave Hand */}
      <motion.g
        animate={reduced ? undefined : wave ? { rotate: [0, -18, 16, -12, 0] } : { rotate: [0, -6, 0] }}
        transition={{ duration: wave ? 0.7 : 2.8, repeat: Infinity, repeatDelay: wave ? 0.2 : 2 }}
        style={{ originX: '54px', originY: '48px' }}
      >
        <circle cx="56" cy="46" r="4.2" fill="#FDE68A" stroke="#0F766E" strokeWidth="1.5" />
      </motion.g>
      {/* Dark Slate Glass Visor */}
      <rect x="17" y="21" width="30" height="18" rx="9" fill="#0F172A" />
      {/* Blinking Happy Eyes */}
      <motion.g
        animate={reduced ? undefined : { scaleY: [1, 1, 0.1, 1, 1] }}
        transition={{ duration: 4.2, repeat: Infinity, times: [0, 0.9, 0.94, 0.98, 1] }}
        style={{ originY: '29px' }}
      >
        <ellipse cx="26" cy="29.5" rx="2.7" ry="3.3" fill="#5EEAD4" />
        <ellipse cx="38" cy="29.5" rx="2.7" ry="3.3" fill="#5EEAD4" />
      </motion.g>
      {/* Warm friendly smile */}
      <path d="M27.5 34.5C29.3 36.2 34.7 36.2 36.5 34.5" stroke="#34D399" strokeWidth="2" strokeLinecap="round" />
      {/* Base torso hint */}
      <path d="M22 50C22 48.5 26 47.5 32 47.5C38 47.5 42 48.5 42 50V53C42 55 37.5 56 32 56C26.5 56 22 55 22 53V50Z" fill="#0F766E" />
    </svg>
  );
}

export function AiMascotHelper() {
  const { brand } = useBrand();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: `Hi! I'm your ${brand.app_name} AI Guide. Ask anything or tap a quick topic below.`,
    },
  ]);

  const sendPrompt = (rawText: string) => {
    const clean = rawText.trim();
    if (!clean) return;
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', text: clean };
    const botMsg: ChatMessage = {
      id: `a-${Date.now() + 1}`,
      role: 'assistant',
      text: buildPlaceholderReply(clean, brand.app_name),
    };
    setMessages((prev) => [...prev, userMsg, botMsg]);
    setInput('');
  };

  return (
    <>
      {/* AI Guide Floating Drawer */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            className="fixed bottom-36 right-3 sm:right-5 lg:bottom-24 lg:right-6 z-50 w-[min(92vw,370px)] rounded-3xl border border-teal-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[70vh]"
          >
            {/* Header */}
            <div className="px-4 py-3 bg-gradient-to-r from-teal-700 to-emerald-600 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                  <MascotBotSvg wave />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-extrabold truncate">AI Guide</span>
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[9px] font-extrabold uppercase tracking-wider">
                      Ready
                    </span>
                  </div>
                  <p className="text-[10px] text-teal-100 truncate">Ready to connect</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close AI Guide"
                className="p-1.5 rounded-xl hover:bg-white/15 text-white/90"
              >
                <X size={17} />
              </button>
            </div>

            {/* Starter Chips */}
            <div className="px-3.5 pt-3 pb-1 flex flex-wrap gap-1.5 bg-[#FAF9F6] dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800">
              {STARTER_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => sendPrompt(chip)}
                  className="text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-teal-200 dark:border-slate-700 text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-slate-700 transition-colors inline-flex items-center gap-1"
                >
                  <MessageSquareText size={11} className="text-amber-600 shrink-0" />
                  <span>{chip}</span>
                </button>
              ))}
            </div>

            {/* Message History */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-[#FAF9F6] dark:bg-slate-950/30">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-brand text-white font-semibold rounded-br-sm'
                        : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-bl-sm shadow-2xs'
                    }`}
                  >
                    {m.text}
                  </div>
                </div>
              ))}
            </div>

            {/* Input Bar */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendPrompt(input);
              }}
              className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="AI Guide — Ready to connect..."
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <button
                type="submit"
                aria-label="Send message"
                className="min-h-[42px] min-w-[42px] rounded-xl bg-brand text-white flex items-center justify-center tactile-btn shadow-sm"
              >
                <Send size={16} />
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Animated Cartoon AI Mascot Trigger Button */}
      <div className="fixed bottom-20 right-4 lg:bottom-6 lg:right-6 z-40">
        <motion.button
          type="button"
          onClick={() => setOpen((o) => !o)}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          aria-label="Open AI Assistant Guide"
          animate={reduced ? undefined : { y: [0, -4, 0] }}
          transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
          whileTap={{ scale: 0.93 }}
          className="relative min-h-[56px] min-w-[56px] rounded-full bg-white dark:bg-slate-900 border-2 border-teal-500/50 shadow-xl shadow-teal-700/20 flex items-center justify-center p-1.5 group cursor-pointer"
        >
          {/* Soft glowing aura ring */}
          <span className="absolute -inset-1 rounded-full bg-gradient-to-tr from-teal-500/30 to-emerald-400/25 blur-sm -z-10 group-hover:opacity-100 opacity-75 transition-opacity" />
          <MascotBotSvg wave={hovered || open} />
          <span className="absolute -top-1 -right-1 h-5 w-5 rounded-full bg-amber-500 text-white flex items-center justify-center shadow-sm border border-white dark:border-slate-900">
            <Sparkles size={11} />
          </span>
        </motion.button>
      </div>
    </>
  );
}
