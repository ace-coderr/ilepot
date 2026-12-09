import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatAge, formatDate, formatMonth, formatNgn, formatPct, formatUsd, formatYears, parseNaira, wrapWords } from './format';
import { contributionDates, monthsUntil, planStatus, readJson, validateBill, writeJson, billSchema } from './bill';
import { DEFAULT_HISTORY_START, downsample, monthlyBars, runScenario, solveScenario, trimSeries } from './scenario';
import { displaySymbol, logDepthScale } from './depth-display';
import {
  continuousStart,
  historyYears,
  historyYearsRange,
  mintDepths,
  quoteSidePools,
  rankGoldByDepth,
  suggestedGold,
  totalGoldUsdcDepth,
} from './derive';
import { inlineText, parseInline, parseMarkdown, sectionsByH2 } from './markdown';
import { contrastRatio, overlayWhite, parseHex } from './contrast';
import type { Pool, PoolsFile } from '../data/schemas';
import type { PricePoint, WindowResult } from '../engine';

describe('format', () => {
  it('formats naira and dollars', () => {
    expect(formatNgn(1_200_000)).toBe('₦1,200,000');
    expect(formatNgn(-2500)).toBe('−₦2,500');
    expect(formatNgn(1_250_000, { compact: true })).toBe('₦1.25M');
    expect(formatNgn(999, { compact: true })).toBe('₦999');
    expect(formatNgn(3.2e12, { compact: true })).toBe('₦3.2T');
    expect(formatNgn(Number.NaN)).toBe('—');
    expect(formatUsd(43_310)).toBe('$43,310');
    expect(formatUsd(62.63)).toBe('$62.63');
    expect(formatUsd(10_810_967, { compact: true })).toBe('$10.8M');
  });
  it('formats percentages, dates, ages and years', () => {
    expect(formatPct(0.9)).toBe('90%');
    expect(formatPct(0.0909)).toBe('9.1%');
    expect(formatPct(0.0909, 2)).toBe('9.09%');
    expect(formatPct(-0.0667)).toBe('−6.7%');
    expect(formatDate('2023-06-14')).toBe('14 Jun 2023');
    expect(formatMonth('2020-11-01')).toBe('Nov 2020');
    const now = Date.parse('2026-12-07T12:00:00Z');
    expect(formatAge('2026-12-07T11:48:00Z', now)).toBe('12 min ago');
    expect(formatAge('2026-12-07T09:00:00Z', now)).toBe('3 h ago');
    expect(formatAge('2026-12-04T12:00:00Z', now)).toBe('3 days ago');
    expect(formatYears(8.19)).toBe('8.1'); // never rounds up
  });
  it('parses typed naira amounts', () => {
    expect(parseNaira('1,200,000')).toBe(1_200_000);
    expect(parseNaira('₦1.5m')).toBe(1_500_000);
    expect(parseNaira('250k')).toBe(250_000);
    expect(parseNaira(' NGN 900 ')).toBe(900);
    expect(parseNaira('')).toBeNull();
    expect(parseNaira('abc')).toBeNull();
    expect(parseNaira('-5')).toBeNull();
  });
});

