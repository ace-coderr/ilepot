/** Bespoke line illustrations for the Bill → Plan → Fund steps. Decorative. */

const common = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.4,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

export function IllusBill() {
  return (
    <svg viewBox="0 0 160 100" width="100%" height="100" aria-hidden="true" style={{ color: '#f5f5f5' }}>
      <g {...common}>
        <rect x="34" y="14" width="92" height="72" rx="10" opacity=".9" />
        <path d="M34 32h92" opacity=".5" />
        <path d="M54 8v12M106 8v12" />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <circle key={i} cx={50 + i * 12} cy={46} r="1.4" opacity=".35" />
        ))}
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <circle key={`b${i}`} cx={50 + i * 12} cy={58} r="1.4" opacity=".35" />
        ))}
        <circle cx="110" cy="70" r="9" />
        <path d="M106 70l3 3 5-6" />
      </g>
      <text x="48" y="76" style={{ fill: '#f5f5f5', fontFamily: 'var(--font-mono)', fontSize: 15 }}>
        ₦
      </text>
    </svg>
  );
}

export function IllusPlan() {
  return (
    <svg viewBox="0 0 160 100" width="100%" height="100" aria-hidden="true" style={{ color: '#f5f5f5' }}>
      <defs>
        <pattern id="illus-hatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="#f5f5f5" strokeWidth="1" />
        </pattern>
      </defs>
      <g {...common}>
        <path d="M20 86h120" opacity=".5" />
        <path d="M20 34h120" strokeDasharray="4 4" />
      </g>
      {[48, 40, 62, 54, 70, 76].map((h, i) => (
        <rect
          key={i}
          x={28 + i * 19}
          y={86 - h}
          width="12"
          height={h}
          rx="2"
          fill={86 - h <= 34 ? '#f5f5f5' : 'url(#illus-hatch)'}
          stroke="#f5f5f5"
          strokeWidth=".8"
        />
      ))}
      <text x="140" y="28" textAnchor="end" style={{ fill: '#b4b4b4', fontFamily: 'var(--font-mono)', fontSize: 9 }}>
        bill
      </text>
    </svg>
  );
}

export function IllusFund() {
  return (
    <svg viewBox="0 0 160 100" width="100%" height="100" aria-hidden="true" style={{ color: '#f5f5f5' }}>
      <g {...common}>
        <path d="M40 46h80" />
        <path d="M48 46v6a32 32 0 0 0 64 0v-6" />
        <circle cx="80" cy="20" r="7" />
        <path d="M80 30v8" strokeDasharray="2 3" />
        <path d="M58 94h44" opacity=".5" />
        <circle cx="80" cy="60" r="16" opacity=".25" strokeDasharray="2 4" />
      </g>
    </svg>
  );
}
