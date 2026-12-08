import { useMemo, useState } from 'react';
import { m, useAnimationFrame, useMotionValue, useTransform, type MotionValue } from 'motion/react';
import { useSnapshot } from '../app/data';
import { useMotionPref } from '../app/motion';
import { ChartFoot, Legend } from '../components/chart-kit';
import { HBars, useWidth } from '../components/charts';
import { formatUsd } from '../lib/format';
import type { MintDepth } from '../lib/derive';

const W = 640;
const H = 520;
const CX = W / 2;
const CY = H / 2;
const R = 190;

function Node({ d, index, count, angle, maxDepth }: { d: MintDepth; index: number; count: number; angle: MotionValue<number>; maxDepth: number }) {
  const base = (index / count) * Math.PI * 2 - Math.PI / 2;
  const x = useTransform(angle, (a) => CX + R * Math.cos(base + a));
  const y = useTransform(angle, (a) => CY + R * Math.sin(base + a));
  const hasDepth = d.usdcDepthUsd > 0;
  // link weight: log-scaled USDC-side depth, 0.75–6px
  const weight = hasDepth ? 0.75 + 5.25 * (Math.log10(1 + d.usdcDepthUsd) / Math.log10(1 + maxDepth)) : 1;
  const label = hasDepth ? formatUsd(d.usdcDepthUsd, { compact: true }) : '—';
  return (
    <g>
      <m.line
        x1={CX}
        y1={CY}
        x2={x}
        y2={y}
        stroke="#f5f5f5"
        strokeOpacity={hasDepth ? 0.85 : 0.5}
        strokeWidth={weight}
        strokeDasharray={hasDepth ? undefined : '4 5'}
      />
      <m.g style={{ x, y }}>
        <circle r="30" fill="#0b0b0b" stroke="#f5f5f5" strokeOpacity={hasDepth ? 0.9 : 0.4} strokeDasharray={d.issuerManaged ? '3 3' : undefined} />
        <text textAnchor="middle" y="-2" style={{ fill: '#f5f5f5', fontSize: 12, fontWeight: 500 }}>
          {d.symbol}
        </text>
        <text textAnchor="middle" y="13" style={{ fill: '#b4b4b4', fontSize: 9.5 }}>
          {label}
        </text>
        {(d.issuerManaged || !hasDepth) && (
          <text textAnchor="middle" y="46" style={{ fill: '#b4b4b4', fontSize: 9 }}>
            {d.issuerManaged ? 'issuer-managed' : 'no USDC pool'}
          </text>
        )}
      </m.g>
    </g>
  );
}

/**
 * Exit-liquidity hub: USDC at the centre, each verified Solana mint orbiting
 * it, linked with a line whose weight follows its real USDC-side depth.
 */
export default function ExitHub() {
  const [ref, width] = useWidth<HTMLDivElement>(640);
  return (
    <div ref={ref}>
      <HubBody width={width} />
    </div>
  );
}

function HubBody({ width }: { width: number }) {
  const { depths, loading, pools } = useSnapshot();
  const { soft } = useMotionPref();
  const [paused, setPaused] = useState(false);
  const [stopped, setStopped] = useState(false);
  const angle = useMotionValue(0);
  useAnimationFrame((_, delta) => {
    if (soft || paused || stopped) return; // the orbit is large travel: still in the soft tier
    angle.set(angle.get() + (delta / 1000) * ((Math.PI * 2) / 140)); // one turn every 140 s
  });
  const nodes = useMemo(() => depths.filter((d) => d.role !== 'usdc').sort((a, b) => b.usdcDepthUsd - a.usdcDepthUsd), [depths]);
  const maxDepth = Math.max(1, ...nodes.map((n) => n.usdcDepthUsd));

  if (loading) return <div className="loading">Loading pool depth…</div>;
  if (!pools || nodes.length === 0) return <p className="muted">Pool depth is not available in this snapshot.</p>;

  const summary = nodes.map((n) => `${n.symbol} ${n.usdcDepthUsd > 0 ? formatUsd(n.usdcDepthUsd) : 'no USDC pool'}`).join(', ');
  if (width < 520) {
    // Narrow screens: the orbit's labels would be too small to read, so show the same data as bars.
    return (
      <div className="card card-pad">
        <HBars
          label="USDC-side exit depth on Solana per verified mint"
          format={(n) => formatUsd(n, { compact: true })}
          rows={nodes.map((n) => ({
            key: n.mint,
            label: `${n.symbol}${n.issuerManaged ? ' · issuer-managed' : ''}`,
            value: n.usdcDepthUsd > 0 ? n.usdcDepthUsd : null,
            kind: n.issuerManaged ? 'hatch' : 'solid',
            note: n.usdcDepthUsd > 0 ? undefined : 'No USDC pool in this snapshot',
          }))}
        />
        <div style={{ marginTop: 14 }}>
          <Legend
            items={[
              { kind: 'solid', label: 'USDC-side depth' },
              { kind: 'hatch', label: 'Issuer-managed depth' },
            ]}
          />
          <ChartFoot note="USDC side of each pool only" />
        </div>
      </div>
    );
  }
  return (
    <div className="card card-pad" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`USDC-side exit depth on Solana per verified mint: ${summary}.`}>
        <defs>
          <radialGradient id="hub-glow">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.55" />
            <stop offset="0.45" stopColor="#ffffff" stopOpacity="0.08" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx={CX} cy={CY} r={R} fill="none" stroke="rgba(255,255,255,0.08)" strokeDasharray="2 6" />
        <circle cx={CX} cy={CY} r="120" fill="url(#hub-glow)" />
        {nodes.map((d, i) => (
          <Node key={d.mint} d={d} index={i} count={nodes.length} angle={angle} maxDepth={maxDepth} />
        ))}
        <circle cx={CX} cy={CY} r="44" fill="#f5f5f5" />
        <text x={CX} y={CY + 1} textAnchor="middle" style={{ fill: '#050505', fontSize: 15, fontWeight: 600 }}>
          USDC
        </text>
        <text x={CX} y={CY + 17} textAnchor="middle" style={{ fill: '#3a3a3a', fontSize: 9 }}>
          exit currency
        </text>
      </svg>
      <div className="stack" style={{ gap: 10, marginTop: 8 }}>
        {!soft && (
          <button type="button" className="btn btn-sm" style={{ justifySelf: 'start' }} aria-pressed={stopped} onClick={() => setStopped((v) => !v)}>
            {stopped ? 'Resume the orbit' : 'Pause the orbit'}
          </button>
        )}
        <Legend
          items={[
            { kind: 'line', label: 'USDC-side depth (heavier = deeper)' },
            { kind: 'dash', label: 'No USDC pool, or issuer-managed (dashed ring)' },
          ]}
        />
        <ChartFoot note="USDC side of each pool only; headline reserves are ignored" />
      </div>
    </div>
  );
}
