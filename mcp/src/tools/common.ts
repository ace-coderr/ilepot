import { z } from 'zod';
import { assertIsoDate } from '../../../src/engine/dates';
import type { PotSpec } from '../../../src/lib/verify';
import type { PotVerification } from '../../../src/solana/rpc';
import { ATTRIBUTION } from '../../../src/data/schemas';
import { formatNgn, formatPct } from '../../../src/lib/format';
import { parseInline, type Inline } from '../../../src/lib/markdown';
import { historySpanText, methodSections } from '../../../src/lib/method-text';
import { checkFreshness, describeSource, type Freshness, type Snapshot, type SnapshotSource } from '../snapshot';

/** The site footer's line, carried by every result. */
export const DISCLAIMER =
  'Backtests show what would have happened, not what will. Crypto assets, tokenized gold and the naira can all lose value. Not financial advice.';

export const SITE_URL = 'https://ace-coderr.github.io/ilepot/';

/** What every tool needs from the outside world; tests pass fakes. */
export interface ToolContext {
  /** The validated snapshot (cached by the server). */
  snapshot(): Promise<Snapshot>;
  source: SnapshotSource;
  now(): number;
  maxAgeHours: number;
  /** The guarded fetch (fixed hosts, timeout, size cap), used for the Jupiter quote. */
  fetch: typeof fetch;
  /** The site's chain reader (src/solana/rpc.ts verifyPot), bounded to a number of transactions. */
  verifyPot(spec: PotSpec): Promise<PotVerification>;
}

/** A refusal the agent should read: bad input, stale data, no history. Never a made-up number. */
export class ToolError extends Error {}

/** Per call: the snapshot time once known, so even an error result carries it. */
export interface CallState {
  generatedAt: string | null;
}

export async function freshSnapshot(ctx: ToolContext, call: CallState): Promise<{ snap: Snapshot; fresh: Freshness }> {
  let snap: Snapshot;
  try {
    snap = await ctx.snapshot();
  } catch (e) {
    throw new ToolError(`The snapshot could not be loaded from ${describeSource(ctx.source)}: ${(e as Error).message}`);
  }
  call.generatedAt = snap.generatedAt;
  let fresh: Freshness;
  try {
    fresh = checkFreshness(snap.generatedAt, ctx.now(), ctx.maxAgeHours);
  } catch (e) {
    throw new ToolError((e as Error).message);
  }
  return { snap, fresh };
}

export const envelopeShape = {
  snapshot: z.object({
    generatedAt: z.string().describe('When the snapshot was generated (ISO time).'),
    ageHours: z.number(),
    maxAgeHours: z.number().describe('Older snapshots are refused.'),
    source: z.string(),
  }),
  attribution: z.object({ text: z.literal(ATTRIBUTION.text), url: z.literal(ATTRIBUTION.url) }),
  disclaimer: z.literal(DISCLAIMER),
  caveats: z.array(z.string()).describe('Every caveat that applies to this result. Report them with the numbers.'),
};

export function envelope(ctx: ToolContext, fresh: Freshness, caveats: string[]) {
  return {
    snapshot: { generatedAt: fresh.generatedAt, ageHours: Math.round(fresh.ageHours * 10) / 10, maxAgeHours: fresh.maxAgeHours, source: describeSource(ctx.source) },
    attribution: { text: ATTRIBUTION.text, url: ATTRIBUTION.url },
    disclaimer: DISCLAIMER,
    caveats,
  };
}

/** The lines every readable summary ends with. */
export function footer(fresh: Freshness, caveats: readonly string[]): string {
  const lines = caveats.length ? ['', 'Caveats:', ...caveats.map((c) => `- ${c}`)] : [];
  return [...lines, '', `${ATTRIBUTION.text} (${ATTRIBUTION.url}) · snapshot ${fresh.generatedAt} (${fresh.ageHours.toFixed(1)} h old)`, DISCLAIMER].join('\n');
}

// ---------- shared input fields (the site's limits) ----------

const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const isoDate = z
  .string()
  .max(10)
  .regex(ISO, 'expected YYYY-MM-DD')
  .refine((s) => {
    try {
      assertIsoDate(s);
      return true;
    } catch {
      return false;
    }
  }, 'not a calendar date');

// ---------- formatting that never rounds a shortfall away ----------

/** Naira with whole-naira grouping; a non-zero amount under ₦1 is shown to the kobo, never as ₦0. */
export function ngn(n: number): string {
  if (n > 0 && n < 0.005) return 'under ₦0.01';
  if (n > 0 && n < 1) return formatNgn(n, { decimals: 2 });
  return formatNgn(n);
}

/** A rate with one decimal, so 89.9% never reads as 90%. */
export function pct(x: number): string {
  return formatPct(x, 1);
}

// ---------- the Method page's own words ----------

function flat(nodes: readonly Inline[]): string {
  return nodes
    .map((n) => {
      if (n.type === 'text' || n.type === 'code') return n.value;
      if (n.type === 'link') return `${flat(n.children)} (${n.href.startsWith('#/') ? SITE_URL + n.href : n.href})`;
      return flat(n.children);
    })
    .join('');
}

/** Method-page text (inline Markdown subset) as plain text; app routes become full site links. */
export function plain(md: string): string {
  return flat(parseInline(md));
}

/** The Method page sections for this snapshot (its history span fills the "Short history" limit). */
export function methodFor(snap: Snapshot) {
  return methodSections({ span: historySpanText(Object.values(snap.history)) });
}

/** One "Known limits" item, by its bold lead (e.g. "No costs."), as plain text. */
export function limit(snap: Snapshot, lead: string): string {
  const items = methodFor(snap).find((s) => s.id === 'limits')!.blocks[0]!.items;
  const item = items.find((i) => i.startsWith(`**${lead}**`));
  if (!item) throw new Error(`no limit "${lead}"`);
  return plain(item);
}
