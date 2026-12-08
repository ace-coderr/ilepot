/**
 * Entry point: the IléPot MCP server over stdio (local only; no network
 * listener). stdout carries the protocol; the one status line goes to stderr.
 */
import { join } from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CLUSTERS } from '../../src/lib/solana-core';
import { JUPITER_QUOTE_URL } from '../../src/solana/jupiter';
import { configureRpcFetch, verifyPot } from '../../src/solana/rpc';
import { readConfig } from './config';
import { guardedFetch } from './net';
import { createServer } from './server';
import { describeSource, loadSnapshot, FETCH_TIMEOUT_MS, MAX_FILE_BYTES, type Snapshot } from './snapshot';
import { MAX_POT_TRANSACTIONS } from './tools/verify';

/** Re-read the snapshot at most this often (the site's job refreshes it hourly). */
const SNAPSHOT_CACHE_MS = 10 * 60_000;

async function main() {
  // mcp/dist/server.js → repo root.
  const config = readConfig(process.env, join(import.meta.dirname, '..', '..'));
  const host = (u: string) => new URL(u).host;

  const snapshotFetch = guardedFetch(new Set(config.snapshotHost ? [config.snapshotHost] : []), { timeoutMs: FETCH_TIMEOUT_MS, maxBytes: MAX_FILE_BYTES });
  const quoteFetch = guardedFetch(new Set([host(JUPITER_QUOTE_URL)]), { timeoutMs: 10_000, maxBytes: 256 * 1024 });
  const rpcFetch = guardedFetch(new Set([host(CLUSTERS.devnet.publicRpc), host(CLUSTERS.mainnet.publicRpc)]), { timeoutMs: 25_000, maxBytes: 4 * 1024 * 1024 });
  configureRpcFetch(rpcFetch);

  let cached: { at: number; snap: Promise<Snapshot> } | null = null;
  const snapshot = () => {
    if (!cached || Date.now() - cached.at > SNAPSHOT_CACHE_MS) {
      const snap = loadSnapshot(config.source, snapshotFetch);
      cached = { at: Date.now(), snap };
      snap.catch(() => {
        cached = null; // a failed load is retried on the next call
      });
    }
    return cached.snap;
  };

  const server = createServer({
    snapshot,
    source: config.source,
    now: () => Date.now(),
    maxAgeHours: config.maxAgeHours,
    fetch: quoteFetch,
    verifyPot: (spec) => verifyPot(spec, { maxTransactions: MAX_POT_TRANSACTIONS }),
  });
  await server.connect(new StdioServerTransport());
  process.stderr.write(`ilepot MCP server on stdio; snapshot from ${describeSource(config.source)}; max age ${config.maxAgeHours} h\n`);
}

main().catch((e: Error) => {
  process.stderr.write(`ilepot MCP server failed to start: ${e.message}\n`);
  process.exit(1);
});
