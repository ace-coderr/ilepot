import { useSnapshot } from '../../app/data';
import { useHoldings, type HoldingRow } from '../../app/useHoldings';
import { useSolana } from '../../app/solana';
import { formatNgn } from '../../lib/format';
import { formatUnits } from '../../lib/solana-core';
import { Notice } from '../chart-kit';
import '../../styles/solana.css';

function ngnValue(r: HoldingRow, prices: Record<string, { ngn: number }> | undefined): number | null {
  if (!r.coinId || !prices?.[r.coinId]) return null;
  return (Number(r.amount) / 10 ** r.decimals) * prices[r.coinId]!.ngn;
}

/** One line for the Plan page: what the connected wallet holds of the verified mints. */
export function HoldLine() {
  const { session, cluster, openWallet } = useSolana();
  const { state, retry } = useHoldings();
  if (!session) {
    return (
      <p className="small muted" style={{ margin: 0 }}>
        You hold: <button type="button" className="btn btn-sm" onClick={openWallet}>Connect wallet</button> to see your balances of the
        verified mints.
      </p>
    );
  }
  if (state.status === 'loading' || state.status === 'idle') return <p className="small muted" style={{ margin: 0 }}>You hold: reading {cluster}…</p>;
  if (state.status === 'error') {
    return (
      <p className="small" style={{ margin: 0 }}>
        You hold: unknown. {state.message}{' '}
        <button type="button" className="btn btn-sm" onClick={retry}>
          Retry
        </button>
      </p>
    );
  }
  const held = state.rows.filter((r) => r.amount > 0n);
  return (
    <p className="small" style={{ margin: 0 }}>
      You hold on {cluster}:{' '}
      {held.length === 0 ? 'none of the verified mints' : held.map((r) => `${formatUnits(r.amount, r.decimals)} ${r.symbol}`).join(' · ')}
      {cluster === 'devnet' ? ' (test funds, no value)' : ''}.
      {state.ignored > 0 ? ` ${state.ignored} other token${state.ignored === 1 ? '' : 's'} not counted (not a verified mint).` : ''}
    </p>
  );
}

/** Balances table for the Pot page. Matched by mint address only; lookalikes are never counted. */
export function Holdings() {
  const { session, cluster } = useSolana();
  const { prices } = useSnapshot();
  const { state, retry } = useHoldings();
  if (!session) return null;
  if (state.status === 'loading' || state.status === 'idle') {
    return (
      <p className="small muted" role="status" style={{ margin: 0 }}>
        Reading balances from {cluster}…
      </p>
    );
  }
  if (state.status === 'error') {
    return (
      <Notice kind="warn">
        {state.message}{' '}
        <button type="button" className="btn btn-sm" onClick={retry}>
          Retry
        </button>
      </Notice>
    );
  }
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Asset</th>
              <th scope="col">Balance</th>
              <th scope="col">{cluster === 'devnet' ? 'Value' : '≈ Naira (snapshot)'}</th>
              <th scope="col">Mint</th>
            </tr>
          </thead>
          <tbody>
            {state.rows.map((r) => {
              const v = ngnValue(r, prices?.prices);
              return (
                <tr key={r.key}>
                  <th scope="row">{r.symbol}</th>
                  <td className="num">{formatUnits(r.amount, r.decimals)}</td>
                  <td className="num">{cluster === 'devnet' ? 'none (test)' : v !== null ? formatNgn(v) : '—'}</td>
                  <td className="mono small">{r.mint ? `${r.mint.slice(0, 4)}…${r.mint.slice(-4)}` : 'native'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Read {new Date(state.at).toLocaleTimeString('en-GB')} from the public {cluster} RPC.{' '}
        {cluster === 'mainnet' ? 'Mints come from the verified snapshot (CoinGecko platform addresses). ' : 'Devnet USDC is Circle’s devnet mint. '}
        {state.ignored > 0
          ? `${state.ignored} other token${state.ignored === 1 ? '' : 's'} in this wallet ${state.ignored === 1 ? 'is' : 'are'} not counted: not a verified mint.`
          : ''}{' '}
        <button type="button" className="btn btn-sm" onClick={retry}>
          Refresh
        </button>
      </p>
    </div>
  );
}
