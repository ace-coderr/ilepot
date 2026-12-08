/**
 * Opt-in live check (not run in CI): the built server reads the DEPLOYED
 * site's snapshot, verifies the public devnet e2e pot on the real devnet RPC,
 * and asks Jupiter for a live quote.
 *
 *   ILEPOT_MCP_LIVE=1 npm run mcp:test -- mcp/test/live.test.ts
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { E2E_POT } from './helpers';

const SERVER = join(import.meta.dirname, '..', 'dist', 'server.js');

describe.skipIf(!process.env.ILEPOT_MCP_LIVE)('live: deployed snapshot, devnet RPC, Jupiter', () => {
  it('answers tools/list and real calls', { timeout: 180_000 }, async () => {
    const client = new Client({ name: 'ilepot-live-check', version: '0' });
    await client.connect(
      new StdioClientTransport({ command: process.execPath, args: [SERVER], env: { ILEPOT_DATA_URL: 'https://ace-coderr.github.io/ilepot/data/' }, stderr: 'ignore' }),
    );
    try {
      expect((await client.listTools()).tools).toHaveLength(6);
      for (const [name, args] of [
        ['data_status', {}],
        ['backtest_cover', { bill_ngn: 1_200_000, months: 12, asset: 'usd-coin' }],
        ['exit_check', { token: 'PAXG', sell_usd: 1000, live_quote: true }],
        ['verify_pot', E2E_POT],
      ] as const) {
        const r = (await client.callTool({ name, arguments: args })) as CallToolResult;
        const text = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('');
        if (process.env.ILEPOT_MCP_PRINT) console.log(`\n===== ${name} ${JSON.stringify(args)}\n${text}\n----- structured\n${JSON.stringify(r.structuredContent, null, 2)}`);
        expect(r.isError, text).toBeFalsy();
      }
    } finally {
      await client.close();
    }
  });
});
