import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { m, useAnimationFrame, useInView, useMotionValue, useTransform, type MotionValue } from 'motion/react';
import { useSnapshot } from '../app/data';
import { COINGECKO_URL } from '../app/features';
import { useMotionPref } from '../app/motion';
import { IconClose, IconExternal } from '../components/Icons';
import { totalGoldUsdcDepth } from '../lib/derive';
import { formatAge, formatDate, formatPct, formatUsd } from '../lib/format';
import { explorerAddress, shortAddress } from '../lib/solana-core';
import {
  CENTRE_R,
  CX,
  CY,
  DEG,
  H,
  LINE_MAX,
  LINE_MIN,
  R,
  STAGE_MAX,
  W,
  fontSizes,
  labelAt,
  labelHalf,
  labelTop,
  layout,
  legendBox,
  type FontSizes,
  type HubNode,
} from './hub-geometry';
import hubCss from './ExitHub.css?inline';

// The hub's styles travel inside its own lazy chunk, so the landing's first download stays the same size.
if (typeof document !== 'undefined' && !document.getElementById('exit-hub-css')) {
  const style = document.createElement('style');
  style.id = 'exit-hub-css';
  style.textContent = hubCss;
  document.head.append(style);
}

/*
 * Exit-liquidity hub. USDC sits in the centre; every verified Solana mint is a
 * node on the ring, linked to USDC. Line weight and node size both follow the
 * mint's USDC-side depth on a log scale. Gold tokens run clockwise from the
 * top, deepest first; SOL sits on its own side of the ring. Every figure comes
 * from the pools snapshot (data/live/pools.json); nothing is typed in.
 */

/** Below this container width the ring's labels get too small: show bars instead. */
const BARS_BELOW = 520;

function utcTime(iso: string): string {
  const t = /T(\d{2}):(\d{2})/.exec(iso);
  return `${formatDate(iso)}${t ? `, ${t[1]}:${t[2]} UTC` : ''}`;
}

/** The detail card body: every line read from the snapshot. */
function Detail({ n, generatedAt }: { n: HubNode; generatedAt: string | null }) {
  const { d } = n;
  const has = d.usdcDepthUsd > 0;
  const clmm = d.concentrated === true ? 'yes' : d.concentrated === 'unknown' ? 'pool type unknown' : 'no';
  return (
    <>
      <dl className="hub-kv">
        <dt>USDC-side depth</dt>
        <dd className="num">{has ? formatUsd(d.usdcDepthUsd) : 'none (no USDC pool)'}</dd>
        <dt>Pools</dt>
        <dd>
          {d.usdcPools} paired with USDC · {d.pools.length} in all
        </dd>
        {has && (
          <>
            <dt>Largest pool</dt>
            <dd>{d.usdcPools === 1 ? 'all of it in one pool' : `${formatPct(d.topPoolShare, 1)} in one pool`}</dd>
            <dt>Concentrated liquidity</dt>
            <dd>{clmm}</dd>
          </>
        )}
        {d.issuerManaged && (
          <>
            <dt>Flag</dt>
            <dd>issuer-managed</dd>
          </>
        )}
        <dt>Mint</dt>
        <dd>
          <a className="link mono" href={explorerAddress(d.mint, 'mainnet')} target="_blank" rel="noreferrer">
            {shortAddress(d.mint)} <IconExternal size={13} />
            <span className="sr-only"> (opens Solana Explorer in a new tab)</span>
          </a>
        </dd>
        {generatedAt && (
          <>
            <dt>Snapshot</dt>
            <dd>{utcTime(generatedAt)}</dd>
          </>
        )}
      </dl>
      <Link className="btn btn-sm hub-exit-link" to={`/exit?token=${encodeURIComponent(d.coinId)}`}>
        Check an exit for {n.sym}
      </Link>
    </>
  );
}

function Caption({ generatedAt }: { generatedAt: string | null }) {
  return (
    <figcaption className="hub-caption">
      <span>
        <a href={COINGECKO_URL} target="_blank" rel="noreferrer">
          Data provided by CoinGecko
        </a>
        {` · onchain DEX pools`}
        {generatedAt ? ` · snapshot ${utcTime(generatedAt)} (${formatAge(generatedAt, Date.now())})` : ''}
      </span>
      <span>USDC side of each pool only. Depth is an estimate of what a sale could draw on, not a quote.</span>
    </figcaption>
  );
}

