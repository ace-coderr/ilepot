import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import {
  CLUSTERS,
  DEVNET_USDC_MINT,
  base58Decode,
  base58Encode,
  canonicalJson,
  formatUnits,
  isAddress,
  looksKeyed,
  memoFor,
  ngnToBaseUnits,
  parseMemo,
  planCommitment,
  priceMicro,
  rpcUrlFor,
  solanaPayUrl,
  type CommitmentInput,
} from './solana-core';
import { verifyContributions, type ObservedTx, type PotSpec } from './verify';
import { createPot, fundingAssetFor, newReference, potProgress, potSpec } from './pot';
import type { SavedPlan } from './bill';
import { instalmentInstructions } from '../solana/tx';
import { MEMO_PROGRAM_ID, TOKEN_PROGRAM_ID, associatedTokenAddress, transferCheckedIx } from '../solana/token';
import { normalizeParsedTx, type ParsedTxLike } from '../solana/normalize';
import { isRateLimited, pickVerified, rpcFailure, withRateLimitRetry } from '../solana/rpc';

const addr = () => Keypair.generate().publicKey.toBase58();

describe('base58 and addresses', () => {
  it('matches web3.js encoding, including leading zero bytes', () => {
    for (let i = 0; i < 20; i++) {
      const pk = Keypair.generate().publicKey;
      expect(base58Encode(pk.toBytes())).toBe(pk.toBase58());
      expect(base58Decode(pk.toBase58())).toEqual(pk.toBytes());
    }
    expect(base58Encode(new Uint8Array(32))).toBe('11111111111111111111111111111111');
    expect(base58Encode(new Uint8Array([0, 0, 1]))).toBe('112');
  });
  it('validates addresses by decoded length, not shape alone', () => {
    expect(isAddress(DEVNET_USDC_MINT)).toBe(true);
    expect(isAddress(SystemProgram.programId.toBase58())).toBe(true);
    expect(isAddress('0OIl' + 'a'.repeat(40))).toBe(false); // invalid base58 characters
    expect(isAddress('abc')).toBe(false);
    expect(isAddress(base58Encode(new Uint8Array(31).fill(7)))).toBe(false);
  });
});

describe('amounts', () => {
  it('formats base units exactly', () => {
    expect(formatUnits(1_500_000n, 6)).toBe('1.5');
    expect(formatUnits(1n, 9)).toBe('0.000000001');
    expect(formatUnits(2_000_000_000n, 9)).toBe('2');
    expect(formatUnits(0n, 6)).toBe('0');
  });
  it('converts naira to base units, rounding up', () => {
    const p = priceMicro(1364.73); // ₦ per USDC
    expect(p).toBe(1_364_730_000n);
    // ₦160,821 / 1364.73 = 117.8408919…  → 117.840892 USDC (rounded up at 6 dp)
    expect(ngnToBaseUnits(160_821, p, 6)).toBe(117_840_892n);
    // exact division stays exact
    expect(ngnToBaseUnits(2_000, priceMicro(1_000), 6)).toBe(2_000_000n);
    expect(() => ngnToBaseUnits(0, p, 6)).toThrow();
    expect(() => ngnToBaseUnits(1.5, p, 6)).toThrow();
  });
});

describe('canonical JSON and the plan hash', () => {
  const base: CommitmentInput = {
    bill: { label: 'School fees', amountNgn: 2_500_000, dueDate: '2028-09-01', escalation: 0.1 },
    cluster: 'devnet',
    asset: 'usdc',
    mint: DEVNET_USDC_MINT,
    decimals: 6,
    monthlyNgn: 160_821,
    priceMicroNgn: 1_364_730_000n,
    instalmentBaseUnits: 117_839_360n,
    schedule: ['2026-12-07', '2027-01-07'],
    snapshotGeneratedAt: '2026-12-07T10:21:51.342Z',
  };
  it('sorts keys and formats numbers deterministically', () => {
    expect(canonicalJson({ b: 1, a: [3, { d: -0, c: 0.1 }], e: 10n, u: undefined })).toBe('{"a":[3,{"c":0.1,"d":0}],"b":1,"e":"10"}');
    expect(canonicalJson({ x: 1e21, y: 1.0, z: 'é' })).toBe('{"x":1e+21,"y":1,"z":"é"}');
    expect(() => canonicalJson({ a: Number.NaN })).toThrow();
    expect(() => canonicalJson({ a: Infinity })).toThrow();
  });
  it('is stable under key order and hashes the canonical text with sha-256', async () => {
    const reordered = { ...base, schedule: [...base.schedule], bill: { escalation: 0.1, dueDate: '2028-09-01', amountNgn: 2_500_000, label: 'School fees' } };
    const a = await planCommitment(base);
    const b = await planCommitment(reordered as CommitmentInput);
    expect(a.json).toBe(b.json);
    expect(a.hash).toBe(b.hash);
    expect(a.hash).toBe(createHash('sha256').update(a.json, 'utf8').digest('hex'));
    expect(a.json.startsWith('{"asset":"usdc","bill":{"amountNgn":2500000,"dueDate":"2028-09-01","escalation":0.1,"label":"School fees"}')).toBe(true);
  });
  it('changes when any committed field changes', async () => {
    const a = await planCommitment(base);
    for (const change of [{ monthlyNgn: 160_822 }, { instalmentBaseUnits: 117_839_361n }, { cluster: 'mainnet' as const }, { schedule: ['2026-12-08', '2027-01-07'] }]) {
      expect((await planCommitment({ ...base, ...change })).hash).not.toBe(a.hash);
    }
  });
});

