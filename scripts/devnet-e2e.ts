/**
 * Devnet end-to-end proof for IléPot pots.
 *
 *   npm run devnet:e2e
 *
 * Generates throwaway keypairs IN MEMORY (nothing is written to disk), asks
 * the public devnet faucet for test SOL, then sends real devnet transactions
 * built by the app's own instalment builder and checks them with the app's
 * own on-chain verifier: one correct instalment, the negative cases (wrong
 * amount, wrong recipient, wrong mint, a failed transaction), an SPL-token
 * instalment, a cross-cluster check and a duplicate-signature check. Results
 * (real signatures and explorer links only) go to docs/devnet-proof.md.
 *
 * Devnet SOL and the test token minted here have no value.
 * If the faucet is rate-limited the script says so and exits without writing
 * a proof. Set E2E_WAIT_SECONDS to keep polling while you fund the printed
 * throwaway address from https://faucet.solana.com.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
  type Connection,
} from '@solana/web3.js';
import {
  CLUSTERS,
  explorerAddress,
  explorerTx,
  formatUnits,
  memoFor,
  ngnToBaseUnits,
  planCommitment,
  priceMicro,
  type CommitmentInput,
} from '../src/lib/solana-core';
import { verifyContributions, type PotSpec, type Verification } from '../src/lib/verify';
import { contributionDates } from '../src/lib/bill';
import { checkCluster, connectionFor, verifyPot } from '../src/solana/rpc';
import { buildInstalmentTransaction, instalmentInstructions } from '../src/solana/tx';
import { MINT_SIZE, TOKEN_PROGRAM_ID, associatedTokenAddress, createAtaIdempotentIx, initializeMint2Ix, mintToIx } from '../src/solana/token';
import { normalizeParsedTx, type ParsedTxLike } from '../src/solana/normalize';

const ROOT = join(import.meta.dirname, '..');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const today = new Date().toISOString().slice(0, 10);

interface Step {
  name: string;
  expect: string;
  signature?: string;
  result?: string;
}
const steps: Step[] = [];

/** Set when the RPC answers 410: its faucet is closed, not merely rate-limited. */
let faucetClosed = false;

async function airdrop(conn: Connection, to: PublicKey): Promise<boolean> {
  const amounts = [1, 0.5];
  for (const sol of amounts) {
    if (faucetClosed) break;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const sig = await conn.requestAirdrop(to, sol * LAMPORTS_PER_SOL);
        const bh = await conn.getLatestBlockhash('confirmed');
        await conn.confirmTransaction({ signature: sig, ...bh }, 'confirmed');
        console.log(`airdrop ok: ${sol} devnet SOL (${sig})`);
        steps.push({ name: 'Faucet airdrop to the throwaway payer', expect: `${sol} devnet SOL`, signature: sig, result: 'confirmed' });
        return true;
      } catch (e) {
        const msg = (e as Error).message;
        console.log(`airdrop ${sol} SOL attempt ${attempt} failed: ${msg.slice(0, 160)}`);
        if (/\b410\b|faucet is closed/i.test(msg)) {
          faucetClosed = true;
          console.log('The public devnet RPC faucet is closed (HTTP 410). Retrying will not help; it needs funding by hand.');
          break;
        }
        if (/429|rate|limit|faucet has run dry|airdrop/i.test(msg)) await sleep(4000 * attempt);
        else await sleep(1500);
      }
    }
  }
  return false;
}

async function waitForFunds(conn: Connection, who: PublicKey, seconds: number): Promise<boolean> {
  const until = Date.now() + seconds * 1000;
  let errors = 0;
  while (Date.now() < until) {
    try {
      if ((await conn.getBalance(who, 'confirmed')) >= 0.2 * LAMPORTS_PER_SOL) return true;
      errors = 0;
    } catch (e) {
      // A dropped connection must not end the wait: the payer's key exists only in this process.
      errors++;
      console.log(`balance check failed (${(e as Error).message.slice(0, 80)}); still waiting…`);
      if (errors >= 60) throw new Error('devnet RPC unreachable for about 5 minutes while waiting for funds');
    }
    await sleep(5000);
  }
  return false;
}

async function send(conn: Connection, tx: Transaction, signers: Keypair[], opts: { skipPreflight?: boolean } = {}) {
  const sig = await sendAndConfirmTransaction(conn, tx, signers, { commitment: 'confirmed', skipPreflight: opts.skipPreflight });
  // Printed as soon as it lands, so a later crash still leaves a record of what is on-chain.
  console.log(`sent ${sig}`);
  return sig;
}

/**
 * Verifies until the expected number of transactions is visible. Rate limits
 * and network errors are waited out (for about 4 minutes), never fatal: by
 * now the transactions are on-chain and the payer key exists only here.
 */
