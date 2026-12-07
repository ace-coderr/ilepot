import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Loads KEY=VALUE pairs from a local, gitignored .env into process.env without
 * overriding variables that are already set (CI sets them from secrets).
 * Values are never printed.
 */
export function loadDotEnv(cwd = process.cwd()): void {
  const file = join(cwd, '.env');
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

export function requireApiKey(): string {
  loadDotEnv();
  const key = process.env.COINGECKO_API_KEY?.trim();
  if (!key) {
    throw new Error('COINGECKO_API_KEY is not set. Copy .env.example to .env locally, or set the Actions secret in CI.');
  }
  return key;
}
