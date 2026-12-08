import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { configureRpcFetch, verifyPot } from '../../src/solana/rpc';
import { guardedFetch } from '../src/net';
import { createServer } from '../src/server';
import { loadSnapshot, type SnapshotSource } from '../src/snapshot';
import type { ToolContext } from '../src/tools/common';
import { MAX_POT_TRANSACTIONS } from '../src/tools/verify';

export const FIXTURE = join(import.meta.dirname, 'fixture');
const manifest = JSON.parse(readFileSync(join(FIXTURE, 'live', 'manifest.json'), 'utf8')) as { generatedAt: string };
/** The fixture snapshot's time; tests run "one hour later" so the age check passes. */
export const FIXTURE_TIME = manifest.generatedAt;
export const ONE_HOUR_LATER = Date.parse(FIXTURE_TIME) + 3_600_000;

export const RPC_HOSTS = new Set(['api.devnet.solana.com', 'api.mainnet-beta.solana.com']);
export const QUOTE_HOSTS = new Set(['lite-api.jup.ag']);

export function makeCtx(o: { dir?: string; now?: number; maxAgeHours?: number; quoteFetch?: typeof fetch } = {}): ToolContext {
  const source: SnapshotSource = { kind: 'dir', path: o.dir ?? FIXTURE, label: 'test fixture' };
  let loaded: ReturnType<typeof loadSnapshot> | null = null;
  return {
    snapshot: () => (loaded ??= loadSnapshot(source, () => Promise.reject(new Error('no network in this test')))),
    source,
    now: () => o.now ?? ONE_HOUR_LATER,
    maxAgeHours: o.maxAgeHours ?? 48,
    fetch: o.quoteFetch ?? (() => Promise.reject(new Error('no network in this test'))),
    verifyPot: (spec) => verifyPot(spec, { maxTransactions: MAX_POT_TRANSACTIONS }),
  };
}

/** A connected SDK client talking to the server through the SDK's in-memory transport (validates every structured result). */
export async function connect(ctx: ToolContext): Promise<Client> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer(ctx).connect(a);
  const client = new Client({ name: 'ilepot-test', version: '0' });
  await client.connect(b);
  return client;
}

export async function call(client: Client, name: string, args: Record<string, unknown>) {
  const r = (await client.callTool({ name, arguments: args })) as CallToolResult;
  const text = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');
  return { r, text, s: r.structuredContent as Record<string, any> | undefined };
}

/** A copy of the fixture in a temp folder, changed by `edit`, for tests that need a bad or hostile snapshot. */
export function fixtureCopy(edit: (dir: string) => void): { dir: string; done: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'ilepot-mcp-'));
  cpSync(FIXTURE, dir, { recursive: true });
  edit(dir);
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}

export function editJson(dir: string, file: string, f: (j: any) => void) {
  const p = join(dir, ...file.split('/'));
  const j = JSON.parse(readFileSync(p, 'utf8'));
  f(j);
  writeFileSync(p, JSON.stringify(j));
}

// ---------- the recorded devnet e2e pot ----------

export const DEVNET = JSON.parse(readFileSync(join(FIXTURE, 'devnet-e2e-pot.json'), 'utf8')) as {
  reference: string;
  genesisHash: string;
  signatures: unknown[];
  transactions: Record<string, unknown>;
};

/** The public devnet e2e pot (docs/devnet-proof.md): its plan commitment, address and expected hash. */
export const E2E_POT = {
  pot_address: 'AjSMUut3ZtFL6Ej78yX8E834k3yB6HXCa6KdK2QgrVum',
  reference: '7gZTbz38nVmgkTNmNK2YDckrq8Ysdf6oouWFvwgNxvJg',
  expected_hash: '5c9ef356c1d16aa9a478b88ac34ebb1fc61afcb12ce89042533b8b5bdc8eca6b',
  plan: {
    asset: 'sol',
    bill: { amountNgn: 6000, dueDate: '2027-02-07', escalation: 0, label: 'devnet e2e bill' },
    cluster: 'devnet',
    decimals: 9,
    dueDate: '2027-02-07',
    engineVersion: 'ilepot-engine/1',
    instalmentBaseUnits: '35053281',
    mint: null,
    monthlyNgn: 3000,
    priceMicroNgnPerToken: '85584000000',
    schedule: ['2026-12-07', '2027-01-07'],
    snapshotGeneratedAt: '2026-12-07T10:21:51.342Z',
    version: 'ilepot-commitment/1',
  },
};

/**
 * A stand-in for the public devnet RPC that answers from the recorded JSON-RPC results, behind the server's own
 * guarded fetch. `fail` can make it rate-limit (429) a method a number of times, or drop the connection.
 */
export function fakeDevnet(o: { rateLimit?: { method: string; times: number }; down?: boolean } = {}) {
  const seen: string[] = [];
  let limited = 0;
  const base = (async (_input: string | URL | Request, init?: RequestInit) => {
    if (o.down) throw new TypeError('fetch failed');
    const req = JSON.parse(String(init?.body)) as { id: number; method: string; params: unknown[] };
    seen.push(req.method);
    if (o.rateLimit?.method === req.method && limited < o.rateLimit.times) {
      limited++;
      return new Response('Too many requests', { status: 429, statusText: 'Too Many Requests' });
    }
    const result =
      req.method === 'getGenesisHash'
        ? DEVNET.genesisHash
        : req.method === 'getSignaturesForAddress'
          ? DEVNET.signatures
          : req.method === 'getTransaction'
            ? (DEVNET.transactions[req.params[0] as string] ?? null)
            : undefined;
    if (result === undefined) return Response.json({ jsonrpc: '2.0', id: req.id, error: { code: -32601, message: 'not recorded' } });
    return Response.json({ jsonrpc: '2.0', id: req.id, result });
  }) as typeof fetch;
  configureRpcFetch(guardedFetch(RPC_HOSTS, { timeoutMs: 10_000, maxBytes: 4 * 1024 * 1024 }, base));
  return { seen };
}

export function fakeJupiter(reply: (url: URL) => Response | Promise<Response>): typeof fetch {
  return guardedFetch(QUOTE_HOSTS, { timeoutMs: 2_000, maxBytes: 256 * 1024 }, (async (input: string | URL | Request) =>
    reply(new URL(String(input)))) as typeof fetch);
}