describe('memo and Solana Pay URL', () => {
  const hash = 'a'.repeat(16) + 'b'.repeat(48);
  it('builds and parses the instalment memo', () => {
    expect(memoFor(hash, 3)).toBe('ilepot:v1:aaaaaaaaaaaaaaaa:3');
    expect(parseMemo('ilepot:v1:aaaaaaaaaaaaaaaa:12')).toEqual({ prefix: 'aaaaaaaaaaaaaaaa', instalment: 12 });
    expect(parseMemo('ilepot:v1:aaaaaaaaaaaaaaaa:0')).toBeNull();
    expect(parseMemo('ilepot:v2:aaaaaaaaaaaaaaaa:1')).toBeNull();
    expect(parseMemo('ilepot:v1:AAAAAAAAAAAAAAAA:1')).toBeNull();
    expect(() => memoFor('xyz', 1)).toThrow();
    expect(() => memoFor(hash, 0)).toThrow();
  });
  it('builds a transfer-request URL with exact amount, reference and memo', () => {
    const recipient = SystemProgram.programId.toBase58();
    const reference = DEVNET_USDC_MINT;
    const url = solanaPayUrl({
      recipient,
      amountBaseUnits: 117_839_360n,
      decimals: 6,
      splToken: DEVNET_USDC_MINT,
      reference,
      label: 'IléPot',
      message: 'School fees · instalment 1 of 20',
      memo: 'ilepot:v1:aaaaaaaaaaaaaaaa:1',
    });
    expect(url).toBe(
      `solana:${recipient}?amount=117.83936&spl-token=${DEVNET_USDC_MINT}&reference=${reference}&label=Il%C3%A9Pot&message=School%20fees%20%C2%B7%20instalment%201%20of%2020&memo=ilepot%3Av1%3Aaaaaaaaaaaaaaaaa%3A1`,
    );
    const sol = solanaPayUrl({ recipient, amountBaseUnits: 1n, decimals: 9, reference, label: 'x', message: 'y', memo: 'z' });
    expect(sol).toContain('amount=0.000000001&reference=');
    expect(sol).not.toContain('spl-token');
    expect(() => solanaPayUrl({ recipient: 'nope', amountBaseUnits: 1n, decimals: 9, reference, label: '', message: '', memo: '' })).toThrow();
  });
});

describe('RPC URLs', () => {
  it('uses public endpoints and refuses keyed overrides', () => {
    expect(rpcUrlFor('devnet')).toBe(CLUSTERS.devnet.publicRpc);
    expect(rpcUrlFor('mainnet', 'https://rpc.example.org')).toBe('https://rpc.example.org');
    // Fake, made-up keys: test fixtures for the keyed-URL guard.
    for (const keyed of [
      'https://mainnet.helius-rpc.com/?api-key=abc', // scan:secrets-ignore (fixture)
      'https://solana-mainnet.g.alchemy.com/v2/abcdefghijklmnopqrstuvwxyz012345', // scan:secrets-ignore (fixture)
      'https://x.solana-mainnet.quiknode.pro/0123456789abcdef0123456789abcdef/', // scan:secrets-ignore (fixture)
      'https://user:pass@rpc.example.org', // scan:secrets-ignore (fixture)
    ]) {
      expect(looksKeyed(keyed)).toBe(true);
      expect(rpcUrlFor('mainnet', keyed)).toBe(CLUSTERS.mainnet.publicRpc);
    }
    expect(rpcUrlFor('devnet', 'http://insecure.example.org')).toBe(CLUSTERS.devnet.publicRpc);
  });
});