describe('bill', () => {
  it('counts whole monthly contributions before the due date', () => {
    expect(monthsUntil('2026-12-07', '2027-12-07')).toBe(12);
    expect(monthsUntil('2026-12-07', '2027-12-06')).toBe(11);
    expect(monthsUntil('2026-12-07', '2026-12-20')).toBe(0);
    expect(monthsUntil('2026-12-07', '2026-11-01')).toBe(0);
    expect(monthsUntil('2026-01-31', '2026-02-28')).toBe(1); // month-end clamp
  });
  it('validates edge cases with honest messages', () => {
    const today = '2026-12-07';
    const ok = validateBill({ label: '', amountNgn: 1_200_000, dueDate: '2027-12-07', escalation: 0.1 }, today);
    expect(ok).toEqual({ ok: true, months: 12, errors: {} });
    const zero = validateBill({ label: '', amountNgn: 0, dueDate: '2027-12-07', escalation: 0 }, today);
    expect(zero.errors.amount).toMatch(/more than ₦0/);
    const huge = validateBill({ label: '', amountNgn: 5e12, dueDate: '2027-12-07', escalation: 0 }, today);
    expect(huge.errors.amount).toMatch(/trillion/);
    const past = validateBill({ label: '', amountNgn: 1000, dueDate: '2026-01-01', escalation: 0 }, today);
    expect(past.errors.dueDate).toMatch(/already passed/);
    const soon = validateBill({ label: '', amountNgn: 1000, dueDate: '2026-12-20', escalation: 0 }, today);
    expect(soon.errors.dueDate).toMatch(/less than a month/);
    const far = validateBill({ label: '', amountNgn: 1000, dueDate: '2040-01-01', escalation: 0 }, today);
    expect(far.errors.dueDate).toMatch(/10 years/);
    const badG = validateBill({ label: '', amountNgn: 1000, dueDate: '2027-12-07', escalation: 2 }, today);
    expect(badG.errors.escalation).toMatch(/100%/);
    const missing = validateBill({ label: '', amountNgn: null, dueDate: '', escalation: null }, today);
    expect(Object.keys(missing.errors).sort()).toEqual(['amount', 'dueDate', 'escalation']);
  });
  it('builds schedules and statuses without inventing money', () => {
    expect(contributionDates('2026-01-31', 3)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
    const plan = {
      startDate: '2026-12-07',
      months: 3,
      bill: { dueDate: '2027-03-07' } as never,
    };
    expect(planStatus(plan, '2026-12-01')).toEqual({ kind: 'not-started', nextDate: '2026-12-07', dated: 0 });
    expect(planStatus(plan, '2027-01-10')).toEqual({ kind: 'in-progress', nextDate: '2027-02-07', dated: 2 });
    expect(planStatus(plan, '2027-02-10')).toEqual({ kind: 'all-dated', dated: 3 });
    expect(planStatus(plan, '2027-04-01')).toEqual({ kind: 'due-passed', dated: 3 });
  });
  it('reads and writes storage defensively', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const bill = { id: 'b', label: 'Rent', amountNgn: 1000, dueDate: '2027-01-01', escalation: 0, createdAt: 'x' };
    expect(writeJson('k', bill, storage)).toBe(true);
    expect(readJson('k', billSchema, storage)).toEqual(bill);
    mem.set('k', '{not json');
    expect(readJson('k', billSchema, storage)).toBeNull();
    mem.set('k', JSON.stringify({ ...bill, amountNgn: -1 }));
    expect(readJson('k', billSchema, storage)).toBeNull();
    const throwing = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(readJson('k', billSchema, throwing)).toBeNull();
    expect(writeJson('k', bill, throwing)).toBe(false);
    expect(writeJson('k', bill, null)).toBe(false);
  });
});

