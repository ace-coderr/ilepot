import { useMemo } from 'react';
import { m } from 'motion/react';
import { EASE } from '../app/motion';
import { useSnapshot } from '../app/data';
import { NAIRA_FLOAT_DATE } from '../engine';
import { continuousStart } from '../lib/derive';
import { formatDate, formatMonth, formatNgn } from '../lib/format';
import { DEFAULT_HISTORY_START } from '../lib/scenario';

const PW = 320;
const PH = 150;

/**
 * The naira path beside the statement: CoinGecko's NGN price of USDC over the
 * continuous history in the snapshot, with the 2023 float marked. Real data
 * only; nothing renders until the history file has loaded.
 */
export default function NairaPath() {
  const { history, loading } = useSnapshot();
  const file = history['usd-coin'];
  const path = useMemo(() => {
    if (!file) return null;
    // Same window as the default backtests: continuous, cross-checked history only.
    const cont = continuousStart(file.points);
    const from = cont !== null && cont > DEFAULT_HISTORY_START ? cont : DEFAULT_HISTORY_START;
    const pts = file.points.filter(([d]) => d >= from);
    if (pts.length < 2) return null;
    const step = Math.max(1, Math.floor(pts.length / 160));
    const sampled = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
    const t0 = Date.parse(sampled[0]![0]);
    const t1 = Date.parse(sampled.at(-1)![0]);
    const vMax = Math.max(...sampled.map(([, v]) => v));
    const x = (d: string) => ((Date.parse(d) - t0) / (t1 - t0)) * PW;
    const y = (v: number) => PH - 6 - (v / vMax) * (PH - 18);
    const d = sampled.map(([dt, v], i) => `${i ? 'L' : 'M'}${x(dt).toFixed(1)} ${y(v).toFixed(1)}`).join('');
    const first = sampled[0]!;
    const last = sampled.at(-1)!;
    const floatX = NAIRA_FLOAT_DATE > first[0] && NAIRA_FLOAT_DATE < last[0] ? x(NAIRA_FLOAT_DATE) : null;
    return { d, first, last, floatX };
  }, [file]);

  if (loading) return <div className="naira-path naira-path-skeleton" aria-hidden="true" />;
  if (!path) return null;
  const { first, last, floatX } = path;
  return (
    <figure className="naira-path card">
      <figcaption className="naira-path-head">
        <span className="kicker">The naira path</span>
        <span className="tiny faint mono">₦ per USDC · CoinGecko</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${PW} ${PH}`}
        className="naira-path-svg"
        role="img"
        aria-label={`NGN price of one USDC: ${formatNgn(first[1])} on ${formatDate(first[0])}, ${formatNgn(last[1])} on ${formatDate(last[0])}.`}
      >
        {floatX !== null && (
          <g>
            <line x1={floatX} x2={floatX} y1={8} y2={PH} stroke="rgba(255,255,255,0.22)" strokeDasharray="2 4" />
            <text x={floatX - 6} y={14} textAnchor="end" className="naira-path-note">
              Naira floated
            </text>
          </g>
        )}
        <m.path
          d={path.d}
          fill="none"
          stroke="#f5f5f5"
          strokeWidth={1.6}
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          whileInView={{ pathLength: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 1.6, ease: EASE }}
        />
      </svg>
      <div className="naira-path-foot">
        <span>
          <span className="tiny faint">{formatMonth(first[0])}</span>
          <strong className="mono">{formatNgn(first[1])}</strong>
        </span>
        <span style={{ textAlign: 'right' }}>
          <span className="tiny faint">{formatMonth(last[0])}</span>
          <strong className="mono">{formatNgn(last[1])}</strong>
        </span>
      </div>
      <p className="tiny faint" style={{ margin: 0 }}>
        The same USDC cost {(last[1] / first[1]).toFixed(1)}× as many naira at the end of the snapshot as at the start.
      </p>
    </figure>
  );
}
