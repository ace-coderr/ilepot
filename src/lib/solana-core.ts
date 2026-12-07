/**
 * Pure Solana helpers shared by the browser app, the tests and the devnet e2e
 * script. No @solana/web3.js import here, so this module stays in the small
 * main bundle and runs in Node unchanged.
 */

// ---------- clusters ----------

export type ClusterId = 'devnet' | 'mainnet';

export interface ClusterInfo {
  id: ClusterId;
  /** Wallet Standard chain id. */
  chain: 'solana:devnet' | 'solana:mainnet';
  label: string;
  /** The cluster's genesis hash: how a transaction's cluster is proven, never assumed. */
  genesisHash: string;
  publicRpc: string;
  /** Funding allowed on this cluster in this build. */
  funding: boolean;
}

export const CLUSTERS: Record<ClusterId, ClusterInfo> = {
  devnet: {
    id: 'devnet',
    chain: 'solana:devnet',
    label: 'Devnet · test funds, no value',
    genesisHash: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',
    publicRpc: 'https://api.devnet.solana.com',
    funding: true,
  },
  mainnet: {
    id: 'mainnet',
    chain: 'solana:mainnet',
    label: 'Mainnet · read-only',
    genesisHash: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
    publicRpc: 'https://api.mainnet-beta.solana.com',
    funding: false,
  },
};

/**
 * USDC on Solana devnet, from Circle's official contract-address page
 * (https://developers.circle.com/stablecoins/usdc-contract-addresses, read 7 Dec 2026).
 * See docs/devnet-mints.md. Devnet has no gold tokens.
 */
export const DEVNET_USDC_MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';

/** Query keys that mark a keyed (private) RPC URL. A keyed URL must never ship in the bundle. */
const KEYED_PARAM = /([?&](api[-_]?key|key|token|access[-_]?token|auth)=)|(\/[A-Za-z0-9_-]{24,}(\/|$|\?))|(\/\/[^/@]+@)/i;

/** True when an RPC URL looks keyed (an API key in the query string or path). */
export function looksKeyed(url: string): boolean {
  return KEYED_PARAM.test(url);
}

/**
 * The RPC URL for a cluster: a public override (VITE_SOLANA_RPC_*) when it is a
 * plain https URL without a key, otherwise the public endpoint.
 */
export function rpcUrlFor(cluster: ClusterId, override?: string | null): string {
  const o = (override ?? '').trim();
  if (o && /^https:\/\/[^\s]+$/.test(o) && !looksKeyed(o)) return o;
  return CLUSTERS[cluster].publicRpc;
}

export function explorerTx(signature: string, cluster: ClusterId): string {
  return `https://explorer.solana.com/tx/${signature}${cluster === 'devnet' ? '?cluster=devnet' : ''}`;
}

export function explorerAddress(address: string, cluster: ClusterId): string {
  return `https://explorer.solana.com/address/${address}${cluster === 'devnet' ? '?cluster=devnet' : ''}`;
}

/** "AbCd…WxYz": addresses are shown truncated and never logged. */
export function shortAddress(a: string, n = 4): string {
  return a.length > n * 2 + 1 ? `${a.slice(0, n)}…${a.slice(-n)}` : a;
}

// ---------- base58 ----------

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58Encode(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  return '1'.repeat(zeros) + out;
}

export function base58Decode(s: string): Uint8Array | null {
  if (!/^[1-9A-HJ-NP-Za-km-z]*$/.test(s)) return null;
  let zeros = 0;
  while (zeros < s.length && s[zeros] === '1') zeros++;
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(B58.indexOf(c));
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.unshift(Number(n % 256n));
    n /= 256n;
  }
  return new Uint8Array([...new Array<number>(zeros).fill(0), ...bytes]);
}

/** A syntactically valid Solana address: base58 that decodes to exactly 32 bytes. */
export function isAddress(s: string): boolean {
  const b = base58Decode(s.trim());
  return !!b && b.length === 32 && s.trim().length >= 32 && s.trim().length <= 44;
}

// ---------- amounts ----------

