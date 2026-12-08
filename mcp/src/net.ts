/**
 * The only way this server reaches the network: a fetch that allows a fixed
 * set of https hosts, follows no redirects, times out, and stops reading a
 * response past a size cap. Tools never take a URL from their input.
 */

export const SNAPSHOT_URL = 'https://ace-coderr.github.io/ilepot/data/';

export interface FetchLimits {
  timeoutMs: number;
  maxBytes: number;
}

export class FetchRefused extends Error {}

function urlOf(input: string | URL | Request): URL {
  if (typeof input === 'string') return new URL(input);
  if (input instanceof URL) return input;
  return new URL(input.url);
}

/** Reads a body up to `maxBytes`; throws as soon as it would go past. */
async function readCapped(res: Response, maxBytes: number, host: string): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(res.headers.get('content-length') ?? NaN);
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel();
    throw new FetchRefused(`response from ${host} is ${declared} bytes, over the ${maxBytes}-byte limit`);
  }
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new FetchRefused(`response from ${host} passed the ${maxBytes}-byte limit`);
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

/**
 * A fetch limited to `hosts` (https only, no credentials in the URL, no
 * redirects), with a timeout and a response size cap. The body is read in
 * full before it is handed back, so the cap holds for every caller.
 */
export function guardedFetch(hosts: ReadonlySet<string>, limits: FetchLimits, base: typeof fetch = fetch): typeof fetch {
  const f = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = urlOf(input);
    if (url.protocol !== 'https:') throw new FetchRefused(`refused ${url.protocol} URL: only https is fetched`);
    if (url.username || url.password) throw new FetchRefused('refused a URL with credentials');
    if (!hosts.has(url.host)) throw new FetchRefused(`refused host ${url.host}: not on this server's fixed list`);
    const timeout = AbortSignal.timeout(limits.timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    let res: Response;
    try {
      res = await base(input, { ...init, signal, redirect: 'error' });
    } catch (e) {
      const err = e as Error;
      if (timeout.aborted) throw new Error(`${url.host} timed out after ${limits.timeoutMs / 1000} s`);
      throw new Error(`network error reaching ${url.host} (${String(err.message).slice(0, 120)})`);
    }
    let body: Uint8Array<ArrayBuffer>;
    try {
      body = await readCapped(res, limits.maxBytes, url.host);
    } catch (e) {
      if (timeout.aborted) throw new Error(`${url.host} timed out after ${limits.timeoutMs / 1000} s`);
      throw e;
    }
    return new Response(body.byteLength ? body : null, { status: res.status, statusText: res.statusText, headers: res.headers });
  };
  return f as typeof fetch;
}
