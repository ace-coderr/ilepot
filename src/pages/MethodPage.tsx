import { Fragment, useMemo } from 'react';
import { Link } from 'react-router';
import verificationMd from '../../docs/verification.md?raw';
import { useNow, useSnapshot } from '../app/data';
import { COINGECKO_URL, REPO_URL } from '../app/features';
import { Card, Reveal } from '../app/motion';
import { ChartFoot } from '../components/chart-kit';
import { IconExternal } from '../components/Icons';
import { NAIRA_FLOAT_DATE } from '../engine';
import { continuousStart, historyYears, historyYearsRange } from '../lib/derive';
import { formatAge, formatDate, formatNgn, formatUsd, formatYears } from '../lib/format';
import { parseMarkdown, sectionsByH2, type Block, type Inline } from '../lib/markdown';
import { DEFAULT_HISTORY_START, SINGLE_SOURCE_BEFORE } from '../lib/scenario';

function Inlines({ nodes }: { nodes: readonly Inline[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        switch (n.type) {
          case 'text':
            return <Fragment key={i}>{n.value}</Fragment>;
          case 'code':
            return (
              <code key={i} className="mono">
                {n.value}
              </code>
            );
          case 'strong':
            return (
              <strong key={i}>
                <Inlines nodes={n.children} />
              </strong>
            );
          case 'em':
            return (
              <em key={i}>
                <Inlines nodes={n.children} />
              </em>
            );
          case 'link':
            return (
              <a key={i} href={n.href} target="_blank" rel="noreferrer">
                <Inlines nodes={n.children} />
              </a>
            );
        }
      })}
    </>
  );
}

