import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { X, AlertTriangle, Loader2 } from 'lucide-react';
import AnimatedNumber from './AnimatedNumber';
import SpotlightCard from './SpotlightCard';
import CountUp from './CountUp';
import DotGrid from './DotGrid';
import { ShinyText } from './ShinyText';
import BlurText from './BlurText';
import ClickSpark, { triggerClickSpark } from './ClickSpark';
import AnimatedContent from './AnimatedContent';
import { playClick, playSuccess, playAlert } from '@/lib/sound';

export {
  AnimatedNumber,
  SpotlightCard,
  CountUp,
  DotGrid,
  ShinyText,
  BlurText,
  ClickSpark,
  triggerClickSpark,
  AnimatedContent,
};

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'amber' | 'outline';
type ButtonSize = 'sm' | 'md' | 'lg';

export function Button({ variant = 'primary', size = 'md', loading = false, icon, className, onClick, disabled, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize; loading?: boolean; icon?: ReactNode }) {
  const styles: Record<ButtonVariant, string> = {
    primary: 'bg-emerald-700 text-white hover:bg-emerald-800 active:bg-emerald-900 focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950',
    secondary: 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-slate-400',
    danger: 'bg-red-500/5 text-red-600 dark:text-red-400 border border-red-500/40 hover:bg-red-500 hover:text-white dark:hover:bg-red-600 dark:hover:text-white active:bg-red-700 focus-visible:ring-2 focus-visible:ring-red-500 transition-colors',
    ghost: 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800',
    amber: 'bg-amber-500 text-white hover:bg-amber-600 active:bg-amber-700 focus-visible:ring-2 focus-visible:ring-amber-500',
    outline: 'border border-slate-300 bg-transparent text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800',
  };
  const sizes: Record<ButtonSize, string> = {
    sm: 'min-h-[36px] px-3 py-2 text-xs',
    md: 'min-h-[44px] px-4 py-2.5 text-sm',
    lg: 'min-h-[50px] px-5 py-3 text-base',
  };
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-all duration-150 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none outline-none',
        sizes[size],
        styles[variant],
        className
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      onClick={(e) => {
        playClick();
        onClick?.(e);
      }}
      {...props}
    >
      {icon}
      {children}
    </button>
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 hover:border-slate-300 dark:hover:border-slate-600',
        className
      )}
      {...props}
    />
  );
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 hover:border-slate-300 dark:hover:border-slate-600',
        className
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 hover:border-slate-300 dark:hover:border-slate-600',
        className
      )}
      {...props}
    />
  );
}

export function Label({ children, required }: { children: ReactNode; required?: boolean }) {
  return (
    <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
      {children} {required && <span className="text-red-500">*</span>}
    </label>
  );
}

export function Card({ children, className, onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      className={cn(
        'rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-colors duration-150 hover:border-slate-300 dark:hover:border-slate-700',
        className
      )}
    >
      {children}
    </div>
  );
}

type BadgeTone = 'green' | 'amber' | 'red' | 'blue' | 'slate' | 'teal';

