import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BadgeCheck, Check, Clock, Lock, Store, Truck } from 'lucide-react';
import PageShell from '../components/PageShell';
import RevealText from '../components/RevealText';
import { START_URL } from '../components/SiteHeader';

// Six scenes of one order, played on a phone frame. Reduced-motion visitors
// get all six side by side instead of an animation.
const scenes: { title: string; caption: string; screen: ReactNode }[] = [
  {
    title: 'Open the link', caption: 'Tunde taps the store link Mama Bisi posted on her WhatsApp status. No app, no account.',
    screen: (
      <div className="grid gap-2">
        <div className="h-3 w-24 bg-black" />
        {['#D4AF37', '#30B5A8'].map((c) => <div key={c} className="h-16 border-2 border-black" style={{ background: c }} />)}
        <div className="h-2 w-16 bg-black/30" />
      </div>
    ),
  },
  {
    title: 'Tap a colour', caption: 'He taps rose gold. The whole frame changes to rose gold, so he cannot order the wrong one.',
    screen: (
      <div className="grid gap-2">
        <div className="h-24 border-2 border-black transition-colors duration-500 bg-[#C98B8B]" />
        <div className="grid grid-cols-4 gap-0.5 bg-black border-2 border-black">
          {['#D4AF37', '#C9CCD1', '#C98B8B', '#4A4D52'].map((c, i) => <div key={c} className={`h-7 ${i === 2 ? 'outline outline-4 outline-[#FF3300] -outline-offset-4' : ''}`} style={{ background: c }} />)}
        </div>
      </div>
    ),
  },
  {
    title: 'Held for him', caption: 'He orders 50 pieces. They are held for 15 minutes while he pays, so nobody else can take them.',
    screen: (
      <div className="grid place-items-center gap-2 py-4">
        <div className="w-20 h-20 rounded-full border-[3px] border-black grid place-items-center"><Clock className="w-8 h-8" /></div>
        <p className="text-2xl font-extrabold">14:59</p>
        <p className="font-tech text-[9px] uppercase flex items-center gap-1"><Lock className="w-3 h-3" /> 50 pieces held</p>
      </div>
    ),
  },
  {
    title: 'Paid', caption: 'He pays by bank transfer. Woriki confirms it on its own; Mama Bisi does not check her bank app.',
    screen: (
      <div className="grid place-items-center gap-3 py-6">
        <span className="rotate-[-12deg] border-4 border-[#FF3300] text-[#FF3300] font-extrabold text-3xl px-3 py-1 tracking-widest">PAID</span>
        <p className="font-tech text-[10px] uppercase">₦150,000 · wholesale</p>
      </div>
    ),
  },
  {
    title: 'One count', caption: 'At the stall, the shop phone already shows 50 fewer. The website, WhatsApp and stall all share that number.',
    screen: (
      <div className="grid gap-2 py-2">
        <div className="flex justify-between font-tech text-[9px] uppercase"><span>Web</span><span>WhatsApp</span><span>Stall</span></div>
        <div className="grid grid-cols-3 gap-1">{[0, 1, 2].map((i) => <div key={i} className="h-2 bg-black" />)}</div>
        <div className="border-[3px] border-black p-3 text-center"><p className="text-4xl font-extrabold leading-none">190</p><p className="font-tech text-[9px] uppercase">was 240</p></div>
      </div>
    ),
  },
  {
    title: 'On the way', caption: 'Her staff tick packaged, waybill sent, at the park. Tunde follows it on his tracking link instead of calling.',
    screen: (
      <div className="grid gap-3 py-4">
        <Truck className="w-10 h-10 mx-auto" />
        <div className="grid grid-cols-4 gap-1">{[1, 1, 1, 0].map((on, i) => <span key={i} className={`h-2 ${on ? 'bg-[#FF3300]' : 'bg-black/15'}`} />)}</div>
        <p className="font-tech text-[9px] uppercase text-center">Waybill GIG-48213 · at the park</p>
      </div>
    ),
  },
];

function useReduced() {
  const [r] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  return r;
}

function Phone({ children, active = true }: { children: ReactNode; active?: boolean }) {
  return (
    <div className={`w-[220px] h-[400px] border-[6px] border-black rounded-[28px] bg-white text-black p-4 pt-8 relative shrink-0 ${active ? '' : 'opacity-90'}`}>
      <span className="absolute top-2 left-1/2 -translate-x-1/2 w-16 h-3 bg-black rounded-full" aria-hidden />
      <div className="h-full overflow-hidden">{children}</div>
    </div>
  );
}