describe('RPC failure messages', () => {
  it('says plainly when the public RPC refuses browsers or rate-limits', () => {
    expect(rpcFailure('403 : {"jsonrpc":"2.0","error":{"code": 403, "message":"Access forbidden"}}')).toBe('HTTP 403: it refuses requests from web pages');
    expect(rpcFailure('429 Too Many Requests')).toBe('HTTP 429: rate-limited');
    expect(rpcFailure('TypeError: Failed to fetch')).toBe('network error or blocked by the browser');
  });
});

describe('rate-limit retry', () => {
  it('recognises the public RPC rate-limit answers', () => {
    expect(isRateLimited('failed to get transactions: Too many requests for a specific RPC call')).toBe(true);
    expect(isRateLimited('429 Too Many Requests')).toBe(true);
    expect(isRateLimited('403 Access forbidden')).toBe(false);
  });
  it('retries only rate limits, then succeeds or gives up', async () => {
    let calls = 0;
    const flaky = () => (++calls < 3 ? Promise.reject(new Error('Too many requests for a specific RPC call')) : Promise.resolve('ok'));
    await expect(withRateLimitRetry(flaky, [0, 0, 0])).resolves.toBe('ok');
    expect(calls).toBe(3);
    let other = 0;
    await expect(withRateLimitRetry(() => (other++, Promise.reject(new Error('403 forbidden'))), [0, 0])).rejects.toThrow('403');
    expect(other).toBe(1); // not retried
    await expect(withRateLimitRetry(() => Promise.reject(new Error('429')), [0, 0])).rejects.toThrow('429'); // gives up
  });
});

describe('balances by verified mint', () => {
  const acct = (mint: string, amount: string, decimals = 6) => ({ parsed: { info: { mint, tokenAmount: { amount, decimals } } } });
  it('counts verified mints only; a lookalike with the same symbol is ignored, never counted', () => {
    const lookalike = addr(); // e.g. a token named "USDC" with another mint
    const r = pickVerified(
      [acct(DEVNET_USDC_MINT, '1500000'), acct(lookalike, '999000000'), acct(DEVNET_USDC_MINT, '500000'), acct(addr(), '0')],
      [{ mint: DEVNET_USDC_MINT }],
    );
    expect(r.tokens).toEqual([{ mint: DEVNET_USDC_MINT, decimals: 6, amount: 2_000_000n }]);
    expect(r.ignored).toBe(1); // the empty unknown account is not even mentioned
  });
});

describe('instalment instructions', () => {
  it('encodes TransferChecked as [12, u64 LE amount, decimals]', () => {
    const k = () => Keypair.generate().publicKey;
    const ix = transferCheckedIx(k(), k(), k(), k(), 0x0102030405n, 6);
    expect([...ix.data]).toEqual([12, 5, 4, 3, 2, 1, 0, 0, 0, 6]);
    expect(ix.keys.map((x) => [x.isSigner, x.isWritable])).toEqual([
      [false, true],
      [false, false],
      [false, true],
      [true, false],
    ]);
  });
  it('puts the memo first and the reference read-only on the transfer (SOL and SPL)', () => {
    const payer = Keypair.generate().publicKey;
    const pot = Keypair.generate().publicKey;
    const reference = Keypair.generate().publicKey;
    const sol = instalmentInstructions({ payer, pot, reference, memo: 'm', amount: 5n, mint: null, decimals: 9 });
    expect(sol[0]!.programId.equals(MEMO_PROGRAM_ID)).toBe(true);
    expect(Buffer.from(sol[0]!.data).toString()).toBe('m');
    const t = sol.at(-1)!;
    expect(t.programId.equals(SystemProgram.programId)).toBe(true);
    expect(t.keys.at(-1)).toEqual({ pubkey: reference, isSigner: false, isWritable: false });

    const mint = new PublicKey(DEVNET_USDC_MINT);
    const spl = instalmentInstructions({ payer, pot, reference, memo: 'm', amount: 5n, mint, decimals: 6 });
    expect(spl).toHaveLength(3);
    const transfer = spl[2]!;
    expect(transfer.programId.equals(TOKEN_PROGRAM_ID)).toBe(true);
    expect(transfer.keys[2]!.pubkey.equals(associatedTokenAddress(pot, mint))).toBe(true);
    expect(transfer.keys.at(-1)).toEqual({ pubkey: reference, isSigner: false, isWritable: false });
  });
});

