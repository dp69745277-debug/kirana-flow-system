import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { CountUp, cn } from '@/components/ui';
import { useLanguage } from '@/context/LanguageContext';
import { formatINR } from '@/lib/format';

/* ============================================================================
   1. Inline SVG Mini Sparkline
   ========================================================================== */
export function MiniSparkline({
  data,
  color = '#10b981',
  width = 88,
  height = 28,
  className,
}: {
  data: number[];
  color?: string;
  width?: number;
  height?: number;
  className?: string;
}) {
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

    return { linePath: line, areaPath: area, lastX: last.x, lastY: last.y };
  }, [points, width, height]);

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={cn('overflow-visible shrink-0', className)} aria-hidden="true">
      <defs>
        <linearGradient id={`owner-spark-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#owner-spark-${uid})`} />
      <path d={linePath} fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={lastX} cy={lastY} r="2.25" fill={color} />
    </svg>
  );
}

/* ============================================================================
   2. Finexy-Grade Executive KPI Card (preserving optional store accent hairline)
   ========================================================================== */
export function ExecutiveKpiCard({
  label,
  value,
  prefix = '',
  decimals = 0,
  sparkline,
  sparkColor = '#10b981',
  accentHex,
  pillLabel,
  pillTone = 'slate',
  subtext,
  icon,
  onClick,
}: {
  label: string;
  value: number;
  prefix?: string;
  decimals?: number;
  sparkline: number[];
  sparkColor?: string;
  accentHex?: string;
  pillLabel?: string;
  pillTone?: 'emerald' | 'amber' | 'rose' | 'slate';
  subtext?: string;
  icon: ReactNode;
  onClick?: () => void;
}) {
  const pillClasses = {
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
    amber: 'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    rose: 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60',
    slate: 'bg-slate-100 text-slate-600 border-slate-200/80 dark:bg-slate-800/70 dark:text-slate-300 dark:border-white/10',
  }[pillTone];

  return (
    <div
      onClick={onClick}
      className={cn(
        'relative overflow-hidden rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#111318] p-4 transition-all duration-150',
        onClick && 'cursor-pointer hover:border-slate-300 dark:hover:border-white/[0.16]'
      )}
    >
      {accentHex && (
        <span aria-hidden className="absolute left-0 top-3 bottom-3 w-0.5 rounded-r-full" style={{ backgroundColor: accentHex }} />
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
          {label}
        </span>
        <span className="w-7 h-7 rounded-lg border border-slate-200/80 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
          {icon}
        </span>
      </div>

      <div className="mt-2.5 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-white truncate">
            <CountUp to={value} prefix={prefix} decimals={decimals} locale="en-IN" duration={0.75} trigger="load" />
          </div>
          {subtext && <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">{subtext}</p>}
        </div>
        <MiniSparkline data={sparkline} color={sparkColor} width={78} height={26} />
      </div>

      {pillLabel && (
        <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-white/[0.06] flex items-center justify-between">
          <span className={cn('inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border', pillClasses)}>
            {pillLabel}
          </span>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   3. Interactive 7d / 30d Sales & Stock Flow SVG Area Chart (with crosshair)
   ========================================================================== */
export interface SalesStockPoint {
  key: string;
  date: string;
  sales: number;
  stockFlow: number;
  stockUnits: number;
}

function buildSmoothPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const cx = ((prev.x + curr.x) / 2).toFixed(1);
    d += ` C ${cx} ${prev.y.toFixed(1)}, ${cx} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }
  return d;
}

export function SalesStockAreaChart({
  data,
  range,
  onRangeChange,
  accentHex = '#10b981',
  ctaAction,
}: {
  data: SalesStockPoint[];
  range: 7 | 30;
  onRangeChange: (next: 7 | 30) => void;
  accentHex?: string;
  ctaAction?: ReactNode;
}) {
  const { t } = useLanguage();
  const uid = useId().replace(/:/g, '');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const chartW = 600;
  const chartH = 225;
  const padL = 52;
  const padR = 14;
  const padT = 16;
  const padB = 28;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const totalSales = data.reduce((s, d) => s + d.sales, 0);
  const totalStockFlow = data.reduce((s, d) => s + d.stockFlow, 0);
  const maxVal = Math.max(100, ...data.map((d) => Math.max(d.sales, d.stockFlow)));
  const niceMax = Math.ceil(maxVal / 100) * 100;

  const fmtAxis = (v: number) => {
    if (v >= 100000) return `₹${(v / 100000).toFixed(1)}L`;
    if (v >= 1000) return `₹${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k`;
    return `₹${Math.round(v)}`;
  };

  const { salesCoords, stockCoords, salesLine, salesArea, stockLine, stockArea } = useMemo(() => {
    const n = Math.max(2, data.length);
    const sc = data.map((d, i) => ({
      x: padL + (i / (n - 1)) * innerW,
      y: padT + (1 - d.sales / niceMax) * innerH,
    }));
    const stc = data.map((d, i) => ({
      x: padL + (i / (n - 1)) * innerW,
      y: padT + (1 - d.stockFlow / niceMax) * innerH,
    }));
    const sL = buildSmoothPath(sc);
    const stL = buildSmoothPath(stc);
    const baseY = (padT + innerH).toFixed(1);
    const sA = sc.length >= 2 ? `${sL} L ${sc[sc.length - 1].x.toFixed(1)} ${baseY} L ${sc[0].x.toFixed(1)} ${baseY} Z` : '';
    const stA = stc.length >= 2 ? `${stL} L ${stc[stc.length - 1].x.toFixed(1)} ${baseY} L ${stc[0].x.toFixed(1)} ${baseY} Z` : '';
    return {
      salesCoords: sc,
      stockCoords: stc,
      salesLine: sL,
      salesArea: sA,
      stockLine: stL,
      stockArea: stA,
    };
  }, [data, innerW, innerH, niceMax]);

  const active = hoverIdx !== null && data[hoverIdx] ? hoverIdx : null;
  const activePoint = active !== null ? data[active] : null;
  const labelStride = Math.max(1, Math.ceil(data.length / 7));

  return (
    <div className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#111318] p-5 h-full flex flex-col justify-between">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-white/[0.06]">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
              {t('dash.salesStockFlow')}
            </h3>
            <span className="text-[11px] font-semibold text-slate-400">({range}d)</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-semibold">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: accentHex }} />
              {t('dash.sales')}: <strong className="text-slate-900 dark:text-white">{formatINR(totalSales)}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-semibold">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              {t('dash.stockFlow')}: <strong className="text-slate-900 dark:text-white">{formatINR(totalStockFlow)}</strong>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {ctaAction}
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] p-0.5 text-[11px] font-bold">
            {([7, 30] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onRangeChange(r)}
                className={cn(
                  'px-2.5 py-1 rounded-md transition-colors',
                  range === r
                    ? 'bg-white dark:bg-[#1b1f29] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                )}
              >
                {r}d
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="relative mt-4 w-full">
        {active !== null && activePoint && salesCoords[active] && (
          <div
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-slate-200 dark:border-white/15 bg-slate-900 text-white px-3 py-2 shadow-xl text-[11px] whitespace-nowrap"
            style={{
              left: `${Math.min(84, Math.max(16, (salesCoords[active].x / chartW) * 100))}%`,
            }}
          >
            <div className="font-bold text-slate-300 mb-1">{activePoint.date}</div>
            <div className="flex items-center justify-between gap-4 tabular-nums">
              <span className="text-emerald-400">{t('dash.sales')}</span>
              <span className="font-bold">{formatINR(activePoint.sales)}</span>
            </div>
            <div className="flex items-center justify-between gap-4 tabular-nums">
              <span className="text-amber-400">{t('dash.stockFlow')}</span>
              <span className="font-bold">
                {formatINR(activePoint.stockFlow)} ({activePoint.stockUnits}u)
              </span>
            </div>
          </div>
        )}

        <svg
          viewBox={`0 0 ${chartW} ${chartH}`}
          className="w-full h-56 overflow-visible select-none"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={`sales-grad-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accentHex} stopOpacity="0.26" />
              <stop offset="100%" stopColor={accentHex} stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id={`stock-grad-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.0" />
            </linearGradient>
          </defs>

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
                <text x={padL - 8} y={y + 3} textAnchor="end" className="fill-slate-400 dark:fill-slate-500 text-[10px] tabular-nums">
                  {fmtAxis(niceMax * t)}
                </text>
              </g>
            );
          })}

          {stockArea && <path d={stockArea} fill={`url(#stock-grad-${uid})`} />}
          {salesArea && <path d={salesArea} fill={`url(#sales-grad-${uid})`} />}
          {stockLine && <path d={stockLine} fill="none" stroke="#f59e0b" strokeWidth="1.75" strokeDasharray="4 3" strokeLinecap="round" />}
          {salesLine && <path d={salesLine} fill="none" stroke={accentHex} strokeWidth="2.25" strokeLinecap="round" />}

          {/* Crosshair vertical line */}
          {active !== null && salesCoords[active] && (
            <g className="pointer-events-none">
              <line
                x1={salesCoords[active].x}
                y1={padT}
                x2={salesCoords[active].x}
                y2={padT + innerH}
                stroke="currentColor"
                className="text-slate-300 dark:text-white/25"
                strokeDasharray="3 3"
              />
              <circle cx={salesCoords[active].x} cy={salesCoords[active].y} r="4.5" fill={accentHex} stroke="#ffffff" strokeWidth="1.5" />
              {stockCoords[active] && (
                <circle cx={stockCoords[active].x} cy={stockCoords[active].y} r="4" fill="#f59e0b" stroke="#ffffff" strokeWidth="1.5" />
              )}
            </g>
          )}

          {/* X labels + invisible hover columns */}
          {data.map((d, i) => {
            const cx = salesCoords[i]?.x ?? padL;
            const colW = innerW / Math.max(1, data.length);
            return (
              <g key={d.key}>
                {(i % labelStride === 0 || i === data.length - 1) && (
                  <text
                    x={cx}
                    y={chartH - 7}
                    textAnchor="middle"
                    className={cn(
                      'text-[10px]',
                      active === i ? 'fill-slate-900 dark:fill-white font-bold' : 'fill-slate-400 dark:fill-slate-500'
                    )}
                  >
                    {d.date}
                  </text>
                )}
                <rect
                  x={cx - colW / 2}
                  y={padT}
                  width={colW}
                  height={innerH + 14}
                  fill="transparent"
                  className="cursor-crosshair"
                  onMouseEnter={() => setHoverIdx(i)}
                  onClick={() => setHoverIdx(i)}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

/* ============================================================================
   4. Ledger vs Cash Collection Summary Bar
   ========================================================================== */
export function LedgerVsCashBar({
  paidCollected,
  pendingCredit,
  agencyPayable,
  onOpenHisaab,
  onOpenCustomers,
}: {
  paidCollected: number;
  pendingCredit: number;
  agencyPayable: number;
  onOpenHisaab?: () => void;
  onOpenCustomers?: () => void;
}) {
  const { t } = useLanguage();
  const [hoverPart, setHoverPart] = useState<'paid' | 'credit' | null>(null);
  const total = Math.max(0, paidCollected) + Math.max(0, pendingCredit);
  const paidPct = total > 0 ? Math.round((Math.max(0, paidCollected) / total) * 100) : 50;
  const creditPct = total > 0 ? 100 - paidPct : 50;

  return (
    <div className="rounded-xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#111318] p-5 flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-white/[0.06]">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
            {t('dash.ledgerVsCash')}
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">{t('dash.ledgerVsCashSub')}</p>
        </div>
        <span className="text-xs font-extrabold tabular-nums text-slate-700 dark:text-slate-200">
          {formatINR(total)}
        </span>
      </div>

      {/* Proportion bar */}
      <div className="my-4 space-y-2 relative">
        {hoverPart && (
          <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between">
            <span>
              {hoverPart === 'paid' ? t('dash.paidCollectionLabel') : t('dash.pendingCreditLabel')}
            </span>
            <span className="tabular-nums">
              {hoverPart === 'paid' ? `${formatINR(paidCollected)} (${paidPct}%)` : `${formatINR(pendingCredit)} (${creditPct}%)`}
            </span>
          </div>
        )}

        <div className="w-full h-3.5 rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden flex p-0.5 gap-0.5">
          <div
            onMouseEnter={() => setHoverPart('paid')}
            onMouseLeave={() => setHoverPart(null)}
            style={{ width: `${total === 0 ? 50 : Math.max(4, paidPct)}%` }}
            className="h-full rounded-l-full bg-emerald-500 transition-all duration-300 cursor-pointer"
          />
          <div
            onMouseEnter={() => setHoverPart('credit')}
            onMouseLeave={() => setHoverPart(null)}
            style={{ width: `${total === 0 ? 50 : Math.max(4, creditPct)}%` }}
            className="h-full rounded-r-full bg-amber-500 transition-all duration-300 cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            {t('dash.paidShort')} {total > 0 ? `${paidPct}%` : '0%'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            {t('dash.creditShort')} {total > 0 ? `${creditPct}%` : '0%'}
          </span>
        </div>
      </div>

      {/* Breakdown Rows */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-3 border-t border-slate-100 dark:border-white/[0.06]">
        <button
          type="button"
          onClick={onOpenHisaab}
          className="rounded-lg border border-slate-200/80 dark:border-white/[0.06] bg-slate-50/70 dark:bg-white/[0.02] p-2.5 text-left hover:border-emerald-300 dark:hover:border-emerald-800 transition-colors"
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t('dash.paidCashUpi')}</p>
          <p className="mt-1 text-sm font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatINR(paidCollected)}
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenCustomers}
          className="rounded-lg border border-slate-200/80 dark:border-white/[0.06] bg-slate-50/70 dark:bg-white/[0.02] p-2.5 text-left hover:border-amber-300 dark:hover:border-amber-800 transition-colors"
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t('dash.pendingCredit')}</p>
          <p className="mt-1 text-sm font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
            {formatINR(pendingCredit)}
          </p>
        </button>

        <div className="rounded-lg border border-slate-200/80 dark:border-white/[0.06] bg-slate-50/70 dark:bg-white/[0.02] p-2.5 text-left">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t('dash.supplierPayable')}</p>
          <p className="mt-1 text-sm font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
            {formatINR(agencyPayable)}
          </p>
        </div>
      </div>
    </div>
  );
}