function Film() {
  const reduced = useReduced();
  const [n, setN] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (reduced || paused) return;
    const id = window.setInterval(() => setN((x) => (x + 1) % scenes.length), 2800);
    return () => window.clearInterval(id);
  }, [reduced, paused]);

  if (reduced) {
    return (
      <ol className="grid sm:grid-cols-2 lg:grid-cols-3 gap-0.5 bg-ink border-beam">
        {scenes.map((s, i) => (
          <li key={s.title} className="bg-concrete p-5 grid gap-3 justify-items-center text-center">
            <p className="label text-[10px] text-signal">Step {i + 1} · {s.title}</p>
            <Phone>{s.screen}</Phone>
            <p className="text-sm opacity-80">{s.caption}</p>
          </li>
        ))}
      </ol>
    );
  }

  const s = scenes[n];
  return (
    <div className="grid md:grid-cols-[auto_1fr] gap-8 md:gap-14 items-center" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="justify-self-center">
        <Phone><div key={n} className="feed-in">{s.screen}</div></Phone>
      </div>
      <div className="grid gap-6 min-w-0">
        <div aria-live="polite">
          <p className="label text-signal mb-2">Step {n + 1} of {scenes.length}</p>
          <RevealText as="p" key={n} className="text-4xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.9]" stagger={0.08}>{s.title}</RevealText>
          <p className="mt-4 text-lg leading-relaxed opacity-80 max-w-[48ch]">{s.caption}</p>
        </div>
        <ol className="grid grid-cols-6 gap-1" aria-label="Scenes">
          {scenes.map((x, i) => (
            <li key={x.title}>
              <button onClick={() => setN(i)} aria-label={`Show step ${i + 1}: ${x.title}`} aria-current={i === n}
                className={`h-2 w-full ${i <= n ? 'bg-signal' : 'bg-ink/15'} hover:bg-ink`} />
            </li>
          ))}
        </ol>
        <p className="font-tech text-[10px] uppercase opacity-50">Mama Bisi and Tunde are examples. Hover to pause.</p>
      </div>
    </div>
  );
}

const beliefs: { icon: typeof Check; title: string; body: string }[] = [
  { icon: Store, title: 'Built for people who sell by the dozen', body: 'Most store builders are made for one-piece-at-a-time shops. Woriki starts from the wholesaler: resellers, walk-in buyers and stall staff, on the same day, from the same stock.' },
  { icon: Check, title: 'The number on the screen is the truth', body: 'If the store says 12 are left, 12 are left. Two buyers can never pay for the same last piece, and every sale, restock and recount is written down.' },
  { icon: BadgeCheck, title: 'Simple enough for anyone at the stall', body: 'No training classes. If you can send a WhatsApp message, you can add a product, record a sale and send a waybill number.' },
  { icon: Lock, title: 'Your customers stay yours', body: 'We do not sell data or show ads. Buyers see only their own orders, and your stock and prices are visible only to your team.' },
];

// What broke the day before, and what Woriki does instead.
const fixes: [string, string, string][] = [
  ['Wholesale prices on a second website', 'One link, two prices', 'Approved resellers see their price; everyone else sees retail, or wholesale from your minimum.'],
  ['WhatsApp orders the stock never heard about', 'One count for every channel', 'Website, WhatsApp and stall sales all come off the same number, the moment they happen.'],
  ['Colour choices nobody could see', 'Big swatches that change the photo', 'Buyers tap a colour and see that colour, so 50 pieces arrive in the right one.'],
  ['Fifty calls asking “has it left?”', 'A tracking link for every order', 'Paid, packed, waybill sent, at the park, delivered. Buyers check the link instead of calling.'],
];

const facts: [string, string][] = [
  ['1', 'stock count per item, shared by every channel'],
  ['15 min', 'hold while a buyer pays, so nobody oversells'],
  ['₦0', 'to open a store. No card needed'],
  ['2', 'prices on one link: retail and wholesale'],
];