describe('scenario', () => {
  // Monthly closes: flat 100 then 200 (hand-checkable).
  const s: PricePoint[] = ['2020-09-01', '2020-10-01', '2020-11-01', '2020-12-01', '2021-01-01', '2021-02-01'].map(
    (date, i) => ({ date, price: i < 3 ? 100 : 200 }),
  );
  it('trims to the default start unless single-source data is included', () => {
    expect(trimSeries(s, DEFAULT_HISTORY_START).map((p) => p.date)[0]).toBe('2020-11-01');
    expect(trimSeries(s, null)).toHaveLength(6);
  });
  it('turns engine refusals into honest messages', () => {
    const base = { series: { 'usd-coin': s }, asset: 'usd-coin' as const, billNgn: 1000, escalation: 0, monthlyNgn: 100 };
    expect(runScenario({ ...base, months: 12 })).toMatchObject({ kind: 'error', message: /Not enough NGN history/ });
    expect(runScenario({ ...base, months: 1, billNgn: 0 })).toMatchObject({ kind: 'error', message: /above ₦0/ });
    expect(runScenario({ ...base, series: {}, months: 1 })).toMatchObject({ kind: 'error', message: /No NGN price history/ });
    const cash = runScenario({ ...base, asset: 'ngn-cash', months: 2, monthlyNgn: 400 });
    expect(cash).toMatchObject({ kind: 'cash', result: { contributedNgn: 800, covered: false } });
  });
  it('solves cash exactly and markets via the engine', () => {
    // Cash: 1,200,000 over 12 months at 10% escalation → 1,320,000 / 12 = 110,000
    expect(solveScenario({ series: {}, asset: 'ngn-cash', months: 12, billNgn: 1_200_000, escalation: 0.1 })).toEqual({
      kind: 'cash',
      monthlyNgn: 110_000,
      targetNgn: expect.closeTo(1_320_000, 6),
    });
    const r = solveScenario({
      series: { 'usd-coin': s },
      asset: 'usd-coin',
      months: 1,
      billNgn: 1000,
      escalation: 0,
      includeSingleSource: true,
    });
    expect(r.kind).toBe('market');
  });
  it('keeps one bar per start month and downsamples evenly', () => {
    const w = (start: string, ratio: number) => ({ start, ratio, covered: ratio >= 1, preFloat: false }) as WindowResult;
    const bars = monthlyBars([w('2021-01-01', 0.8), w('2021-01-02', 2), w('2021-02-05', 1.2)]);
    expect(bars.map((b) => [b.month, b.ratio])).toEqual([
      ['2021-01', 0.8],
      ['2021-02', 1.2],
    ]);
    expect(downsample([1, 2, 3, 4, 5, 6, 7, 8, 9], 3)).toEqual([1, 5, 9]);
    expect(downsample([1, 2], 10)).toEqual([1, 2]);
  });
});

