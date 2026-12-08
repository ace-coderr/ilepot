import { Fragment, useMemo } from 'react';
import { Link } from 'react-router';
import verificationMd from '../../docs/verification.md?raw';
import { useNow, useSnapshot } from '../app/data';
import { COINGECKO_URL, REPO_URL } from '../app/features';
import { Card, Reveal } from '../app/motion';
import { ChartFoot } from '../components/chart-kit';
import { IconExternal } from '../components/Icons';
import { continuousStart, historyYears } from '../lib/derive';
import { formatAge, formatDate, formatNgn, formatUsd, formatYears } from '../lib/format';
import { parseInline, parseMarkdown, sectionsByH2, type Block, type Inline } from '../lib/markdown';
import { historySpanText, methodSections, type MethodSection } from '../lib/method-text';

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
            if (n.href.startsWith('#/'))
              return (
                <Link key={i} to={n.href.slice(1)}>
                  <Inlines nodes={n.children} />
                </Link>
              );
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

/** One section of the shared method text (lib/method-text.ts), the same words the MCP server's explain_limits returns. */
function MethodCard({ section }: { section: MethodSection }) {
  return (
    <Reveal>
      <Card as="section" className="card-pad" aria-labelledby={section.id}>
        <h2 id={section.id} className="h2">
          {section.title}
        </h2>
        {section.blocks.map((b, i) => {
          if (b.kind === 'p')
            return (
              <p key={i}>
                <Inlines nodes={parseInline(b.items[0]!)} />
              </p>
            );
          const List = b.kind;
          return (
            <List key={i}>
              {b.items.map((it, j) => (
                <li key={j}>
                  <Inlines nodes={parseInline(it)} />
                </li>
              ))}
            </List>
          );
        })}
      </Card>
    </Reveal>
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
  const span = historySpanText(Object.values(snap.history));
  const verification = useMemo(() => sectionsByH2(parseMarkdown(verificationMd)), []);
  const sections = useMemo(() => methodSections({ span }), [span]);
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
        {sections.slice(0, 4).map((sec) => (
          <MethodCard key={sec.id} section={sec} />
        ))}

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
              <li>
                AI agents can run the same analysis, on the same snapshot and engine, through a local, read-only{' '}
                <a href={`${REPO_URL}/blob/main/docs/mcp.md`} target="_blank" rel="noreferrer">
                  MCP server <IconExternal size={14} />
                </a>{' '}
                in the repo.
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

        <MethodCard section={sections[4]!} />
      </div>
    </div>
  );
}
