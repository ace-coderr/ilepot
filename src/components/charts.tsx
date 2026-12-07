import { useEffect, useMemo, useRef, useState } from 'react';
import { m } from 'motion/react';
import { useMotionPref, EASE } from '../app/motion';
import { NAIRA_FLOAT_DATE, dayNumber, type PricePoint } from '../engine';
import { formatDate, formatMonth, formatNgn, formatPct } from '../lib/format';
import { SINGLE_SOURCE_BEFORE, downsample, type MonthBar } from '../lib/scenario';
import { PatternDefs, usePatternIds } from './chart-kit';

/** Measures the rendered width so charts draw in real pixels and text never shrinks below legibility. */
export function useWidth<T extends HTMLElement>(fallback = 640) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (e) setW(Math.max(260, Math.round(e.contentRect.width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/**
 * Outcome bars: one bar per start month, height = end value ÷ bill.
 * Covered (≥ 1×) is solid white; shortfall (< 1×) is hatched and lighter.
 * A solid rule marks 1× (the bill) and a dashed rule the naira float.
 */
export function OutcomeBars({ bars, height = 220, label }: { bars: MonthBar[]; height?: number; label: string }) {
  const ids = usePatternIds();
  const { reduced } = useMotionPref();
  const [ref, width] = useWidth<HTMLDivElement>();
  const pad = { l: 40, r: 8, t: 12, b: 26 };
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const maxRatio = Math.min(4, Math.max(1.5, ...bars.map((b) => b.ratio)));
  const y = (r: number) => pad.t + innerH - (Math.min(r, maxRatio) / maxRatio) * innerH;
  const bw = bars.length ? innerW / bars.length : 0;
  const gap = bw > 6 ? 1.5 : 0.5;
  const floatIdx = bars.findIndex((b) => !b.preFloat);
  const covered = bars.filter((b) => b.covered).length;
  const ticks = [0, 1, ...(maxRatio >= 2 ? [2] : []), ...(maxRatio >= 3 ? [3] : [])];
  const yearLabels = useMemo(() => {
    const out: Array<{ i: number; text: string }> = [];
    let lastYear = '';
    bars.forEach((b, i) => {
      const yr = b.month.slice(0, 4);
      if (yr !== lastYear && b.month.endsWith('-01')) out.push({ i, text: yr });
      lastYear = yr;
    });
    const minGap = 44 / Math.max(bw, 0.001);
    return out.filter((l, k) => k === 0 || l.i - out[k - 1]!.i >= minGap);
  }, [bars, bw]);

  return (
    <div ref={ref}>
      <svg
        className="chart"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${label}. ${bars.length} start months; ${covered} covered the bill and ${bars.length - covered} fell short.`}
      >
        <PatternDefs ids={ids} />
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke={t === 1 ? 'none' : 'rgba(255,255,255,0.07)'} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">
              {t}×
            </text>
          </g>
        ))}
        {bars.map((b, i) => {
          const x = pad.l + i * bw + gap / 2;
          const top = y(b.ratio);
          const h = Math.max(1, pad.t + innerH - top);
          return (
            <m.rect
              key={b.month}
              x={x}
              y={top}
              width={Math.max(0.8, bw - gap)}
              height={h}
              fill={b.covered ? '#f5f5f5' : `url(#${ids.hatch})`}
              stroke={b.covered ? 'none' : 'rgba(245,245,245,0.55)'}
              strokeWidth={b.covered ? 0 : 0.6}
              initial={reduced ? false : { scaleY: 0 }}
              whileInView={{ scaleY: 1 }}
              viewport={{ once: true }}
              transition={{ duration: reduced ? 0 : 0.6, ease: EASE, delay: reduced ? 0 : Math.min(0.6, i * 0.006) }}
              style={{ originY: 1, transformBox: 'fill-box' }}
            >
              <title>{`${formatMonth(b.start)} start: ${b.ratio.toFixed(2)}× the bill, ${b.covered ? 'covered' : 'shortfall'}${b.preFloat ? ' (pre-float)' : ''}`}</title>
            </m.rect>
          );
        })}
        {/* the bill line */}
        <line x1={pad.l} x2={width - pad.r} y1={y(1)} y2={y(1)} stroke="#f5f5f5" strokeWidth="1.4" />
        <text x={width - pad.r} y={y(1) - 6} textAnchor="end" style={{ fill: '#f5f5f5' }}>
          bill
        </text>
        {floatIdx > 0 && (
          <g>
            <line
              x1={pad.l + floatIdx * bw}
              x2={pad.l + floatIdx * bw}
              y1={pad.t}
              y2={pad.t + innerH}
              stroke="#f5f5f5"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <text x={pad.l + floatIdx * bw + 4} y={pad.t + 10}>
              float
            </text>
          </g>
        )}
        {yearLabels.map((l) => (
          <text key={l.i} x={pad.l + l.i * bw} y={height - 8}>
            {l.text}
          </text>
        ))}
      </svg>
    </div>
  );
}

