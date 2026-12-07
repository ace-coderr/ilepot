import { m } from 'motion/react';
import { useMotionPref } from '../app/motion';
import { formatPct, wrapWords } from '../lib/format';
import { PatternDefs, usePatternIds } from './chart-kit';

/**
 * Cover-rate gauge: a 240° arc. The covered share is a solid white arc; the
 * rest is a hatched track (shortfall). The value is also printed as text.
 * Sweeps from 0 to the value; instant when motion is reduced.
 */
export function Gauge({ value, label, sublabel, size = 260 }: { value: number; label: string; sublabel?: string; size?: number }) {
  const ids = usePatternIds();
  const { reduced } = useMotionPref();
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const cx = 100;
  const cy = 100;
  const r = 78;
  const start = 150; // degrees, sweep 240 clockwise
  const sweep = 240;
  const pt = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)] as const;
  };
  const [sx, sy] = pt(start);
  const [ex, ey] = pt(start + sweep);
  const arc = `M ${sx} ${sy} A ${r} ${r} 0 1 1 ${ex} ${ey}`;
  const ticks = [0, 0.25, 0.5, 0.75, 0.9, 1];
  return (
    <svg
      className="chart"
      viewBox="0 0 200 196"
      width={size}
      style={{ maxWidth: '100%' }}
      role="img"
      aria-label={`${label}: ${formatPct(v)}${sublabel ? `. ${sublabel}` : ''}`}
    >
      <PatternDefs ids={ids} />
      {/* track = shortfall share, hatched */}
      <path d={arc} fill="none" stroke={`url(#${ids.hatch})`} strokeWidth="16" strokeLinecap="butt" opacity="0.55" />
      <path d={arc} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="17" strokeLinecap="butt" style={{ mixBlendMode: 'normal' }} opacity="0.35" />
      {/* covered share, solid */}
      <m.path
        d={arc}
        fill="none"
        stroke="#f5f5f5"
        strokeWidth="16"
        strokeLinecap="butt"
        initial={reduced ? false : { pathLength: 0 }}
        animate={{ pathLength: v }}
        transition={{ duration: reduced ? 0 : 1.4, ease: [0.22, 1, 0.36, 1] }}
        style={v === 0 ? { opacity: 0 } : undefined}
      />
      {ticks.map((t) => {
        const deg = start + sweep * t;
        const rad = (deg * Math.PI) / 180;
        const x1 = cx + (r + 12) * Math.cos(rad);
        const y1 = cy + (r + 12) * Math.sin(rad);
        const x2 = cx + (r + 17) * Math.cos(rad);
        const y2 = cy + (r + 17) * Math.sin(rad);
        return <line key={t} x1={x1} y1={y1} x2={x2} y2={y2} stroke={t === 0.9 ? '#f5f5f5' : '#4a4a4a'} strokeWidth={t === 0.9 ? 1.6 : 1} />;
      })}
      <text x={cx} y={cy + 2} textAnchor="middle" style={{ fill: '#f5f5f5', fontSize: 38, fontWeight: 500, letterSpacing: '-0.04em' }}>
        {formatPct(v)}
      </text>
      <text x={cx} y={cy + 22} textAnchor="middle" style={{ fill: '#b4b4b4', fontSize: 10.5, fontFamily: 'var(--font-sans)' }}>
        {wrapWords(label, 22).map((line, i) => (
          <tspan key={i} x={cx} dy={i === 0 ? 0 : 13}>
            {line}
          </tspan>
        ))}
      </text>
      {sublabel && (
        <text x={cx} y={cy + 68} textAnchor="middle" style={{ fill: '#8f8f8f', fontSize: 9.5 }}>
          {wrapWords(sublabel, 34, ' · ').slice(0, 3).map((line, i) => (
            <tspan key={i} x={cx} dy={i === 0 ? 0 : 12}>
              {line}
            </tspan>
          ))}
        </text>
      )}
    </svg>
  );
}
