import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { afterBoot, reducedMotion, revealKind, revealsOn } from '../lib/reveal';

// Section headings and lines marked data-reveal, on the Woriki site.
const TARGETS = 'main h2, main [data-reveal]';
// Left alone: page titles (RevealText does those), dialogs, forms, and
// sideways scrollers where a hidden item might never come into view.
const SKIP = '[data-own-reveal], [role="dialog"], form, header, footer, nav, .overflow-x-auto, .no-scrollbar, [data-no-reveal]';

/**
 * A16: headings and key lines rise into place as they scroll into view, in
 * one Woriki style. GSAP loads only when a page has something to reveal,
 * after the opening cover lifts. Text is plain and readable until then, and
 * always for people who turn animations off.
 */
export default function ScrollReveal({ enabled }: { enabled: boolean }) {
  const { pathname } = useLocation();

  useEffect(() => {
    if (!enabled || !revealsOn(pathname) || reducedMotion() || !('IntersectionObserver' in window)) return;
    let cancelled = false;
    let io: IntersectionObserver | undefined;
    let mo: MutationObserver | undefined;
    let frame = 0;
    const undo: (() => void)[] = [];
    const seen = new WeakSet<Element>();

    afterBoot().then(() => Promise.all([import('gsap'), import('gsap/SplitText')])).then(([{ gsap }, { SplitText }]) => {
      if (cancelled) return;
      gsap.registerPlugin(SplitText);

      const play = (el: HTMLElement) => {
        const style = getComputedStyle(el);
        const kind = el.dataset.reveal === 'up' ? 'up'
          : revealKind(parseFloat(style.fontSize), (el.textContent ?? '').trim().length, el.querySelector('svg, img') !== null);
        gsap.set(el, { autoAlpha: 1 });
        if (kind === 'words') {
          const split = SplitText.create(el, {
            type: 'lines,words', mask: 'lines', autoSplit: true,
            onSplit: (self) => gsap.from(self.words, {
              yPercent: 110, duration: 0.8, ease: 'expo.out', stagger: 0.045,
              onComplete: () => { split.revert(); },
            }),
          });
          undo.push(() => split.revert());
        } else {
          const t = gsap.fromTo(el, { autoAlpha: 0, y: 18 }, { autoAlpha: 1, y: 0, duration: 0.7, ease: 'power3.out', clearProps: 'transform,opacity,visibility' });
          undo.push(() => { t.kill(); gsap.set(el, { clearProps: 'all' }); });
        }
      };

      io = new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          io!.unobserve(e.target);
          play(e.target as HTMLElement);
        }
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.15 });

      const scan = () => {
        frame = 0;
        document.querySelectorAll<HTMLElement>(TARGETS).forEach((el) => {
          if (seen.has(el) || el.closest(SKIP) || !(el.textContent ?? '').trim()) return;
          seen.add(el);
          // Hidden only once GSAP is here to bring it back.
          gsap.set(el, { autoAlpha: 0 });
          undo.push(() => gsap.set(el, { clearProps: 'all' }));
          io!.observe(el);
        });
      };
      scan();
      // Pages that load parts later (lists, lazy sections).
      mo = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(scan); });
      mo.observe(document.getElementById('root') ?? document.body, { childList: true, subtree: true });
    }).catch(() => { /* no animation; the text is already there */ });

    return () => {
      cancelled = true;
      io?.disconnect(); mo?.disconnect();
      if (frame) cancelAnimationFrame(frame);
      undo.forEach((u) => u());
    };
  }, [enabled, pathname]);

  return null;
}