/**
 * NGN price history on a log scale. Draws itself in (pathLength). A dashed
 * rule marks the naira float; when single-source data is shown, that region
 * is hatched and labelled.
 */
export function PriceLine({
  series,
  label,
  height = 240,
  showSingleSource,
}: {
  series: readonly PricePoint[];
  label: string;
  height?: number;
  showSingleSource: boolean;
}) {
  const ids = usePatternIds();
  const { reduced } = useMotionPref();
  const [ref, width] = useWidth<HTMLDivElement>();
  const pts = useMemo(() => downsample(series, Math.min(400, Math.max(60, Math.floor(width / 2)))), [series, width]);
  if (pts.length < 2) return <p className="muted">Not enough points to draw.</p>;
  const pad = { l: 64, r: 10, t: 12, b: 26 };
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const d0 = dayNumber(pts[0]!.date);
  const d1 = dayNumber(pts.at(-1)!.date);
  const prices = pts.map((p) => p.price);
  const lo = Math.log10(Math.min(...prices));
  const hi = Math.log10(Math.max(...prices));
  const span = Math.max(hi - lo, 0.05);
  const x = (date: string) => pad.l + ((dayNumber(date) - d0) / Math.max(1, d1 - d0)) * innerW;
  const y = (p: number) => pad.t + innerH - ((Math.log10(p) - lo) / span) * innerH;
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.price).toFixed(1)}`).join('');
  const tickVals: number[] = [];
  for (let e = Math.floor(lo); e <= Math.ceil(hi); e++) {
    for (const mlt of [1, 2, 5]) {
      const v = mlt * 10 ** e;
      if (Math.log10(v) >= lo - 1e-9 && Math.log10(v) <= hi + 1e-9) tickVals.push(v);
    }
  }
  const yTicks = tickVals.length > 5 ? tickVals.filter((_, i) => i % Math.ceil(tickVals.length / 5) === 0) : tickVals;
  const years: string[] = [];
  for (let yr = Number(pts[0]!.date.slice(0, 4)) + 1; yr <= Number(pts.at(-1)!.date.slice(0, 4)); yr++) years.push(`${yr}-01-01`);
  const yearStep = Math.ceil(years.length / Math.max(1, Math.floor(innerW / 56)));
  const singleEnd = SINGLE_SOURCE_BEFORE > pts[0]!.date ? x(SINGLE_SOURCE_BEFORE < pts.at(-1)!.date ? SINGLE_SOURCE_BEFORE : pts.at(-1)!.date) : null;
  const floatX = NAIRA_FLOAT_DATE > pts[0]!.date && NAIRA_FLOAT_DATE < pts.at(-1)!.date ? x(NAIRA_FLOAT_DATE) : null;
  const first = pts[0]!;
  const last = pts.at(-1)!;

  return (
    <div ref={ref}>
      <svg
        className="chart"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${label}: from ${formatNgn(first.price, { compact: true })} on ${formatDate(first.date)} to ${formatNgn(last.price, { compact: true })} on ${formatDate(last.date)}, log scale.`}
      >
        <PatternDefs ids={ids} />
        {showSingleSource && singleEnd !== null && (
          <g>
            <rect x={pad.l} y={pad.t} width={Math.max(0, singleEnd - pad.l)} height={innerH} fill={`url(#${ids.hatchDense})`} opacity="0.5" />
            <text x={pad.l + 6} y={pad.t + 14}>
              single-source
            </text>
          </g>
        )}
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke="rgba(255,255,255,0.07)" />
            <text x={pad.l - 8} y={y(v) + 4} textAnchor="end">
              {formatNgn(v, { compact: true })}
            </text>
          </g>
        ))}
        {years
          .filter((_, i) => i % yearStep === 0)
          .map((d) => (
            <text key={d} x={x(d)} y={height - 8} textAnchor="middle">
              {d.slice(0, 4)}
            </text>
          ))}
        {floatX !== null && (
          <g>
            <line x1={floatX} x2={floatX} y1={pad.t} y2={pad.t + innerH} stroke="#f5f5f5" strokeDasharray="3 3" />
            <text x={floatX + 4} y={pad.t + innerH - 6}>
              float 14 Jun 2023
            </text>
          </g>
        )}
        <m.path
          key={`${first.date}-${pts.length}`}
          d={path}
          fill="none"
          stroke="#f5f5f5"
          strokeWidth="1.6"
          strokeLinejoin="round"
          initial={reduced ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: reduced ? 0 : 1.6, ease: EASE }}
        />
      </svg>
    </div>
  );
}