function Blocks({ blocks }: { blocks: readonly Block[] }) {
  return (
    <>
      {blocks.map((b, i) => {
        if (b.type === 'heading') {
          const Tag = b.level === 3 ? 'h4' : 'h3';
          return (
            <Tag key={i} className="h3" style={{ fontSize: b.level === 3 ? '1rem' : undefined }}>
              <Inlines nodes={b.children} />
            </Tag>
          );
        }
        if (b.type === 'paragraph')
          return (
            <p key={i}>
              <Inlines nodes={b.children} />
            </p>
          );
        if (b.type === 'list')
          return (
            <ul key={i}>
              {b.items.map((it, j) => (
                <li key={j}>
                  <Inlines nodes={it} />
                </li>
              ))}
            </ul>
          );
        return (
          <div key={i} className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {b.head.map((h, j) => (
                    <th key={j} scope="col">
                      <Inlines nodes={h} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.rows.map((r, j) => (
                  <tr key={j}>
                    {r.map((c, k) => (
                      <td key={k}>
                        <Inlines nodes={c} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </>
  );
}

function DataStatus() {
  const snap = useSnapshot();
  const now = useNow();
  const hist = Object.values(snap.history).filter((h) => h !== undefined);
  return (
    <div className="stack" style={{ gap: 20 }}>
      {snap.errors.length > 0 && (
        <div className="note warn" role="note">
          <div>
            Some snapshot files could not be loaded: {snap.errors.join('; ')}. Pages that need them say so.
          </div>
        </div>
      )}
      <dl className="kv">
        <dt>Live snapshot generated</dt>
        <dd>{snap.generatedAt ? `${new Date(snap.generatedAt).toUTCString()} (${formatAge(snap.generatedAt, now)})` : 'not loaded'}</dd>
        <dt>CoinGecko USD→NGN rate</dt>
        <dd>{snap.prices ? `${formatNgn(snap.prices.ngnPerUsd, { decimals: 2 })} per $1` : 'not loaded'}</dd>
        <dt>Refresh</dt>
        <dd>Hourly, by a scheduled GitHub Actions job</dd>
      </dl>
      <div className="table-wrap">
        <table className="table">
          <caption className="sr-only">NGN daily history files</caption>
          <thead>
            <tr>
              <th scope="col">CoinGecko id</th>
              <th scope="col">Earliest close</th>
              <th scope="col">Continuous from</th>
              <th scope="col">Latest close</th>
              <th scope="col">Daily points</th>
              <th scope="col">Years</th>
              <th scope="col">Latest NGN close</th>
            </tr>
          </thead>
          <tbody>
            {hist.map((h) => (
              <tr key={h.coinId}>
                <th scope="row" className="mono">
                  {h.coinId}
                </th>
                <td className="num">{formatDate(h.earliestDate)}</td>
                <td className="num">{formatDate(continuousStart(h.points) ?? h.earliestDate)}</td>
                <td className="num">{formatDate(h.latestDate)}</td>
                <td className="num">{h.pointCount.toLocaleString('en-US')}</td>
                <td className="num">{formatYears(historyYears(h))}</td>
                <td className="num">{formatNgn(h.points.at(-1)![1], { decimals: 2 })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {snap.mints && (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">Verified Solana mints</caption>
            <thead>
              <tr>
                <th scope="col">Role</th>
                <th scope="col">Symbol</th>
                <th scope="col">CoinGecko id</th>
                <th scope="col">Solana mint</th>
                <th scope="col">GeckoTerminal agrees</th>
              </tr>
            </thead>
            <tbody>
              {snap.mints.mints.map((m) => (
                <tr key={m.mint}>
                  <td>{m.role}</td>
                  <th scope="row">{m.symbol}</th>
                  <td className="mono small">{m.coinId}</td>
                  <td className="mono tiny" style={{ wordBreak: 'break-all' }}>
                    {m.mint}
                  </td>
                  <td>{m.onchainIdMatches ? 'yes' : 'no'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {snap.depths.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">Pool depth per mint</caption>
            <thead>
              <tr>
                <th scope="col">Token</th>
                <th scope="col">Pools</th>
                <th scope="col">Paired with USDC</th>
                <th scope="col">USDC-side depth</th>
                <th scope="col">Headline reserve</th>
              </tr>
            </thead>
            <tbody>
              {snap.depths.map((d) => (
                <tr key={d.mint}>
                  <th scope="row">{d.symbol}</th>
                  <td className="num">{d.pools.length}</td>
                  <td className="num">{d.usdcPools}</td>
                  <td className="num">{d.role === 'usdc' ? 'exit currency' : formatUsd(d.usdcDepthUsd)}</td>
                  <td className="num">{formatUsd(d.headlineUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ChartFoot />
    </div>
  );
}

export default function MethodPage() {
  const snap = useSnapshot();
  const range = historyYearsRange(Object.values(snap.history));
  const span = range ? (formatYears(range.min) === formatYears(range.max) ? `${formatYears(range.max)} years` : `${formatYears(range.min)} to ${formatYears(range.max)} years`) : 'A few years';
  const verification = useMemo(() => sectionsByH2(parseMarkdown(verificationMd)), []);
  const generatedLine = useMemo(() => verificationMd.split('\n').find((l) => l.startsWith('Generated ')) ?? '', []);
  const toc = [
    ['how', 'How the backtest works'],
    ['plan', 'How the plan is solved'],
    ['exit', 'How exit depth is estimated'],
    ['funding', 'How funding is verified'],
    ['data', 'Data sources and status'],
    ['verification', 'Verification results'],
    ['limits', 'Known limits'],
  ] as const;
  return (
    <div className="page container">
      <header className="page-head">
        <span className="kicker">Method</span>
        <h1 className="h1">How IléPot gets its numbers.</h1>
        <p className="lede">Everything runs in your browser on a static snapshot of CoinGecko data. There is no server and no account.</p>
        <nav aria-label="On this page" className="row" style={{ gap: 8 }}>
          {toc.map(([id, t]) => (
            <a key={id} href={`#/method#${id}`} className="pill touch" onClick={(e) => {
              e.preventDefault();
              document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}>
              {t}
            </a>
          ))}
        </nav>
      </header>

      <div className="stack prose" style={{ gap: 28 }}>
        <Reveal>
          <Card as="section" className="card-pad" aria-labelledby="how">
            <h2 id="how" className="h2">
              How the backtest works
            </h2>
            <ol>
              <li>
                Each asset’s price comes from CoinGecko’s daily NGN closes at 00:00 UTC (<code>market_chart/range</code>,{' '}
                <code>vs_currency=ngn</code>).
              </li>
              <li>
                For every start date in the history (one per day), the plan buys the asset with the monthly naira amount on the
                start date and every month after, for the number of months in the plan. A price is taken from the latest close on
                or before each date, and never older than a few days.
              </li>
              <li>
                On the due date the holdings are valued in naira at that day’s close and compared with the bill, grown by the
                yearly increase you set.
              </li>
              <li>
                <strong>Cover rate</strong> is the share of start dates whose end value reached the bill. The <strong>worst
                shortfall</strong>, the <strong>10th percentile</strong> and <strong>median</strong> end values describe the spread.
              </li>
              <li>
                Neighbouring start dates share almost all their prices, so their results are not independent.{' '}
                <strong>Independent years</strong> counts the calendar span of history the windows actually cover, merged across
                data gaps; <strong>independent windows</strong> is how many non-overlapping plans fit in it.
              </li>
              <li>
                Windows starting before the naira float on {formatDate(NAIRA_FLOAT_DATE)} are summarised separately (the
                regime flag), because the official rate then was managed and far from the market rate.
              </li>
              <li>
                By default start dates begin on {formatDate(DEFAULT_HISTORY_START)}. NGN data before{' '}
                {formatDate(SINGLE_SOURCE_BEFORE)} exists in only one CoinGecko endpoint, so it is opt-in and marked
                single-source.
              </li>
            </ol>
          </Card>
        </Reveal>

        <Reveal>
          <Card as="section" className="card-pad" aria-labelledby="plan">
            <h2 id="plan" className="h2">
              How the plan is solved
            </h2>
            <p>
              Because the end value of a monthly plan scales linearly with the monthly amount, the engine computes, once per start
              date, what ₦1 a month would grow to. It then bisects for the smallest whole-naira monthly amount at which at least
              90% of start dates cover the bill. Naira cash is exact: the target divided by the number of months.
            </p>
            <p>
              Gold is backtested with a price proxy. Only PAXG and XAUT have long NGN histories on CoinGecko, so XAUt0 uses XAUT’s
              history and every other Solana gold mint uses PAXG’s. The token actually held can trade away from its proxy.
            </p>
          </Card>
        </Reveal>

        <Reveal>
          <Card as="section" className="card-pad" aria-labelledby="exit">
            <h2 id="exit" className="h2">
              How exit depth is estimated
            </h2>
            <p>
              Solana mints are taken only from CoinGecko’s platform data and cross-checked with CoinGecko’s onchain (GeckoTerminal)
              token records, because many unrelated Solana tokens reuse gold symbols. For each verified mint, IléPot reads its
              pools and keeps only the USDC side of pools paired with USDC: that is all a seller can be paid from.
            </p>
            <p>
              Slippage is estimated by treating the summed USDC-side reserves as one constant-product pool. It is labelled as an
              estimate everywhere. Concentrated-liquidity (CLMM) pools are flagged, since the model is rougher for them. Depth
              held almost entirely by one provider, such as DGLD’s, is flagged as issuer-managed.
            </p>
          </Card>
        </Reveal>

        <Reveal>
          <Card as="section" className="card-pad" aria-labelledby="funding">
            <h2 id="funding" className="h2">
              How funding is verified
            </h2>
            <p>
              A pot is a saved USDC or SOL plan, an address it is paid into, and a random reference key made in your browser. There is
              no backend and no custom Solana program. Funding runs on <strong>devnet, with test funds that have no value</strong>;
              mainnet is read-only in this build (balances and exit checks), and mainnet funding is switched off.
            </p>
            <ol>
              <li>
                <strong>Commitment.</strong> When you save a plan as a pot, IléPot writes the plan as canonical JSON (bill, due date,
                asset, mint, monthly amount, the token amount per instalment, the schedule, the engine version and the snapshot time)
                and takes its sha-256 hash. The Pot page shows the hash and recomputes it from the stored plan.
              </li>
              <li>
                <strong>Each instalment is one transaction:</strong> a transfer of the instalment amount to the pot address, with the
                pot’s reference key attached as a read-only account, plus a memo <code>ilepot:v1:&lt;first 16 hex of the hash&gt;:&lt;n&gt;</code>.
                You can sign it with a browser wallet, or pay a Solana Pay request (link or QR) that carries the same reference and
                memo.
              </li>
              <li>
                <strong>Progress comes from the chain only.</strong> IléPot asks a public RPC for every signature that touched the
                reference key, fetches each transaction, and counts it only if all of these hold: it is on the pot’s cluster (checked
                by genesis hash), it succeeded, it pays the right mint (or SOL) to the pot address, the amount is at least the
                instalment, its memo carries this plan’s hash prefix, the reference key is present, and the signature has not been
                counted already. Anything else is listed as not counted, with the reason. Underpayments are shown with the exact
                shortfall, never rounded away.
              </li>
              <li>
                <strong>Balances</strong> are read by mint address only: SOL plus the verified mints from the snapshot on mainnet, and
                Circle’s devnet USDC on devnet, across both token programs. A token that copies a symbol is never counted.
              </li>
            </ol>
            <p>
              <strong>What the memo proves, and what it doesn’t.</strong> The memo and hash prove which plan a payment was made
              against: anyone can recompute the hash from the plan and match it to the memo on-chain. They do not prove custody. The
              pot address belongs to whoever holds its key, who can move the funds at any time; when the pot is your own wallet, an
              instalment is a transfer to yourself and the funds are not set apart (IléPot marks these as self-transfers). Anyone
              can also send a payment that mentions your reference; the checks above decide whether it counts.
            </p>
            <p>
              A Solana Pay link carries no network. Set your wallet app to devnet before scanning a devnet request. Transactions
              signed in a browser wallet are built on a devnet blockhash and sent through IléPot’s devnet RPC, so they cannot land on
              mainnet.
            </p>
          </Card>
        </Reveal>

        <Reveal>
          <Card as="section" className="card-pad" aria-labelledby="data">
            <h2 id="data" className="h2">
              Data sources and status
            </h2>
            <ul>
              <li>
                <a href={COINGECKO_URL} target="_blank" rel="noreferrer">
                  CoinGecko API <IconExternal size={14} />
                </a>{' '}
                supplies the NGN daily history, current prices, the USD→NGN rate, coin platform addresses, and onchain pool
                reserves on Solana.
              </li>
              <li>
                The API key lives only in a GitHub Actions secret. A scheduled job fetches the data hourly, validates it, and
                publishes JSON files with this site. Your browser only downloads those files.
              </li>
            </ul>
            <DataStatus />
          </Card>
        </Reveal>

        <Reveal>
          <Card as="section" className="card-pad" aria-labelledby="verification">
            <h2 id="verification" className="h2">
              Verification results
            </h2>
            <p className="small muted">
              From <code>docs/verification.md</code>. {generatedLine}
            </p>
            {verification.map((s) => (
              <details key={s.title} className="faq-inline">
                <summary className="h3" style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>
                  {s.title}
                </summary>
                <Blocks blocks={s.blocks} />
              </details>
            ))}
            <p className="small">
              <a href={`${REPO_URL}/blob/main/docs/verification.md`} target="_blank" rel="noreferrer">
                Full report on GitHub <IconExternal size={14} />
              </a>{' '}
              ·{' '}
              <a href={`${REPO_URL}/blob/main/docs/audit.md`} target="_blank" rel="noreferrer">
                Audit <IconExternal size={14} />
              </a>
            </p>
          </Card>
        </Reveal>

        <Reveal>
          <Card as="section" className="card-pad" aria-labelledby="limits">
            <h2 id="limits" className="h2">
              Known limits
            </h2>
            <ul>
              <li>
                <strong>Short history.</strong> {span} of NGN data (this snapshot) hold only a few independent outcomes for a
                multi-year plan. A high cover rate on few independent windows is weak evidence.
              </li>
              <li>
                <strong>No costs.</strong> Fees, spreads, slippage on each monthly buy, taxes and interest on naira savings are not
                modelled.
              </li>
              <li>
                <strong>One rate.</strong> All naira values use CoinGecko’s conversion. What you receive when cashing out can
                differ; the <Link to="/exit">Exit</Link> page lets you set your own rate.
              </li>
              <li>
                <strong>Gold proxy.</strong> Gold is priced by PAXG or XAUT history, not by the Solana token you would hold.
              </li>
              <li>
                <strong>Depth is a snapshot.</strong> Pool reserves change by the minute. The slippage figure is an estimate, not a
                quote, and pools can be emptied before your due date.
              </li>
              <li>
                <strong>Issuer relationships are inferred.</strong> “Issuer-managed” is IléPot’s reading of how concentrated the
                depth is; it was not confirmed with the issuer.
              </li>
              <li>
                <strong>Daily closes.</strong> Prices are 00:00 UTC closes; intraday moves are not seen.
              </li>
              <li>
                <strong>Not advice.</strong> IléPot shows what history says. It does not know your situation and does not hold
                funds.
              </li>
              <li>
                <strong>Pots are local and on devnet.</strong> A pot’s plan and reference key live in this browser; clearing site
                data loses the reference (payments stay on-chain). Devnet tokens have no value, the public RPCs can rate-limit or be
                unreachable, and the plan commitment proves the agreed plan, not custody.
              </li>
            </ul>
          </Card>
        </Reveal>
      </div>
    </div>
  );
}
