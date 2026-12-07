/**
 * npm run scan:secrets [-- <dir> ...]
 *
 * Fails (exit 1) if any scanned file contains a CoinGecko-key-like token
 * ("CG-" followed by a long token) or, when COINGECKO_API_KEY is set in the
 * environment, the literal key. Also fails on Solana secret keys (a JSON
 * array of 64 bytes, or a bare 86–88 character base58 string that is not part
 * of an explorer transaction link) and on keyed RPC URLs (an API key or token
 * in the URL). Scans git-tracked files plus any directories given (e.g.
 * dist/). Matches are reported by file and line, never printed.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { CG_KEY_PATTERN } from './lib/files';
import { looksKeyed } from '../src/lib/solana-core';

/** A Solana keypair file: a JSON array of exactly 64 byte values. */
const KEYPAIR_JSON = /\[\s*(?:\d{1,3}\s*,\s*){63}\d{1,3}\s*\]/;
/**
 * A 64-byte secret key in base58 (86–88 chars). Transaction signatures have
 * the same shape; they only appear here inside explorer links (after a "/"),
 * which the look-behind skips.
 */
const BASE58_SECRET = /(?<![\w/])[1-9A-HJ-NP-Za-km-z]{86,88}(?!\w)/;
/** RPC-looking URLs, checked with the same keyed-URL test the app uses. */
const RPC_URL = /https?:\/\/[^\s"'`)<>]*(?:rpc|helius|alchemy|quiknode|quicknode|ankr|syndica|triton|chainstack)[^\s"'`)<>]*/gi;

/**
 * Lines marked "scan:secrets-ignore" are test fixtures for the keyed-URL guard.
 * The marker skips only the Solana/RPC checks; the CoinGecko key check still runs.
 */
function solanaFinding(line: string): string | null {
  if (line.includes('scan:secrets-ignore')) return null;
  if (KEYPAIR_JSON.test(line)) return 'possible Solana keypair (64-byte array)';
  if (BASE58_SECRET.test(line)) return 'possible Solana secret key (base58)';
  for (const m of line.matchAll(RPC_URL)) if (looksKeyed(m[0])) return 'keyed RPC URL';
  return null;
}

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
}

function trackedFiles(): string[] {
  try {
    return execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  } catch {
    return [];
  }
}

const dirs = process.argv.slice(2);
const files = new Set<string>(trackedFiles().filter((f) => existsSync(f)));
for (const d of dirs) {
  if (!existsSync(d)) {
    console.error(`scan:secrets: ${d} does not exist`);
    process.exit(1);
  }
  const found: string[] = [];
  walk(d, found);
  found.forEach((f) => files.add(f));
}

const literal = process.env.COINGECKO_API_KEY?.trim() || null;
const global = new RegExp(CG_KEY_PATTERN.source, 'g');
let hits = 0;
for (const f of files) {
  const text = readFileSync(f).toString('utf8');
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    if (global.test(line) || (literal && line.includes(literal))) {
      hits++;
      console.error(`possible CoinGecko key: ${relative(process.cwd(), f)}:${i + 1}`);
    }
    const sol = solanaFinding(line);
    if (sol) {
      hits++;
      console.error(`${sol}: ${relative(process.cwd(), f)}:${i + 1}`);
    }
    global.lastIndex = 0;
  });
}
if (hits > 0) {
  console.error(`scan:secrets FAILED: ${hits} match(es)`);
  process.exit(1);
}
console.log(`scan:secrets ok: ${files.size} file(s) scanned${literal ? ' (including literal key check)' : ''}`);
