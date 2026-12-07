import React, { useId, useMemo, useState } from 'react';
import { formatCurrency } from '@/lib/format';
import { useLanguage } from '@/context/LanguageContext';
import { CountUp, cn } from '@/components/ui';

/* ============================================================================
   1. Inline SVG Mini Sparkline (for Executive KPI Cards)
   ========================================================================== */
export const MiniSparkline: React.FC<{
  data: number[];
  color?: string;
  height?: number;
  width?: number;
  className?: string;
}> = ({ data, color = '#10b981', height = 28, width = 92, className }) => {
  const uid = useId().replace(/:/g, '');
  const points = data.length >= 2 ? data : [data[0] ?? 0, data[0] ?? 0];

  const { linePath, areaPath, lastX, lastY } = useMemo(() => {
    const padX = 2;
    const padY = 3;
    const w = width - padX * 2;
    const h = height - padY * 2;
    const min = Math.min(...points);
    const max = Math.max(...points);
    const span = max - min;

    const coords = points.map((v, i) => {
      const x = padX + (i / (points.length - 1)) * w;
      const ratio = span === 0 ? 0.5 : (v - min) / span;
      const y = padY + (1 - ratio) * h;
      return { x, y };
    });

    let line = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
    for (let i = 1; i < coords.length; i++) {
      const prev = coords[i - 1];
      const curr = coords[i];
      const cx = ((prev.x + curr.x) / 2).toFixed(1);
      line += ` C ${cx} ${prev.y.toFixed(1)}, ${cx} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
    }
    const last = coords[coords.length - 1];
    const first = coords[0];
    const area = `${line} L ${last.x.toFixed(1)} ${(height - 1).toFixed(1)} L ${first.x.toFixed(1)} ${(height - 1).toFixed(1)} Z`;

    return {
      linePath: line,
      areaPath: area,
      lastX: last.x,
      lastY: last.y,
    };
  }, [points, width, height]);

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn('overflow-visible shrink-0', className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`spark-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#spark-${uid})`} />
      <path d={linePath} fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={lastX} cy={lastY} r="2.25" fill={color} />
    </svg>
  );
};

/* ============================================================================
   2. Finexy-Grade Executive KPI Card
   ========================================================================== */
export const ExecutiveKpiCard: React.FC<{
  label: string;
  value: number;
  prefix?: string;
  suffix?: string;
  sparkline: number[];
  sparkColor?: string;
  trendLabel?: string;
  trendTone?: 'emerald' | 'amber' | 'rose' | 'slate';
  subtext?: string;
  icon: React.ReactNode;
  footer?: React.ReactNode;
  onClick?: () => void;
}> = ({
  label,
  value,
  prefix = '',
  suffix,
  sparkline,
  sparkColor = '#10b981',
  trendLabel,
  trendTone = 'slate',
  subtext,
  icon,
  footer,
  onClick,
}) => {
  const pillClasses = {
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
    amber: 'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    rose: 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60',
    slate: 'bg-slate-100 text-slate-600 border-slate-200/80 dark:bg-slate-800/70 dark:text-slate-300 dark:border-white/10',
  }[trendTone];

  return (
    <div
      onClick={onClick}
      className={cn(
        'group rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#111318] p-4 sm:p-5 transition-all duration-150',
        onClick && 'cursor-pointer hover:border-slate-300 dark:hover:border-white/[0.16]'
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {label}
        </span>
        <div className="w-8 h-8 rounded-lg border border-slate-200/80 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
          {icon}
        </div>
      </div>

      <div className="mt-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="text-2xl sm:text-[28px] leading-none font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-white">
            <CountUp to={value} prefix={prefix} locale="en-IN" duration={0.8} trigger="load" />
            {suffix && <span className="ml-1 text-xs font-semibold text-slate-400">{suffix}</span>}
          </div>
          {subtext && <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">{subtext}</p>}
        </div>
        <MiniSparkline data={sparkline} color={sparkColor} />
      </div>

      {(trendLabel || footer) && (
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-white/[0.06] flex items-center justify-between gap-2 flex-wrap">
          {trendLabel && (
            <span className={cn('inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border', pillClasses)}>
              {trendLabel}
            </span>
          )}
          {footer}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
   3. Interactive SVG Chart: SaaS Revenue & Partner Payouts Bar Chart
   ========================================================================== */
export interface RevenuePayoutBucket {
  label: string;
  revenue: number;
  payouts: number;
}

export const RevenuePayoutBarChart: React.FC<{
  buckets: RevenuePayoutBucket[];
  period: 'weekly' | 'monthly';
  onPeriodChange: (next: 'weekly' | 'monthly') => void;
}> = ({ buckets, period, onPeriodChange }) => {
  const { t } = useLanguage();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const chartW = 560;
  const chartH = 210;
  const padL = 48;
  const padR = 14;
  const padT = 14;
  const padB = 28;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const maxVal = Math.max(100, ...buckets.map((b) => Math.max(b.revenue, b.payouts)));
  const niceMax = Math.ceil(maxVal / 100) * 100;

  const totalRev = buckets.reduce((s, b) => s + b.revenue, 0);
  const totalPay = buckets.reduce((s, b) => s + b.payouts, 0);

  const fmtAxis = (v: number) => {
    if (v >= 100000) return `₹${(v / 100000).toFixed(1)}L`;
    if (v >= 1000) return `₹${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k`;
    return `₹${Math.round(v)}`;
  };

  const slotW = buckets.length > 0 ? innerW / buckets.length : innerW;
  const barW = Math.min(20, Math.max(8, slotW * 0.28));

  const hovered = hoverIdx !== null ? buckets[hoverIdx] : null;

  return (
    <div className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#111318] p-5 flex flex-col justify-between h-full">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-white/[0.06]">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
              {t('dash.revenueChart')}
            </h2>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Revenue: <strong className="text-slate-900 dark:text-white">{formatCurrency(totalRev)}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-semibold">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Payouts: <strong className="text-slate-900 dark:text-white">{formatCurrency(totalPay)}</strong>
            </span>
          </div>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-0.5 text-[11px] font-bold">
          {(['weekly', 'monthly'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onPeriodChange(p)}
              className={cn(
                'px-2.5 py-1 rounded-md capitalize transition-colors',
                period === p
                  ? 'bg-white dark:bg-[#1b1f29] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              )}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      <div className="relative mt-4 w-full">
        {hovered && hoverIdx !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-900 text-white px-3 py-2 shadow-xl text-[11px] whitespace-nowrap"
            style={{
              left: `${((padL + slotW * (hoverIdx + 0.5)) / chartW) * 100}%`,
            }}
          >
            <div className="font-bold text-slate-300 mb-1">{hovered.label}</div>
            <div className="flex items-center justify-between gap-4 tabular-nums">
              <span className="text-emerald-400">SaaS Revenue</span>
              <span className="font-bold">{formatCurrency(hovered.revenue)}</span>
            </div>
            <div className="flex items-center justify-between gap-4 tabular-nums">
              <span className="text-amber-400">Partner Payouts</span>
              <span className="font-bold">{formatCurrency(hovered.payouts)}</span>
            </div>
            <div className="mt-1 pt-1 border-t border-white/10 flex items-center justify-between gap-4 tabular-nums">
              <span className="text-slate-400">Net Margin</span>
              <span className="font-bold text-white">{formatCurrency(hovered.revenue - hovered.payouts)}</span>
            </div>
          </div>
        )}

        <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-56 overflow-visible">
          {[0, 0.25, 0.5, 0.75, 1].map((t, i) => {
            const y = padT + innerH * (1 - t);
            return (
              <g key={i}>
                <line
                  x1={padL}
                  y1={y}
                  x2={chartW - padR}
                  y2={y}
                  stroke="currentColor"
                  className="text-slate-200/80 dark:text-white/[0.07]"
                  strokeDasharray={t === 0 ? undefined : '3 3'}
                />
                <text
                  x={padL - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-slate-400 dark:fill-slate-500 text-[10px] tabular-nums"
                >
                  {fmtAxis(niceMax * t)}
                </text>
              </g>
            );
          })}

          {buckets.map((b, idx) => {
            const cx = padL + slotW * (idx + 0.5);
            const revH = (b.revenue / niceMax) * innerH;
            const payH = (b.payouts / niceMax) * innerH;
            const active = hoverIdx === idx;
            return (
              <g
                key={b.label}
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
                className="cursor-pointer"
              >
                {active && (
                  <rect
                    x={padL + slotW * idx + 3}
                    y={padT}
                    width={slotW - 6}
                    height={innerH}
                    rx={6}
                    className="fill-slate-100/80 dark:fill-white/[0.04]"
                  />
                )}
                {/* Revenue bar */}
                <rect
                  x={cx - barW - 2}
                  y={padT + innerH - Math.max(revH, b.revenue > 0 ? 3 : 1)}
                  width={barW}
                  height={Math.max(revH, b.revenue > 0 ? 3 : 1)}
                  rx={3}
                  fill="#10b981"
                  opacity={hoverIdx === null || active ? 1 : 0.45}
                />
                {/* Payout bar */}
                <rect
                  x={cx + 2}
                  y={padT + innerH - Math.max(payH, b.payouts > 0 ? 3 : 1)}
                  width={barW}
                  height={Math.max(payH, b.payouts > 0 ? 3 : 1)}
                  rx={3}
                  fill="#f59e0b"
                  opacity={hoverIdx === null || active ? 1 : 0.45}
                />
                <text
                  x={cx}
                  y={chartH - 7}
                  textAnchor="middle"
                  className={cn(
                    'text-[10px] font-medium transition-colors',
                    active ? 'fill-slate-900 dark:fill-white font-bold' : 'fill-slate-400 dark:fill-slate-500'
                  )}
                >
                  {b.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

/* ============================================================================
   4. Interactive SVG Store Mix Donut Chart
   ========================================================================== */
export interface StoreMixSlice {
  key: string;
  label: string;
  count: number;
  color: string;
}

export const StoreMixDonutChart: React.FC<{
  slices: StoreMixSlice[];
  onSelectType?: (key: string) => void;
}> = ({ slices, onSelectType }) => {
  const { t } = useLanguage();
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const total = slices.reduce((s, x) => s + x.count, 0);

  const size = 160;
  const cx = size / 2;
  const cy = size / 2;
  const r = 56;
  const strokeW = 20;
  const circumference = 2 * Math.PI * r;

  let cumulative = 0;
  const segments = slices.map((s) => {
    const frac = total > 0 ? s.count / total : 0;
    const dash = frac * circumference;
    const offset = -cumulative * circumference;
    cumulative += frac;
    return { ...s, frac, dash, offset };
  });

  const activeSlice = hoverKey ? segments.find((s) => s.key === hoverKey) : null;

  return (
    <div className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#111318] p-5 flex flex-col justify-between h-full">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-white/[0.06]">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
          {t('dash.storeMix')}
        </h2>
        <span className="text-[11px] font-semibold text-slate-400 tabular-nums">{total}</span>
      </div>

      <div className="my-4 flex flex-col items-center justify-center">
        <div className="relative">
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
            <circle
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke="currentColor"
              strokeWidth={strokeW}
              className="text-slate-100 dark:text-white/[0.06]"
            />
            {total > 0 &&
              segments.map((seg) => {
                if (seg.count <= 0) return null;
                const isHovered = hoverKey === seg.key;
                const dimmed = hoverKey !== null && !isHovered;
                return (
                  <circle
                    key={seg.key}
                    cx={cx}
                    cy={cy}
                    r={r}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={isHovered ? strokeW + 4 : strokeW}
                    strokeDasharray={`${Math.max(0, seg.dash - 2)} ${circumference}`}
                    strokeDashoffset={seg.offset}
                    opacity={dimmed ? 0.35 : 1}
                    className="transition-all duration-150 cursor-pointer"
                    onMouseEnter={() => setHoverKey(seg.key)}
                    onMouseLeave={() => setHoverKey(null)}
                    onClick={() => onSelectType?.(seg.key)}
                  />
                );
              })}
          </svg>

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-xl font-extrabold tabular-nums text-slate-900 dark:text-white leading-tight">
              {activeSlice ? activeSlice.count : total}
            </span>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mt-0.5">
              {activeSlice ? `${activeSlice.label} · ${Math.round(activeSlice.frac * 100)}%` : 'Stores'}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-100 dark:border-white/[0.06]">
        {segments.map((seg) => {
          const active = hoverKey === seg.key;
          const pct = total > 0 ? Math.round(seg.frac * 100) : 0;
          return (
            <button
              key={seg.key}
              type="button"
              onMouseEnter={() => setHoverKey(seg.key)}
              onMouseLeave={() => setHoverKey(null)}
              onClick={() => onSelectType?.(seg.key)}
              className={cn(
                'flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors border',
                active
                  ? 'border-slate-300 dark:border-white/20 bg-slate-50 dark:bg-white/[0.05]'
                  : 'border-transparent hover:bg-slate-50 dark:hover:bg-white/[0.03]'
              )}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
                <span className="text-slate-600 dark:text-slate-300 font-medium truncate">{seg.label}</span>
              </span>
              <span className="tabular-nums font-bold text-slate-900 dark:text-white shrink-0">
                {seg.count} <span className="text-[10px] font-normal text-slate-400">({pct}%)</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