/** Screen-reader copy of the graphic: every token with its depth, pools and flags. */
function HiddenTable({ nodes }: { nodes: HubNode[] }) {
  return (
    <div className="sr-only">
      <table data-hub-table>
        <caption>USDC-side exit depth per verified Solana mint, deepest gold first, then SOL</caption>
        <thead>
          <tr>
            <th scope="col">Token</th>
            <th scope="col">USDC-side depth</th>
            <th scope="col">USDC pools</th>
            <th scope="col">Largest pool share</th>
            <th scope="col">Flags</th>
          </tr>
        </thead>
        <tbody>
          {nodes.map((n) => (
            <tr key={n.d.mint}>
              <th scope="row">{n.d.role === 'sol' ? 'SOL (wrapped SOL pool)' : n.sym}</th>
              <td>{n.d.usdcDepthUsd > 0 ? formatUsd(n.d.usdcDepthUsd) : 'none'}</td>
              <td>{n.d.usdcPools}</td>
              <td>{n.d.usdcDepthUsd > 0 ? formatPct(n.d.topPoolShare, 1) : '—'}</td>
              <td>
                {[
                  n.d.usdcDepthUsd > 0 ? null : 'no USDC pool',
                  n.d.issuerManaged ? 'issuer-managed' : null,
                  n.d.concentrated === true ? 'concentrated liquidity' : n.d.concentrated === 'unknown' ? 'pool type unknown' : null,
                ]
                  .filter(Boolean)
                  .join(', ') || 'none'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The card's content width, and whether it has been measured yet. */
function useHubWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(720);
  const [measured, setMeasured] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (!e) return;
      setW(Math.max(260, Math.round(e.contentRect.width)));
      setMeasured(true);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w, measured] as const;
}

/**
 * Ring or bars. The first measurement decides at once; after that the switch waits until the width has
 * held on the other side of the threshold for a moment, so a passing resize never re-mounts the ring
 * (and replays its draw-in) mid-view.
 */
function useSettledNarrow(width: number, measured: boolean): boolean {
  const [narrow, setNarrow] = useState(width < BARS_BELOW);
  const first = useRef(true);
  useEffect(() => {
    if (!measured) return;
    const next = width < BARS_BELOW;
    if (first.current) {
      first.current = false;
      setNarrow(next);
      return;
    }
    const t = setTimeout(() => setNarrow(next), 250);
    return () => clearTimeout(t);
  }, [width, measured]);
  return narrow;
}

export default function ExitHub() {
  const [ref, width, measured] = useHubWidth();
  const narrow = useSettledNarrow(width, measured);
  const { depths, loading, pools } = useSnapshot();
  const nodes = useMemo(() => layout(depths), [depths]);
  const goldTotal = useMemo(() => totalGoldUsdcDepth(depths), [depths]);
  const generatedAt = pools?.generatedAt ?? null;

  let body: ReactNode;
  if (loading) body = <div className="loading">Loading pool depth…</div>;
  else if (!pools || nodes.length === 0) body = <p className="muted">Pool depth is not available in this snapshot.</p>;
  else
    body = (
      <figure className="hub" aria-label="Exit-liquidity hub: USDC-side exit depth on Solana per verified mint, on a log scale">
        {narrow ? (
          <HubBars nodes={nodes} generatedAt={generatedAt} />
        ) : (
          <HubRing nodes={nodes} goldTotal={goldTotal} width={width} generatedAt={generatedAt} />
        )}
        <HiddenTable nodes={nodes} />
        <Caption generatedAt={generatedAt} />
      </figure>
    );
  return (
    <div ref={ref} className="card card-pad">
      {body}
    </div>
  );
}

// ---------------------------------------------------------------- narrow screens: labelled bars

function HubBars({ nodes, generatedAt }: { nodes: HubNode[]; generatedAt: string | null }) {
  const [open, setOpen] = useState<string | null>(null);
  const { soft } = useMotionPref();
  return (
    <div className="hub-bars">
      <ul className="hub-bar-list">
        {nodes.map((n, i) => {
          const id = `hub-bar-${i}`;
          const isOpen = open === n.d.mint;
          return (
            <li key={n.d.mint}>
              <button
                type="button"
                className="hub-bar-row"
                aria-expanded={isOpen}
                aria-controls={id}
                onClick={() => setOpen(isOpen ? null : n.d.mint)}
              >
                <span className="hub-bar-head">
                  <span>
                    <strong>{n.sym}</strong>
                    {n.sub && <span className="hub-bar-sub"> · {n.sub}</span>}
                  </span>
                  <span className="num small">{n.d.usdcDepthUsd > 0 ? formatUsd(n.d.usdcDepthUsd, { compact: true }) : '—'}</span>
                </span>
                <span className={`hub-bar-track${n.t === null ? ' is-empty' : ''}`} aria-hidden="true">
                  {n.t !== null && (
                    <m.span
                      className={`hub-bar ${n.d.issuerManaged ? 'hbar-hatch is-dashed' : 'hbar-solid'}`}
                      initial={{ width: '0%' }}
                      whileInView={{ width: `${8 + 92 * n.t}%` }}
                      viewport={{ once: true }}
                      transition={{
                        duration: soft ? 0.45 : 0.8,
                        delay: i * (soft ? 0.03 : 0.07),
                      }}
                    />
                  )}
                </span>
              </button>
              {isOpen && (
                <div id={id} className="hub-bar-detail">
                  <Detail n={n} generatedAt={generatedAt} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <ul className="legend hub-legend-html" aria-label="Legend">
        <li>Bar length = USDC-side exit depth (log scale)</li>
        <li>Hatched, dashed = issuer-managed · dashed empty track = no USDC pool</li>
        <li>Tap a token for its pools, mint and a link to check an exit</li>
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------- the ring

type Open = { mint: string; by: 'hover' | 'focus' | 'click' } | null;

function HubRing({
  nodes,
  goldTotal,
  width,
  generatedAt,
}: {
  nodes: HubNode[];
  goldTotal: number;
  width: number;
  generatedAt: string | null;
}) {
  const { soft } = useMotionPref();
  const stage = useRef<HTMLDivElement>(null);
  const inView = useInView(stage, { once: true, amount: 0.35 });
  const [userPaused, setUserPaused] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [open, setOpen] = useState<Open>(null);
  const angle = useMotionValue(0);
  const clock = useMotionValue(0);
  const drawn = useRef(0);
  const uid = useId().replace(/:/g, '');

  // Scale text so it stays readable when the graphic is drawn small.
  const fs = fontSizes(width);
  const lg = legendBox(
    nodes.some((n) => n.d.role === 'sol'),
    fs,
  );
  const hasSol = lg.rows === 3;

  useAnimationFrame((_, delta) => {
    if (soft || !inView || userPaused) return;
    drawn.current += delta;
    if (drawn.current < 1300) return; // let the lines draw in first
    clock.set(clock.get() + delta / 1000);
    if (!hovering && !open) angle.set(angle.get() + (delta / 1000) * ((Math.PI * 2) / 180)); // one turn every 3 minutes
  });

  // Close the card on Escape or a tap outside it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const btn = stage.current?.querySelector<HTMLButtonElement>(`[data-mint="${open.mint}"]`);
      setOpen(null);
      btn?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.('.hub-node-wrap')) setOpen(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  const show = inView;
  return (
    <div className="hub-ring">
      <div
        ref={stage}
        className="hub-stage"
        style={{ maxWidth: STAGE_MAX, aspectRatio: `${W} / ${H}` }}
        onPointerEnter={(e) => e.pointerType === 'mouse' && setHovering(true)}
        onPointerLeave={() => setHovering(false)}
      >
        <svg className="chart hub-svg" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          <defs>
            <radialGradient id={`${uid}-glow`}>
              <stop offset="0" stopColor="#ffffff" stopOpacity="0.4" />
              <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.06" />
              <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>
            <pattern id={`${uid}-hatch`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="5" height="5" fill="#0b0b0b" />
              <rect width="2" height="5" fill="#f5f5f5" fillOpacity="0.75" />
            </pattern>
          </defs>
          <RingArcs nodes={nodes} angle={angle} />
          <circle cx={CX} cy={CY} r="130" fill={`url(#${uid}-glow)`} />
          {nodes.map((n, i) => (
            <Link_ key={n.d.mint} n={n} i={i} angle={angle} clock={clock} show={show} soft={soft} userPaused={userPaused} />
          ))}
          {nodes.map((n) => (
            <NodeMark
              key={n.d.mint}
              n={n}
              angle={angle}
              fs={fs}
              hatch={`url(#${uid}-hatch)`}
              show={show}
              soft={soft}
              active={open?.mint === n.d.mint}
            />
          ))}
          <circle cx={CX} cy={CY} r={CENTRE_R} fill="#f5f5f5" data-hub-centre />
          <text x={CX} y={CY - 6} textAnchor="middle" className="hub-centre-sym" style={{ fontSize: Math.max(18, fs.sym + 3) }}>
            USDC
          </text>
          <text x={CX} y={CY + 12} textAnchor="middle" className="hub-centre-sub" style={{ fontSize: fs.small - 0.5 }}>
            exit currency
          </text>
          <text x={CX} y={CY + 28} textAnchor="middle" className="hub-centre-sub" data-hub-total style={{ fontSize: fs.small - 0.5 }}>
            {`gold ${formatUsd(goldTotal, { compact: true })}`}
          </text>
          <g className="hub-legend" data-hub-legend transform={`translate(${lg.x} ${lg.y})`}>
            <line x1="0" y1="0" x2="26" y2="0" stroke="#f5f5f5" strokeWidth={LINE_MAX * 0.7} strokeOpacity="0.75" />
            <line x1="32" y1="0" x2="50" y2="0" stroke="#f5f5f5" strokeWidth={LINE_MIN} strokeOpacity="0.75" />
            <text x="60" y="4" style={{ fontSize: fs.small }}>
              Line and node size = USDC-side exit depth (log scale)
            </text>
            <line x1="0" y1="24" x2="50" y2="24" stroke="#f5f5f5" strokeWidth="2" strokeOpacity="0.75" strokeDasharray="5 5" />
            <text x="60" y="28" style={{ fontSize: fs.small }}>
              Dashed = issuer-managed or no USDC pool
            </text>
            {hasSol && (
              <>
                <line x1="0" y1="48" x2="50" y2="48" stroke="rgba(255,255,255,0.3)" strokeDasharray="1 3" />
                <text x="60" y="52" style={{ fontSize: fs.small }}>
                  Gold: deepest at the top, then clockwise · SOL on its own arc
                </text>
              </>
            )}
          </g>
        </svg>
        {nodes.map((n, i) => (
          <NodeButton key={n.d.mint} n={n} i={i} angle={angle} open={open} setOpen={setOpen} generatedAt={generatedAt} />
        ))}
      </div>
      {!soft && (
        <div className="hub-controls">
          <button type="button" className="btn btn-sm hub-pause" aria-pressed={userPaused} onClick={() => setUserPaused((v) => !v)}>
            {userPaused ? 'Resume the motion' : 'Pause the motion'}
          </button>
        </div>
      )}
    </div>
  );
}

function arcPath(from: number, to: number, r: number): string {
  const p = (a: number) => `${(CX + r * Math.cos(a)).toFixed(2)} ${(CY + r * Math.sin(a)).toFixed(2)}`;
  return `M ${p(from)} A ${r} ${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${p(to)}`;
}

/** Short radial ticks that close each arc, so the gap between the gold arc and SOL's reads as a break. */
function arcTicks(from: number, to: number): string {
  const t = (a: number) =>
    `M ${(CX + (R - 7) * Math.cos(a)).toFixed(2)} ${(CY + (R - 7) * Math.sin(a)).toFixed(2)} L ${(CX + (R + 7) * Math.cos(a)).toFixed(2)} ${(CY + (R + 7) * Math.sin(a)).toFixed(2)}`;
  return `${t(from)} ${t(to)}`;
}

/** The ring, split in two: the gold arc (deepest first, clockwise) and SOL's own arc, apart from it. */
function RingArcs({ nodes, angle }: { nodes: HubNode[]; angle: MotionValue<number> }) {
  const gold = nodes.filter((n) => n.d.role === 'gold');
  const sol = nodes.filter((n) => n.d.role === 'sol');
  const pad = 14 * DEG;
  const g0 = (gold[0]?.base ?? -Math.PI / 2) - pad;
  const g1 = (gold[gold.length - 1]?.base ?? -Math.PI / 2) + pad;
  const s0 = (sol[0]?.base ?? 0) - pad;
  const s1 = (sol[sol.length - 1]?.base ?? 0) + pad;
  const goldD = useTransform(angle, (a) => arcPath(g0 + a, Math.max(g1, g0 + 1e-3) + a, R));
  const solD = useTransform(angle, (a) => arcPath(s0 + a, s1 + a, R));
  const ticks = useTransform(angle, (a) => `${gold.length ? arcTicks(g0 + a, g1 + a) : ''} ${sol.length ? arcTicks(s0 + a, s1 + a) : ''}`);
  const goldRef = useAttrs<SVGPathElement>({ d: goldD });
  const solRef = useAttrs<SVGPathElement>({ d: solD });
  const tickRef = useAttrs<SVGPathElement>({ d: ticks });
  return (
    <g fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1">
      {gold.length > 0 && <path ref={goldRef} strokeDasharray="2 6" />}
      {sol.length > 0 && <path ref={solRef} strokeDasharray="1 3" strokeWidth="1.5" />}
      <path ref={tickRef} stroke="rgba(255,255,255,0.4)" />
    </g>
  );
}

/**
 * Writes motion values straight into SVG attributes (x1, cx, d…) as they change.
 * Motion animates style values, not these geometry attributes, so the ring binds them itself.
 */
function useAttrs<T extends SVGElement>(attrs: Record<string, MotionValue<number> | MotionValue<string>>) {
  const ref = useRef<T>(null);
  const values = Object.entries(attrs);
  useLayoutEffect(
    () => {
      const el = ref.current;
      if (!el) return;
      const write = () => {
        for (const [k, mv] of values) el.setAttribute(k, String(mv.get()));
      };
      write();
      const offs = values.map(([, mv]) => mv.on('change', write));
      return () => offs.forEach((off) => off());
    },
    values.map(([, mv]) => mv),
  );
  return ref;
}

function usePos(n: HubNode, angle: MotionValue<number>) {
  const x = useTransform(angle, (a) => CX + R * Math.cos(n.base + a));
  const y = useTransform(angle, (a) => CY + R * Math.sin(n.base + a));
  return { x, y };
}

/** The line to USDC: draws in (full tier) or fades in (soft tier), then carries pulses toward USDC. */
function Link_({
  n,
  i,
  angle,
  clock,
  show,
  soft,
  userPaused,
}: {
  n: HubNode;
  i: number;
  angle: MotionValue<number>;
  clock: MotionValue<number>;
  show: boolean;
  soft: boolean;
  userPaused: boolean;
}) {
  const { x, y } = usePos(n, angle);
  // Pulse rate grows gently with depth: one every 5.6 s for the shallowest, one every 3 s for the deepest.
  const period = 5.6 - 2.6 * (n.t ?? 0);
  const phase = (i * 0.37) % 1;
  const p = useTransform(clock, (c) => (c / period + phase) % 1);
  const px = useTransform([x, p] as MotionValue<number>[], ([nx, pp]) => (nx as number) + (CX - (nx as number)) * (pp as number));
  const py = useTransform([y, p] as MotionValue<number>[], ([ny, pp]) => (ny as number) + (CY - (ny as number)) * (pp as number));
  const po = useTransform(p, (v) => Math.sin(Math.PI * v) * 0.9);
  const draw = !soft && !n.dashed;
  const lineRef = useAttrs<SVGLineElement>({ x1: x, y1: y });
  return (
    <g>
      <m.line
        ref={lineRef}
        data-hub-line
        x2={CX}
        y2={CY}
        stroke="#f5f5f5"
        strokeOpacity={n.t === null ? 0.45 : 0.72}
        strokeWidth={n.weight}
        strokeLinecap="round"
        strokeDasharray={n.dashed ? (n.t === null ? '4 6' : '9 6') : undefined}
        initial={draw ? { pathLength: 0, opacity: 1 } : { opacity: 0 }}
        animate={show ? (draw ? { pathLength: 1, opacity: 1 } : { opacity: 1 }) : undefined}
        transition={{
          duration: soft ? 0.5 : 1.1,
          delay: i * (soft ? 0.03 : 0.08),
          ease: [0.22, 1, 0.36, 1],
        }}
      />
      {show && !soft && !userPaused && n.t !== null && <Pulse r={2 + 1.4 * n.t} cx={px} cy={py} opacity={po} />}
    </g>
  );
}

/** A light pulse on its way to USDC. Its own component, so it binds again each time it mounts. */
function Pulse({ r, cx, cy, opacity }: { r: number; cx: MotionValue<number>; cy: MotionValue<number>; opacity: MotionValue<number> }) {
  const ref = useAttrs<SVGCircleElement>({ cx, cy });
  return <m.circle ref={ref} data-hub-pulse r={r} fill="#ffffff" style={{ opacity }} />;
}

/** Node disc and its label. The label moves with the node but never rotates. */
function NodeMark({
  n,
  angle,
  fs,
  hatch,
  show,
  soft,
  active,
}: {
  n: HubNode;
  angle: MotionValue<number>;
  fs: FontSizes;
  hatch: string;
  show: boolean;
  soft: boolean;
  active: boolean;
}) {
  const { x, y } = usePos(n, angle);
  const { hh } = labelHalf(n, fs);
  const lx = useTransform(angle, (a) => labelAt(n, a, fs).x);
  const ly = useTransform(angle, (a) => labelAt(n, a, fs).y);
  const fill = n.t === null ? '#0b0b0b' : n.d.issuerManaged ? hatch : '#f5f5f5';
  const top = labelTop(hh, fs);
  const nodeRef = useAttrs<SVGCircleElement>({ cx: x, cy: y });
  return (
    <m.g
      initial={{ opacity: 0 }}
      animate={show ? { opacity: 1 } : undefined}
      transition={{ duration: soft ? 0.4 : 0.6, delay: soft ? 0.1 : 0.5 }}
    >
      <circle
        ref={nodeRef}
        data-hub-node
        r={n.r}
        fill={fill}
        stroke="#f5f5f5"
        strokeWidth={active ? 2.5 : 1.5}
        strokeOpacity={n.t === null ? 0.6 : 0.95}
        strokeDasharray={n.dashed ? '4 3' : undefined}
      />
      <m.g style={{ x: lx, y: ly }} data-hub-label>
        <text textAnchor="middle" y={top} className="hub-sym" style={{ fontSize: fs.sym }}>
          {n.sym}
        </text>
        {n.sub && (
          <text textAnchor="middle" y={top + fs.small * 1.35} className="hub-sub" style={{ fontSize: fs.small }}>
            {n.sub}
          </text>
        )}
        <text textAnchor="middle" y={top + fs.small * 1.35 * (n.sub ? 2 : 1)} className="hub-val" style={{ fontSize: fs.small }}>
          {n.d.usdcDepthUsd > 0 ? formatUsd(n.d.usdcDepthUsd, { compact: true }) : '—'}
        </text>
      </m.g>
    </m.g>
  );
}

/** A real button over each node (keyboard, focus ring, touch), with its detail card. */
function NodeButton({
  n,
  i,
  angle,
  open,
  setOpen,
  generatedAt,
}: {
  n: HubNode;
  i: number;
  angle: MotionValue<number>;
  open: Open;
  setOpen: (o: Open) => void;
  generatedAt: string | null;
}) {
  const { x, y } = usePos(n, angle);
  const left = useTransform(x, (v) => `${(v / W) * 100}%`);
  const top = useTransform(y, (v) => `${(v / H) * 100}%`);
  const isOpen = open?.mint === n.d.mint;
  const openRef = useRef(open);
  openRef.current = open;
  const cardId = `hub-card-${i}`;
  const leave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const size = `max(44px, ${((2 * n.r + 14) / W) * 100}%)`;
  const card = useRef<HTMLDivElement>(null);
  const [cardPos, setCardPos] = useState<{ left: number; top: number } | null>(null);

  // Place the open card inside the stage: beside the node on the side facing USDC,
  // or below/above it when there is no room beside. The orbit is paused while a card is open.
  useLayoutEffect(() => {
    if (!isOpen) {
      setCardPos(null);
      return;
    }
    const el = card.current;
    const wrap = el?.parentElement;
    const stageEl = wrap?.parentElement;
    if (!el || !wrap || !stageEl) return;
    const sr = stageEl.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    const nx = wr.left - sr.left;
    const ny = wr.top - sr.top;
    const cw = el.offsetWidth;
    const ch = el.offsetHeight;
    const gap = Math.max(26, (n.r / W) * sr.width + 10);
    const pad = 6;
    const clampX = (v: number) => Math.min(Math.max(v, pad), Math.max(pad, sr.width - cw - pad));
    const clampY = (v: number) => Math.min(Math.max(v, pad), Math.max(pad, sr.height - ch - pad));
    let cx = clampX(nx > sr.width / 2 ? nx - gap - cw : nx + gap);
    let cy = clampY(ny - ch / 2);
    if (cx < nx + gap && cx + cw > nx - gap) {
      // No room beside the node: put the card below it (or above, near the bottom).
      cx = clampX(nx - cw / 2);
      cy = ny + gap + ch <= sr.height - pad ? ny + gap : clampY(ny - gap - ch);
    }
    setCardPos({ left: cx - nx, top: cy - ny });
  }, [isOpen, n.r]);

  return (
    <m.div
      className="hub-node-wrap"
      style={{ left, top, zIndex: isOpen ? 4 : undefined }}
      onPointerEnter={(e) => {
        if (e.pointerType !== 'mouse') return;
        if (leave.current) clearTimeout(leave.current);
        const o = openRef.current;
        if (!o || o.by === 'hover') setOpen({ mint: n.d.mint, by: 'hover' });
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'mouse') return;
        leave.current = setTimeout(() => {
          const o = openRef.current;
          if (o?.mint === n.d.mint && o.by === 'hover') setOpen(null);
        }, 180);
      }}
      onBlur={(e) => {
        const o = openRef.current;
        if (!e.currentTarget.contains(e.relatedTarget as Node) && o?.mint === n.d.mint && o.by === 'focus') setOpen(null);
      }}
    >
      <button
        type="button"
        className="hub-node-btn"
        data-mint={n.d.mint}
        style={{ width: size }}
        aria-label={`${n.sym}${n.sub ? `, ${n.sub}` : ''}: ${n.d.usdcDepthUsd > 0 ? `${formatUsd(n.d.usdcDepthUsd)} USDC-side depth` : 'no USDC pool'}. Show details`}
        aria-expanded={isOpen}
        aria-controls={isOpen ? cardId : undefined}
        onFocus={(e) => {
          if (!isOpen && e.currentTarget.matches(':focus-visible')) setOpen({ mint: n.d.mint, by: 'focus' });
        }}
        onClick={() => setOpen(isOpen && open?.by === 'click' ? null : { mint: n.d.mint, by: 'click' })}
      />
      {isOpen && (
        <div
          ref={card}
          id={cardId}
          className="hub-card"
          role="group"
          aria-label={`${n.sym} details`}
          data-hub-card={n.d.coinId}
          style={cardPos ? { left: cardPos.left, top: cardPos.top } : { visibility: 'hidden', left: 0, top: 0 }}
        >
          <div className="hub-card-head">
            <strong>{n.sym}</strong>
            {n.sub && <span className="small muted">{n.sub}</span>}
            <button type="button" className="hub-card-close" aria-label={`Close ${n.sym} details`} onClick={() => setOpen(null)}>
              <IconClose size={16} />
            </button>
          </div>
          <Detail n={n} generatedAt={generatedAt} />
        </div>
      )}
    </m.div>
  );
}