export function Badge({ tone = 'slate', children, className }: { tone?: BadgeTone; children: ReactNode; className?: string }) {
  const tones: Record<BadgeTone, string> = {
    green: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/60',
    amber: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/60 dark:border-amber-800/60',
    red: 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200/60 dark:border-red-800/60',
    blue: 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/60',
    slate: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60',
    teal: 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200/60 dark:border-teal-800/60',
  };
  return <span className={cn('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium tracking-tight whitespace-nowrap border', tones[tone], className)}>{children}</span>;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
  size = 'md',
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
  size?: 'sm' | 'md' | 'lg';
  footer?: ReactNode;
}) {
  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden';
      return () => { document.body.style.overflow = ''; };
    }
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 overflow-y-auto animate-fade-in"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className={cn(
          'w-full sm:max-w-lg max-h-[90dvh] flex flex-col rounded-t-xl sm:rounded-lg overflow-hidden bg-white dark:bg-slate-900 shadow-xl animate-modal-scale-up border border-slate-200 dark:border-slate-800',
          (wide || size === 'lg') && 'sm:max-w-2xl',
          size === 'sm' && 'sm:max-w-sm'
        )}
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4 shrink-0 bg-white dark:bg-slate-900">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">{title}</h3>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-600 transition-colors"
          >
            <X size={20} />
          </button>
        </div>
        <div className="overflow-y-auto flex-1 p-4 sm:p-5">{children}</div>
        {footer && (
          <div className="border-t border-slate-200 dark:border-slate-800 px-5 py-3.5 shrink-0 bg-slate-50 dark:bg-slate-800/50">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

export function ConfirmDialog({ open, title, message, confirmLabel = 'Delete', onConfirm, onClose, danger = true }: {
  open: boolean; title: string; message: string; confirmLabel?: string;
  onConfirm: () => void; onClose: () => void; danger?: boolean;
}) {
  useEffect(() => {
    if (open) {
      playAlert();
    }
  }, [open]);

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="flex gap-3">
        <div className={cn('mt-0.5 rounded-lg p-2 h-fit', danger ? 'bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400' : 'bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400')}>
          <AlertTriangle size={18} />
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">{message}</p>
      </div>
      <div className="mt-5 flex gap-2 justify-end">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button
          variant={danger ? 'danger' : 'primary'}
          onClick={() => { onConfirm(); onClose(); }}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

function parseStatCountProps(val: string | number): {
  to: number;
  prefix: string;
  decimals: number;
} | null {
  if (typeof val === 'number') {
    if (Number.isNaN(val)) return null;
    return {
      to: val,
      prefix: '',
      decimals: Number.isInteger(val) ? 0 : 2,
    };
  }
  const str = String(val).trim();
  const hasRupee = str.startsWith('₹');
  let prefix = '';
  let rest = str;
  if (hasRupee) {
    prefix = '₹';
    rest = str.slice(1);
  } else if (str.startsWith('+')) {
    prefix = '+';
    rest = str.slice(1);
  } else if (str.startsWith('-')) {
    prefix = '-';
    rest = str.slice(1);
  }
  const cleaned = rest.replace(/[,\s]/g, '');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  if (!hasRupee && cleaned.replace('.', '').length > 8) return null;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return null;
  const parts = cleaned.split('.');
  const decimals = parts.length > 1 ? Math.min(parts[1].length, 2) : 0;
  return { to: parsed, prefix, decimals };
}

export function StatCard({ label, value, sub, tone = 'slate', icon, raw, className }: { label: string; value: string | number; sub?: string; tone?: BadgeTone; icon?: ReactNode; raw?: boolean; className?: string }) {
  const tones: Record<BadgeTone, string> = {
    green: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200/50 dark:border-emerald-800/50',
    amber: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200/50 dark:border-amber-800/50',
    red: 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 border border-red-200/50 dark:border-red-800/50',
    blue: 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 border border-blue-200/50 dark:border-blue-800/50',
    slate: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/50 dark:border-slate-700/50',
    teal: 'bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-400 border border-teal-200/50 dark:border-teal-800/50',
  };
  const parsed = raw ? null : parseStatCountProps(value);
  return (
    <div
      className={cn(
        'p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900',
        className
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 tracking-wide">{label}</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100 truncate tabular-nums">
            {parsed ? (
              <CountUp
                to={parsed.to}
                prefix={parsed.prefix}
                decimals={parsed.decimals}
                locale="en-IN"
                duration={0.85}
                trigger="load"
              />
            ) : (
              value
            )}
          </p>
          {sub && <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">{sub}</p>}
        </div>
        {icon && (
          <div className={cn('rounded-lg p-2.5 shrink-0 border', tones[tone])}>
            {icon}
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
   Flagship fintech/ERP primitives — sharp 1px metric tiles + spreadsheet tables
   ========================================================================== */

export function MetricTile({ label, value, sub, tone = 'slate', icon, accentHex, raw, className }: { label: string; value: string | number; sub?: string; tone?: BadgeTone; icon?: ReactNode; accentHex?: string; raw?: boolean; className?: string }) {
  const tones: Record<BadgeTone, string> = {
    green: 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50',
    amber: 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50',
    red: 'text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/50',
    blue: 'text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50',
    slate: 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800',
    teal: 'text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/50',
  };
  const parsed = raw ? null : parseStatCountProps(value);
  return (
    <div
      className={cn(
        'relative bg-white dark:bg-[#161920] border border-slate-200 dark:border-[#262b36] px-4 py-3 flex flex-col gap-0.5 min-w-0 hover-lift',
        className
      )}
    >
      <span aria-hidden className="absolute left-0 top-0 bottom-0 w-0.5" style={{ backgroundColor: accentHex ?? undefined }} />
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">{label}</p>
        {icon && <span className={cn('shrink-0 rounded p-1', tones[tone])}>{icon}</span>}
      </div>
      <p className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums tracking-tight truncate">
        {parsed ? (
          <CountUp to={parsed.to} prefix={parsed.prefix} decimals={parsed.decimals} locale="en-IN" duration={0.7} trigger="load" />
        ) : (
          value
        )}
      </p>
      {sub && <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">{sub}</p>}
    </div>
  );
}

export function MetricStrip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('grid grid-cols-2 md:grid-cols-4 gap-0 border border-slate-200 dark:border-[#262b36] bg-white dark:bg-[#161920] divide-x divide-y md:divide-y-0 divide-slate-200 dark:divide-[#262b36]', className)}>
      {children}
    </div>
  );
}

export function StatusPill({ tone = 'slate', children, dot, className }: { tone?: BadgeTone; children: ReactNode; dot?: boolean; className?: string }) {
  const tones: Record<BadgeTone, string> = {
    green: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60',
    amber: 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60',
    red: 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800/60',
    blue: 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/60',
    slate: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/60',
    teal: 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800/60',
  };
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-4 whitespace-nowrap', tones[tone], className)}>
      {dot && <span className={cn('w-1.5 h-1.5 rounded-full', tone === 'green' ? 'bg-emerald-500' : tone === 'amber' ? 'bg-amber-500' : tone === 'red' ? 'bg-red-500' : tone === 'blue' ? 'bg-blue-500' : tone === 'teal' ? 'bg-teal-500' : 'bg-slate-400')} />}
      {children}
    </span>
  );
}

export function Panel({ title, subtitle, actions, children, className, bodyClassName }: { title?: string; subtitle?: string; actions?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cn('bg-white dark:bg-[#161920] border border-slate-200 dark:border-[#262b36]', className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 px-4 h-11 border-b border-slate-200 dark:border-[#262b36]">
          <div className="min-w-0">
            {title && <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate leading-tight">{title}</h3>}
            {subtitle && <p className="text-[11px] text-slate-400 truncate leading-tight">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      <div className={cn('p-4', bodyClassName)}>{children}</div>
    </section>
  );
}

export function DataTable({ head, children, className }: { head: string[]; children: ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="border-b border-slate-200 dark:border-[#262b36]">
            {head.map((h, i) => (
              <th
                key={h + i}
                className={cn(
                  'px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-[#1d2129] whitespace-nowrap first:pl-4 last:pr-4',
                  (h === 'Amount' || h === 'Balance' || h === 'Total' || h === 'Value' || h === '₹') && 'text-right'
                )}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-[#22262f]">
          {children}
        </tbody>
      </table>
    </div>
  );
}

export function Td({ children, className, num }: { children: ReactNode; className?: string; num?: boolean }) {
  return (
    <td className={cn('px-3 py-2.5 align-middle first:pl-4 last:pr-4', num && 'text-right tabular-nums font-medium text-slate-900 dark:text-slate-100', className)}>
      {children}
    </td>
  );
}

export function Tr({ children, className, onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return (
    <tr
      onClick={onClick}
      className={cn('transition-colors duration-100 hover:bg-slate-50/80 dark:hover:bg-[#1d2129]/60', onClick && 'cursor-pointer', className)}
    >
      {children}
    </tr>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-slate-400">
      <Loader2 className="animate-spin" size={24} />
      {label && <span className="text-sm">{label}</span>}
    </div>
  );
}

export function EmptyState({ icon, title, message, action }: { icon?: ReactNode; title: string; message?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center px-4">
      {icon && <div className="text-slate-300 dark:text-slate-600">{icon}</div>}
      <p className="font-medium text-slate-700 dark:text-slate-200">{title}</p>
      {message && <p className="text-sm text-slate-400 dark:text-slate-500 max-w-sm">{message}</p>}
      {action}
    </div>
  );
}

export function useToast() {
  const [toast, setToast] = useState<{ msg: string; error: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = (msg: string, error = false) => {
    setToast({ msg, error });
    if (error) {
      playAlert();
    } else {
      playSuccess();
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 3000);
  };
  const node = toast && typeof document !== 'undefined' ? createPortal(
    <div className={cn(
      'fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-[110] rounded-lg px-4 py-2.5 text-sm font-medium shadow-lg max-w-[90vw] text-center animate-toast-pop',
      toast.error ? 'bg-red-600 text-white' : 'bg-slate-900 text-white'
    )}>
      {toast.msg}
    </div>,
    document.body
  ) : null;
  return { show, node };
}