describe('derive (stats trace to snapshot data)', () => {
  it('measures continuous history', () => {
    const pts: Array<[string, number]> = [
      ['2018-10-04', 1],
      ['2018-10-05', 1],
      ['2020-10-15', 1],
      ['2020-10-16', 1],
    ];
    expect(continuousStart(pts)).toBe('2020-10-15');
    // 731 daily closes 2020-10-15 → 2022-10-15 = 730 days = 1.998 years
    const daily = Array.from({ length: 731 }, (_, i): [string, number] => [
      new Date(Date.parse('2020-10-15') + i * 86_400_000).toISOString().slice(0, 10),
      1,
    ]);
    expect(daily.at(-1)![0]).toBe('2022-10-15');
    expect(historyYears({ points: daily, latestDate: '2022-10-15' })).toBeCloseTo(730 / 365.25, 9);
    // With an early isolated stretch, only the latest continuous run counts.
    expect(historyYears({ points: [['2018-01-01', 1], ...daily], latestDate: '2022-10-15' })).toBeCloseTo(730 / 365.25, 9);
  });

  const pool = (dexId: string, usd: number, isUsdc: boolean, concentrated: boolean | 'unknown') => ({
    address: `${dexId}-${usd}`,
    name: 'x',
    dexId,
    concentrated,
    reserveUsd: usd * 2,
    base: { address: 'a', symbol: null, balance: null, liquidityUsd: null },
    quote: { address: 'b', symbol: null, balance: null, liquidityUsd: usd },
    counterSide: 'quote' as const,
    counterIsUsdc: isUsdc,
    usdcCounterUsd: isUsdc ? usd : 0,
  });
  const file = {
    tokens: [
      { coinId: 'gold-token-sa-dgld-tokenized-gold', symbol: 'DGLD', mint: 'm1', role: 'gold', headlineReserveUsd: 10, usdcSellDepthUsd: 1000, pools: [pool('hadron', 990, true, 'unknown'), pool('hadron', 10, true, 'unknown')] },
      { coinId: 'vnx-gold', symbol: 'VNXAU', mint: 'm2', role: 'gold', headlineReserveUsd: 10, usdcSellDepthUsd: 400, pools: [pool('raydium-clmm', 300, true, true), pool('orca', 100, true, true), pool('orca', 500, false, true)] },
      { coinId: 'jp-gold-coin', symbol: 'JPGC', mint: 'm3', role: 'gold', headlineReserveUsd: 0, usdcSellDepthUsd: 0, pools: [] },
      { coinId: 'wrapped-solana', symbol: 'WSOL', mint: 'm4', role: 'sol', headlineReserveUsd: 0, usdcSellDepthUsd: 5000, pools: [pool('raydium', 5000, true, false)] },
    ],
  } as unknown as PoolsFile;

  it('derives USDC-side depth, concentration and the suggested gold mint', () => {
    const d = mintDepths(file);
    const dgld = d.find((x) => x.symbol === 'DGLD')!;
    expect(dgld.usdcDepthUsd).toBe(1000);
    expect(dgld.topPoolShare).toBeCloseTo(0.99, 12);
    expect(dgld.issuerManaged).toMatch(/issuer-managed/);
    expect(dgld.concentrated).toBe('unknown');
    const vnx = d.find((x) => x.symbol === 'VNXAU')!;
    expect(vnx.usdcDepthUsd).toBe(400); // the 500 non-USDC pool is excluded
    expect(vnx.concentrated).toBe(true);
    expect(rankGoldByDepth(d).map((x) => x.symbol)).toEqual(['DGLD', 'VNXAU', 'JPGC']);
    expect(suggestedGold(d)?.symbol).toBe('VNXAU'); // deepest that is not issuer-managed
    expect(totalGoldUsdcDepth(d)).toBe(1400); // gold only, SOL excluded
    expect(quoteSidePools(vnx).map((p) => p.quoteSideUsd)).toEqual([300, 100]);
  });

  it('shows the on-chain symbol casing from the pool records, and SOL for wrapped SOL', () => {
    const base = { mint: 'M', role: 'gold' as const, pools: [] };
    const side = (address: string, symbol: string | null) => ({ address, symbol, balance: 1, liquidityUsd: 1 });
    const pool = { base: side('M', 'XAUt0'), quote: side('U', 'USDC') } as unknown as Pool;
    expect(displaySymbol({ ...base, symbol: 'XAUT0', pools: [pool] })).toBe('XAUt0');
    expect(displaySymbol({ ...base, symbol: 'JPGC' })).toBe('JPGC'); // no pools: the snapshot symbol
    expect(displaySymbol({ ...base, role: 'sol', symbol: 'WSOL' })).toBe('SOL');
  });

  it('maps depth to a log scale that keeps thousands and millions apart', () => {
    const s = logDepthScale([6_680, 9_820_000, 0, 168_000]);
    expect(s(6_680)).toBe(0);
    expect(s(9_820_000)).toBe(1);
    expect(s(168_000)).toBeCloseTo(Math.log10(168_000 / 6_680) / Math.log10(9_820_000 / 6_680), 12);
    expect(s(0)).toBeNull(); // no USDC pool
    expect(logDepthScale([5_000])(5_000)).toBe(1); // one token only
    expect(logDepthScale([0, 0])(0)).toBeNull();
  });
});