export default function About() {
  return (
    <PageShell title="Why Woriki exists." kicker="About">
      <div className="grid gap-16 lg:gap-24">
        {/* The story, next to the place it comes from. */}
        <section className="grid lg:grid-cols-[1.15fr_1fr] border-beam">
          <div className="p-6 lg:p-12 grid gap-6 content-center lg:border-beam-r border-beam-b lg:border-b-0">
            <p className="label text-signal">The story</p>
            <p className="text-2xl lg:text-[2.1rem] font-bold leading-snug tracking-tight [text-wrap:pretty]">
              Ask a Lagos wholesaler about online store builders and you hear the same story: each one is missing a piece that breaks the day.
            </p>
            <p className="text-lg leading-relaxed opacity-80 max-w-[54ch]">
              Woriki is one place for all of it: one stock count shared by your website, WhatsApp and stall, one link where retail buyers and
              approved wholesalers each see their own price, and a tracking link for every order.
            </p>
          </div>
          <figure className="group relative min-h-[300px] lg:min-h-[460px] overflow-hidden bg-rebar">
            <img src="/img/market-street.webp" alt="A busy Lagos market street" loading="lazy" className="mono-img absolute inset-0 w-full h-full object-cover" />
            <figcaption className="absolute left-0 bottom-0 bg-concrete border-t-2 border-r-2 border-black px-4 py-2 font-tech text-[10px] uppercase">Lagos · market day</figcaption>
          </figure>
        </section>

        {/* Before and after, one row per problem. */}
        <section className="grid gap-6">
          <h2 className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">What broke the day. What Woriki does.</h2>
          <ol className="border-beam">
            {fixes.map(([before, after, how], i) => (
              <li key={after} className="grid md:grid-cols-[64px_1fr_1.2fr] border-b-2 border-black last:border-b-0">
                <span className="hidden md:grid place-items-center border-r-2 border-black font-tech text-xs">{String(i + 1).padStart(2, '0')}</span>
                <p className="p-5 lg:p-6 md:border-r-2 border-black font-tech text-[13px] uppercase opacity-70 line-through decoration-signal decoration-[1.5px] self-center">{before}</p>
                <div className="px-5 pb-5 md:p-6 grid gap-1">
                  <p className="font-extrabold uppercase text-lg leading-tight">{after}</p>
                  <p className="text-sm opacity-75 leading-relaxed">{how}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section aria-label="Woriki in numbers" className="grid grid-cols-2 lg:grid-cols-4 gap-0.5 bg-ink border-beam">
          {facts.map(([n, d]) => (
            <div key={d} className="bg-concrete p-6 lg:p-8 grid gap-2 content-start">
              <p className="text-5xl lg:text-6xl font-extrabold tracking-tightest">{n}</p>
              <p className="font-tech text-[11px] uppercase opacity-70 leading-relaxed">{d}</p>
            </div>
          ))}
        </section>

        <section className="grid gap-6">
          <h2 className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">One order, start to finish</h2>
          <div className="border-beam p-6 lg:p-12"><Film /></div>
        </section>

        <section className="grid gap-6">
          <h2 className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">What we believe</h2>
          <ul className="grid sm:grid-cols-2 gap-0.5 bg-ink border-beam">
            {beliefs.map(({ icon: Icon, title, body }) => (
              <li key={title} className="bg-concrete p-6 lg:p-10 grid gap-3 content-start">
                <Icon className="w-7 h-7 text-signal" />
                <h3 className="font-extrabold uppercase text-xl leading-tight">{title}</h3>
                <p className="leading-relaxed opacity-80">{body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="border-beam bg-ink text-concrete grid lg:grid-cols-[1.4fr_1fr]">
          <div className="p-6 lg:p-12 grid gap-3 lg:border-r-2 border-concrete/20 border-b-2 lg:border-b-0">
            <p className="label text-signal">Built in Lagos, for markets like Balogun, Idumota and Trade Fair</p>
            <p className="text-4xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.88]">Open before the next market day.</p>
          </div>
          <div className="p-6 lg:p-12 grid gap-3 content-center">
            <Link to={START_URL} className="bg-signal text-white px-6 py-4 font-bold uppercase flex items-center justify-center gap-2 hover:bg-white hover:text-black">Start free <ArrowRight className="w-4 h-4" /></Link>
            <Link to="/switch" className="border-2 border-concrete px-6 py-4 font-bold uppercase text-center hover:bg-concrete hover:text-black">Switch to Woriki</Link>
            <Link to="/faq" className="font-tech text-[10px] uppercase underline text-center opacity-70 hover:opacity-100">How Woriki works</Link>
          </div>
        </section>
      </div>
    </PageShell>
  );
}
