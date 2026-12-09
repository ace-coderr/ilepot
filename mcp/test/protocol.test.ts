/**
 * Protocol test: starts the BUILT server (mcp/dist/server.js, from npm run
 * mcp:build) over stdio with the SDK's own client, lists the tools, calls each
 * one and checks every structured result against its output schema (the
 * client validates it too). Uses the committed fixture snapshot, no network.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { exitCheckOutput } from '../src/tools/exit';
import { backtestCoverOutput, solvePlanOutput } from '../src/tools/plan';
import { dataStatusOutput, explainLimitsOutput } from '../src/tools/status';
import { E2E_POT, FIXTURE, FIXTURE_TIME } from './helpers';

const SERVER = join(import.meta.dirname, '..', 'dist', 'server.js');

async function start(env: Record<string, string>): Promise<Client> {
  if (!existsSync(SERVER)) throw new Error('mcp/dist/server.js is missing: run npm run mcp:build first.');
  const client = new Client({ name: 'ilepot-protocol-test', version: '0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [SERVER], env, stderr: 'ignore' }));
  return client;
}

const CALLS: Array<[string, Record<string, unknown>, z.ZodRawShape | null]> = [
  ['data_status', {}, dataStatusOutput],
  ['backtest_cover', { bill_ngn: 1_200_000, months: 12, asset: 'usd-coin' }, backtestCoverOutput],
  ['solve_plan', { bill_ngn: 1_500_000, months: 12, escalation: 0.1 }, solvePlanOutput],
  ['exit_check', { token: 'VNXAU', sell_usd: 10_000 }, exitCheckOutput],
  ['explain_limits', { topic: 'all' }, explainLimitsOutput],
];

describe('the built server over stdio', () => {
  let client: Client;
  beforeAll(async () => {
    client = await start({ ILEPOT_DATA_DIR: FIXTURE, ILEPOT_MAX_AGE_HOURS: '87600' });
  });
  afterAll(() => client?.close());

  it('is "ilepot" and lists six read-only tools, each with input and output schemas', async () => {
    expect(client.getServerVersion()?.name).toBe('ilepot');
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['backtest_cover', 'data_status', 'exit_check', 'explain_limits', 'solve_plan', 'verify_pot']);
    for (const t of tools) {
      expect(t.description!.length).toBeGreaterThan(80);
      expect(t.inputSchema.type).toBe('object');
      expect(t.outputSchema?.type).toBe('object');
      expect(t.annotations?.readOnlyHint).toBe(true);
      expect(t.annotations?.destructiveHint).toBe(false);
    }
    const verify = tools.find((t) => t.name === 'verify_pot')!;
    expect(Object.keys(verify.inputSchema.properties ?? {}).sort()).toEqual(['cluster', 'expected_hash', 'plan', 'pot_address', 'reference']);
    // No tool takes a URL.
    expect(JSON.stringify(tools.map((t) => t.inputSchema))).not.toMatch(/"(url|endpoint|rpc|host)"/i);
  });

  it.each(CALLS)('%s returns structured output that matches its schema', async (name, args, shape) => {
    const r = (await client.callTool({ name, arguments: args })) as CallToolResult;
    expect(r.isError, JSON.stringify(r.content)).toBeFalsy();
    const parsed = z.object(shape!).strict().safeParse(r.structuredContent);
    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues.slice(0, 3))).toBe(true);
    expect((r.structuredContent as any).snapshot.generatedAt).toBe(FIXTURE_TIME);
    const text = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
    expect(text).toContain('Data provided by CoinGecko');
    expect(text).toContain('Backtests show what would have happened, not what will.');
  });

  it('verify_pot refuses a pot checked on the wrong cluster (before any RPC call)', async () => {
    const r = (await client.callTool({ name: 'verify_pot', arguments: { ...E2E_POT, cluster: 'mainnet' } })) as CallToolResult;
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.content)).toMatch(/Wrong cluster/);
    expect(JSON.stringify(r.content)).toContain(FIXTURE_TIME);
  });

  it('invalid input is an error result, not a crash', async () => {
    for (const [name, args] of [
      ['backtest_cover', { bill_ngn: -1, months: 0, asset: 'usd-coin' }],
      ['solve_plan', { bill_ngn: 'a lot', months: 12 }],
      ['exit_check', { token: 'PAXG', sell_usd: 1e12 }],
      ['verify_pot', { pot_address: 'x', reference: 'y', plan: {} }],
      ['explain_limits', { topic: 'secrets' }],
    ] as const) {
      const r = (await client.callTool({ name, arguments: args as Record<string, unknown> })) as CallToolResult;
      expect(r.isError, name).toBe(true);
      expect(JSON.stringify(r.content)).toMatch(/Input validation error/);
    }
    // The server is still up.
    expect((await client.listTools()).tools).toHaveLength(6);
  });
});

describe('an expired snapshot', () => {
  it('every tool refuses with the snapshot time and the limit', async () => {
    const client = await start({ ILEPOT_DATA_DIR: FIXTURE, ILEPOT_MAX_AGE_HOURS: '1' });
    try {
      for (const [name, args] of [...CALLS, ['verify_pot', E2E_POT] as const]) {
        const r = (await client.callTool({ name, arguments: args })) as CallToolResult;
        expect(r.isError, name).toBe(true);
        expect(r.structuredContent).toBeUndefined();
        expect(JSON.stringify(r.content)).toMatch(new RegExp(`generated at ${FIXTURE_TIME.replace(/\./g, '\\.')}, [\\d.]+ hours ago, older than this server's 1-hour limit`));
      }
    } finally {
      await client.close();
    }
  });
});

describe('bad settings', () => {
  it('the server will not start on a non-https data URL or a bad age limit', () => {
    for (const env of [{ ILEPOT_DATA_URL: 'http://example.org/data/' }, { ILEPOT_MAX_AGE_HOURS: 'forever' }]) {
      const r = spawnSync(process.execPath, [SERVER], { env: { ...env, PATH: process.env.PATH }, input: '', encoding: 'utf8', timeout: 20_000 });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/failed to start: ILEPOT_/);
      expect(r.stdout).toBe('');
    }
  });
});