describe('markdown', () => {
  it('parses headings, lists, tables and safe inlines', () => {
    const md = [
      '# Title',
      '',
      '## a. Section',
      '',
      '- `/ping`: OK (**yes**)',
      '- item two',
      '',
      '| Coin | Mint |',
      '|---|---|',
      '| `pax-gold` | **yes** |',
      '',
      '[Data provided by CoinGecko](https://www.coingecko.com/en/api) and [local](docs/x.md) _note_.',
    ].join('\n');
    const blocks = parseMarkdown(md);
    expect(blocks.map((b) => b.type)).toEqual(['heading', 'heading', 'list', 'table', 'paragraph']);
    const table = blocks[3] as Extract<(typeof blocks)[number], { type: 'table' }>;
    expect(table.rows[0]!.map(inlineText)).toEqual(['pax-gold', 'yes']);
    const para = blocks[4] as Extract<(typeof blocks)[number], { type: 'paragraph' }>;
    expect(para.children.some((n) => n.type === 'link' && n.href.startsWith('https://'))).toBe(true);
    expect(para.children.some((n) => n.type === 'link' && n.href === 'docs/x.md')).toBe(false); // relative links become text
    expect(sectionsByH2(blocks).map((s) => s.title)).toEqual(['a. Section']);
    expect(parseInline('<script>x</script>')).toEqual([{ type: 'text', value: '<script>x</script>' }]);
    expect(parseInline('the [Exit](#/exit) page')[1]).toEqual({ type: 'link', href: '#/exit', children: [{ type: 'text', value: 'Exit' }] });
    expect(parseInline('[x](javascript:alert(1))').some((n) => n.type === 'link')).toBe(false);
  });
  it('parses the real verification report', () => {
    const md = readFileSync(join(process.cwd(), 'docs', 'verification.md'), 'utf8');
    const titles = sectionsByH2(parseMarkdown(md)).map((s) => s.title);
    expect(titles[0]).toMatch(/^a\./);
    expect(titles.some((t) => t.startsWith('e.'))).toBe(true);
  });
});

describe('contrast of monochrome tokens (WCAG AA)', () => {
  const css = readFileSync(join(process.cwd(), 'src', 'styles', 'tokens.css'), 'utf8');
  const token = (name: string) => {
    const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
    if (!m) throw new Error(`token --${name} not found`);
    return parseHex(m[1]!);
  };
  const bg = token('bg');
  // Brightest surface text sits on: glass card (≈4.5% white) and the nav (≈12% fill).
  const surfaces = { page: bg, card: overlayWhite(bg, 0.045), raised: overlayWhite(bg, 0.12) };
  for (const t of ['text', 'text-2', 'text-3']) {
    for (const [name, surface] of Object.entries(surfaces)) {
      it(`--${t} on ${name} ≥ 4.5:1`, () => {
        expect(contrastRatio(token(t), surface)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
  it('inverse text on the white primary button ≥ 4.5:1', () => {
    expect(contrastRatio(token('text-inverse'), token('text'))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('wrapWords', () => {
  it('wraps greedily at spaces', () => {
    expect(wrapWords('of start dates covered the bill', 22)).toEqual(['of start dates covered', 'the bill']);
  });
  it('keeps an over-long word on its own line', () => {
    expect(wrapWords('a supercalifragilistic b', 5)).toEqual(['a', 'supercalifragilistic', 'b']);
  });
  it('breaks only at a custom separator', () => {
    expect(wrapWords('₦100,000/mo · USDC · from Nov 2020', 20, ' · ')).toEqual(['₦100,000/mo · USDC', 'from Nov 2020']);
  });
  it('returns no lines for empty text', () => {
    expect(wrapWords('   ', 10)).toEqual([]);
  });
});

describe('historyYearsRange', () => {
  const days = (from: string, n: number): Array<[string, number]> =>
    Array.from({ length: n }, (_, i) => [new Date(Date.parse(from) + i * 86_400_000).toISOString().slice(0, 10), 1]);
  it('returns the shortest and longest continuous span', () => {
    const a = days('2020-01-01', 366);
    const b = days('2021-01-01', 1);
    const r = historyYearsRange([
      { points: a, latestDate: a.at(-1)![0] },
      undefined,
      { points: b, latestDate: b.at(-1)![0] },
    ]);
    expect(r?.min).toBe(0);
    expect(r?.max).toBeCloseTo(365 / 365.25, 9);
  });
  it('is null when no history is loaded', () => {
    expect(historyYearsRange([undefined])).toBeNull();
  });
});