/** Horizontal comparison bars with value labels. `kind` picks solid vs hatched encoding. */
export function HBars({
  rows,
  label,
  format,
}: {
  rows: Array<{ key: string; label: string; value: number | null; kind: 'solid' | 'hatch'; note?: string }>;
  label: string;
  format: (n: number) => string;
}) {
  const ids = usePatternIds();
  const { reduced } = useMotionPref();
  const max = Math.max(1, ...rows.map((r) => r.value ?? 0));
  return (
    <div role="img" aria-label={`${label}. ${rows.map((r) => `${r.label}: ${r.value === null ? 'not available' : format(r.value)}`).join('; ')}.`}>
      <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
        <PatternDefs ids={ids} />
      </svg>
      <div className="stack" style={{ gap: 14 }} aria-hidden="true">
        {rows.map((r, i) => (
          <div key={r.key} style={{ display: 'grid', gap: 6 }}>
            <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
              <span className="small">{r.label}</span>
              <span className="num small">{r.value === null ? 'n/a' : format(r.value)}</span>
            </div>
            <svg width="100%" height="14" preserveAspectRatio="none" viewBox="0 0 100 14">
              <rect x="0" y="0" width="100" height="14" rx="3" fill="rgba(255,255,255,0.04)" />
              {r.value !== null && (
                <m.rect
                  x="0"
                  y="0"
                  height="14"
                  rx="3"
                  fill={r.kind === 'solid' ? '#f5f5f5' : `url(#${ids.hatch})`}
                  stroke={r.kind === 'solid' ? 'none' : '#f5f5f5'}
                  strokeWidth="0.4"
                  vectorEffect="non-scaling-stroke"
                  initial={reduced ? false : { width: 0 }}
                  whileInView={{ width: Math.max(0.8, (r.value / max) * 100) }}
                  viewport={{ once: true }}
                  transition={{ duration: reduced ? 0 : 0.8, ease: EASE, delay: reduced ? 0 : i * 0.08 }}
                />
              )}
            </svg>
            {r.note && <span className="tiny faint">{r.note}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

export function RatioText({ ratio }: { ratio: number }) {
  return <>{ratio >= 1 ? `${ratio.toFixed(2)}× the bill` : `${formatPct(1 - ratio)} short`}</>;
}
