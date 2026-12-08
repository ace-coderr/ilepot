import { useMemo, useState } from 'react';
import { jupiterQuote, sellAmountBaseUnits, JUPITER_QUOTE_URL } from '../solana/jupiter';
import { formatUnits } from '../lib/solana-core';
import { Link, useLocation, useNavigate } from 'react-router';
import { useSnapshot } from '../app/data';
import { Card, Reveal } from '../app/motion';
import { ChartFoot, Legend, Notice } from '../components/chart-kit';
import { HBars } from '../components/charts';
import { NairaField, NumberField, Segmented } from '../components/fields';
import { EXIT_DEPTH_LABEL, cashOutGap, estimateExitDepth } from '../engine';
import { displaySymbol } from '../lib/depth-display';
import { quoteSidePools } from '../lib/derive';
import { formatNgn, formatPct, formatUsd } from '../lib/format';

type LiveQuoteRow = { ok: true; outUsd: number; impact: number; route: string } | { ok: false; error: string };
type Live =
  | { status: 'idle' }
  | { status: 'loading'; key: string }
  | { status: 'done'; key: string; at: number; byMint: Record<string, LiveQuoteRow> };

export default function ExitPage() {
  const snap = useSnapshot();
  const location = useLocation();
  const navigate = useNavigate();
  const [unit, setUnit] = useState<'ngn' | 'usd'>('ngn');
  const [sizeNgn, setSizeNgn] = useState<number | null>(1_200_000);
  const [sizeUsd, setSizeUsd] = useState<number | null>(1_000);
  const [userRate, setUserRate] = useState<number | null>(null);
  const cgRate = snap.prices?.ngnPerUsd ?? null;

  const potUsd = unit === 'usd' ? sizeUsd : sizeNgn !== null && cgRate ? sizeNgn / cgRate : null;
  const sizeError =
    unit === 'usd'
      ? sizeUsd === null || !(sizeUsd > 0)
        ? 'Enter a sell size above $0.'
        : sizeUsd > 1e9
          ? 'Use a size under $1 billion.'
          : undefined
      : sizeNgn === null || !(sizeNgn > 0)
        ? 'Enter a sell size above ₦0.'
        : sizeNgn > 1e12
          ? 'Use a size under ₦1 trillion.'
          : undefined;
  const rateError = userRate !== null && !(userRate > 0) ? 'Enter a rate above 0, or clear it to use CoinGecko’s.' : undefined;
  const gap = cgRate && userRate && userRate > 0 ? cashOutGap(cgRate, userRate) : null;
  const effRate = gap ? gap.userNgnPerUsd : cgRate;

  const usdcMint = snap.mints?.mints.find((m) => m.role === 'usdc')?.mint ?? null;
  const [live, setLive] = useState<Live>({ status: 'idle' });
  const sizeKey = `${potUsd ?? ''}`;

  const rows = useMemo(() => {
    const mints = snap.depths.filter((d) => d.role !== 'usdc').sort((a, b) => b.usdcDepthUsd - a.usdcDepthUsd);
    return mints.map((d) => ({ d, est: !sizeError && potUsd !== null ? estimateExitDepth(potUsd, quoteSidePools(d)) : null }));
  }, [snap.depths, potUsd, sizeError]);

  /** Live quotes from Jupiter's keyless API, one mint at a time. Falls back to the estimate, and says so, if blocked. */
  const getLive = async () => {
    if (potUsd === null || sizeError || !usdcMint) return;
    const key = sizeKey;
    setLive({ status: 'loading', key });
    const byMint: Record<string, LiveQuoteRow> = {};
    for (const { d } of rows) {
      const m = snap.mints?.mints.find((x) => x.mint === d.mint);
      const usd = snap.prices?.prices[d.coinId]?.usd;
      if (!m || m.decimals === null || !usd) {
        byMint[d.mint] = { ok: false, error: 'no price or decimals in the snapshot' };
        continue;
      }
      const amount = sellAmountBaseUnits(potUsd, usd, m.decimals);
      try {
        const q = await jupiterQuote(d.mint, usdcMint, amount);
        byMint[d.mint] = { ok: true, outUsd: Number(formatUnits(q.outAmount, 6)), impact: q.priceImpact, route: q.routeLabels.join(' → ') };
      } catch (e) {
        byMint[d.mint] = { ok: false, error: (e as Error).message };
      }
    }
    setLive({ status: 'done', key, at: Date.now(), byMint });
  };
  // ?token=<coinId> (the landing hub's "Check an exit" link) puts one mint in focus.
  const focusId = new URLSearchParams(location.search).get('token');
  const focus = rows.find(({ d }) => d.coinId === focusId) ?? null;
  const setFocus = (coinId: string) => {
    const next = new URLSearchParams(location.search);
    if (coinId) next.set('token', coinId);
    else next.delete('token');
    const q = next.toString();
    navigate({ pathname: location.pathname, search: q ? `?${q}` : '' }, { replace: true });
  };

  const liveNow = live.status === 'done' && live.key === sizeKey ? live : null;
  const liveErrors = liveNow ? Object.values(liveNow.byMint).flatMap((q) => (q.ok ? [] : [q.error])) : [];
  const liveFailed = !!liveNow && liveErrors.length === Object.keys(liveNow.byMint).length;

  return (
    <div className="page container">
      <header className="page-head">
        <span className="kicker">Exit</span>
        <h1 className="h1">Can the pot be sold when the bill is due?</h1>
        <p className="lede">
          A plan is only as good as the market you sell into. This checks each verified Solana mint against the USDC you could
          actually be paid from, for a sell size you choose.
        </p>
      </header>

      <div className="stack" style={{ gap: 24 }}>
        <Card as="section" className="card-pad" aria-label="Exit inputs">
          <div className="grid-3" style={{ alignItems: 'start' }}>
            <div className="stack" style={{ gap: 10 }}>
              <Segmented
                label="Sell size in"
                value={unit}
                onChange={setUnit}
                options={[
                  { value: 'ngn', label: '₦ naira' },
                  { value: 'usd', label: '$ dollars' },
                ]}
              />
              {unit === 'ngn' ? (
                <NairaField
                  label="Pot to sell"
                  value={sizeNgn}
                  onChange={setSizeNgn}
                  error={sizeError}
                  hint={cgRate && potUsd ? `≈ ${formatUsd(potUsd)} at CoinGecko’s rate` : undefined}
                />
              ) : (
                <NumberField label="Pot to sell" suffix="USD" value={sizeUsd} onChange={setSizeUsd} min={0} error={sizeError} />
              )}
            </div>
            <NumberField
              label="Your cash-out rate"
              suffix="₦ per $1"
              value={userRate}
              onChange={setUserRate}
              min={0}
              step={0.01}
              error={rateError}
              hint={cgRate ? `Leave empty to use CoinGecko’s ${cgRate.toLocaleString('en-US', { maximumFractionDigits: 2 })}. Enter what your exchange or P2P pays.` : 'CoinGecko rate not loaded.'}
            />
            <div className="field">
              <span className="label">Rate gap</span>
              <span className="num" style={{ fontSize: '1.25rem', paddingTop: 8 }}>
                {gap ? `${gap.gapPct >= 0 ? '+' : '−'}${formatPct(Math.abs(gap.gapPct), 1)}` : '—'}
              </span>
              <span className="hint">
                {gap
                  ? `${gap.gapNgnPerUsd >= 0 ? 'More' : 'Fewer'} naira per dollar than CoinGecko’s rate: ${formatNgn(Math.abs(gap.gapNgnPerUsd), { decimals: 2 })} per $1.`
                  : 'No override: naira figures use CoinGecko’s rate.'}
              </span>
            </div>
          </div>
          {rows.length > 0 && (
            <div className="grid-3" style={{ alignItems: 'start', marginTop: 18 }}>
              <label className="field">
                <span className="label">Token to check</span>
                <select className="select" value={focus?.d.coinId ?? ''} onChange={(e) => setFocus(e.target.value)} data-exit-token>
                  <option value="">All verified mints</option>
                  {rows.map(({ d }) => (
                    <option key={d.mint} value={d.coinId}>
                      {displaySymbol(d)}
                      {d.role === 'sol' ? ' (wrapped SOL)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              {focus && (
                <p className="small" style={{ gridColumn: 'span 2', margin: 0, paddingTop: 26 }} aria-live="polite" data-exit-focus>
                  <strong>{displaySymbol(focus.d)}</strong>:{' '}
                  {focus.d.usdcDepthUsd > 0 ? `${formatUsd(focus.d.usdcDepthUsd)} USDC-side depth in ${focus.d.usdcPools} pool${focus.d.usdcPools === 1 ? '' : 's'}. ` : 'no USDC pool in this snapshot. '}
                  {focus.est
                    ? focus.est.noDepth
                      ? 'This pot cannot be sold into USDC on-chain from this snapshot.'
                      : `Selling this pot: estimated slippage ≈ ${formatPct(focus.est.priceImpact, 2)}, about ${formatUsd(focus.est.expectedOutUsd)} out. An estimate, not a quote.`
                    : ''}
                </p>
              )}
            </div>
          )}
        </Card>

        <Notice>
          <strong>How slippage is estimated.</strong> {EXIT_DEPTH_LABEL}
        </Notice>

        <Card as="section" className="card-pad stack" aria-labelledby="live-title" style={{ gap: 12 }}>
          <div className="card-title" style={{ marginBottom: 0 }}>
            <h2 id="live-title" className="h3" style={{ margin: 0 }}>
              Live quote
            </h2>
            <span className="tag">source: Jupiter quote API</span>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            Ask Jupiter’s keyless quote API (mainnet, read-only, nothing is signed) what selling this pot into USDC would return now,
            next to the pool-reserve estimate. Requests go from your browser to {new URL(JUPITER_QUOTE_URL).host}.
          </p>
          <div className="row" style={{ gap: 12 }}>
            <button type="button" className="btn btn-sm" onClick={() => void getLive()} disabled={live.status === 'loading' || !!sizeError || potUsd === null || !usdcMint}>
              {live.status === 'loading' ? 'Asking Jupiter…' : liveNow ? 'Refresh live quotes' : 'Get live quotes'}
            </button>
            <span className="small" aria-live="polite">
              {liveNow
                ? liveFailed
                  ? `Live quote unavailable from this page (${liveErrors[0] ?? 'blocked'}). Showing the pool-reserve estimate only.`
                  : `Live quotes at ${new Date(liveNow.at).toLocaleTimeString('en-GB')}. Prices move: a quote is not a fill.`
                : live.status === 'done'
                  ? 'Sell size changed: refresh the live quotes.'
                  : ''}
            </span>
          </div>
        </Card>

        {snap.loading ? (
          <p className="loading">Loading pool depth…</p>
        ) : rows.length === 0 ? (
          <Notice kind="warn">Pool depth is not available in this snapshot, so exit depth cannot be checked right now.</Notice>
        ) : (
          <>
            <Reveal>
              <Card as="section" className="card-pad stack" aria-labelledby="exit-table-title">
                <div className="card-title">
                  <h2 id="exit-table-title" className="h3" style={{ margin: 0 }}>
                    Depth check per verified mint
                  </h2>
                  <span className="tag">estimate</span>
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th scope="col">Token</th>
                        <th scope="col">USDC-side depth</th>
                        <th scope="col">Headline liquidity</th>
                        <th scope="col">Est. slippage</th>
                        <th scope="col">Est. USDC out</th>
                        <th scope="col">Live quote</th>
                        <th scope="col">In naira{gap ? ' (your rate)' : ''}</th>
                        <th scope="col">Flags</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(({ d, est }) => (
                        <tr
                          key={d.mint}
                          className={focus?.d.mint === d.mint ? 'is-focus' : undefined}
                          aria-current={focus?.d.mint === d.mint ? 'true' : undefined}
                          style={focus?.d.mint === d.mint ? { background: 'var(--fill-2)', outline: '1px solid var(--line-strong)' } : undefined}
                        >
                          <th scope="row" style={focus?.d.mint === d.mint ? { color: 'var(--text)', boxShadow: 'inset 3px 0 0 var(--text)' } : undefined}>
                            {displaySymbol(d)}
                          </th>
                          <td className="num nowrap">{d.usdcDepthUsd > 0 ? formatUsd(d.usdcDepthUsd) : 'none'}</td>
                          <td className="num faint">{formatUsd(d.headlineUsd, { compact: true })}</td>
                          <td className="num nowrap">{est ? (est.noDepth ? 'cannot sell' : `≈ ${formatPct(est.priceImpact, 2)}`) : '—'}</td>
                          <td className="num nowrap">{est && !est.noDepth ? `≈ ${formatUsd(est.expectedOutUsd)}` : '—'}</td>
                          <td className="num small">
                            {(() => {
                              const q = liveNow?.byMint[d.mint];
                              if (!q) return '—';
                              if (!q.ok) return <span className="faint">unavailable</span>;
                              return (
                                <span title={q.route}>
                                  {formatUsd(q.outUsd)}
                                  {Number.isFinite(q.impact) ? ` · ${formatPct(q.impact, 2)}` : ''}
                                </span>
                              );
                            })()}
                          </td>
                          <td className="num nowrap">{est && !est.noDepth && effRate ? `≈ ${formatNgn(est.expectedOutUsd * effRate)}` : '—'}</td>
                          <td className="small">
                            {est?.includesConcentrated && <span className="tag tag-dashed">CLMM</span>}{' '}
                            {d.issuerManaged && (
                              <span className="tag tag-dashed" title={d.issuerManaged}>
                                issuer-managed
                              </span>
                            )}{' '}
                            {est && est.potUsd > est.quoteSideUsd * 0.1 && !est.noDepth && <span className="tag tag-dashed">&gt;10% of depth</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
                  <li>
                    <strong>CLMM</strong>: concentrated-liquidity pools can be deeper near the current price or run out of range
                    sooner than the constant-product estimate.
                  </li>
                  <li>
                    <strong>Live quote</strong>: Jupiter’s routed quote (USDC out · price impact), labelled with its source. Est. columns are
                    IléPot’s pool-reserve estimate from the CoinGecko snapshot.
                  </li>
                  <li>
                    Headline liquidity counts both sides of each pool and is shown only for contrast. It is not used.
                  </li>
                  {rows.some(({ d }) => d.issuerManaged) && (
                    <li>
                      <strong>Issuer-managed</strong>: almost all of that depth sits with one provider, who can withdraw it.
                    </li>
                  )}
                </ul>
                <ChartFoot note="CoinGecko onchain pool reserves, USDC side only" />
              </Card>
            </Reveal>

            <Reveal>
              <Card as="section" className="card-pad stack" aria-labelledby="exit-bars-title">
                <h2 id="exit-bars-title" className="h3" style={{ margin: 0 }}>
                  Estimated slippage for this pot
                </h2>
                <HBars
                  label="Estimated slippage selling the pot into USDC, per mint"
                  format={(n) => `≈ ${formatPct(n, 2)}`}
                  rows={rows.map(({ d, est }) => ({
                    key: d.mint,
                    label: displaySymbol(d),
                    value: est && !est.noDepth ? est.priceImpact : null,
                    kind: d.issuerManaged || est?.includesConcentrated ? 'hatch' : 'solid',
                    note: est?.noDepth ? 'No USDC pool: cannot be sold to USDC on-chain from this snapshot.' : undefined,
                  }))}
                />
                <Legend
                  items={[
                    { kind: 'solid', label: 'Constant-product pools' },
                    { kind: 'hatch', label: 'Includes CLMM or issuer-managed depth (rougher)' },
                  ]}
                />
                <ChartFoot note="lower is better" />
              </Card>
            </Reveal>
          </>
        )}
        <p className="small muted">
          See <Link to="/method">the method</Link> for how depth is measured.
        </p>
      </div>
    </div>
  );
}