/** Exact decimal string of `units` base units at `decimals` (no exponent, trailing zeros trimmed). */
export function formatUnits(units: bigint, decimals: number): string {
  const neg = units < 0n;
  const u = neg ? -units : units;
  const base = 10n ** BigInt(decimals);
  const whole = u / base;
  const frac = (u % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
}

/** Price as an integer number of micro-naira per whole token (exact, for the commitment). */
export function priceMicro(ngnPerToken: number): bigint {
  if (!(Number.isFinite(ngnPerToken) && ngnPerToken > 0)) throw new Error('price must be a positive number');
  return BigInt(Math.round(ngnPerToken * 1e6));
}

/**
 * Base units of a token worth `ngn` naira at `priceMicroNgn` micro-naira per token,
 * rounded UP so an instalment never falls short of its naira amount.
 */
export function ngnToBaseUnits(ngn: number, priceMicroNgn: bigint, decimals: number): bigint {
  if (!Number.isInteger(ngn) || ngn <= 0) throw new Error('naira amount must be a positive whole number');
  if (priceMicroNgn <= 0n) throw new Error('price must be positive');
  const num = BigInt(ngn) * 10n ** BigInt(decimals) * 1_000_000n;
  return (num + priceMicroNgn - 1n) / priceMicroNgn;
}

// ---------- canonical JSON and the plan commitment ----------

/**
 * Canonical JSON: object keys sorted (by UTF-16 code units), no whitespace,
 * numbers in ECMAScript shortest form (-0 written as 0), bigint written as a
 * decimal string. Rejects NaN, Infinity, undefined and functions, so two
 * equal plans always hash the same.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'string':
      return JSON.stringify(value);
    case 'bigint':
      return JSON.stringify(value.toString());
    case 'number':
      if (!Number.isFinite(value)) throw new Error('canonicalJson: non-finite number');
      return Object.is(value, -0) ? '0' : JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
      const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
      entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
    }
    default:
      throw new Error(`canonicalJson: unsupported ${typeof value}`);
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Version of the planning engine and commitment format recorded in every commitment. */
export const ENGINE_VERSION = 'ilepot-engine/1';
export const COMMITMENT_VERSION = 'ilepot-commitment/1';

export interface CommitmentInput {
  bill: { label: string; amountNgn: number; dueDate: string; escalation: number };
  cluster: ClusterId;
  asset: 'sol' | 'usdc';
  /** SPL mint, or null for native SOL. */
  mint: string | null;
  decimals: number;
  monthlyNgn: number;
  /** Price used to convert naira to token units (micro-naira per token) and when it was observed. */
  priceMicroNgn: bigint;
  instalmentBaseUnits: bigint;
  schedule: string[];
  snapshotGeneratedAt: string;
}

export function commitmentObject(c: CommitmentInput) {
  return {
    version: COMMITMENT_VERSION,
    engineVersion: ENGINE_VERSION,
    bill: { label: c.bill.label, amountNgn: c.bill.amountNgn, dueDate: c.bill.dueDate, escalation: c.bill.escalation },
    dueDate: c.bill.dueDate,
    cluster: c.cluster,
    asset: c.asset,
    mint: c.mint,
    decimals: c.decimals,
    monthlyNgn: c.monthlyNgn,
    priceMicroNgnPerToken: c.priceMicroNgn,
    instalmentBaseUnits: c.instalmentBaseUnits,
    schedule: c.schedule,
    snapshotGeneratedAt: c.snapshotGeneratedAt,
  };
}

/** sha-256 of the canonical JSON of the plan. Proves which plan was agreed; it proves nothing about custody. */
export async function planCommitment(c: CommitmentInput): Promise<{ json: string; hash: string }> {
  const json = canonicalJson(commitmentObject(c));
  return { json, hash: await sha256Hex(json) };
}

// ---------- memo ----------

const MEMO_RE = /^ilepot:v1:([0-9a-f]{16}):([1-9]\d{0,3})$/;

export function memoFor(planHash: string, instalment: number): string {
  if (!/^[0-9a-f]{64}$/.test(planHash)) throw new Error('plan hash must be 64 lowercase hex characters');
  if (!Number.isInteger(instalment) || instalment < 1 || instalment > 9999) throw new Error('instalment must be 1–9999');
  return `ilepot:v1:${planHash.slice(0, 16)}:${instalment}`;
}

export function parseMemo(memo: string): { prefix: string; instalment: number } | null {
  const m = MEMO_RE.exec(memo.trim());
  return m ? { prefix: m[1]!, instalment: Number(m[2]) } : null;
}

// ---------- Solana Pay transfer request ----------

export interface TransferRequest {
  recipient: string;
  amountBaseUnits: bigint;
  decimals: number;
  /** SPL mint; omit for native SOL. */
  splToken?: string | null;
  reference: string;
  label: string;
  message: string;
  memo: string;
}

/**
 * Solana Pay transfer-request URL:
 * solana:<recipient>?amount=<decimal>&spl-token=<mint>&reference=<key>&label=…&message=…&memo=…
 */
export function solanaPayUrl(r: TransferRequest): string {
  for (const [k, v] of [
    ['recipient', r.recipient],
    ['reference', r.reference],
    ...(r.splToken ? [['spl-token', r.splToken] as const] : []),
  ] as const) {
    if (!isAddress(v)) throw new Error(`invalid ${k} address`);
  }
  if (r.amountBaseUnits <= 0n) throw new Error('amount must be positive');
  const q: string[] = [`amount=${formatUnits(r.amountBaseUnits, r.decimals)}`];
  if (r.splToken) q.push(`spl-token=${r.splToken}`);
  q.push(`reference=${r.reference}`);
  q.push(`label=${encodeURIComponent(r.label)}`);
  q.push(`message=${encodeURIComponent(r.message)}`);
  q.push(`memo=${encodeURIComponent(r.memo)}`);
  return `solana:${r.recipient}?${q.join('&')}`;
}
