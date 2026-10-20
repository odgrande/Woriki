import { useRef, type ElementType, type ReactNode } from 'react';
import { gsap } from 'gsap';
import { SplitText } from 'gsap/SplitText';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(SplitText, useGSAP);

/**
 * Headline that rises into place word by word, masked per line (GSAP
 * SplitText). The text is real text in the page before, during and after
 * the animation: screen readers, search and visitors with reduced motion
 * get it straight away, and if the script fails it simply shows.
 */
export default function RevealText({ as: Tag = 'h1', className = '', children, delay = 0, stagger = 0.06 }: {
  as?: ElementType; className?: string; children: ReactNode; delay?: number; stagger?: number;
}) {
  const ref = useRef<HTMLElement>(null);

  useGSAP(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const split = SplitText.create(el, {
      type: 'lines,words',
      mask: 'lines',
      autoSplit: true, // re-split when the font loads or the width changes
      onSplit: (self) => gsap.from(self.words, {
        yPercent: 110, duration: 0.8, ease: 'expo.out', stagger, delay,
      }),
    });
    return () => split.revert();
  }, { scope: ref, dependencies: [] });

  return <Tag ref={ref} className={className}>{children}</Tag>;
}
