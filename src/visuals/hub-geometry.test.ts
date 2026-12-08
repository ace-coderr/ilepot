import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mintDepths, type MintDepth } from '../lib/derive';
import { poolsFileSchema } from '../data/schemas';
import {
  CENTRE_R,
  CX,
  CY,
  H,
  LINE_MAX,
  LINE_MIN,
  NODE_MAX,
  NODE_MIN,
  W,
  fontSizes,
  labelAt,
  layout,
  legendBox,
  nodeAt,
  type HubNode,
} from './hub-geometry';

/** Every overlap or overflow in the ring at one orbit angle. */
function problems(nodes: HubNode[], orbit: number, stagePx: number): string[] {
  const fs = fontSizes(stagePx);
  const out: string[] = [];
  const pts = nodes.map((n) => ({ n, p: nodeAt(n, orbit), l: labelAt(n, orbit, fs) }));
  const lg = legendBox(
    nodes.some((n) => n.d.role === 'sol'),
    fs,
  );
  const legend = { l: lg.x, r: lg.x + lg.w, t: lg.y - fs.small * 0.8, b: lg.y + lg.h };
  const box = (l: { x: number; y: number; hw: number; hh: number }) => ({ l: l.x - l.hw, r: l.x + l.hw, t: l.y - l.hh, b: l.y + l.hh });
  const rr = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  const rc = (a: ReturnType<typeof box>, x: number, y: number, r: number) =>
    Math.hypot(x - Math.max(a.l, Math.min(x, a.r)), y - Math.max(a.t, Math.min(y, a.b))) < r;
  for (const [i, a] of pts.entries()) {
    const la = box(a.l);
    if (la.l < 0 || la.r > W || la.t < 0 || la.b > H) out.push(`${a.n.sym} label outside`);
    if (rr(la, legend)) out.push(`${a.n.sym} label on legend`);
    if (rc(la, CX, CY, CENTRE_R)) out.push(`${a.n.sym} label on USDC`);
    if (rc(legend, a.p.x, a.p.y, a.n.r)) out.push(`${a.n.sym} node on legend`);
    for (const [j, b] of pts.entries()) {
      if (i === j) continue;
      if (rc(la, b.p.x, b.p.y, b.n.r)) out.push(`${a.n.sym} label on ${b.n.sym} node`);
      if (j > i && rr(la, box(b.l))) out.push(`${a.n.sym} label on ${b.n.sym} label`);
      if (j > i && Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y) < a.n.r + b.n.r) out.push(`${a.n.sym} node on ${b.n.sym} node`);
    }
  }
  return out;
}

function sweep(nodes: HubNode[]): string[] {
  const found = new Set<string>();
  for (const stage of [520, 640, 820]) {
    for (let deg = 0; deg < 360; deg += 1)
      for (const p of problems(nodes, deg * (Math.PI / 180), stage)) found.add(`${stage}px @${deg}°: ${p}`);
  }
  return [...found].slice(0, 12);
}

// The live snapshot is not committed (CI fetches it after the unit tests), so the ring is tested on a sample with
// the same shapes (an issuer-managed token, a token with no pool, SOL, the longest labels), and on the live file too
// when it is present.
const LIVE = join(import.meta.dirname, '../../data/live/pools.json');
const live = existsSync(LIVE) ? mintDepths(poolsFileSchema.parse(JSON.parse(readFileSync(LIVE, 'utf8')))) : null;

function depth(over: Partial<MintDepth>): MintDepth {
  return {
    coinId: 'x',
    symbol: 'X',
    mint: 'm',
    role: 'gold',
    usdcDepthUsd: 0,
    headlineUsd: 0,
    usdcPools: 0,
    topPoolShare: 0,
    concentrated: false,
    issuerManaged: null,
    pools: [],
    ...over,
  };
}

const sample = (): MintDepth[] => [
  depth({ coinId: 'dgld', symbol: 'DGLD', usdcDepthUsd: 1_311_264, usdcPools: 3, issuerManaged: 'one provider' }),
  depth({ coinId: 'jpgc', symbol: 'JPGC', usdcDepthUsd: 0 }),
  depth({ coinId: 'xaum', symbol: 'XAUM', usdcDepthUsd: 45_704, usdcPools: 1 }),
  depth({ coinId: 'paxg', symbol: 'PAXG', usdcDepthUsd: 42_650, usdcPools: 3 }),
  depth({ coinId: 'xaut0', symbol: 'XAUT0', usdcDepthUsd: 6_516, usdcPools: 2 }),
  depth({ coinId: 'vnxau', symbol: 'VNXAU', usdcDepthUsd: 168_030, usdcPools: 2 }),
  depth({ coinId: 'usdc', symbol: 'USDC', role: 'usdc' }),
  depth({ coinId: 'wsol', symbol: 'WSOL', role: 'sol', usdcDepthUsd: 10_788_052, usdcPools: 4 }),
];

