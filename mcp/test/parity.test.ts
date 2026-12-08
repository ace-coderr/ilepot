/**
 * Parity: the same bill through the MCP tools and through the site's engine
 * and scenario layer directly gives identical numbers, and those numbers are
 * the ones the site showed for its example bill on this same snapshot.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { EXAMPLE } from '../../src/app/bills';
import { estimateExitDepth } from '../../src/engine';
import { goldProxy, quoteSidePools, suggestedGold } from '../../src/lib/derive';
import { formatNgn, formatPct } from '../../src/lib/format';
import { MARKET_ASSETS, runScenario, solveScenario } from '../../src/lib/scenario';
import { call, connect, makeCtx } from './helpers';

let client: Client;
const ctx = makeCtx();
beforeAll(async () => {
  client = await connect(ctx);
});
afterAll(() => client.close());

describe('MCP tools and the engine give identical numbers', () => {
  it('backtest_cover equals runScenario for the example bill, every market asset', async () => {
    const snap = await ctx.snapshot();
    for (const asset of MARKET_ASSETS) {
      const { s } = await call(client, 'backtest_cover', { bill_ngn: EXAMPLE.amountNgn, months: EXAMPLE.months, escalation: EXAMPLE.escalation, asset });
      const cash = solveScenario({ series: snap.series, asset: 'ngn-cash', months: EXAMPLE.months, billNgn: EXAMPLE.amountNgn, escalation: EXAMPLE.escalation });
      const monthly = cash.kind === 'cash' ? cash.monthlyNgn : NaN;
      const direct = runScenario({ series: snap.series, asset, months: EXAMPLE.months, billNgn: EXAMPLE.amountNgn, escalation: EXAMPLE.escalation, monthlyNgn: monthly });
      if (direct.kind !== 'market') throw new Error(`engine did not run for ${asset}`);
      expect(s!.inputs.monthlyNgn).toBe(monthly);
      expect(s!.targetNgn).toBe(direct.result.targetNgn);
      expect(s!.coverage.all).toEqual(direct.result.all);
      expect(s!.coverage.postFloat).toEqual(direct.result.postFloat);
      expect(s!.coverage.preFloat).toEqual(direct.result.preFloat);
      expect(s!.skippedWindows).toBe(direct.result.skippedWindows);
    }
  });

  it('solve_plan equals solveScenario for each row, with the engine’s gold suggestion', async () => {
    const snap = await ctx.snapshot();
    const bill = { bill_ngn: 1_500_000, months: 12, escalation: 0.1 };
    const { s } = await call(client, 'solve_plan', bill);
    const gold = suggestedGold(snap.depths)!;
    expect(s!.gold.suggested.mint).toBe(gold.mint);
    const assets = { 'usd-coin': 'usd-coin', gold: goldProxy(gold.coinId), solana: 'solana' } as const;
    for (const [option, asset] of Object.entries(assets)) {
      const direct = solveScenario({ series: snap.series, asset, months: 12, billNgn: 1_500_000, escalation: 0.1, targetCoverRate: 0.9 });
      if (direct.kind !== 'market') throw new Error(`solver did not run for ${asset}`);
      const row = s!.rows.find((r: any) => r.option === option);
      expect(row.monthlyNgn).toBe(direct.solve.monthlyNgn);
      expect(row.achievedCoverRate).toBe(direct.solve.achievedCoverRate);
      expect(row.windows).toBe(direct.solve.windows);
    }
  });

  it('exit_check equals estimateExitDepth for every verified mint', async () => {
    const snap = await ctx.snapshot();
    for (const d of snap.depths.filter((x) => x.role !== 'usdc')) {
      const { s } = await call(client, 'exit_check', { token: d.mint, sell_usd: 25_000 });
      const est = estimateExitDepth(25_000, quoteSidePools(d));
      expect(s!.estimate).toMatchObject({ priceImpact: est.priceImpact, expectedOutUsd: est.expectedOutUsd, quoteSideUsd: est.quoteSideUsd, noDepth: est.noDepth });
    }
  });
});

describe('the numbers the site showed on this snapshot', () => {
  // Captured from the built site's landing example dashboard and Plan page (npx tsx scripts/ui-check.ts text) on the
  // snapshot committed as the fixture (live files of 2026-12-07T10:21:51Z, history to 2026-12-08).
  it('example bill (₦1.2M, 12 months, USDC): 68% cover at ₦100,000/mo, ₦106,435/mo for 90%, worst ₦135K (11%), 1,864 start dates, 6 independent years', async () => {
    const { s } = await call(client, 'backtest_cover', { bill_ngn: EXAMPLE.amountNgn, months: EXAMPLE.months, escalation: EXAMPLE.escalation, asset: 'usd-coin' });
    const all = s!.coverage.all;
    expect(formatNgn(s!.inputs.monthlyNgn)).toBe('₦100,000');
    expect(formatPct(all.coverRate)).toBe('68%');
    expect(`${formatNgn(all.worstShortfallNgn, { compact: true })} (${formatPct(all.worstShortfallPct)})`).toBe('₦135K (11%)');
    expect(all.windows.toLocaleString('en-US')).toBe('1,864');
    expect(all.independentYears).toBe(6);
    const plan = await call(client, 'solve_plan', { bill_ngn: EXAMPLE.amountNgn, months: EXAMPLE.months, escalation: EXAMPLE.escalation });
    expect(formatNgn(plan.s!.rows.find((r: any) => r.option === 'usd-coin').monthlyNgn)).toBe('₦106,435');
    expect(formatNgn(plan.s!.cashBaseline.monthlyNgn)).toBe('₦100,000');
  });

  it('Plan page bill (₦1.5M, 12 months, +10% a year): cash ₦137,501, USDC ₦146,348, gold (VNXAU) ₦144,368, SOL ₦273,754', async () => {
    const { s } = await call(client, 'solve_plan', { bill_ngn: 1_500_000, months: 12, escalation: 0.1 });
    const by = (o: string) => formatNgn(s!.rows.find((r: any) => r.option === o).monthlyNgn);
    expect([by('ngn-cash'), by('usd-coin'), by('gold'), by('solana')]).toEqual(['₦137,501', '₦146,348', '₦144,368', '₦273,754']);
    expect(s!.rows.find((r: any) => r.option === 'gold').label).toBe('Gold (VNXAU)');
  });
});
