import { useRef, useState } from 'react';
import { m, useScroll, useTransform, type MotionValue } from 'motion/react';
import { useMotionPref } from '../app/motion';

function Word({ word, i, n, progress }: { word: string; i: number; n: number; progress: MotionValue<number> }) {
  const start = i / n;
  const end = Math.min(1, start + 1.5 / n);
  const color = useTransform(progress, [start, end], ['#5c5c5c', '#f5f5f5']);
  return (
    <>
      <m.span style={{ color }}>{word}</m.span>{' '}
    </>
  );
}

/**
 * Statement text that lights up word by word, grey to white, as it scrolls
 * through the viewport. Colour only, no movement, so it runs in both motion tiers.
 */
export function Statement({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 0.85', 'end 0.45'] });
  const words = text.split(/\s+/);
  return (
    <p ref={ref} className="statement">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {words.map((w, i) => (
          <Word key={i} word={w} i={i} n={words.length} progress={scrollYProgress} />
        ))}
      </span>
    </p>
  );
}

/**
 * Data-source strip: one line, edge-masked, always moving (slower in the soft
 * motion tier). Pauses on hover and keyboard focus, and has a pause button.
 */
export function Marquee({ items }: { items: Array<{ label: string; sub: string }> }) {
  const [paused, setPaused] = useState(false);
  const { soft } = useMotionPref();
  const row = (hidden: boolean) =>
    items.map((it) => (
      <span key={`${hidden}-${it.label}`} className="marquee-item" aria-hidden={hidden || undefined}>
        {it.label}
        <small>{it.sub}</small>
        <span aria-hidden="true" className="marquee-sep">
          /
        </span>
      </span>
    ));
  return (
    <div className={`marquee${paused ? ' is-paused' : ''}${soft ? ' is-soft' : ''}`}>
      <div className="marquee-viewport" role="group" aria-label="Data sources and assets used">
        <div className="marquee-track">
          {row(false)}
          {row(true)}
        </div>
      </div>
      <button
        type="button"
        className="marquee-toggle"
        aria-pressed={paused}
        aria-label={paused ? 'Play the data strip' : 'Pause the data strip'}
        onClick={() => setPaused((p) => !p)}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="currentColor">
          {paused ? <path d="M4 2.5v9l7.5-4.5z" /> : <path d="M3.5 2.5h2.4v9H3.5zM8.1 2.5h2.4v9H8.1z" />}
        </svg>
      </button>
    </div>
  );
}
