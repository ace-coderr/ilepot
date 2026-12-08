/**
 * Wallet Standard: discover installed Solana wallets, connect, follow account
 * changes, disconnect, and sign. No wallet adapter library; nothing about the
 * wallet is persisted, and addresses are never logged.
 */
import { getWallets } from '@wallet-standard/app';
import type { Wallet, WalletAccount } from '@wallet-standard/base';
import {
  StandardConnect,
  StandardDisconnect,
  StandardEvents,
  type StandardConnectFeature,
  type StandardDisconnectFeature,
  type StandardEventsFeature,
} from '@wallet-standard/features';
import {
  SolanaSignAndSendTransaction,
  SolanaSignTransaction,
  type SolanaSignAndSendTransactionFeature,
  type SolanaSignTransactionFeature,
} from '@solana/wallet-standard-features';
import type { Transaction } from '@solana/web3.js';
import { base58Encode, CLUSTERS, type ClusterId } from '../lib/solana-core';
import { connectionFor } from './rpc';

export interface WalletInfo {
  name: string;
  icon: string;
  chains: string[];
}

function isSolanaWallet(w: Wallet): boolean {
  const f = w.features as Record<string, unknown>;
  return (
    StandardConnect in f &&
    (SolanaSignTransaction in f || SolanaSignAndSendTransaction in f) &&
    w.chains.some((c) => c.startsWith('solana:'))
  );
}

let registry: ReturnType<typeof getWallets> | null = null;
function wallets() {
  registry ??= getWallets();
  return registry;
}

export function listWallets(): WalletInfo[] {
  return wallets()
    .get()
    .filter(isSolanaWallet)
    .map((w) => ({ name: w.name, icon: w.icon, chains: [...w.chains] }));
}

/** Calls `cb` whenever a wallet registers or unregisters. Returns an unsubscribe function. */
export function onWalletsChanged(cb: () => void): () => void {
  const a = wallets().on('register', cb);
  const b = wallets().on('unregister', cb);
  return () => {
    a();
    b();
  };
}

function find(name: string): Wallet {
  const w = wallets().get().find((x) => x.name === name && isSolanaWallet(x));
  if (!w) throw new Error('That wallet is no longer available. Reload the page and try again.');
  return w;
}

export class WalletRejected extends Error {}

function rejection(e: unknown): Error {
  const msg = (e as Error)?.message ?? String(e);
  if (/reject|denied|cancel|declin/i.test(msg)) return new WalletRejected('You rejected the request in your wallet. Nothing was sent.');
  return new Error(`The wallet returned an error: ${msg.slice(0, 160)}`);
}

let current: { wallet: Wallet; account: WalletAccount } | null = null;

export async function connect(name: string): Promise<{ address: string; chains: string[] }> {
  const w = find(name);
  let accounts: readonly WalletAccount[];
  try {
    accounts = (await (w.features as StandardConnectFeature)[StandardConnect].connect()).accounts;
  } catch (e) {
    throw rejection(e);
  }
  const account = accounts.find((a) => a.chains.some((c) => c.startsWith('solana:'))) ?? accounts[0];
  if (!account) throw new Error('The wallet did not share an account.');
  current = { wallet: w, account };
  return { address: account.address, chains: [...account.chains] };
}

/** Follows the wallet's account changes; `cb(null)` means the wallet disconnected. */
export function onAccountChange(cb: (address: string | null) => void): () => void {
  if (!current) return () => {};
  const events = (current.wallet.features as Partial<StandardEventsFeature>)[StandardEvents];
  if (!events) return () => {};
  const w = current.wallet;
  return events.on('change', ({ accounts }) => {
    if (!accounts) return;
    if (!current || current.wallet !== w) return;
    const next = w.accounts.find((a) => a.chains.some((c) => c.startsWith('solana:'))) ?? w.accounts[0] ?? null;
    if (next) current = { wallet: w, account: next };
    else current = null;
    cb(next ? next.address : null);
  });
}

export async function disconnect(): Promise<void> {
  const c = current;
  current = null;
  const d = c && (c.wallet.features as Partial<StandardDisconnectFeature>)[StandardDisconnect];
  if (d) {
    try {
      await d.disconnect();
    } catch {
      /* the session is dropped locally either way */
    }
  }
}

export function connectedAddress(): string | null {
  return current?.account.address ?? null;
}

/**
 * Has the wallet sign the transaction, then submits it through IléPot's RPC
 * for `cluster`, so the transaction always lands on the cluster the page
 * shows, whatever network the wallet app is set to. Falls back to the
 * wallet's sign-and-send with an explicit chain when it cannot sign only.
 * `stillWanted` is asked once the wallet has signed: if the page cancelled
 * meanwhile, the signed transaction is dropped, never sent.
 */
export async function signAndSend(
  tx: Transaction,
  cluster: ClusterId,
  expectedAddress: string,
  stillWanted: () => boolean = () => true,
): Promise<string> {
  if (!current) throw new Error('No wallet is connected.');
  if (current.account.address !== expectedAddress) throw new Error('The wallet account changed. Start the payment again.');
  const f = current.wallet.features as Partial<SolanaSignTransactionFeature & SolanaSignAndSendTransactionFeature>;
  const bytes = tx.serialize({ requireAllSignatures: false, verifySignatures: false });
  const chain = CLUSTERS[cluster].chain;
  if (f[SolanaSignTransaction]) {
    let signed: Uint8Array;
    try {
      [{ signedTransaction: signed }] = (await f[SolanaSignTransaction].signTransaction({
        account: current.account,
        transaction: bytes,
        chain,
      })) as [{ signedTransaction: Uint8Array }];
    } catch (e) {
      throw rejection(e);
    }
    if (!stillWanted()) throw new WalletRejected('Cancelled in IléPot. The signed transaction was not sent.');
    return connectionFor(cluster).sendRawTransaction(signed, { preflightCommitment: 'confirmed', maxRetries: 3 });
  }
  if (f[SolanaSignAndSendTransaction]) {
    try {
      const [out] = await f[SolanaSignAndSendTransaction].signAndSendTransaction({
        account: current.account,
        transaction: bytes,
        chain,
        options: { commitment: 'confirmed' },
      });
      return base58Encode(out!.signature);
    } catch (e) {
      throw rejection(e);
    }
  }
  throw new Error('This wallet cannot sign Solana transactions.');
}
