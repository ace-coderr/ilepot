/**
 * npm run audit:spotcheck
 *
 * Independent check of five backtest numbers. For each case the engine's
 * window result (computed from data/history, i.e. /market_chart/range) is
 * compared with a by-hand recomputation from CoinGecko's separate
 * /coins/{id}/history?date=DD-MM-YYYY endpoint (the 00:00 UTC snapshot behind
 * CoinGecko's historical data pages). Results go into docs/audit.md between
 * the spotcheck markers.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { CoinGeckoClient } from './lib/coingecko';
import { requireApiKey } from './lib/env';
import { writeAllOrNothing } from './lib/files';
import { historyFileName, historyFileSchema } from '../src/data/schemas';
import { toSeries } from '../src/data/loaders';
import { addMonths, runBacktest, type PricePoint } from '../src/engine';

interface Case {
  label: string;
  weights: Record<string, number>;
  months: number;
  start: string;
}

const CASES: Case[] = [
  // /coins/{id}/history has no NGN price before 2020-10-15, so the earliest
  // independently checkable windows start there. These two are pre-float.
  { label: 'PAXG, 12 months (pre-float)', weights: { 'pax-gold': 1 }, months: 12, start: '2020-11-01' },
  { label: 'USDC, 12 months (pre-float)', weights: { 'usd-coin': 1 }, months: 12, start: '2021-03-01' },
  { label: 'SOL, 12 months', weights: { solana: 1 }, months: 12, start: '2024-01-15' },
  { label: 'XAUT, 12 months', weights: { 'tether-gold': 1 }, months: 12, start: '2024-03-10' },
  {
    label: '50% USDC / 50% PAXG, 18 months',
    weights: { 'usd-coin': 0.5, 'pax-gold': 0.5 },
    months: 18,
    start: '2023-08-01',
  },
];

const MONTHLY = 100_000; // ₦100,000 a month
const BILL = 1_000_000; // only the end value is compared; the bill does not affect it
const TOLERANCE = 0.005; // 0.5% relative

const historySchema = z.object({
  market_data: z.object({ current_price: z.record(z.string(), z.number()) }).optional(),
});

const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;

async function main(): Promise<void> {
  const apiKey = requireApiKey();
  const client = new CoinGeckoClient({ apiKey });
  const series: Record<string, PricePoint[]> = {};
  const load = (id: string) => {
    if (series[id]) return series[id]!;
    const path = join(process.cwd(), 'data', historyFileName(id));
    if (!existsSync(path)) throw new Error(`missing ${path}; run npm run snapshot first`);
    series[id] = toSeries(historyFileSchema.parse(JSON.parse(readFileSync(path, 'utf8'))));
    return series[id]!;
  };
  const priceCache = new Map<string, number>();
  const cgPrice = async (id: string, date: string): Promise<number> => {
    const k = `${id}@${date}`;
    if (!priceCache.has(k)) {
      const r = await client.get(
        `/coins/${id}/history`,
        { date: ddmmyyyy(date), localization: false },
        historySchema,
      );
      const p = r.market_data?.current_price.ngn;
      if (!p) throw new Error(`no NGN price for ${id} on ${date}`);
      priceCache.set(k, p);
    }
    return priceCache.get(k)!;
  };

  const rows: string[] = [];
  let failures = 0;
  for (const c of CASES) {
    const ids = Object.keys(c.weights);
    const s = Object.fromEntries(ids.map((id) => [id, load(id)]));
    const engine = runBacktest({
      series: s,
      weights: c.weights,
      months: c.months,
      billNgn: BILL,
      monthlyContributionNgn: MONTHLY,
    }).windows.find((w) => w.start === c.start);
    if (!engine) throw new Error(`engine produced no window starting ${c.start} for ${c.label}`);

    // By hand, from /coins/{id}/history
    const end = addMonths(c.start, c.months);
    let byHand = 0;
    for (const id of ids) {
      const endPrice = await cgPrice(id, end);
      for (let k = 0; k < c.months; k++) {
        const p = await cgPrice(id, addMonths(c.start, k));
        byHand += (c.weights[id]! * MONTHLY * endPrice) / p;
      }
    }
    const diff = engine.endValueNgn / byHand - 1;
    const pass = Math.abs(diff) <= TOLERANCE;
    if (!pass) failures++;
    rows.push(
      `| ${c.label} | ${c.start} → ${end} | ₦${(MONTHLY * c.months).toLocaleString('en-US')} | ₦${engine.endValueNgn.toLocaleString('en-US', { maximumFractionDigits: 0 })} | ₦${byHand.toLocaleString('en-US', { maximumFractionDigits: 0 })} | ${(diff * 100).toFixed(3)}% | ${pass ? 'pass' : '**FAIL**'} |`,
    );
  }

  const section = [
    '<!-- spotcheck:start -->',
    `Generated ${new Date().toISOString()} by \`npm run audit:spotcheck\` (${client.requestCount} CoinGecko requests).`,
    '',
    `Each case contributes ₦${MONTHLY.toLocaleString('en-US')} on the start date and every month after, and is valued on the due date.`,
    '“Engine” uses data/history (from `/coins/{id}/market_chart/range`). “By hand” re-prices every contribution',
    'and the end value from CoinGecko’s separate `/coins/{id}/history?date=` endpoint (the 00:00 UTC data behind',
    `CoinGecko’s historical-data pages) and sums units × end price. Tolerance ${(TOLERANCE * 100).toFixed(1)}%.`,
    '',
    '| Case | Window | Contributed | Engine end value | By-hand end value | Difference | Result |',
    '|---|---|---|---|---|---|---|',
    ...rows,
    '',
    failures === 0 ? '**All 5 spot-checks pass.**' : `**${failures} spot-check(s) FAILED.**`,
    '<!-- spotcheck:end -->',
  ].join('\n');

  const auditPath = join(process.cwd(), 'docs', 'audit.md');
  const current = existsSync(auditPath) ? readFileSync(auditPath, 'utf8') : '# Audit\n\n';
  const re = /<!-- spotcheck:start -->[\s\S]*?<!-- spotcheck:end -->/;
  const next = re.test(current) ? current.replace(re, section) : `${current.trimEnd()}\n\n${section}\n`;
  writeAllOrNothing([{ path: auditPath, content: next }], apiKey);
  console.log(section);
  if (failures) process.exitCode = 1;
}

main().catch((e) => {
  const key = process.env.COINGECKO_API_KEY;
  const msg = e instanceof Error ? e.message : String(e);
  console.error(`audit:spotcheck FAILED: ${key ? msg.split(key).join('[REDACTED]') : msg}`);
  process.exitCode = 1;
});
