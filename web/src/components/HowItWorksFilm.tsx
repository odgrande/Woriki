import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Check, Clock, MessageCircle, Pause, Play, Truck } from 'lucide-react';
import { st, useSiteLang } from '../lib/siteLang';

// "How Woriki works": one order, start to finish, played on a phone. Built
// from the page itself (no video file), so it loads at once and reads well on
// any screen. It pauses when it is off screen or when the viewer asks, and
// people who turn motion off see every scene laid out instead.

const MS = 3400;
const rise = (i: number): CSSProperties => ({ animationDelay: `${120 + i * 160}ms` });

function Count({ from, to, on }: { from: number; to: number; on: boolean }) {
  const [n, setN] = useState(from);
  useEffect(() => {
    if (!on) { setN(from); return; }
    let x = from;
    const id = window.setInterval(() => { x -= 2; setN(Math.max(x, to)); if (x <= to) window.clearInterval(id); }, 28);
    return () => window.clearInterval(id);
  }, [on, from, to]);
  return <>{n}</>;
}

const scenes: { title: string; caption: string; screen: (on: boolean) => ReactNode }[] = [
  {
    title: 'Add your products', caption: 'Mama Bisi adds gold hoops from her phone: a photo, the retail and wholesale price, and how many she has.',
    screen: () => (
      <div className="grid gap-2 text-[11px]">
        <p className="film-rise label text-[9px]" style={rise(0)}>{st('New product')}</p>
        <div className="film-rise h-20 border-2 border-black bg-[#D4AF37] grid place-items-end p-1" style={rise(1)}><span className="bg-white px-1 font-tech text-[8px] uppercase">{st('Gold')}</span></div>
        <p className="film-rise border-2 border-black px-2 py-1.5 font-bold" style={rise(2)}>{st('Gold hoop earrings')}</p>
        <div className="film-rise grid grid-cols-2 gap-1" style={rise(3)}>
          <p className="border-2 border-black px-2 py-1"><span className="block font-tech text-[8px] uppercase opacity-60">{st('Retail')}</span>₦4,500</p>
          <p className="border-2 border-black px-2 py-1"><span className="block font-tech text-[8px] uppercase opacity-60">{st('Wholesale, 12+')}</span>₦3,000</p>
        </div>
        <p className="film-rise border-2 border-black px-2 py-1" style={rise(4)}><span className="font-tech text-[8px] uppercase opacity-60">{st('In stock')}</span> 240</p>
        <p className="film-rise bg-[#FF3300] text-white text-center py-2 font-bold uppercase" style={rise(5)}>{st('Add')}</p>
      </div>
    ),
  },
  {
    title: 'Share one link', caption: 'She posts her store link on WhatsApp. Buyers open it on their phones: no app, no account.',
    screen: () => (
      <div className="grid gap-2 text-[11px] bg-[#ECE5DD] h-full p-2 content-start border-2 border-black">
        <p className="film-rise bg-[#075E54] text-white -mx-2 -mt-2 px-2 py-2 font-bold flex items-center gap-2" style={rise(0)}><MessageCircle className="w-3.5 h-3.5" /> {st('Lagos traders')}</p>
        <div className="film-rise justify-self-end max-w-[85%] bg-[#DCF8C6] p-2 grid gap-1 shadow" style={rise(1)}>
          <span className="border border-black/20 bg-white p-1.5 grid gap-0.5"><span className="font-bold">Mama Bisi Beads</span><span className="opacity-60">woriki.app/s/mama-bisi</span></span>
          <span>{st('New stock! Gold hoops, wholesale from 12 pieces.')}</span>
          <span className="justify-self-end font-tech text-[8px] opacity-60">10:40 ✓✓</span>
        </div>
        <p className="film-rise max-w-[70%] bg-white p-2 shadow" style={rise(3)}>{st('Ordering now 👍')}</p>
      </div>
    ),
  },
  {
    title: 'A buyer orders', caption: 'Tunde, an approved reseller, orders 50. He sees the wholesale price, and the pieces are held for him while he pays.',
    screen: () => (
      <div className="grid gap-2 text-[11px]">
        <div className="film-rise h-16 border-2 border-black bg-[#D4AF37]" style={rise(0)} />
        <p className="film-rise font-bold" style={rise(1)}>{st('Gold hoop earrings')}</p>
        <p className="film-rise flex items-center gap-2" style={rise(2)}><span className="text-lg font-extrabold">₦3,000</span><span className="bg-black text-white font-tech text-[8px] uppercase px-1">{st('Wholesale')}</span></p>
        <p className="film-rise border-2 border-black px-2 py-1 flex justify-between" style={rise(3)}><span>{st('Quantity')}</span><b>50</b></p>
        <p className="film-rise bg-[#FF3300] text-white text-center py-2 font-bold uppercase flex items-center justify-center gap-1.5" style={rise(4)}><Clock className="w-3.5 h-3.5" /> {st('Held for you · {time}', { time: '14:59' })}</p>
      </div>
    ),
  },
  {
    title: 'Paid straight to her', caption: 'He pays ₦150,000 by transfer into her own payment account. Woriki records it and never holds the money.',
    screen: () => (
      <div className="grid place-items-center gap-3 py-6 text-center">
        <span className="film-rise rotate-[-10deg] border-4 border-[#FF3300] text-[#FF3300] font-extrabold text-3xl px-3 py-1 tracking-widest" style={rise(0)}>{st('PAID')}</span>
        <p className="film-rise text-2xl font-extrabold" style={rise(1)}>₦150,000</p>
        <p className="film-rise font-tech text-[9px] uppercase" style={rise(2)}>{st('Into Mama Bisi’s account')}</p>
        <p className="film-rise font-tech text-[8px] uppercase opacity-60" style={rise(3)}>{st('Woriki never holds it')}</p>
      </div>
    ),
  },
  {
    title: 'One stock count', caption: 'The 50 come off everywhere at once: her website, WhatsApp orders and the stall. She never sells what she does not have.',
    screen: (on) => (
      <div className="grid gap-2 py-2 text-[11px]">
        {['Website', 'WhatsApp', 'Stall'].map((c, i) => (
          <div key={c} className="film-rise border-2 border-black px-3 py-2 flex items-center justify-between" style={rise(i)}>
            <span className="font-tech text-[9px] uppercase">{st(c)}</span><span className="text-2xl font-extrabold tabular-nums"><Count from={240} to={190} on={on} /></span>
          </div>
        ))}
        <p className="film-rise font-tech text-[8px] uppercase text-center opacity-60" style={rise(3)}>{st('One number, every channel')}</p>
      </div>
    ),
  },
  {
    title: 'Courier booked by itself', caption: 'A courier is booked the moment the order is paid, and the waybill goes to Tunde. Or she sends it her own way.',
    screen: () => (
      <div className="grid gap-2 text-[11px]">
        <Truck className="film-rise w-10 h-10 mx-auto my-2" style={rise(0)} />
        <p className="film-rise border-2 border-black px-2 py-1.5 flex justify-between" style={rise(1)}><span>{st('Courier')}</span><b>GIG Logistics</b></p>
        <p className="film-rise border-2 border-black px-2 py-1.5 flex justify-between" style={rise(2)}><span>{st('Waybill')}</span><b className="font-tech">GIG-48213</b></p>
        <p className="film-rise border-2 border-black px-2 py-1.5 flex justify-between" style={rise(3)}><span>{st('Pickup')}</span><b>{st('Today, 2pm')}</b></p>
        <p className="film-rise bg-black text-white text-center py-1.5 font-tech text-[9px] uppercase" style={rise(4)}>{st('Booked automatically')}</p>
      </div>
    ),
  },
  {
    title: 'He tracks it', caption: 'Tunde follows every step on his tracking link: packed, sent, at the park, delivered. Nobody calls to ask.',
    screen: () => (
      <div className="grid gap-2 text-[11px]">
        <p className="film-rise font-bold" style={rise(0)}>{st('Order {ref}', { ref: 'WRK-48213' })}</p>
        {['Paid', 'Packed', 'Sent', 'At the park', 'Delivered'].map((s, i) => (
          <p key={s} className="film-rise flex items-center gap-2" style={rise(i + 1)}>
            <span className={`w-5 h-5 grid place-items-center border-2 border-black ${i < 5 ? 'bg-[#FF3300] text-white border-[#FF3300]' : ''}`}><Check className="w-3 h-3" /></span>
            <span className={i === 4 ? 'font-extrabold uppercase' : ''}>{st(s)}</span>
          </p>
        ))}
      </div>
    ),
  },
];

