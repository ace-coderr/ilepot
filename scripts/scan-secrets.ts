/**
 * npm run scan:secrets [-- <dir> ...]
 *
 * Fails (exit 1) if any scanned file contains a CoinGecko-key-like token
 * ("CG-" followed by a long token) or, when COINGECKO_API_KEY is set in the
 * environment, the literal key. Scans git-tracked files plus any directories
 * given (e.g. dist/). Matches are reported by file and line, never printed.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { CG_KEY_PATTERN } from './lib/files';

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
    global.lastIndex = 0;
  });
}
if (hits > 0) {
  console.error(`scan:secrets FAILED: ${hits} match(es)`);
  process.exit(1);
}
console.log(`scan:secrets ok: ${files.size} file(s) scanned${literal ? ' (including literal key check)' : ''}`);
