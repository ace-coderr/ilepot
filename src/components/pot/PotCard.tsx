import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '../../app/motion';
import { loadSolana, useSolana } from '../../app/solana';
import { removePot, updatePot } from '../../app/pots';
import { todayIso } from '../../lib/bill';
import { formatDate, formatNgn } from '../../lib/format';
import { potProgress, potSpec, type Pot } from '../../lib/pot';
import { CLUSTERS, explorerAddress, explorerTx, formatUnits, isAddress, sha256Hex, shortAddress } from '../../lib/solana-core';
import type { Verification } from '../../lib/verify';
import { Legend, Notice } from '../chart-kit';
import { Switch } from '../fields';
import { IconAlert, IconCheck, IconExternal } from '../Icons';
import { FundPanel, symbolOf } from './FundPanel';
import '../../styles/solana.css';

type VerState =
  | { s: 'idle' }
  | { s: 'loading'; prev: (Verification & { checked: number; notFound: string[]; potBalance: bigint | null; at: number }) | null }
  | { s: 'ok'; v: Verification & { checked: number; notFound: string[]; potBalance: bigint | null; at: number } }
  | { s: 'error'; message: string };

function AddressSetup({ pot }: { pot: Pot }) {
  const { session } = useSolana();
  const [editing, setEditing] = useState(!pot.potAddress);
  const [value, setValue] = useState(pot.potAddress ?? '');
  const [ack, setAck] = useState(false);
  const trimmed = value.trim();
  const valid = isAddress(trimmed);
  const own = !!session && trimmed === session.address;
  const error = trimmed && !valid ? 'That is not a Solana address (base58, 32 bytes).' : undefined;

  if (!editing && pot.potAddress) {
    return (
      <dl className="kv" style={{ padding: 0 }}>
        <dt>Pot address</dt>
        <dd>
          <a className="link mono" href={explorerAddress(pot.potAddress, pot.cluster)} target="_blank" rel="noreferrer">
            {shortAddress(pot.potAddress)} <IconExternal size={14} />
          </a>{' '}
          <button type="button" className="btn btn-sm" style={{ marginLeft: 8 }} onClick={() => setEditing(true)}>
            Change
          </button>
        </dd>
      </dl>
    );
  }
  return (
    <div className="stack" style={{ gap: 10 }}>
      <label className="field">
        <span className="label">Pot address (where instalments are paid)</span>
        <input
          className="input mono"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setAck(false);
          }}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={!!error}
          placeholder="Solana address"
        />
        {error && <span className="error">{error}</span>}
      </label>
      <div className="row" style={{ gap: 10 }}>
        {session && (
          <button type="button" className="btn btn-sm" onClick={() => setValue(session.address)}>
            Use connected wallet
          </button>
        )}
      </div>
      {valid && (
        <Notice kind="warn">
          Check every character. Funds sent to a wrong address cannot be recovered by IléPot.
          {own
            ? ' This is your connected wallet: each instalment is then a transfer to yourself. It is recorded on-chain, but the funds are not set apart.'
            : ' This is not your connected wallet: whoever holds this address’s key controls the funds.'}
          {pot.potAddress && pot.potAddress !== trimmed ? ' Payments already made to the old address will show as unmatched (wrong recipient).' : ''}
        </Notice>
      )}
      {valid && (
        <Switch label="I checked this address" checked={ack} onChange={setAck} />
      )}
      <div className="row" style={{ gap: 10 }}>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!valid || !ack}
          onClick={() => {
            updatePot(pot.id, { potAddress: trimmed });
            setEditing(false);
          }}
        >
          Save pot address
        </button>
        {pot.potAddress && (
          <button type="button" className="btn btn-sm" onClick={() => (setValue(pot.potAddress!), setEditing(false))}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

export function PotCard({ pot }: { pot: Pot }) {
  const spec = useMemo(() => potSpec(pot), [pot]);
  const [ver, setVer] = useState<VerState>({ s: 'idle' });
  const [hashOk, setHashOk] = useState<boolean | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const verify = useCallback(async () => {
    if (!spec) return;
    setVer((p) => ({ s: 'loading', prev: p.s === 'ok' ? p.v : p.s === 'loading' ? p.prev : null }));
    try {
      const sol = await loadSolana();
      const v = await sol.verifyPot(spec);
      let potBalance: bigint | null = null;
      try {
        const h = await sol.verifiedHoldings(spec.cluster, spec.potAddress, spec.mint ? [{ mint: spec.mint, decimals: spec.decimals }] : []);
        potBalance = spec.mint ? (h.tokens.find((t) => t.mint === spec.mint)?.amount ?? 0n) : h.sol;
      } catch {
        potBalance = null;
      }
      setVer({ s: 'ok', v: { ...v, potBalance, at: Date.now() } });
    } catch (e) {
      setVer({ s: 'error', message: (e as Error).message });
    }
  }, [spec]);

  useEffect(() => {
    void verify();
  }, [verify]);
  useEffect(() => {
    let live = true;
    void sha256Hex(pot.commitmentJson).then((h) => live && setHashOk(h === pot.hash));
    return () => {
      live = false;
    };
  }, [pot.commitmentJson, pot.hash]);

  const data = ver.s === 'ok' ? ver.v : ver.s === 'loading' ? ver.prev : null;
  const progress = potProgress(pot, data, todayIso());
  const sym = symbolOf(pot);
  const scheduled = progress.scheduledUnits;
  const info = CLUSTERS[pot.cluster];

  return (
    <Card as="article" className="card-pad stack" aria-labelledby={`pot-${pot.id}`} style={{ gap: 20 }}>
      <div className="card-title wrap" style={{ marginBottom: 0 }}>
        <h2 id={`pot-${pot.id}`} className="h3" style={{ margin: 0 }}>
          {pot.label} · {sym} pot
        </h2>
        <span className="tag tag-dashed">{info.label}</span>
      </div>

      <section className="stack" style={{ gap: 8 }} aria-label="Commitment">
        <span className="label">Plan commitment (sha-256)</span>
        <p className="hash" style={{ margin: 0 }}>
          {pot.hash}
        </p>
        <p className="small muted" style={{ margin: 0 }}>
          {hashOk === null ? 'Recomputing…' : hashOk ? 'Recomputed in this browser from the stored plan: matches.' : 'Does not match the stored plan: this pot was altered.'}{' '}
          Each instalment memo carries its first 16 characters. It proves which plan was agreed, not who holds the funds.
        </p>
        <details>
          <summary className="small" style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>
            Show the committed plan (canonical JSON)
          </summary>
          <pre className="pay-url" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
            {pot.commitmentJson}
          </pre>
        </details>
      </section>

      <AddressSetup pot={pot} />

      <section className="stack" style={{ gap: 12 }} aria-labelledby={`progress-${pot.id}`}>
        <div className="card-title wrap" style={{ marginBottom: 0 }}>
          <h3 id={`progress-${pot.id}`} style={{ margin: 0, fontSize: '1rem' }}>
            Funded on-chain
          </h3>
          <button type="button" className="btn btn-sm" onClick={() => void verify()} disabled={!spec || ver.s === 'loading'}>
            {ver.s === 'loading' ? 'Verifying…' : 'Re-verify'}
          </button>
        </div>
        <div className="inst-bars" role="img" aria-label={`${progress.fundedCount} of ${pot.schedule.length} instalments funded on-chain`}>
          {progress.rows.map((r) => (
            <span
              key={r.n}
              className="inst-bar"
              data-funded={r.funded}
              data-due={r.dueNow}
              title={`#${r.n} · ${formatDate(r.date)} · ${r.funded ? 'funded' : r.dueNow ? 'due, not funded' : 'scheduled'}`}
            />
          ))}
        </div>
        <Legend
          items={[
            { kind: 'solid', label: 'Funded (verified on-chain)' },
            { kind: 'hatch', label: 'Scheduled, not funded' },
          ]}
        />
        <dl className="kv" style={{ padding: 0 }}>
          <dt>Instalments funded</dt>
          <dd>
            {progress.fundedCount} of {pot.schedule.length}
          </dd>
          <dt>Received (counted)</dt>
          <dd className="num">
            {formatUnits(data?.totalReceived ?? 0n, pot.decimals)} of {formatUnits(scheduled, pot.decimals)} {sym}
          </dd>
          <dt>Each instalment</dt>
          <dd className="num">
            {formatUnits(BigInt(pot.instalmentBaseUnits), pot.decimals)} {sym} ({formatNgn(pot.monthlyNgn)})
          </dd>
          <dt>Next instalment</dt>
          <dd>{progress.next ? `#${progress.next.n}, ${formatDate(progress.next.date)}${progress.next.overdue ? ' (date passed)' : ''}` : 'none: all funded'}</dd>
          {data?.potBalance !== undefined && data?.potBalance !== null && (
            <>
              <dt>Pot address holds now</dt>
              <dd className="num">
                {formatUnits(data.potBalance, pot.decimals)} {sym}
              </dd>
            </>
          )}
          {data && (
            <>
              <dt>Transactions checked</dt>
              <dd>
                {data.checked}, {new Date(data.at).toLocaleTimeString('en-GB')}
                {data.notFound.length > 0
                  ? ` · ${data.notFound.length} listed but not returned by the RPC yet (not counted; re-verify)`
                  : ''}
              </dd>
            </>
          )}
        </dl>
        {!spec && <p className="small muted">Progress appears once the pot address is set.</p>}
        {ver.s === 'error' && (
          <Notice kind="warn" icon={<IconAlert size={18} />}>
            {ver.message}{' '}
            <button type="button" className="btn btn-sm" onClick={() => void verify()}>
              Retry
            </button>
          </Notice>
        )}
      </section>

      <section className="stack" style={{ gap: 12 }} aria-label="Fund this pot">
        <h3 style={{ margin: 0, fontSize: '1rem' }}>Fund an instalment</h3>
        <FundPanel pot={pot} progress={progress} onFunded={verify} />
      </section>

      {data && data.contributions.length > 0 && (
        <section className="stack" style={{ gap: 8 }} aria-label="Contributions">
          <h3 style={{ margin: 0, fontSize: '1rem' }}>Contributions</h3>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Amount</th>
                  <th scope="col">When</th>
                  <th scope="col">Transaction</th>
                </tr>
              </thead>
              <tbody>
                {data.contributions.map((c) => (
                  <tr key={c.signature}>
                    <td className="num">{c.instalment}</td>
                    <td className="num">
                      {formatUnits(c.amount, pot.decimals)} {sym}
                      {c.over > 0n ? ` (+${formatUnits(c.over, pot.decimals)})` : ''}
                      {c.selfTransfer && <span className="tag tag-dashed" style={{ marginLeft: 6 }}>self-transfer</span>}
                    </td>
                    <td className="num">{c.blockTime ? new Date(c.blockTime * 1000).toISOString().slice(0, 16).replace('T', ' ') : '—'}</td>
                    <td>
                      <a className="link mono" href={explorerTx(c.signature, pot.cluster)} target="_blank" rel="noreferrer">
                        {shortAddress(c.signature, 6)} <IconExternal size={14} />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {data && data.unmatched.length > 0 && (
        <section className="stack" style={{ gap: 8 }} aria-label="Unmatched transactions">
          <h3 style={{ margin: 0, fontSize: '1rem' }}>Not counted ({data.unmatched.length})</h3>
          <p className="small muted" style={{ margin: 0 }}>
            These transactions touched this pot’s reference key but failed a check, so they do not count toward the plan.
          </p>
          <ul className="small" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
            {data.unmatched.map((u, i) => (
              <li key={`${u.signature}-${i}`}>
                <a className="link mono" href={explorerTx(u.signature, pot.cluster)} target="_blank" rel="noreferrer">
                  {shortAddress(u.signature, 6)}
                </a>
                : {u.reason}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="row" style={{ gap: 10 }}>
        {confirmRemove ? (
          <>
            <button type="button" className="btn btn-sm" onClick={() => removePot(pot.id)}>
              Remove from this browser
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setConfirmRemove(false)}>
              Keep
            </button>
            <span className="small muted">The reference key is stored only here. On-chain payments stay on-chain.</span>
          </>
        ) : (
          <button type="button" className="btn btn-sm" onClick={() => setConfirmRemove(true)}>
            Remove pot
          </button>
        )}
      </div>
      {progress.fundedCount === pot.schedule.length && (
        <p className="small" style={{ margin: 0, display: 'flex', gap: 8 }}>
          <IconCheck size={16} /> Fully funded on-chain.
        </p>
      )}
    </Card>
  );
}