function Phone({ children }: { children: ReactNode }) {
  return (
    <div className="keep-light w-[230px] h-[410px] border-[6px] border-black rounded-[30px] bg-white text-black p-4 pt-8 relative shrink-0 shadow-[8px_8px_0_#000] overflow-hidden">
      <span className="absolute top-2 left-1/2 -translate-x-1/2 w-16 h-3 bg-black rounded-full" aria-hidden />
      <div className="h-full overflow-hidden">{children}</div>
    </div>
  );
}

export default function HowItWorksFilm({ dark = false, note = 'Mama Bisi and Tunde are examples.' }: { dark?: boolean; note?: string }) {
  const reduced = typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const { t } = useSiteLang();
  const [n, setN] = useState(0);
  const [paused, setPaused] = useState(false);
  const [seen, setSeen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // Plays only while on screen.
  useEffect(() => {
    const el = box.current;
    if (!el || !('IntersectionObserver' in window)) { setSeen(true); return; }
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const playing = seen && !paused && !reduced;
  useEffect(() => {
    if (!playing) return;
    const id = window.setTimeout(() => setN((x) => (x + 1) % scenes.length), MS);
    return () => window.clearTimeout(id);
  }, [playing, n]);

  if (reduced) {
    return (
      <ol className="grid sm:grid-cols-2 lg:grid-cols-4 gap-0.5 bg-ink border-beam">
        {scenes.map((s, i) => (
          <li key={s.title} className="bg-concrete text-rebar p-5 grid gap-3 justify-items-center text-center content-start">
            <p className="label text-[10px] text-signal">{t('Step {n} · {title}', { n: i + 1, title: t(s.title) })}</p>
            <Phone>{s.screen(true)}</Phone>
            <p className="text-sm opacity-80">{t(s.caption)}</p>
          </li>
        ))}
      </ol>
    );
  }
  const s = scenes[n];
  return (
    <div ref={box} className={`grid md:grid-cols-[auto_1fr] gap-8 md:gap-14 items-center ${playing ? '' : 'film-paused'}`}>
      <div className="justify-self-center"><Phone><div key={n} className="h-full">{s.screen(seen)}</div></Phone></div>
      <div className="grid gap-6 min-w-0">
        <div aria-live="polite">
          <p className="label text-signal mb-2">{t('Step {n} of {total}', { n: n + 1, total: scenes.length })}</p>
          <p key={n} className="film-rise text-4xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t(s.title)}</p>
          <p key={`c${n}`} className="film-rise mt-4 text-lg leading-relaxed opacity-80 max-w-[48ch]" style={{ animationDelay: '150ms' }}>{t(s.caption)}</p>
        </div>
        <ol className="grid gap-1" style={{ gridTemplateColumns: `repeat(${scenes.length}, minmax(0, 1fr))` }} aria-label={t('Scenes')}>
          {scenes.map((x, i) => (
            <li key={x.title}>
              <button onClick={() => setN(i)} aria-label={t('Show step {n}: {title}', { n: i + 1, title: t(x.title) })} aria-current={i === n} className={`block h-2 w-full ${dark ? 'bg-white/20' : 'bg-ink/15'} relative overflow-hidden`}>
                {i < n && <span className="absolute inset-0 bg-signal" />}
                {i === n && <span key={`f${n}`} className="film-fill absolute inset-0 bg-signal" style={{ ['--film-ms' as string]: `${MS}ms` } as CSSProperties} />}
              </button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-4">
          <button onClick={() => setPaused(!paused)} className={`border-2 ${dark ? 'border-white' : 'border-ink'} px-3 py-1.5 label text-[10px] flex items-center gap-2`} aria-pressed={paused}>
            {paused ? <><Play className="w-3.5 h-3.5" /> {t('Play')}</> : <><Pause className="w-3.5 h-3.5" /> {t('Pause')}</>}
          </button>
          <p className="font-tech text-[10px] uppercase opacity-50">{t(note)}</p>
        </div>
      </div>
    </div>
  );
}