// ---------- normalizer ----------

const DEV = CLUSTERS.devnet.genesisHash;

function parsedSol(opts: { sig: string; from: string; to: string; lamports: number; memo?: string; reference?: string; err?: unknown }): ParsedTxLike {
  return {
    slot: 100,
    blockTime: 1_765_000_000,
    meta: { err: opts.err ?? null, preTokenBalances: [], postTokenBalances: [], innerInstructions: [] },
    transaction: {
      signatures: [opts.sig],
      message: {
        accountKeys: [opts.from, opts.to, ...(opts.reference ? [opts.reference] : []), MEMO_PROGRAM_ID.toBase58(), SystemProgram.programId.toBase58()].map((pubkey) => ({ pubkey })),
        instructions: [
          ...(opts.memo ? [{ program: 'spl-memo', programId: MEMO_PROGRAM_ID.toBase58(), parsed: opts.memo }] : []),
          {
            program: 'system',
            programId: SystemProgram.programId.toBase58(),
            parsed: { type: 'transfer', info: { source: opts.from, destination: opts.to, lamports: opts.lamports } },
          },
        ],
      },
    },
  };
}

describe('normalizeParsedTx', () => {
  it('reads SOL transfers, memos and account keys', () => {
    const [from, to, ref] = [addr(), addr(), addr()];
    const o = normalizeParsedTx(parsedSol({ sig: 's1', from, to, lamports: 42, memo: 'hello', reference: ref }), DEV);
    expect(o).toMatchObject({ signature: 's1', ok: true, memos: ['hello'], transfers: [{ mint: null, to, amount: 42n }] });
    expect(o.accountKeys).toContain(ref);
  });
  it('resolves SPL recipients to the token account owner and reads inner instructions', () => {
    const [owner, potOwner, srcAta, dstAta, mint] = [addr(), addr(), addr(), addr(), addr()];
    const tx: ParsedTxLike = {
      slot: 7,
      meta: {
        err: null,
        preTokenBalances: [{ accountIndex: 1, mint, owner }],
        postTokenBalances: [
          { accountIndex: 1, mint, owner },
          { accountIndex: 2, mint, owner: potOwner },
        ],
        innerInstructions: [
          {
            instructions: [
              { program: 'spl-token', programId: TOKEN_PROGRAM_ID.toBase58(), parsed: { type: 'transfer', info: { source: srcAta, destination: dstAta, amount: '900' } } },
            ],
          },
        ],
      },
      transaction: {
        signatures: ['s2'],
        message: {
          accountKeys: [owner, srcAta, dstAta, mint].map((pubkey) => ({ pubkey })),
          instructions: [
            {
              program: 'spl-token',
              programId: TOKEN_PROGRAM_ID.toBase58(),
              parsed: { type: 'transferChecked', info: { source: srcAta, mint, destination: dstAta, tokenAmount: { amount: '1000', decimals: 6 } } },
            },
          ],
        },
      },
    };
    const o = normalizeParsedTx(tx, DEV);
    expect(o.transfers).toEqual([
      { mint, to: potOwner, amount: 1000n },
      { mint, to: potOwner, amount: 900n },
    ]);
  });
  it('marks failed transactions', () => {
    const o = normalizeParsedTx(parsedSol({ sig: 's3', from: addr(), to: addr(), lamports: 1, err: { InstructionError: [0, 'Custom'] } }), DEV);
    expect(o.ok).toBe(false);
    expect(o.errorText).toContain('InstructionError');
  });
});

// ---------- verifier ----------

