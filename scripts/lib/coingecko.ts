import type { z } from 'zod';

export const CG_BASE_URL = 'https://pro-api.coingecko.com/api/v3';
/** Plan limit is 500 requests/minute (one per 120 ms). Pace a little slower. */
export const CG_MIN_INTERVAL_MS = 150;

export type Params = Record<string, string | number | boolean | undefined>;
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class CoinGeckoError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly path: string,
  ) {
    super(message);
    this.name = 'CoinGeckoError';
  }
}

export interface ClientOptions {
  apiKey: string;
  fetchImpl?: FetchLike;
  minIntervalMs?: number;
  maxRetries?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  log?: (msg: string) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Minimal CoinGecko Pro client.
 * - The key travels only in the x-cg-pro-api-key header, never in URLs, logs or errors.
 * - Requests are paced to stay under 500 RPM.
 * - 429 and 5xx responses and network failures are retried with exponential
 *   backoff (honouring Retry-After); other errors fail immediately.
 * - Every response body is validated with the caller's zod schema.
 */
export class CoinGeckoClient {
  private readonly apiKey: string;
  private readonly fetchImpl: FetchLike;
  private readonly minIntervalMs: number;
  private readonly maxRetries: number;
  private readonly timeoutMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly log: (msg: string) => void;
  private nextSlot = 0;
  requestCount = 0;

  constructor(opts: ClientOptions) {
    if (!opts.apiKey) throw new Error('apiKey is required');
    this.apiKey = opts.apiKey;
    this.fetchImpl = opts.fetchImpl ?? ((i, init) => fetch(i, init));
    this.minIntervalMs = opts.minIntervalMs ?? CG_MIN_INTERVAL_MS;
    this.maxRetries = opts.maxRetries ?? 5;
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.sleep = opts.sleep ?? defaultSleep;
    this.log = opts.log ?? (() => {});
  }

  /** Removes the key from any text before it can reach a log or error. */
  redact(text: string): string {
    return this.apiKey ? text.split(this.apiKey).join('[REDACTED]') : text;
  }

  private async pace(): Promise<void> {
    const now = Date.now();
    const wait = this.nextSlot - now;
    this.nextSlot = Math.max(now, this.nextSlot) + this.minIntervalMs;
    if (wait > 0) await this.sleep(wait);
  }

  static url(path: string, params: Params = {}): string {
    const u = new URL(CG_BASE_URL + path);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, String(v));
    return u.toString();
  }

  /** GET and return the raw JSON (unvalidated). Prefer get() with a schema. */
  async getRaw(path: string, params: Params = {}): Promise<unknown> {
    const url = CoinGeckoClient.url(path, params);
    let attempt = 0;
    for (;;) {
      await this.pace();
      this.requestCount++;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
      let res: Response | null = null;
      let networkError: string | null = null;
      try {
        res = await this.fetchImpl(url, {
          headers: { accept: 'application/json', 'x-cg-pro-api-key': this.apiKey },
          signal: ctrl.signal,
        });
      } catch (e) {
        networkError = this.redact(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
      } finally {
        clearTimeout(timer);
      }

      const retryable = networkError !== null || res!.status === 429 || res!.status >= 500;
      if (!retryable) {
        if (!res!.ok) {
          const body = this.redact((await res!.text().catch(() => '')).slice(0, 300));
          throw new CoinGeckoError(`CoinGecko ${path} failed: HTTP ${res!.status} ${body}`, res!.status, path);
        }
        return res!.json();
      }
      if (attempt >= this.maxRetries) {
        const why = networkError ?? `HTTP ${res!.status}`;
        throw new CoinGeckoError(
          `CoinGecko ${path} failed after ${attempt + 1} attempts: ${why}`,
          res?.status ?? null,
          path,
        );
      }
      const retryAfter = Number(res?.headers.get('retry-after'));
      const backoff =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : Math.min(60_000, 1000 * 2 ** attempt) + Math.floor(Math.random() * 250);
      this.log(`CoinGecko ${path}: ${networkError ?? `HTTP ${res!.status}`}, retry ${attempt + 1} in ${backoff} ms`);
      await this.sleep(backoff);
      attempt++;
    }
  }

  async get<S extends z.ZodTypeAny>(path: string, params: Params, schema: S): Promise<z.infer<S>> {
    const json = await this.getRaw(path, params);
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ');
      throw new CoinGeckoError(`CoinGecko ${path} returned unexpected data: ${issues}`, null, path);
    }
    return parsed.data;
  }
}
