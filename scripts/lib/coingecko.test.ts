import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { CoinGeckoClient, CoinGeckoError } from './coingecko';
import { toDaily } from './history';

const KEY = 'test-key-not-real-0123456789';

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

async function failure(p: Promise<unknown>): Promise<CoinGeckoError> {
  try {
    await p;
  } catch (e) {
    return e as CoinGeckoError;
  }
  throw new Error('expected the request to fail');
}

function makeClient(responses: Array<Response | Error>) {
  const sleeps: number[] = [];
  const seen: Array<{ url: string; headers: Record<string, string> }> = [];
  const client = new CoinGeckoClient({
    apiKey: KEY,
    minIntervalMs: 0,
    maxRetries: 3,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    fetchImpl: async (url, init) => {
      seen.push({ url, headers: init?.headers as Record<string, string> });
      const next = responses.shift();
      if (!next) throw new Error('no more responses');
      if (next instanceof Error) throw next;
      return next;
    },
  });
  return { client, sleeps, seen };
}

describe('CoinGeckoClient', () => {
  it('sends the key only as the x-cg-pro-api-key header', async () => {
    const { client, seen } = makeClient([jsonResponse(200, { gecko_says: 'ok' })]);
    await client.get('/ping', {}, z.object({ gecko_says: z.string() }));
    expect(seen[0]!.url).toBe('https://pro-api.coingecko.com/api/v3/ping');
    expect(seen[0]!.url).not.toContain(KEY);
    expect(seen[0]!.headers['x-cg-pro-api-key']).toBe(KEY);
  });

  it('retries 429 with backoff and honours Retry-After', async () => {
    const { client, sleeps } = makeClient([
      jsonResponse(429, { error: 'rate limited' }, { 'retry-after': '2' }),
      jsonResponse(429, { error: 'rate limited' }),
      jsonResponse(200, { gecko_says: 'ok' }),
    ]);
    const r = await client.get('/ping', {}, z.object({ gecko_says: z.string() }));
    expect(r.gecko_says).toBe('ok');
    expect(sleeps[0]).toBe(2000); // Retry-After: 2 s
    expect(sleeps[1]).toBeGreaterThanOrEqual(2000); // 1000 * 2^1 + jitter
    expect(client.requestCount).toBe(3);
  });

  it('gives up after maxRetries on persistent 429 without leaking the key', async () => {
    const { client } = makeClient(Array.from({ length: 4 }, () => jsonResponse(429, { key: KEY })));
    const err = await failure(client.getRaw('/ping'));
    expect(err).toBeInstanceOf(CoinGeckoError);
    expect(err.status).toBe(429);
    expect(String(err.message)).toMatch(/after 4 attempts/);
    expect(String(err.message)).not.toContain(KEY);
  });

  it('retries network failures (offline) and then fails loudly', async () => {
    const offline = () => new TypeError('fetch failed');
    const { client, sleeps } = makeClient([offline(), offline(), offline(), offline()]);
    const err = await failure(client.getRaw('/ping'));
    expect(err).toBeInstanceOf(CoinGeckoError);
    expect(err.status).toBeNull();
    expect(err.message).toMatch(/fetch failed/);
    expect(sleeps).toHaveLength(3);
  });

  it('does not retry client errors and redacts the key from bodies', async () => {
    const { client } = makeClient([jsonResponse(401, { error: `invalid key ${KEY}` })]);
    const err = await failure(client.getRaw('/ping'));
    expect(err.status).toBe(401);
    expect(err.message).toContain('[REDACTED]');
    expect(err.message).not.toContain(KEY);
    expect(client.requestCount).toBe(1);
  });

  it('rejects responses that fail schema validation', async () => {
    const { client } = makeClient([jsonResponse(200, { unexpected: true })]);
    await expect(client.get('/ping', {}, z.object({ gecko_says: z.string() }))).rejects.toThrow(/unexpected data/);
  });
});

describe('toDaily', () => {
  it('keeps one 00:00 UTC close per day and drops a trailing intraday point', () => {
    const d = (s: string) => Date.parse(s);
    const out = toDaily([
      [d('2024-01-01T00:00:00Z'), 10],
      [d('2024-01-02T00:00:00Z'), 11],
      [d('2024-01-02T00:00:00Z'), 11], // duplicate from chunk overlap
      [d('2024-01-03T00:00:00Z'), null], // null price dropped
      [d('2024-01-04T00:00:00Z'), 13],
      [d('2024-01-04T15:27:00Z'), 14], // "now" point on a day that has a close
      [d('2024-01-05T09:10:00Z'), 15], // trailing intraday-only point
    ]);
    expect(out).toEqual([
      ['2024-01-01', 10],
      ['2024-01-02', 11],
      ['2024-01-04', 13],
    ]);
  });
});
