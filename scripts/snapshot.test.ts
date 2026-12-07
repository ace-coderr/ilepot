import { mkdtempSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CoinGeckoClient } from './lib/coingecko';
import { runSnapshot } from './snapshot';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tempDataDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'ilepot-snap-'));
  dirs.push(d);
  return d;
}

function listAll(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true }) as string[];
}

const now = new Date('2026-12-01T12:00:00Z');

/** 500 synthetic daily closes ending on `now`'s date (test fixture only, never shipped). */
function fakeChart() {
  const end = Date.parse('2026-12-01T00:00:00Z');
  return {
    prices: Array.from({ length: 500 }, (_, i) => [end - (499 - i) * 86_400_000, 1000 + i]),
    market_caps: [],
    total_volumes: [],
  };
}

function client(fetchImpl: (url: string) => Promise<Response>) {
  return new CoinGeckoClient({
    apiKey: 'test-key-not-real',
    minIntervalMs: 0,
    maxRetries: 2,
    sleep: async () => {},
    fetchImpl,
  });
}

describe('runSnapshot failure paths', () => {
  it('offline: fails loudly and writes nothing', async () => {
    const dataDir = tempDataDir();
    const c = client(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(runSnapshot({ client: c, dataDir, now })).rejects.toThrow(/fetch failed/);
    expect(listAll(dataDir)).toEqual([]);
  });

  it('a late failure (after history succeeded) still writes nothing', async () => {
    const dataDir = tempDataDir();
    const c = client(async (url) => {
      if (url.includes('/market_chart/range')) {
        return new Response(JSON.stringify(fakeChart()), { status: 200 });
      }
      return new Response('{"error":"server"}', { status: 503 });
    });
    await expect(runSnapshot({ client: c, dataDir, now })).rejects.toThrow(/503/);
    expect(listAll(dataDir)).toEqual([]);
  });

  it('persistent 429 exhausts retries and writes nothing', async () => {
    const dataDir = tempDataDir();
    const c = client(async () => new Response('{"status":{"error_code":429}}', { status: 429 }));
    await expect(runSnapshot({ client: c, dataDir, now })).rejects.toThrow(/429/);
    expect(listAll(dataDir)).toEqual([]);
  });

  it('rejects malformed history instead of writing it', async () => {
    const dataDir = tempDataDir();
    const c = client(async () => new Response(JSON.stringify({ prices: 'nope' }), { status: 200 }));
    await expect(runSnapshot({ client: c, dataDir, now })).rejects.toThrow(/unexpected data/);
    expect(listAll(dataDir)).toEqual([]);
  });
});
