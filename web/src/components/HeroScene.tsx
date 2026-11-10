import { useEffect, useRef, useState } from 'react';
import { useSiteLang } from '../lib/siteLang';

/**
 * Home hero, drawn: orders from the stall, WhatsApp and the website come off
 * one stock count, then a carton leaves for the buyer. One order at a time,
 * on a loop; it rests when off screen, and stands still for reduced motion.
 * Fixed colours (black panel), so it looks the same in light and dark.
 */
const LINE = '#E6E6E6';
const SIGNAL = '#FF3300';

// A walk-in buys a pair; resellers order by the dozen.
const ORDERS = [
  { ch: 0, qty: 2, tier: 'retail' },
  { ch: 1, qty: 24, tier: 'wholesale' },
  { ch: 2, qty: 12, tier: 'wholesale' },
] as const;
const CX = [70, 200, 330]; // channel tile centres

type Phase = { kind: 'idle' | 'deliver' | 'restock'; n: number } | { kind: 'order'; ch: number; n: number };
type Chip = { n: number; qty: number; tier?: string };

export default function HeroScene() {
  const { t } = useSiteLang();
  const ref = useRef<SVGSVGElement>(null);
  const [still] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [visible, setVisible] = useState(false);
  const [count, setCount] = useState(still ? 203 : 240);
  const countRef = useRef(count);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle', n: 0 });
  const [chip, setChip] = useState<Chip | null>(still ? { n: 0, qty: -12, tier: 'wholesale' } : null);

  useEffect(() => {
    const el = ref.current;
    if (!el || still) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting && !document.hidden));
    const onVis = () => setVisible(!document.hidden && el.getBoundingClientRect().bottom > 0 && el.getBoundingClientRect().top < innerHeight);
    io.observe(el);
    document.addEventListener('visibilitychange', onVis);
    return () => { io.disconnect(); document.removeEventListener('visibilitychange', onVis); };
  }, [still]);

  useEffect(() => {
    if (!visible) return;
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => { timers.push(window.setTimeout(fn, ms)); };
    const change = (by: number, n: number, tier?: string) => {
      countRef.current += by;
      setCount(countRef.current);
      setChip({ n, qty: by, tier });
    };
    let i = 0;
    let seq = Date.now();
    const step = () => {
      const n = ++seq;
      if (i === 0 && countRef.current < 90) {
        setPhase({ kind: 'restock', n });
        later(400, () => change(200, n));
        later(2000, step);
        return;
      }
      if (i < 3) {
        const o = ORDERS[i];
        setPhase({ kind: 'order', ch: o.ch, n });
        later(900, () => change(-o.qty, n, o.tier));
        later(2200, step);
      } else {
        setPhase({ kind: 'deliver', n });
        later(3800, step);
      }
      i = (i + 1) % 4;
    };
    later(600, step);
    return () => timers.forEach(clearTimeout);
  }, [visible]);

  const lit = (k: number) => phase.kind === 'order' && phase.ch === k;
  const boxes = count > 160 ? 3 : count > 80 ? 2 : 1;
  const low = count < 100;
  const lowText = t('Running out');
  const delivering = phase.kind === 'deliver';
  const label = `${t('Stall')}, WhatsApp, ${t('Website')} → ${t('One stock count')} → ${t('Delivered')}`;

  return (
    <svg ref={ref} viewBox="0 0 400 456" className="w-full max-w-[460px] h-auto select-none" role="img" aria-label={label}>
      <defs>
        <pattern id="hh-grid" width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="0.9" fill={LINE} opacity="0.14" />
        </pattern>
      </defs>
      <rect width="400" height="456" fill="url(#hh-grid)" />

      {/* Where orders come from */}
      <g fill="none" stroke={LINE} strokeWidth="2">
        {CX.map((cx, k) => (
          <rect key={cx} x={cx - 54} y="20" width="108" height="84" stroke={lit(k) ? SIGNAL : LINE} className="transition-[stroke] duration-200" />
        ))}
        {/* Stall: awning, posts, counter */}
        <path d="M44 38 L48 28 H92 L96 38 Z" />
        <path d="M44 38 a6.5 6.5 0 0 0 13 0 a6.5 6.5 0 0 0 13 0 a6.5 6.5 0 0 0 13 0 a6.5 6.5 0 0 0 13 0" />
        <path d="M48 46 V66 M92 46 V66 M42 66 H98" />
        <rect x="62" y="56" width="10" height="10" fill={SIGNAL} stroke="none" />
        {/* WhatsApp: a chat bubble */}
        <rect x="176" y="28" width="48" height="32" rx="8" />
        <path d="M188 60 l-6 9 l14 -9" strokeLinejoin="round" />
        {/* Website: a browser window with one product */}
        <rect x="304" y="28" width="52" height="40" />
        <path d="M304 37 H356 M322 46 H346 M322 52 H340" />
        <rect x="310" y="44" width="8" height="16" fill={SIGNAL} stroke="none" />
      </g>
      <g fill={LINE}>
        <circle cx="190" cy="44" r="2.5" /><circle cx="200" cy="44" r="2.5" /><circle cx="210" cy="44" r="2.5" />
        <circle cx="309" cy="32.5" r="1.5" /><circle cx="314" cy="32.5" r="1.5" /><circle cx="319" cy="32.5" r="1.5" />
      </g>
      <g className="font-tech uppercase" fontSize="11" letterSpacing="1.2" textAnchor="middle" fill={LINE}>
        <text x={CX[0]} y="92">{t('Stall')}</text>
        <text x={CX[1]} y="92">WhatsApp</text>
        <text x={CX[2]} y="92">{t('Website')}</text>
      </g>

      {/* Wires into the one count */}
      <path d="M70 104 V140 H330 V104 M200 104 V184" fill="none" stroke={LINE} strokeWidth="2" opacity="0.3" />
      <rect x="196" y="136" width="8" height="8" fill={LINE} opacity="0.5" />
      {phase.kind === 'order' && <circle key={phase.n} r="6" fill={SIGNAL} className={`hh-dot hh-dot-${phase.ch}`} />}

      {/* One stock count */}
      <rect x="40" y="184" width="320" height="124" fill="#111" stroke={LINE} strokeWidth="2" />
      <text x="58" y="208" className="font-tech uppercase" fontSize="11" letterSpacing="1.2" fill={LINE} opacity="0.65">{t('One stock count')}</text>
      {low && (
        <g className="hh-rise">
          <rect x={346 - (lowText.length * 6.8 + 16)} y="194" width={lowText.length * 6.8 + 16} height="20" fill={SIGNAL} />
          <text x={346 - 8} y="208" textAnchor="end" className="font-tech uppercase" fontSize="10.5" letterSpacing="0.6" fill="#000">{lowText}</text>
        </g>
      )}
      <text key={count} x="54" y="274" className={`font-sans ${still ? '' : 'hh-num'}`} fontSize="76" fontWeight="800" letterSpacing="-3" fill={LINE} style={{ fontVariantNumeric: 'tabular-nums' }}>{count}</text>
      {chip && (
        <text key={chip.n} x="58" y="296" className="font-tech uppercase hh-rise" fontSize="12" letterSpacing="0.8" fill={SIGNAL}>
          {chip.qty > 0
            ? `+${chip.qty} · ${t('Restocked')}`
            : `−${t('{n} pcs', { n: -chip.qty })} · ${t(chip.tier ?? '')}`}
        </text>
      )}
      <g fill="none" stroke={LINE} strokeWidth="2">
        {boxes >= 3 && <g className="hh-rise"><rect x="286" y="222" width="36" height="32" /><path d="M304 222 V232" /></g>}
        {boxes >= 2 && <g><rect x="306" y="256" width="36" height="32" /><path d="M324 256 V266" /></g>}
        <rect x="266" y="256" width="36" height="32" /><path d="M284 256 V266" />
      </g>

      {/* Out to the buyer */}
      <path d="M200 308 V336 H40 V398" fill="none" stroke={LINE} strokeWidth="2" opacity="0.3" />
      {delivering && <rect key={phase.n} x="-6" y="-6" width="12" height="12" fill={SIGNAL} className="hh-carton" />}
      <path d="M24 410 H376" stroke={LINE} strokeWidth="2" strokeDasharray="10 8" opacity="0.35" />
      <rect x="35" y="405" width="10" height="10" fill={LINE} />
      <rect x="355" y="405" width="10" height="10" fill={LINE} />
      <g className="font-tech uppercase" fontSize="11" letterSpacing="1.2" fill={LINE} opacity="0.65">
        <text x="24" y="440">Balogun</text>
        <text x="376" y="440" textAnchor="end">Abuja</text>
      </g>
      <g key={delivering ? `go${phase.n}` : 'wait'} className={delivering ? 'hh-van-go' : still ? '' : 'hh-van-wait'} style={still ? { transform: 'translateX(16px)' } : undefined}>
        <g fill="#000" stroke={LINE} strokeWidth="2">
          <rect x="0" y="378" width="40" height="22" />
          <path d="M40 386 H50 L56 393 V400 H40 Z" />
          <circle cx="11" cy="404" r="5" />
          <circle cx="44" cy="404" r="5" />
        </g>
        <rect x="8" y="383" width="13" height="11" fill={SIGNAL} className="hh-load" />
      </g>
      {delivering && (
        <g key={`s${phase.n}`} className="hh-stamp">
          <rect x="262" y="350" width="112" height="26" fill="none" stroke={SIGNAL} strokeWidth="2.5" />
          <text x="318" y="368" textAnchor="middle" className="font-sans uppercase" fontSize="13" fontWeight="800" letterSpacing="1.5" fill={SIGNAL}>{t('Delivered')} ✓</text>
        </g>
      )}
    </svg>
  );
}
