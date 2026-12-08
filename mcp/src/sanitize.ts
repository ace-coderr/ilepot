/**
 * Strings from the snapshot (token symbols, ids, venue names) and from the
 * Jupiter API are third-party data. Before any of them goes into a tool
 * result it is stripped of control and formatting characters, capped, and
 * held to a strict character set, so a crafted token name cannot carry text
 * that reads as instructions to an agent. Anything that fails is replaced,
 * never passed through.
 */

// Control (Cc), format (Cf: zero-width, bidi overrides), line and paragraph separators.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

export function cleanText(s: unknown, max: number): string {
  const t = String(s ?? '')
    .normalize('NFKC')
    .replace(/\s/g, ' ') // tabs, newlines and Unicode line breaks become spaces before the rest is stripped
    .replace(INVISIBLE, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** A token symbol: letters, digits and . + _ - only, up to 12 characters. */
export function safeSymbol(s: unknown): string | null {
  const t = cleanText(s, 64);
  return /^[A-Za-z0-9.+_-]{1,12}$/.test(t) ? t : null;
}

/** A CoinGecko id: lower-case letters, digits and hyphens, up to 48 characters. */
export function safeId(s: unknown): string | null {
  const t = cleanText(s, 64);
  return /^[a-z0-9][a-z0-9-]{0,47}$/.test(t) ? t : null;
}

/** A venue (dex) id or a route label: letters, digits, space and . + _ - only, up to 32 characters. */
export function safeLabel(s: unknown): string | null {
  const t = cleanText(s, 64);
  return /^[A-Za-z0-9][A-Za-z0-9 .+_-]{0,31}$/.test(t) ? t : null;
}

export const REPLACED = '(unreadable)';
