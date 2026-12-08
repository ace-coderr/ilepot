/**
 * Cluster choice and wallet session, shared by the network pill, the wallet
 * dialog and the Pot, Plan and Exit pages.
 *
 * A small external store rather than a React provider, so nothing here is in
 * the landing bundle: only lazy chunks import it. It imports no Solana
 * library either: the Solana chunk (web3.js, Wallet Standard) loads through
 * loadSolana() only when it is needed (connect, balances, funding,
 * verification).
 *
 * Only the cluster choice is persisted. The wallet session is memory-only,
 * and addresses are never logged.
 */
import { useSyncExternalStore } from 'react';
import type * as SolanaModule from '../solana';
import type { ClusterId } from '../lib/solana-core';
import { FEATURES } from './features';

type Sol = typeof SolanaModule;
let modP: Promise<Sol> | null = null;

/** Loads the lazy Solana chunk once. A failed load can be retried. */
export function loadSolana(): Promise<Sol> {
  modP ??= import('../solana').catch((e: Error) => {
    modP = null;
    throw new Error(`Could not load the Solana module (${e.message.slice(0, 80)}). Check your connection and retry.`);
  });
  return modP;
}

/** Funding is allowed on devnet; on mainnet only if the (off) flag is turned on. */
export function fundingEnabled(c: ClusterId): boolean {
  return c === 'devnet' || FEATURES.mainnetFunding;
}

export const CLUSTER_KEY = 'ilepot:cluster:v1';

/** The stored cluster choice (devnet unless the visitor picked mainnet). */
export function storedCluster(): ClusterId {
  try {
    return window.localStorage.getItem(CLUSTER_KEY) === '"mainnet"' ? 'mainnet' : 'devnet';
  } catch {
    return 'devnet';
  }
}

export interface WalletSession {
  name: string;
  icon: string;
  address: string;
  chains: string[];
}

interface State {
  cluster: ClusterId;
  session: WalletSession | null;
  /** Name of the wallet being connected, if any. */
  connecting: string | null;
  walletError: string | null;
  walletOpen: boolean;
}

let state: State = { cluster: storedCluster(), session: null, connecting: null, walletError: null, walletOpen: false };
const listeners = new Set<() => void>();
let unsubAccount: (() => void) | null = null;
/** Bumped by every connect and cancel, so a wallet answer that arrives after a cancel is ignored. */
let connectRun = 0;

function patch(p: Partial<State>): void {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}

export function setCluster(c: ClusterId): void {
  patch({ cluster: c });
  try {
    window.localStorage.setItem(CLUSTER_KEY, JSON.stringify(c));
  } catch {
    /* storage unavailable: the choice lasts for this visit */
  }
}

export async function connect(name: string, icon: string): Promise<boolean> {
  const run = ++connectRun;
  patch({ walletError: null, connecting: name });
  try {
    const sol = await loadSolana();
    const { address, chains } = await sol.connect(name);
    if (run !== connectRun) {
      await sol.disconnect();
      return false;
    }
    unsubAccount?.();
    unsubAccount = sol.onAccountChange((next) => {
      if (next) patch({ session: state.session ? { ...state.session, address: next } : null });
      else patch({ session: null, walletError: 'The wallet disconnected.' });
    });
    patch({ session: { name, icon, address, chains }, connecting: null });
    return true;
  } catch (e) {
    if (run === connectRun) patch({ walletError: (e as Error).message, connecting: null });
    return false;
  }
}

/** Stops waiting for a wallet that has not answered (its window was closed or hidden). */
export function cancelConnect(): void {
  connectRun++;
  patch({ connecting: null, walletError: null });
}

export async function disconnect(): Promise<void> {
  unsubAccount?.();
  unsubAccount = null;
  patch({ session: null, walletError: null });
  if (modP) await (await loadSolana()).disconnect();
}

export const openWallet = (): void => patch({ walletOpen: true });
export const closeWallet = (): void => patch({ walletOpen: false });

const actions = { setCluster, connect, cancelConnect, disconnect, openWallet, closeWallet };

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useSolana(): State & typeof actions {
  const s = useSyncExternalStore(subscribe, () => state);
  return { ...s, ...actions };
}