describe('verifyContributions', () => {
  const pot = addr();
  const reference = addr();
  const mint = DEVNET_USDC_MINT;
  const planHash = '0123456789abcdef' + 'f'.repeat(48);
  const spec: PotSpec = { cluster: 'devnet', mint, decimals: 6, potAddress: pot, reference, planHash, instalments: 3, instalmentBaseUnits: 1_000_000n };
  let n = 0;
  const tx = (over: Partial<ObservedTx> = {}): ObservedTx => ({
    signature: `sig${++n}`,
    genesisHash: DEV,
    slot: n,
    blockTime: null,
    ok: true,
    accountKeys: [addr(), pot, reference],
    memos: ['ilepot:v1:0123456789abcdef:1'],
    transfers: [{ mint, to: pot, amount: 1_000_000n }],
    ...over,
  });

  it('accepts a correct instalment and records exact amounts', () => {
    const v = verifyContributions(spec, [tx({ transfers: [{ mint, to: pot, amount: 1_000_007n }] })]);
    expect(v.unmatched).toEqual([]);
    expect(v.funded).toEqual([1]);
    expect(v.contributions[0]).toMatchObject({ amount: 1_000_007n, over: 7n });
  });

  const cases: Array<[string, Partial<ObservedTx>, RegExp]> = [
    ['wrong amount', { transfers: [{ mint, to: pot, amount: 999_999n }] }, /Underpaid: received 0\.999999.*short 0\.000001.*exact 1 token units/],
    ['wrong recipient', { transfers: [{ mint, to: addr(), amount: 1_000_000n }] }, /Wrong recipient/],
    ['wrong mint (lookalike token)', { transfers: [{ mint: addr(), to: pot, amount: 1_000_000n }] }, /Wrong asset/],
    ['SOL instead of the token', { transfers: [{ mint: null, to: pot, amount: 1_000_000n }] }, /Wrong asset: paid SOL/],
    ['missing memo', { memos: [] }, /No memo/],
    ['foreign memo', { memos: ['thanks'] }, /not an IléPot instalment memo/],
    ['memo from a different plan', { memos: ['ilepot:v1:ffffffffffffffff:1'] }, /different plan/],
    ['instalment out of range', { memos: ['ilepot:v1:0123456789abcdef:4'] }, /plan has 3/],
    ['two IléPot memos', { memos: ['ilepot:v1:0123456789abcdef:1', 'ilepot:v1:0123456789abcdef:2'] }, /More than one/],
    ['missing reference', { accountKeys: [addr(), pot] }, /reference key is not/],
    ['failed transaction', { ok: false, errorText: '{"InstructionError":[1,"Custom"]}' }, /failed on-chain/],
    ['wrong cluster', { genesisHash: CLUSTERS.mainnet.genesisHash }, /Wrong cluster/],
    ['no transfer at all', { transfers: [] }, /No transfer to the pot/],
  ];
  for (const [name, over, reason] of cases) {
    it(`rejects ${name} with a reason`, () => {
      const v = verifyContributions(spec, [tx(over)]);
      expect(v.funded).toEqual([]);
      expect(v.unmatched).toHaveLength(1);
      expect(v.unmatched[0]!.reason).toMatch(reason);
    });
  }

  it('flags an underpayment with the exact shortfall', () => {
    const v = verifyContributions(spec, [tx({ transfers: [{ mint, to: pot, amount: 400_000n }] })]);
    expect(v.unmatched[0]).toMatchObject({ shortfall: 600_000n, instalment: 1 });
  });

  it('counts a duplicate signature once', () => {
    const t = tx();
    const v = verifyContributions(spec, [t, t, { ...t }]);
    expect(v.funded).toEqual([1]);
    expect(v.unmatched.map((u) => u.reason)).toEqual([expect.stringMatching(/Duplicate/), expect.stringMatching(/Duplicate/)]);
  });

  it('counts each instalment once, keeping the earliest payment', () => {
    const first = tx();
    const second = tx();
    const v = verifyContributions(spec, [second, first]);
    expect(v.contributions).toHaveLength(1);
    expect(v.contributions[0]!.signature).toBe(first.signature);
    expect(v.unmatched[0]!.reason).toMatch(/already funded/);
  });

  it('rejects a payment that reuses this reference with another plan’s memo', () => {
    const v = verifyContributions(spec, [tx({ memos: ['ilepot:v1:aaaaaaaaaaaaaaaa:1'] })]);
    expect(v.unmatched[0]!.reason).toMatch(/different plan/);
  });

  it('sums several transfers of the right mint to the pot within one transaction', () => {
    const v = verifyContributions(spec, [
      tx({ memos: ['ilepot:v1:0123456789abcdef:2'], transfers: [{ mint, to: pot, amount: 600_000n }, { mint, to: pot, amount: 400_000n }] }),
    ]);
    expect(v.funded).toEqual([2]);
  });

  it('verifies native SOL pots', () => {
    const solSpec: PotSpec = { ...spec, mint: null, decimals: 9, instalmentBaseUnits: 50_000_000n };
    const ok = verifyContributions(solSpec, [tx({ transfers: [{ mint: null, to: pot, amount: 50_000_000n }] })]);
    expect(ok.funded).toEqual([1]);
    const wrong = verifyContributions(solSpec, [tx({ transfers: [{ mint, to: pot, amount: 50_000_000n }] })]);
    expect(wrong.unmatched[0]!.reason).toMatch(/Wrong asset/);
  });

  it('marks a payment from the pot address to itself as a self-transfer (counted, never hidden)', () => {
    const v = verifyContributions(spec, [tx({ accountKeys: [pot, reference] })]);
    expect(v.funded).toEqual([1]);
    expect(v.contributions[0]!.selfTransfer).toBe(true);
    const other = verifyContributions(spec, [tx()]);
    expect(other.contributions[0]!.selfTransfer).toBe(false);
  });
});

