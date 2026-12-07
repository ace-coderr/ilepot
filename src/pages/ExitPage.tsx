import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useSnapshot } from '../app/data';
import { Card, Reveal } from '../app/motion';
import { ChartFoot, Legend, Notice } from '../components/chart-kit';
import { HBars } from '../components/charts';
import { NairaField, NumberField, Segmented } from '../components/fields';
import { EXIT_DEPTH_LABEL, cashOutGap, estimateExitDepth } from '../engine';
import { quoteSidePools } from '../lib/derive';
import { formatNgn, formatPct, formatUsd } from '../lib/format';

export default function ExitPage() {
  const snap = useSnapshot();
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

  const rows = useMemo(() => {
    const mints = snap.depths.filter((d) => d.role !== 'usdc').sort((a, b) => b.usdcDepthUsd - a.usdcDepthUsd);
    return mints.map((d) => ({ d, est: !sizeError && potUsd !== null ? estimateExitDepth(potUsd, quoteSidePools(d)) : null }));
  }, [snap.depths, potUsd, sizeError]);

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
        </Card>

        <Notice>
          <strong>Estimated slippage, not a quote.</strong> {EXIT_DEPTH_LABEL}
        </Notice>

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
                        <th scope="col">In naira{gap ? ' (your rate)' : ''}</th>
                        <th scope="col">Flags</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(({ d, est }) => (
                        <tr key={d.mint}>
                          <th scope="row">{d.symbol}</th>
                          <td className="num">{d.usdcDepthUsd > 0 ? formatUsd(d.usdcDepthUsd) : 'none'}</td>
                          <td className="num faint">{formatUsd(d.headlineUsd, { compact: true })}</td>
                          <td className="num">{est ? (est.noDepth ? 'cannot sell' : `≈ ${formatPct(est.priceImpact, 2)}`) : '—'}</td>
                          <td className="num">{est && !est.noDepth ? `≈ ${formatUsd(est.expectedOutUsd)}` : '—'}</td>
                          <td className="num">{est && !est.noDepth && effRate ? `≈ ${formatNgn(est.expectedOutUsd * effRate)}` : '—'}</td>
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
                    label: d.symbol,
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
