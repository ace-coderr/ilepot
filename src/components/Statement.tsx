import { useRef } from 'react';
import { m, useScroll, useTransform, type MotionValue } from 'motion/react';
import { useMotionPref } from '../app/motion';

function Word({ word, i, n, progress }: { word: string; i: number; n: number; progress: MotionValue<number> }) {
  const start = i / n;
  const end = Math.min(1, start + 1.5 / n);
  const color = useTransform(progress, [start, end], ['#3d3d3d', '#f5f5f5']);
  return (
    <>
      <m.span style={{ color }}>{word}</m.span>{' '}
    </>
  );
}

/** Statement text that lights up word by word, grey to white, as it scrolls through the viewport. */
export function Statement({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const { reduced } = useMotionPref();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 0.85', 'end 0.45'] });
  const words = text.split(/\s+/);
  if (reduced) {
    return (
      <p ref={ref} className="statement">
        {text}
      </p>
    );
  }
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

/** Continuous text marquee; pauses on hover/focus; static when motion is reduced. */
export function Marquee({ items }: { items: Array<{ label: string; sub: string }> }) {
  const row = (hidden: boolean) =>
    items.map((it) => (
      <span key={`${hidden}-${it.label}`} className={`marquee-item${hidden ? " marquee-dup" : ""}`} aria-hidden={hidden || undefined}>
        {it.label}
        <small>{it.sub}</small>
        <span aria-hidden="true" className="faint">
          /
        </span>
      </span>
    ));
  return (
    <div className="marquee" tabIndex={0} aria-label="Data sources and assets used">
      <div className="marquee-track">
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}