describe('pots', () => {
  const plan: SavedPlan = {
    id: 'plan-1',
    bill: { id: 'b', label: 'Rent', amountNgn: 36_000, dueDate: '2027-12-01', escalation: 0, createdAt: '2026-12-07T00:00:00Z' },
    asset: 'usd-coin',
    assetLabel: 'USDC',
    startDate: '2026-12-07',
    months: 3,
    monthlyNgn: 12_000,
    targetCoverRate: 0.9,
    coverRate: 0.95,
    windows: 100,
    independentYears: 4,
    includeSingleSource: false,
    savedAt: '2026-12-07T00:00:00Z',
  };
  const input = { plan, cluster: 'devnet' as const, asset: 'usdc' as const, ngnPerToken: 1364.73, snapshotGeneratedAt: '2026-12-07T06:00:00Z', mainnetUsdcMint: null };

  it('only USDC and SOL plans can be funded; gold and cash say why not', () => {
    expect(fundingAssetFor('usd-coin')).toEqual({ asset: 'usdc', coinId: 'usd-coin' });
    expect(fundingAssetFor('solana')).toEqual({ asset: 'sol', coinId: 'solana' });
    expect(fundingAssetFor('pax-gold')).toMatchObject({ asset: null, reason: expect.stringMatching(/mainnet-only/) });
    expect(fundingAssetFor('ngn-cash')).toMatchObject({ asset: null, reason: expect.stringMatching(/off-chain/) });
  });

  it('creates a devnet USDC pot with Circle’s devnet mint and a stable commitment', async () => {
    const a = await createPot(input);
    const b = await createPot(input);
    expect(a.mint).toBe(DEVNET_USDC_MINT);
    expect(a.instalmentBaseUnits).toBe(ngnToBaseUnits(12_000, priceMicro(1364.73), 6).toString());
    expect(a.schedule).toEqual(['2026-12-07', '2027-01-07', '2027-02-07']);
    expect(a.hash).toBe(b.hash); // same plan, same hash
    expect(a.reference).not.toBe(b.reference); // fresh reference per pot
    expect(createHash('sha256').update(a.commitmentJson).digest('hex')).toBe(a.hash);
    expect(potSpec(a)).toBeNull(); // no pot address yet
    const c = await createPot({ ...input, potAddress: 'not-an-address' });
    expect(c.potAddress).toBeNull();
  });

  it('reference keys are 32 random bytes in base58', () => {
    const r = newReference();
    expect(isAddress(r)).toBe(true);
    expect(base58Decode(r)).toHaveLength(32);
    expect(newReference((b) => b.fill(7))).toBe(base58Encode(new Uint8Array(32).fill(7)));
  });

  it('progress comes from verified instalments only', () => {
    const p = { schedule: ['2026-11-01', '2026-12-01', '2027-01-01'], instalmentBaseUnits: '5' };
    const none = potProgress(p, null, '2026-12-07');
    expect(none.fundedCount).toBe(0);
    expect(none.next).toEqual({ n: 1, date: '2026-11-01', overdue: true });
    expect(none.scheduledUnits).toBe(15n);
    const some = potProgress(p, { funded: [1, 3] }, '2026-12-07');
    expect(some.rows.map((r) => r.funded)).toEqual([true, false, true]);
    expect(some.next).toEqual({ n: 2, date: '2026-12-01', overdue: true });
    expect(potProgress(p, { funded: [1, 2, 3] }, '2026-12-07').next).toBeNull();
  });
});
