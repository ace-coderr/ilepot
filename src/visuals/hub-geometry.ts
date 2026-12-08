import { displaySymbol, logDepthScale } from '../lib/depth-display';
import type { MintDepth } from '../lib/derive';

/*
 * Geometry of the exit-liquidity hub, kept apart from the component so it can
 * be tested at every orbit angle: node sizes and line weights on the log depth
 * scale, ring order, label boxes and the legend's box. Units are the SVG's
 * viewBox units.
 */

export const W = 760;
export const H = 680;
export const CX = W / 2;
export const CY = 300;
export const R = 180;
export const CENTRE_R = 60;
export const NODE_MIN = 13;
export const NODE_MAX = 36;
export const NO_POOL_NODE = 11;
export const LINE_MIN = 1.25;
export const LINE_MAX = 9;
/** Gap between a node's edge and its label box. */
export const LABEL_GAP = 8;
export const STAGE_MAX = 820;
export const DEG = Math.PI / 180;

export interface HubNode {
  d: MintDepth;
  sym: string;
  /** 0..1 on the log depth scale; null when there is no USDC pool. */
  t: number | null;
  r: number;
  weight: number;
  /** Angle on the ring before any orbit, in radians (0 = right, clockwise). */
  base: number;
  sub: string | null;
  dashed: boolean;
}

/** Ring layout: gold clockwise from the top, deepest first; SOL alone on the left, on its own arc. */
export function layout(depths: readonly MintDepth[]): HubNode[] {
  const scale = logDepthScale(depths.filter((d) => d.role !== 'usdc').map((d) => d.usdcDepthUsd));
  const gold = depths.filter((d) => d.role === 'gold').sort((a, b) => b.usdcDepthUsd - a.usdcDepthUsd);
  const sol = depths.filter((d) => d.role === 'sol');
  const span = sol.length ? 240 : 300;
  const node = (d: MintDepth, deg: number): HubNode => {
    const t = scale(d.usdcDepthUsd);
    return {
      d,
      sym: displaySymbol(d),
      t,
      r: t === null ? NO_POOL_NODE : NODE_MIN + (NODE_MAX - NODE_MIN) * t,
      weight: t === null ? 1 : LINE_MIN + (LINE_MAX - LINE_MIN) * t,
      base: deg * DEG,
      sub: d.role === 'sol' ? 'wrapped SOL pool' : t === null ? 'no USDC pool' : d.issuerManaged ? 'issuer-managed' : null,
      dashed: t === null || !!d.issuerManaged,
    };
  };
  return [
    ...gold.map((d, i) => node(d, -90 + (gold.length > 1 ? (i * span) / (gold.length - 1) : 0))),
    ...sol.map((d, i) => node(d, 210 + i * 18)),
  ];
}

export interface FontSizes {
  sym: number;
  small: number;
}

/** Text grows in viewBox units as the graphic is drawn smaller, so it stays readable on screen. */
export function fontSizes(stageWidthPx: number): FontSizes {
  const s = Math.min(stageWidthPx, STAGE_MAX) / W;
  return { sym: Math.min(18, Math.max(13, 12.5 / s)), small: Math.min(13.5, Math.max(10.5, 11 / s)) };
}

/** Half width and half height of a node's label (symbol, optional subtitle, depth), with a margin. */
export function labelHalf(n: Pick<HubNode, 'sym' | 'sub'>, fs: FontSizes): { hw: number; hh: number } {
  const lines = n.sub ? 3 : 2;
  // Bold sans capitals run about 0.68em; mono text about 0.6em.
  const hw = Math.max(n.sym.length * fs.sym * 0.34, (n.sub?.length ?? 0) * fs.small * 0.31, 6 * fs.small * 0.31) + 4;
  const hh = (fs.sym * 0.8 + fs.small * 1.35 * (lines - 1) + fs.small * 0.3) / 2;
  return { hw, hh };
}

/** Baseline of the label's first line, from the label's centre. */
export const labelTop = (hh: number, fs: FontSizes) => -hh + fs.sym * 0.8;

export function nodeAt(n: Pick<HubNode, 'base'>, orbit: number): { x: number; y: number } {
  return { x: CX + R * Math.cos(n.base + orbit), y: CY + R * Math.sin(n.base + orbit) };
}

/** Label centre: pushed straight out from the node, far enough that its box clears the node. */
export function labelAt(
  n: Pick<HubNode, 'base' | 'r' | 'sym' | 'sub'>,
  orbit: number,
  fs: FontSizes,
): { x: number; y: number; hw: number; hh: number } {
  const { hw, hh } = labelHalf(n, fs);
  const c = Math.cos(n.base + orbit);
  const s = Math.sin(n.base + orbit);
  const dist = R + n.r + LABEL_GAP + hw * Math.abs(c) + hh * Math.abs(s);
  return { x: CX + c * dist, y: CY + s * dist, hw, hh };
}

/** Legend rows (in the bottom-left corner) and their box. */
export function legendBox(hasSol: boolean, fs: FontSizes): { x: number; y: number; w: number; h: number; rows: number } {
  const rows = hasSol ? 3 : 2;
  const longest = 'Line and node size = USDC-side exit depth (log scale)'.length;
  const y = H - 18 - (rows - 1) * 24;
  return { x: 18, y, w: 60 + longest * fs.small * 0.6, h: (rows - 1) * 24 + fs.small, rows };
}