async function verifyUntil(spec: PotSpec, expectCount: number): Promise<Verification & { checked: number }> {
  let last: (Verification & { checked: number }) | null = null;
  for (let i = 0; i < 24; i++) {
    try {
      last = await verifyPot(spec);
      if (last.checked >= expectCount) return last;
    } catch (e) {
      console.log(`verify attempt ${i + 1} failed (${(e as Error).message.slice(0, 100)}); retrying…`);
    }
    await sleep(10_000);
  }
  if (last) return last;
  throw new Error('could not read the transactions back from the devnet RPC for about 4 minutes');
}

async function main() {
  const conn = connectionFor('devnet');
  const genesis = await checkCluster('devnet');
  console.log(`devnet reachable, genesis ${genesis}`);

  const payer = Keypair.generate();
  const pot = Keypair.generate().publicKey;
  const stranger = Keypair.generate().publicKey;
  console.log(`throwaway payer (in memory only): ${payer.publicKey.toBase58()}`);

  if (!(await airdrop(conn, payer.publicKey))) {
    const wait = Number(process.env.E2E_WAIT_SECONDS ?? 0);
    if (wait > 0) {
      console.log(`Faucet refused. Fund ${payer.publicKey.toBase58()} with ≥0.2 devnet SOL at https://faucet.solana.com within ${wait}s…`);
      if (!(await waitForFunds(conn, payer.publicKey, wait))) throw new Error('FAUCET: no devnet SOL arrived in time. Nothing was written.');
      steps.push({ name: 'Throwaway payer funded by hand from faucet.solana.com', expect: '≥ 0.2 devnet SOL', result: 'balance confirmed' });
    } else {
      throw new Error(
        (faucetClosed
          ? 'FAUCET: the public devnet RPC faucet is closed (HTTP 410), so the script cannot fund itself. No proof was written. '
          : 'FAUCET: the public devnet faucet refused or rate-limited every airdrop. No proof was written. ') +
          'Run with E2E_WAIT_SECONDS=1800 and, while it waits, send ≥0.2 devnet SOL to the printed throwaway address ' +
          '(from https://faucet.solana.com or from your own devnet wallet).',
      );
    }
  }

  // ----- the plan and its commitment (SOL pot, real snapshot price) -----
  const prices = JSON.parse(readFileSync(join(ROOT, 'data/live/prices.json'), 'utf8')) as {
    generatedAt: string;
    prices: Record<string, { ngn: number }>;
  };
  const solNgn = prices.prices.solana?.ngn;
  if (!solNgn) throw new Error('data/live/prices.json has no SOL price. Run npm run fetch:live first.');
  const monthlyNgn = 3_000;
  const months = 2;
  const pm = priceMicro(solNgn);
  const instalment = ngnToBaseUnits(monthlyNgn, pm, 9);
  const reference = Keypair.generate().publicKey;
  const commitmentInput: CommitmentInput = {
    bill: { label: 'devnet e2e bill', amountNgn: monthlyNgn * months, dueDate: contributionDates(today, months + 1).at(-1)!, escalation: 0 },
    cluster: 'devnet',
    asset: 'sol',
    mint: null,
    decimals: 9,
    monthlyNgn,
    priceMicroNgn: pm,
    instalmentBaseUnits: instalment,
    schedule: contributionDates(today, months),
    snapshotGeneratedAt: prices.generatedAt,
  };
  const commitment = await planCommitment(commitmentInput);
  const spec: PotSpec = {
    cluster: 'devnet',
    mint: null,
    decimals: 9,
    potAddress: pot.toBase58(),
    reference: reference.toBase58(),
    planHash: commitment.hash,
    instalments: months,
    instalmentBaseUnits: instalment,
  };
  console.log(`plan hash ${commitment.hash}; instalment ${formatUnits(instalment, 9)} SOL (₦${monthlyNgn} at ₦${solNgn}/SOL)`);

  const sendInstalment = async (o: { n: number; amount: bigint; to: PublicKey; mint?: PublicKey | null; decimals?: number; skipPreflight?: boolean }) => {
    const { tx } = await buildInstalmentTransaction(conn, {
      payer: payer.publicKey,
      pot: o.to,
      reference,
      memo: memoFor(commitment.hash, o.n),
      amount: o.amount,
      mint: o.mint ?? null,
      decimals: o.decimals ?? 9,
    });
    return send(conn, tx, [payer], { skipPreflight: o.skipPreflight });
  };

  // 1. correct instalment
  steps.push({ name: 'Instalment 1, correct amount, pot address, memo and reference', expect: 'accepted', signature: await sendInstalment({ n: 1, amount: instalment, to: pot }) });
  // 2. wrong amount (1,000 lamports short)
  steps.push({ name: 'Instalment 2, 1,000 lamports short', expect: 'unmatched: underpaid', signature: await sendInstalment({ n: 2, amount: instalment - 1000n, to: pot }) });
  // 3. wrong recipient
  steps.push({ name: 'Instalment 2 sent to a different address', expect: 'unmatched: wrong recipient', signature: await sendInstalment({ n: 2, amount: instalment, to: stranger }) });

  // 4. wrong mint: a fresh test token (no value) instead of SOL
  const mintKp = Keypair.generate();
  const rent = await conn.getMinimumBalanceForRentExemption(MINT_SIZE);
  const payerAta = associatedTokenAddress(payer.publicKey, mintKp.publicKey);
  const setup = new Transaction().add(
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: mintKp.publicKey, lamports: rent, space: MINT_SIZE, programId: TOKEN_PROGRAM_ID }),
    initializeMint2Ix(mintKp.publicKey, 6, payer.publicKey),
    createAtaIdempotentIx(payer.publicKey, payerAta, payer.publicKey, mintKp.publicKey),
    mintToIx(mintKp.publicKey, payerAta, payer.publicKey, 10_000_000n),
  );
  steps.push({ name: 'Create a test SPL mint (6 decimals, no value) and mint 10 units to the payer', expect: 'confirmed', signature: await send(conn, setup, [payer, mintKp]), result: 'confirmed' });
  steps.push({
    name: 'Instalment 2 paid in the test token instead of SOL',
    expect: 'unmatched: wrong asset',
    signature: await sendInstalment({ n: 2, amount: 1_000_000n, to: pot, mint: mintKp.publicKey, decimals: 6 }),
  });

  // 5. a failed transaction carrying the reference and a valid memo (more tokens than the payer holds)
  const failing = await buildInstalmentTransaction(conn, {
    payer: payer.publicKey,
    pot,
    reference,
    memo: memoFor(commitment.hash, 2),
    amount: 999_000_000n,
    mint: mintKp.publicKey,
    decimals: 6,
  });
  failing.tx.sign(payer);
  const failedSig = await conn.sendRawTransaction(failing.tx.serialize(), { skipPreflight: true });
  await conn.confirmTransaction({ signature: failedSig, blockhash: failing.blockhash, lastValidBlockHeight: failing.lastValidBlockHeight }, 'confirmed').catch(() => undefined);
  steps.push({ name: 'Instalment 2 that fails on-chain (insufficient token balance), sent with preflight skipped', expect: 'unmatched: failed', signature: failedSig });

  // ----- verify the SOL pot from the chain -----
  const v = await verifyUntil(spec, 5);
  const reasonFor = (sig?: string) => {
    if (!sig) return '';
    const c = v.contributions.find((x) => x.signature === sig);
    if (c) return `accepted as instalment ${c.instalment} (${formatUnits(c.amount, 9)} SOL)`;
    const u = v.unmatched.find((x) => x.signature === sig);
    return u ? `unmatched: ${u.reason}` : 'not found by reference';
  };
  for (const s of steps) if (!s.result) s.result = reasonFor(s.signature);

  // ----- cross-cluster and duplicate checks on the same real transactions -----
  const sigs = (await conn.getSignaturesForAddress(reference, { limit: 100 }, 'confirmed')).map((s) => s.signature);
  const parsed = await conn.getParsedTransactions(sigs, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
  const observed = parsed.filter((p) => p !== null).map((p) => normalizeParsedTx(p as unknown as ParsedTxLike, genesis));
  const asMainnet = verifyContributions({ ...spec, cluster: 'mainnet' }, observed);
  const dup = verifyContributions(spec, [...observed, ...observed]);

  // ----- an SPL-token pot (the USDC code path, with the test mint standing in for USDC) -----
  const tokenRef = Keypair.generate().publicKey;
  const tokenCommit = await planCommitment({ ...commitmentInput, asset: 'usdc', mint: mintKp.publicKey.toBase58(), decimals: 6, instalmentBaseUnits: 2_000_000n });
  const tokenSpec: PotSpec = { ...spec, mint: mintKp.publicKey.toBase58(), decimals: 6, reference: tokenRef.toBase58(), planHash: tokenCommit.hash, instalmentBaseUnits: 2_000_000n };
  const tokenTx = new Transaction();
  const latest = await conn.getLatestBlockhash('confirmed');
  tokenTx.recentBlockhash = latest.blockhash;
  tokenTx.feePayer = payer.publicKey;
  tokenTx.add(
    ...instalmentInstructions({ payer: payer.publicKey, pot, reference: tokenRef, memo: memoFor(tokenCommit.hash, 1), amount: 2_000_000n, mint: mintKp.publicKey, decimals: 6 }),
  );
  const tokenSig = await send(conn, tokenTx, [payer]);
  const tv = await verifyUntil(tokenSpec, 1);

  // ----- report -----
  const solOk = v.funded.join(',') === '1' && v.unmatched.length === 4;
  const tokenOk = tv.funded.join(',') === '1' && tv.unmatched.length === 0;
  const crossOk = asMainnet.funded.length === 0 && asMainnet.unmatched.every((u) => /Wrong cluster/.test(u.reason));
  const dupOk = dup.funded.join(',') === '1' && dup.unmatched.filter((u) => /Duplicate/.test(u.reason)).length === observed.length;

  const row = (s: Step) => `| ${s.name} | ${s.expect} | ${s.signature ? `[\`${s.signature.slice(0, 16)}…\`](${explorerTx(s.signature, 'devnet')})` : '—'} | ${s.result ?? ''} |`;
  const md = `# Devnet proof

Generated ${new Date().toISOString()} by \`npm run devnet:e2e\` against \`${CLUSTERS.devnet.publicRpc}\`
(genesis \`${genesis}\`). Every signature below is a real devnet transaction; follow the links to check them.
Devnet SOL and the test token have **no value**. The payer, pot and reference keypairs were generated in memory
for this run and discarded: no private key was written anywhere.

## The plan

* Plan hash (sha-256 of the canonical plan JSON): \`${commitment.hash}\`
* Instalment: **${formatUnits(instalment, 9)} SOL** = ₦${monthlyNgn.toLocaleString('en-US')} at ₦${solNgn.toLocaleString('en-US')} per SOL
  (CoinGecko snapshot ${prices.generatedAt}), ${months} instalments
* Pot address: [\`${pot.toBase58()}\`](${explorerAddress(pot.toBase58(), 'devnet')})
* Reference key: [\`${reference.toBase58()}\`](${explorerAddress(reference.toBase58(), 'devnet')})

## Transactions and what the verifier decided

The verifier fetched every transaction that touched the reference key (\`getSignaturesForAddress\`) and checked
each one with the same code the Pot page runs.

| Step | Expected | Signature | Verifier result (from the chain) |
|---|---|---|---|
${steps.map(row).join('\n')}

Verifier summary for the SOL pot: funded instalments **[${v.funded.join(', ')}]**, ${v.unmatched.length} unmatched,
${v.checked} transactions checked. ${solOk ? '**As expected.**' : '**UNEXPECTED: see the table.**'}

## SPL token path

A second pot with a test SPL mint standing in for USDC (devnet has no gold tokens, and devnet USDC comes only from
Circle's faucet), so the token builder (associated token account creation, \`TransferChecked\`, reference, memo) and
the token side of the verifier run on-chain:

| Step | Signature | Verifier result |
|---|---|---|
| Token instalment 1 of 2.000000 test units | [\`${tokenSig.slice(0, 16)}…\`](${explorerTx(tokenSig, 'devnet')}) | ${tv.contributions[0] ? `accepted as instalment ${tv.contributions[0].instalment} (${formatUnits(tv.contributions[0].amount, 6)} units)` : `NOT accepted: ${tv.unmatched.map((u) => u.reason).join('; ')}`} |

${tokenOk ? '**As expected.**' : '**UNEXPECTED.**'}

## Cross-cluster and replay checks (same real transactions)

* The ${observed.length} devnet transactions verified against a **mainnet** pot spec: ${asMainnet.funded.length} accepted,
  ${asMainnet.unmatched.length} rejected as "Wrong cluster". ${crossOk ? '**As expected.**' : '**UNEXPECTED.**'}
* The same ${observed.length} transactions fed to the verifier twice: funded [${dup.funded.join(', ')}],
  ${dup.unmatched.filter((u) => /Duplicate/.test(u.reason)).length} duplicates ignored. ${dupOk ? '**As expected.**' : '**UNEXPECTED.**'}

## Not covered here

* **Devnet USDC.** Circle's devnet USDC mint (\`4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU\`, see
  [devnet-mints.md](devnet-mints.md)) can only be obtained from Circle's faucet, which needs a person. The USDC pot
  uses exactly the token path proven above with a different mint.
* **Wallet signing.** This script signs with an in-memory keypair. In the app the same transaction is signed by a
  Wallet Standard wallet.
`;
  writeFileSync(join(ROOT, 'docs/devnet-proof.md'), md);
  console.log(md);
  if (!(solOk && tokenOk && crossOk && dupOk)) {
    console.error('devnet:e2e finished with UNEXPECTED results (see docs/devnet-proof.md).');
    process.exit(1);
  }
  console.log('devnet:e2e ok');
}

main().catch((e: Error) => {
  console.error(`devnet:e2e failed: ${e.message}`);
  process.exit(1);
});
