import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { MotionConfig, animate, m, useInView, useReducedMotion } from 'motion/react';

/**
 * Two motion tiers, from the OS setting only:
 *
 * - full: everything as built.
 * - soft (the OS reports "reduce motion"): fades, count-ups, gauge sweeps, line
 *   draws, the scroll-lit statement and the nav indicator still run, over short
 *   distances. Large travel is removed: floating tiles, the hub orbit, the
 *   cursor glow, smooth scrolling and long slides. The marquee runs slower.
 *
 * Distances are chosen per component with `soft`, so Motion's own
 * reduced-motion switch (which would drop every transform) stays off.
 */
export type MotionTier = 'full' | 'soft';
interface MotionPref {
  tier: MotionTier;
  /** True in the soft tier: keep the animation, shorten the travel. */
  soft: boolean;
}

const Ctx = createContext<MotionPref>({ tier: 'full', soft: false });

export function MotionPrefProvider({ children }: { children: ReactNode }) {
  const soft = useReducedMotion() ?? false;
  const tier: MotionTier = soft ? 'soft' : 'full';
  useEffect(() => {
    document.documentElement.dataset.motion = tier;
  }, [tier]);
  const value = useMemo(() => ({ tier, soft }), [tier, soft]);
  return (
    <Ctx.Provider value={value}>
      <MotionConfig reducedMotion="never">{children}</MotionConfig>
    </Ctx.Provider>
  );
}

export function useMotionPref(): MotionPref {
  return useContext(Ctx);
}

export const EASE = [0.22, 1, 0.36, 1] as const;

/** Fade and slide-up reveal when the element scrolls into view (once). */
export function Reveal({
  children,
  delay = 0,
  className,
  as = 'div',
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  as?: 'div' | 'section' | 'li';
}) {
  const { soft } = useMotionPref();
  const Comp = as === 'section' ? m.section : as === 'li' ? m.li : m.div;
  return (
    <Comp
      className={className}
      initial={{ opacity: 0, y: soft ? 6 : 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -10% 0px' }}
      transition={{ duration: soft ? 0.45 : 0.7, ease: EASE, delay: soft ? delay / 2 : delay }}
    >
      {children}
    </Comp>
  );
}

/** Counts up from 0 to `value` the first time it enters the viewport. */
export function CountUp({ value, format, className }: { value: number; format: (n: number) => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '0px 0px -10% 0px' });
  const { soft } = useMotionPref();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!inView) {
      el.textContent = format(0);
      return;
    }
    const controls = animate(0, value, {
      duration: soft ? 0.9 : 1.4,
      ease: EASE,
      onUpdate: (v) => {
        el.textContent = format(v);
      },
    });
    return () => controls.stop();
  }, [inView, soft, value, format]);
  // Screen readers get the final value only, never the animation frames.
  return (
    <span className={className}>
      <span ref={ref} aria-hidden="true">
        {format(0)}
      </span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}

/**
 * Cursor-following border glow for every `.glow` element: one passive,
 * rAF-throttled pointermove listener on the document updates CSS variables.
 * Disabled on touch / coarse pointers and in the soft motion tier.
 */
export function useCursorGlow(): void {
  const { soft } = useMotionPref();
  useEffect(() => {
    if (typeof window === 'undefined' || soft) return;
    if (window.matchMedia('(hover: none), (pointer: coarse)').matches) return;
    let frame = 0;
    let lastEvent: PointerEvent | null = null;
    let current: HTMLElement | null = null;
    const apply = () => {
      frame = 0;
      const e = lastEvent;
      if (!e) return;
      const target = (e.target as Element | null)?.closest?.('.glow') as HTMLElement | null;
      if (current && current !== target) current.style.setProperty('--glow', '0');
      current = target;
      if (!target) return;
      const r = target.getBoundingClientRect();
      target.style.setProperty('--mx', `${e.clientX - r.left}px`);
      target.style.setProperty('--my', `${e.clientY - r.top}px`);
      target.style.setProperty('--glow', '1');
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      lastEvent = e;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const onLeave = () => {
      current?.style.setProperty('--glow', '0');
      current = null;
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [soft]);
}

/** A glass card with the cursor glow. */
export function Card({
  children,
  className = '',
  as = 'div',
  ...rest
}: {
  children: ReactNode;
  className?: string;
  as?: 'div' | 'article' | 'section' | 'li';
} & Record<string, unknown>) {
  const Tag = as;
  return (
    <Tag className={`card glow ${className}`} {...rest}>
      {children}
    </Tag>
  );
}
