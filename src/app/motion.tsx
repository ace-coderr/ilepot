import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MotionConfig, animate, m, useInView, useReducedMotion } from 'motion/react';

/**
 * Motion preference: follows the OS "reduce motion" setting, and visitors can
 * also force reduced motion from the footer. When reduced, every animation is
 * instant and nothing moves with transforms.
 */
type Override = 'system' | 'reduced';
interface MotionPref {
  reduced: boolean;
  override: Override;
  setOverride: (o: Override) => void;
}

const Ctx = createContext<MotionPref>({ reduced: false, override: 'system', setOverride: () => {} });
const KEY = 'ilepot:motion:v1';

export function MotionPrefProvider({ children }: { children: ReactNode }) {
  const system = useReducedMotion() ?? false;
  const [override, setOverrideState] = useState<Override>(() => {
    try {
      return window.localStorage.getItem(KEY) === 'reduced' ? 'reduced' : 'system';
    } catch {
      return 'system';
    }
  });
  const reduced = system || override === 'reduced';
  useEffect(() => {
    document.documentElement.dataset.motion = reduced ? 'reduced' : 'full';
  }, [reduced]);
  const value = useMemo(
    () => ({
      reduced,
      override,
      setOverride: (o: Override) => {
        setOverrideState(o);
        try {
          window.localStorage.setItem(KEY, o);
        } catch {
          /* preference just won't persist */
        }
      },
    }),
    [reduced, override],
  );
  return (
    <Ctx.Provider value={value}>
      <MotionConfig reducedMotion={reduced ? 'always' : 'never'} transition={reduced ? { duration: 0 } : undefined}>
        {children}
      </MotionConfig>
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
  const { reduced } = useMotionPref();
  if (reduced) {
    const Tag = as;
    return <Tag className={className}>{children}</Tag>;
  }
  const Comp = as === 'section' ? m.section : as === 'li' ? m.li : m.div;
  return (
    <Comp
      className={className}
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -10% 0px' }}
      transition={{ duration: 0.7, ease: EASE, delay }}
    >
      {children}
    </Comp>
  );
}

/** Counts up from 0 to `value` the first time it enters the viewport. */
export function CountUp({ value, format, className }: { value: number; format: (n: number) => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '0px 0px -10% 0px' });
  const { reduced } = useMotionPref();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced) {
      el.textContent = format(value);
      return;
    }
    if (!inView) {
      el.textContent = format(0);
      return;
    }
    const controls = animate(0, value, {
      duration: 1.4,
      ease: EASE,
      onUpdate: (v) => {
        el.textContent = format(v);
      },
    });
    return () => controls.stop();
  }, [inView, reduced, value, format]);
  // Screen readers get the final value only, never the animation frames.
  return (
    <span className={className}>
      <span ref={ref} aria-hidden="true">
        {format(reduced ? value : 0)}
      </span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}

/**
 * Cursor-following border glow for every `.glow` element: one passive,
 * rAF-throttled pointermove listener on the document updates CSS variables.
 * Disabled on touch / coarse pointers.
 */
export function useCursorGlow(): void {
  useEffect(() => {
    if (typeof window === 'undefined') return;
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
  }, []);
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
