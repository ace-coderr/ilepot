/** Display formatters. Pure, locale-pinned so output is stable in tests and on every device. */

const MINUS = '−';
const SUFFIXES: Array<[number, string]> = [
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'K'],
];

function group(n: number, digits: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function compact(abs: number): string {
  for (const [v, s] of SUFFIXES) {
    if (abs >= v) {
      const x = abs / v;
      const digits = x >= 100 ? 0 : x >= 10 ? 1 : 2;
      return `${group(x, digits).replace(/\.?0+$/, '')}${s}`;
    }
  }
  return group(abs, abs < 10 && abs % 1 !== 0 ? 2 : 0);
}

function sign(n: number): string {
  return n < 0 ? MINUS : '';
}

export function formatNgn(n: number, opts: { compact?: boolean; decimals?: number } = {}): string {
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const body = opts.compact ? compact(abs) : group(abs, opts.decimals ?? 0);
  return `${sign(n)}₦${body}`;
}

export function formatUsd(n: number, opts: { compact?: boolean; decimals?: number } = {}): string {
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const body = opts.compact ? compact(abs) : group(abs, opts.decimals ?? (abs < 100 ? 2 : 0));
  return `${sign(n)}$${body}`;
}

/** 0.9 → "90%", 0.1234 → "12.3%" (one decimal under 10%… or when asked). */
export function formatPct(x: number, decimals?: number): string {
  if (!Number.isFinite(x)) return '—';
  const v = x * 100;
  const d = decimals ?? (Math.abs(v) < 10 && v !== 0 && !Number.isInteger(v) ? 1 : 0);
  return `${sign(v)}${group(Math.abs(v), d)}%`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2023-06-14" → "14 Jun 2023" */
export function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** "2020-11-01" → "Nov 2020" */
export function formatMonth(iso: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** Age of a timestamp relative to `now` (ms), e.g. "12 min ago", "3 h ago", "2 days ago". */
export function formatAge(iso: string, now: number): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return 'unknown';
  const mins = Math.max(0, Math.round((now - t) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 90) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

/** Years with one decimal, never rounded up: 8.19 → "8.1". */
export function formatYears(years: number): string {
  if (!Number.isFinite(years)) return '—';
  return (Math.floor(years * 10) / 10).toFixed(1);
}

/**
 * Parses a naira amount typed by a person: "1,200,000", "₦1.5m", "250k".
 * Returns null for anything that is not a finite number.
 */
export function parseNaira(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/[₦,\s_]/g, '').replace(/^ngn/, '');
  if (!s) return null;
  const m = /^(\d+(?:\.\d+)?|\.\d+)([kmb]?)$/.exec(s);
  if (!m) return null;
  const mult = m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : m[2] === 'b' ? 1e9 : 1;
  const v = Number(m[1]) * mult;
  return Number.isFinite(v) ? v : null;
}

/**
 * Greedy wrap into lines of at most `max` characters, breaking only at `sep`
 * (default: spaces). A longer single piece keeps its own line.
 */
export function wrapWords(text: string, max: number, sep = ' '): string[] {
  const parts = sep === ' ' ? text.split(/\s+/) : text.split(sep).map((x) => x.trim());
  const lines: string[] = [];
  let cur = '';
  for (const w of parts.filter(Boolean)) {
    if (!cur) cur = w;
    else if (cur.length + sep.length + w.length <= max) cur += sep + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}