describe('exit hub geometry', () => {
  const cases: Array<[string, MintDepth[]]> = [['sample', sample()], ...(live ? [['live snapshot', live] as [string, MintDepth[]]] : [])];
  it.each(cases)('%s: log-scaled nodes and lines, deepest gold at the top then clockwise, SOL apart', (_name, depths) => {
    const nodes = layout(depths);
      const gold = nodes.filter((n) => n.d.role === 'gold');
      expect(gold.map((n) => n.d.usdcDepthUsd)).toEqual([...gold.map((n) => n.d.usdcDepthUsd)].sort((a, b) => b - a));
      expect(gold[0]!.base).toBeCloseTo(-Math.PI / 2);
      for (let i = 1; i < gold.length; i++) expect(gold[i]!.base).toBeGreaterThan(gold[i - 1]!.base);
      const sol = nodes.find((n) => n.d.role === 'sol')!;
      expect(sol.sub).toBe('wrapped SOL pool');
      expect(sol.base).toBeGreaterThan(gold.at(-1)!.base + (30 * Math.PI) / 180);
      const deepest = nodes.reduce((a, b) => (b.d.usdcDepthUsd > a.d.usdcDepthUsd ? b : a));
      expect(deepest.r).toBe(NODE_MAX);
      expect(deepest.weight).toBe(LINE_MAX);
      const shallowest = nodes.filter((n) => n.t !== null).reduce((a, b) => (b.d.usdcDepthUsd < a.d.usdcDepthUsd ? b : a));
      expect(shallowest.r).toBe(NODE_MIN);
      expect(shallowest.weight).toBe(LINE_MIN);
      expect(nodes.filter((n) => n.t === null).every((n) => n.dashed && n.sub === 'no USDC pool')).toBe(true);
      expect(nodes.find((n) => n.d.usdcDepthUsd > 0 && n.d.issuerManaged)?.dashed).toBe(true);
    },
  );

  it('the sample never overlaps or overflows, at any orbit angle or stage width', () => {
    expect(sweep(layout(sample()))).toEqual([]);
  });

  it.skipIf(!live)('the live snapshot never overlaps or overflows, at any orbit angle or stage width', () => {
    expect(sweep(layout(live!))).toEqual([]);
  });

  it('holds for one token, and for $50M next to $5 next to a token with no pool', () => {
    expect(sweep(layout([depth({ coinId: 'a', symbol: 'PAXG', usdcDepthUsd: 42_000 })]))).toEqual([]);
    const extremes = [
      depth({ coinId: 'a', symbol: 'XAUt0', usdcDepthUsd: 50_000_000 }),
      depth({ coinId: 'b', symbol: 'VNXAU', usdcDepthUsd: 5 }),
      depth({ coinId: 'c', symbol: 'JPGC', usdcDepthUsd: 0 }),
      depth({ coinId: 'd', symbol: 'DGLD', usdcDepthUsd: 1_300_000, issuerManaged: 'one provider' }),
      depth({ coinId: 'e', symbol: 'XAUM', usdcDepthUsd: 45_000 }),
      depth({ coinId: 'f', symbol: 'PAXG', usdcDepthUsd: 42_000 }),
      depth({ coinId: 'g', symbol: 'WSOL', role: 'sol', usdcDepthUsd: 10_000_000 }),
    ];
    const nodes = layout(extremes);
    expect(nodes.find((n) => n.d.coinId === 'a')!.r).toBe(NODE_MAX);
    expect(nodes.find((n) => n.d.coinId === 'b')!.r).toBe(NODE_MIN);
    expect(sweep(nodes)).toEqual([]);
  });

  it('labels with the longest subtitle on every node still fit', () => {
    const many = Array.from({ length: 8 }, (_, i) =>
      depth({ coinId: `t${i}`, symbol: 'VNXAU', usdcDepthUsd: i === 7 ? 0 : 10 ** (i + 1), issuerManaged: i % 2 ? 'x' : null }),
    );
    expect(sweep(layout([...many, depth({ coinId: 's', symbol: 'SOL', role: 'sol', usdcDepthUsd: 9e6 })]))).toEqual([]);
  });
});
