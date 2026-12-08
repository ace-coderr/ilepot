import type { ClusterId } from '../lib/solana-core';

/**
 * Which network the wallet app itself should be on. Wallets do not tell a page
 * which network they are set to (Wallet Standard has no such field), so this
 * cannot be detected; it is stated, with the steps, in both directions.
 */
export function WalletNetworkTip({ cluster, wallet }: { cluster: ClusterId; wallet?: string }) {
  const name = wallet ?? 'your wallet';
  if (cluster === 'devnet') {
    return (
      <p className="small muted" style={{ margin: 0 }}>
        <strong>Set {name} to devnet too.</strong> IléPot sends the signed transaction to devnet itself, but a wallet left on
        mainnet shows your mainnet balance and may warn that the transaction will fail. In Phantom: Settings → Developer Settings →
        turn on Testnet Mode, then choose Solana Devnet.
      </p>
    );
  }
  return (
    <p className="small muted" style={{ margin: 0 }}>
      <strong>Set {name} to mainnet too.</strong> IléPot is reading mainnet; a wallet in a test mode shows test balances that will not
      match. In Phantom: Settings → Developer Settings → turn off Testnet Mode.
    </p>
  );
}
