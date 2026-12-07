/**
 * TEMPORARY "Data status" page. Plain on purpose: it shows the real snapshot
 * data the engine runs on and will be replaced wholesale by the product UI.
 * Everything under src/web/ can be deleted without touching src/engine or src/data.
 */
import { useEffect, useState } from 'react';
import { continuousFrom, loadHistory, loadManifest, loadMints, loadPools, loadPrices } from '../data/loaders';
import { ATTRIBUTION, HISTORY_COINS, type HistoryFile, type ManifestFile, type MintsFile, type PoolsFile, type PricesFile } from '../data/schemas';
import { NAIRA_FLOAT_DATE } from '../engine/backtest';

interface Loaded {
  manifest: ManifestFile;
  prices: PricesFile;
  mints: MintsFile;
  pools: PoolsFile;
  history: HistoryFile[];
}

const BASE = import.meta.env.BASE_URL;
const ngn = (n: number) => `₦${n.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
const usd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: n < 100 ? 2 : 0 })}`;

function age(iso: string, now: number): string {
  const mins = Math.round((now - Date.parse(iso)) / 60_000);
  if (mins < 90) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

const Attribution = () => (
  <a href={ATTRIBUTION.url} target="_blank" rel="noreferrer">
    {ATTRIBUTION.text}
  </a>
);

export function DataStatus() {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadManifest(BASE), loadPrices(BASE), loadMints(BASE), loadPools(BASE)])
      .then(async ([manifest, prices, mints, pools]) => {
        const history = await Promise.all(HISTORY_COINS.map((id) => loadHistory(BASE, id)));
        if (!cancelled) setData({ manifest, prices, mints, pools, history });
      })
      .catch((e: Error) => !cancelled && setError(e.message));
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 980, margin: '0 auto', padding: '24px 16px', lineHeight: 1.45 }}>
      <h1 style={{ marginBottom: 4 }}>IléPot · Data status</h1>
      <p style={{ marginTop: 0, color: '#555' }}>
        Temporary page showing the live snapshot the planner engine runs on. The product interface is not built yet.
      </p>

      {error && (
        <p role="alert" style={{ color: '#a00' }}>
          Snapshot could not be loaded: {error}
        </p>
      )}
      {!data && !error && <p>Loading snapshot…</p>}

      {data && (
        <>
          <h2>Snapshot</h2>
          <ul>
            <li>
              Generated {new Date(data.manifest.generatedAt).toUTCString()} ({age(data.manifest.generatedAt, now)}).
            </li>
            <li>
              CoinGecko USD→NGN rate: <strong>{ngn(data.prices.ngnPerUsd)}</strong> per US dollar.
            </li>
          </ul>

          <h2>NGN daily history</h2>
          <table>
            <thead>
              <tr>
                <th align="left">CoinGecko id</th>
                <th align="left">Earliest close</th>
                <th align="left">Continuous from</th>
                <th align="left">Latest close</th>
                <th align="right">Daily points</th>
                <th align="right">Latest NGN close</th>
                <th align="right">Current NGN price</th>
                <th align="right">Days since float</th>
              </tr>
            </thead>
            <tbody>
              {data.history.map((h) => {
                const last = h.points.at(-1)!;
                const postFloat = h.points.filter(([d]) => d >= NAIRA_FLOAT_DATE).length;
                const current = data.prices.prices[h.coinId];
                return (
                  <tr key={h.coinId}>
                    <td>
                      <code>{h.coinId}</code>
                    </td>
                    <td>{h.earliestDate}</td>
                    <td>{continuousFrom(h)}</td>
                    <td>{h.latestDate}</td>
                    <td align="right">{h.pointCount.toLocaleString()}</td>
                    <td align="right">{ngn(last[1])}</td>
                    <td align="right">{current ? ngn(current.ngn) : 'n/a'}</td>
                    <td align="right">{postFloat.toLocaleString()}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p style={{ color: '#555', fontSize: 14 }}>
            Closes before {NAIRA_FLOAT_DATE} (the naira float) are priced at a managed official rate and are treated
            as a different regime by the backtest.
          </p>

          <h2>Verified Solana mints</h2>
          <p style={{ color: '#555', fontSize: 14 }}>
            Taken only from CoinGecko platform data (gold category: <code>{data.mints.goldCategoryId}</code>,{' '}
            {data.mints.goldCoinsChecked} gold coins checked). Fake tokens share these symbols on Solana, so each mint is
            tied to its CoinGecko id.
          </p>
          <table>
            <thead>
              <tr>
                <th align="left">Role</th>
                <th align="left">CoinGecko id</th>
                <th align="left">Symbol</th>
                <th align="left">Mint</th>
                <th align="left">GeckoTerminal agrees</th>
              </tr>
            </thead>
            <tbody>
              {data.mints.mints.map((m) => (
                <tr key={m.mint}>
                  <td>{m.role}</td>
                  <td>
                    <code>{m.coinId}</code>
                  </td>
                  <td>{m.symbol}</td>
                  <td>
                    <code style={{ fontSize: 12 }}>{m.mint}</code>
                  </td>
                  <td>{m.onchainIdMatches ? 'yes' : 'no'}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h2>Pool depth on Solana (quote side)</h2>
          <p style={{ color: '#555', fontSize: 14 }}>
            Sell depth counts only the USDC side of each pool. Headline reserve counts both sides and can be one-sided.
          </p>
          <table>
            <thead>
              <tr>
                <th align="left">Token</th>
                <th align="right">Pools</th>
                <th align="right">Pools paired with USDC</th>
                <th align="right">USDC-side sell depth</th>
                <th align="right">Headline reserve</th>
              </tr>
            </thead>
            <tbody>
              {data.pools.tokens.map((t) => (
                <tr key={t.mint}>
                  <td>
                    {t.symbol} <code style={{ fontSize: 12 }}>({t.coinId})</code>
                  </td>
                  <td align="right">{t.pools.length}</td>
                  <td align="right">{t.pools.filter((p) => p.counterIsUsdc).length}</td>
                  <td align="right">{t.role === 'usdc' ? 'n/a (exit currency)' : usd(t.usdcSellDepthUsd)}</td>
                  <td align="right">{usd(t.headlineReserveUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <footer style={{ marginTop: 40, paddingTop: 12, borderTop: '1px solid #ddd', fontSize: 14, color: '#555' }}>
        <p>
          <Attribution />. Prices in NGN use CoinGecko’s conversion rate. Not financial advice.
        </p>
      </footer>
    </div>
  );
}
