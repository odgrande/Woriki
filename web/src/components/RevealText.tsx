import { useEffect, useRef, type ElementType, type ReactNode } from 'react';
import { afterBoot } from '../lib/reveal';

/**
 * Headline that rises into place word by word, masked per line (GSAP
 * SplitText). GSAP is loaded after the page has painted, so it never delays
 * the first view: the headline is plain, readable text until the animation
 * starts, and stays that way for reduced-motion visitors or if loading fails.
 */
export default function RevealText({ as: Tag = 'h1', className = '', children, delay = 0, stagger = 0.06 }: {
  as?: ElementType; className?: string; children: ReactNode; delay?: number; stagger?: number;
}) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let revert: (() => void) | undefined;
    let cancelled = false;
    afterBoot().then(() => Promise.all([import('gsap'), import('gsap/SplitText')])).then(([{ gsap }, { SplitText }]) => {
      if (cancelled || !ref.current) return;
      gsap.registerPlugin(SplitText);
      const split = SplitText.create(el, {
        type: 'lines,words',
        mask: 'lines',
        autoSplit: true,
        onSplit: (self) => {
          // Room above and below each masked line, so accents and dots (Yorùbá, Igbo) are never cut off.
          (self.masks as HTMLElement[] | undefined)?.forEach((m) => { m.style.paddingBlock = '0.2em'; m.style.marginBlock = '-0.2em'; });
          return gsap.from(self.words, { yPercent: 110, duration: 0.8, ease: 'expo.out', stagger, delay });
        },
      });
      revert = () => split.revert();
    }).catch(() => { /* no animation; the text is already there */ });
    return () => { cancelled = true; revert?.(); };
  }, [delay, stagger]);

  return <Tag ref={ref} className={className} data-own-reveal="">{children}</Tag>;
}
