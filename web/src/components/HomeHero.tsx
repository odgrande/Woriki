import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { START_URL } from './SiteHeader';
import { useSiteLang } from '../lib/siteLang';
import { afterBoot, reducedMotion } from '../lib/reveal';

/**
 * Home hero: the words are the picture. Letters rise in, then each full stop
 * becomes the trade it stands for: a stack of cartons (wholesale), one piece
 * (retail), the Woriki dot (one store). On scroll the lines drift apart.
 * Plain readable text until GSAP arrives, and for reduced-motion visitors.
 */
const noStop = (s: string) => s.replace(/[.。]\s*$/, '');

export default function HomeHero() {
  const { t } = useSiteLang();
  const ref = useRef<HTMLElement>(null);
  const w1 = noStop(t('Wholesale.'));
  const w2 = noStop(t('Retail.'));
  const w3 = noStop(t('One store.'));

  useEffect(() => {
    const root = ref.current;
    if (!root || reducedMotion()) return;
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    Promise.all([import('gsap'), import('gsap/SplitText'), import('gsap/ScrollTrigger'), afterBoot()])
      .then(([{ gsap }, { SplitText }, { ScrollTrigger }]) => {
        if (cancelled) return;
        gsap.registerPlugin(SplitText, ScrollTrigger);
        const q = gsap.utils.selector(root);
        const ctx = gsap.context(() => {
          const lines = q('[data-hh-line]');
          const splits = lines.map((el) => SplitText.create(el.querySelector('[data-hh-words]'), { type: 'lines,chars', mask: 'lines' }));
          // Room above and below each masked line, so Yorùbá and Igbo accents are never cut off.
          splits.forEach((s) => (s.masks as HTMLElement[]).forEach((m) => { m.style.paddingBlock = '0.2em'; m.style.marginBlock = '-0.2em'; }));
          // Once the letters land they go back to plain text: crisp edges, nothing left for screen readers to trip on.
          const tl = gsap.timeline({ defaults: { ease: 'expo.out' }, onComplete: () => splits.forEach((s) => s.revert()) });
          splits.forEach((s, i) => tl.from(s.chars, { yPercent: 120, duration: 1, stagger: 0.03 }, i * 0.14));
          tl.from(q('[data-hh-carton]'), { yPercent: -500, opacity: 0, duration: 0.8, ease: 'bounce.out', stagger: 0.12 }, 0.55)
            .from(q('[data-hh-piece]'), { yPercent: -500, opacity: 0, rotation: -40, duration: 0.8, ease: 'bounce.out' }, 0.8)
            .from(q('[data-hh-dot]'), { scale: 0, duration: 0.7, ease: 'back.out(3)' }, 1.05)
            .from(q('[data-hh-foot] > *'), { y: 24, opacity: 0, duration: 0.8, stagger: 0.1 }, 0.7);
          // Afterwards, small signs of life: the top carton hops, the single piece rocks.
          gsap.timeline({ repeat: -1, repeatDelay: 3.2, delay: 2.6 })
            .to(q('[data-hh-carton="top"]'), { yPercent: -60, duration: 0.28, ease: 'power2.out' })
            .to(q('[data-hh-carton="top"]'), { yPercent: 0, duration: 0.6, ease: 'bounce.out' })
            .to(q('[data-hh-piece]'), { rotation: 14, duration: 0.25, ease: 'power2.out' }, '+=0.6')
            .to(q('[data-hh-piece]'), { rotation: 0, duration: 1, ease: 'elastic.out(1, 0.3)' });
          // Scrolling away, the three lines drift apart.
          const drift = [-7, 7, -4];
          lines.forEach((el, i) => gsap.to(el, {
            xPercent: drift[i], ease: 'none',
            scrollTrigger: { trigger: root, start: 'top top', end: 'bottom top', scrub: 0.6 },
          }));
        }, root);
        cleanup = () => ctx.revert();
      })
      .catch(() => { /* no animation; the hero is already there */ });
    return () => { cancelled = true; cleanup?.(); };
  }, [w1, w2, w3]);

  return (
    <section ref={ref} className="border-beam-b overflow-hidden px-5 sm:px-8 lg:px-12 pt-8 sm:pt-10 lg:pt-12 pb-8 lg:pb-12" aria-labelledby="hero-title">
      <h1 id="hero-title" className="font-extrabold uppercase tracking-tightest leading-[0.86] text-[12.4vw] lg:text-[12vw] 2xl:text-[180px]" data-own-reveal="">
        <span data-hh-line className="flex items-baseline">
          <span data-hh-words>{w1}</span>
          <span className="shrink-0 inline-block relative w-[0.6em] h-[0.5em] ml-[0.06em]" aria-hidden>
            <span data-hh-carton className="absolute left-0 bottom-0 w-[0.26em] h-[0.24em] bg-signal" />
            <span data-hh-carton className="absolute left-[0.29em] bottom-0 w-[0.26em] h-[0.24em] bg-signal" />
            <span data-hh-carton="top" className="absolute left-[0.145em] bottom-[0.27em] w-[0.26em] h-[0.24em] bg-signal" />
          </span>
        </span>
        <span data-hh-line className="flex items-baseline justify-end">
          <span data-hh-words>{w2}</span>
          <span className="shrink-0 inline-block relative w-[0.32em] h-[0.24em] ml-[0.06em]" aria-hidden>
            <span data-hh-piece className="absolute left-0 bottom-0 w-[0.24em] h-[0.24em] bg-ink origin-bottom-right" />
          </span>
        </span>
        <span data-hh-line className="flex flex-wrap items-baseline text-signal">
          <span data-hh-words>{w3}</span>
          <span className="shrink-0 inline-block relative w-[0.3em] h-[0.24em] ml-[0.05em]" aria-hidden>
            <span data-hh-dot className="absolute left-0 bottom-0 w-[0.24em] h-[0.24em] rounded-full bg-signal hh-dot-pulse" />
          </span>
        </span>
      </h1>

      <div data-hh-foot className="mt-8 lg:mt-12 grid gap-6 md:grid-cols-[1fr_auto] md:items-end">
        <p className="text-xl lg:text-2xl font-medium leading-snug max-w-md">{t('Stock, orders and delivery for wholesalers.')}</p>
        <div className="grid gap-3 md:justify-items-end">
          <div className="flex flex-wrap gap-3">
            <Link to={START_URL} className="flex items-center gap-3 bg-signal text-white px-7 py-4 font-bold uppercase hover:bg-black">{t('Start free')} <ArrowRight className="w-4 h-4" /></Link>
            <Link to="/switch" className="border-beam px-6 py-[14px] label hover:bg-black hover:text-white">{t('Switch to Woriki')}</Link>
          </div>
          <p className="font-tech text-[10px] uppercase opacity-60">{t('Free forever · no card needed · Woriki never holds your money')}</p>
        </div>
      </div>
    </section>
  );
}
