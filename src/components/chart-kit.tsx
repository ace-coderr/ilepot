import { useId, type ReactNode } from 'react';
import { COINGECKO_URL } from '../app/features';
import { useNow, useSnapshot } from '../app/data';
import { formatAge, formatDate } from '../lib/format';

/**
 * Monochrome encoding used by every chart:
 *   covered   → solid white fill
 *   shortfall → diagonal hatch (thin white lines on transparent) + lighter weight
 * Never colour. Each chart also carries text labels and a visible legend.
 */
export function usePatternIds() {
  const id = useId().replace(/:/g, '');
  return { hatch: `hatch-${id}`, hatchDense: `hatchd-${id}` };
}

export function PatternDefs({ ids }: { ids: ReturnType<typeof usePatternIds> }) {
  return (
    <defs>
      <pattern id={ids.hatch} patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="rgba(255,255,255,0.04)" />
        <line x1="0" y1="0" x2="0" y2="6" stroke="#f5f5f5" strokeWidth="1.6" />
      </pattern>
      <pattern id={ids.hatchDense} patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(-45)">
        <line x1="0" y1="0" x2="0" y2="4" stroke="#9c9c9c" strokeWidth="1" />
      </pattern>
    </defs>
  );
}

function Swatch({ kind }: { kind: 'solid' | 'hatch' | 'line' | 'dash' | 'track' }) {
  const ids = usePatternIds();
  return (
    <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true">
      <PatternDefs ids={ids} />
      {kind === 'solid' && <rect x="1" y="1" width="16" height="12" rx="2" fill="#f5f5f5" />}
      {kind === 'hatch' && <rect x="1.5" y="1.5" width="15" height="11" rx="2" fill={`url(#${ids.hatch})`} stroke="#f5f5f5" strokeWidth="1" />}
      {kind === 'track' && <rect x="1.5" y="1.5" width="15" height="11" rx="2" fill={`url(#${ids.hatchDense})`} stroke="#9c9c9c" strokeWidth="1" />}
      {kind === 'line' && <path d="M1 7h16" stroke="#f5f5f5" strokeWidth="2" />}
      {kind === 'dash' && <path d="M1 7h16" stroke="#f5f5f5" strokeWidth="1.2" strokeDasharray="3 3" />}
    </svg>
  );
}

export function Legend({ items }: { items: Array<{ kind: Parameters<typeof Swatch>[0]['kind']; label: string }> }) {
  return (
    <ul className="legend" aria-label="Legend">
      {items.map((i) => (
        <li key={i.label}>
          <Swatch kind={i.kind} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/** Attribution + data freshness line under every chart. */
export function ChartFoot({ note }: { note?: ReactNode }) {
  const { generatedAt, history } = useSnapshot();
  const now = useNow();
  const latest = Object.values(history)
    .map((h) => h!.latestDate)
    .sort()
    .at(-1);
  return (
    <div className="chart-foot">
      <span>
        <a href={COINGECKO_URL} target="_blank" rel="noreferrer">
          Data provided by CoinGecko
        </a>
        {note ? <> · {note}</> : null}
      </span>
      <span>
        {latest ? `Latest NGN close ${formatDate(latest)}` : ''}
        {generatedAt ? ` · snapshot ${formatAge(generatedAt, now)}` : ''}
      </span>
    </div>
  );
}

export function Notice({ children, kind = 'info', icon }: { children: ReactNode; kind?: 'info' | 'warn'; icon?: ReactNode }) {
  return (
    <div className={`note ${kind === 'warn' ? 'warn' : ''}`} role={kind === 'warn' ? 'note' : undefined}>
      {icon}
      <div>{children}</div>
    </div>
  );
}
