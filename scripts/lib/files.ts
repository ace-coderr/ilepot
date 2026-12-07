import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

/** Same pattern the CI secret scan uses: a CoinGecko key-like token. */
export const CG_KEY_PATTERN = /CG-[A-Za-z0-9]{16,}/;

export interface PendingFile {
  path: string;
  content: string;
}

/**
 * Writes all files or none: every file goes to a temp path first, then all are
 * renamed into place. Refuses content that looks like it contains an API key.
 */
export function writeAllOrNothing(files: readonly PendingFile[], secret?: string): void {
  for (const f of files) {
    if (CG_KEY_PATTERN.test(f.content) || (secret && f.content.includes(secret))) {
      throw new Error(`refusing to write ${f.path}: content looks like it contains an API key`);
    }
  }
  const temps: string[] = [];
  try {
    for (const f of files) {
      mkdirSync(dirname(f.path), { recursive: true });
      const tmp = `${f.path}.tmp-${process.pid}`;
      writeFileSync(tmp, f.content, 'utf8');
      temps.push(tmp);
    }
  } catch (e) {
    for (const t of temps) rmSync(t, { force: true });
    throw e;
  }
  files.forEach((f, i) => renameSync(temps[i]!, f.path));
}

export function readJsonIfExists(path: string): unknown {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8'));
}
