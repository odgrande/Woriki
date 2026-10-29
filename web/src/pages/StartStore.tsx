import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, ChevronDown, MessageCircle, Minus, ShieldCheck, X } from 'lucide-react';
import { LogoA } from '../components/Logo';
import StoreSignup from '../components/StoreSignup';
import { START_URL } from '../components/SiteHeader';
import OfferBar, { Clock, useOffer } from '../components/OfferBar';
import LivePulse from '../components/LivePulse';
import Reviews from '../components/Reviews';
import Ticker from '../components/MarketTicker';
import People from '../components/People';
import { COMPANY } from '../lib/company';
import { FREE_LIMITS } from '../lib/plan';

// woriki.app/start: the page ads, flyers and WhatsApp messages point to.
// A sales page: the promise, the problems sellers told us about, what runs by
// itself, where the money goes, Free vs Pro, questions, one action. Every
// claim is true today; numbers are live or not shown; no dates about Woriki.

const pains = [
  { was: 'Sold out, still selling', fix: 'One stock count for your website, WhatsApp and the shop floor. A sale anywhere comes off everywhere, even recorded offline at the stall.' },
  { was: 'Hundreds of WhatsApp chats', fix: 'Every product has a link to paste in a chat. Orders land in one list with a number, the pieces held, and the reply written for you.' },
  { was: 'Uploading takes a week', fix: 'Photos and a price from your phone, every colour and size in one grid, or import your price list from a spreadsheet in one go.' },
  { was: 'Buyers pick the wrong colour', fix: 'Tap a colour and the photo changes to that colour, big, so nobody orders gold when they wanted silver.' },
  { was: 'Two shops for retail and wholesale', fix: 'One link. Walk-in buyers see retail prices; resellers you approve see wholesale, even below your minimum.' },
  { was: '“Has it left?” fifty times a day', fix: 'Every order has a tracking page: packed, sent, at the park, delivered. Buyers check it instead of calling you.' },
];

const automatic = [
  'Stock comes off the moment a sale is paid or confirmed, on every channel',
  'Pieces are held while a buyer pays, and go back on sale by themselves if they do not',
  'Couriers booked by themselves when an order is paid, if you switch it on',
  'The buyer’s tracking page and emails move on with every step',
  'WhatsApp messages for each step written for you, in English or Pidgin',
  'A sales email at 7pm every day, and low-stock alerts on Pro',
];

const compare: { row: string; notebook: boolean | string; builder: boolean | string; woriki: boolean | string }[] = [
  { row: 'Retail and wholesale prices on one link', notebook: false, builder: 'Rarely', woriki: true },
  { row: 'One stock count for WhatsApp, website and stall', notebook: false, builder: 'Website only', woriki: true },
  { row: 'Pieces held while the buyer pays', notebook: false, builder: 'Sometimes', woriki: true },
  { row: 'Courier booking and a tracking page', notebook: false, builder: 'Extra apps', woriki: true },
  { row: 'Works offline at the stall', notebook: true, builder: false, woriki: true },
  { row: 'Your money goes straight to you', notebook: true, builder: 'Varies', woriki: true },
  { row: 'Free to start and run', notebook: true, builder: 'Varies', woriki: true },
];

const questions = [
  { q: 'Do I need Pro?', a: `No. Free is free forever and runs your store end to end: your website, one stock count, wholesale prices, checkout, couriers and tracking, with unlimited orders. Free has fair limits, listed on the Pricing page (for example ${FREE_LIMITS.products} products on sale). When your store reaches one, we tell you there and then and Pro is there if you want it. Nothing you built is ever deleted.` },
  { q: 'Does Woriki hold my money?', a: 'Never. Card and transfer payments go into your own account at Bachs, our licensed payment provider, and you withdraw to your bank. Until your payment account is active, buyers send their order to your WhatsApp and pay you directly. Woriki only records the order, holds the pieces and tracks the delivery.' },
  { q: 'Is it hard to set up?', a: 'If you can post on WhatsApp, you can do it. Add a few products from your phone and share your link. Or leave your number below and we set it up with you.' },
  { q: 'Can my staff use it?', a: 'Yes. Staff record stall sales (even without data), log WhatsApp orders and tick delivery steps. Only the owner sees the money and the settings. Staff accounts come with Pro.' },
  { q: 'Who books the courier?', a: 'Your choice. Let Woriki book it the moment an order is paid, book it yourself with one tap, or send it your own way and type the waybill. Either way the buyer gets a tracking page.' },
  { q: 'Is a card needed?', a: 'No card to start, ever. If you choose Pro, you pay on the payment provider’s secure page by card or transfer, and it never renews by itself.' },
];

const SEEN = 'woriki-start-popup';

export default function StartStore() {
  const offer = useOffer();
  const open = offer?.state === 'open' && offer.left > 0;
  const [ask, setAsk] = useState(false);
  const [faq, setFaq] = useState<number | null>(0);
  useEffect(() => { document.title = 'Stock, orders and delivery for wholesalers · Woriki'; }, []);

  // "Before you go": once per visitor, when the mouse leaves for the tabs (computers),
  // or after a good look at the page (phones). Never on a first glance.
  useEffect(() => {
    let shown = false;
    try { shown = localStorage.getItem(SEEN) === '1'; } catch { /* show at most once this visit */ }
    if (shown) return;
    const start = Date.now();
    const show = () => {
      if (shown || Date.now() - start < 12_000) return;
      shown = true; setAsk(true);
      try { localStorage.setItem(SEEN, '1'); } catch { /* fine */ }
    };
    const leave = (e: MouseEvent) => { if (e.clientY <= 0 && !e.relatedTarget) show(); };
    const timer = window.setTimeout(() => { if (window.matchMedia('(pointer: coarse)').matches && window.scrollY > 900) show(); }, 45_000);
    document.addEventListener('mouseout', leave);
    return () => { document.removeEventListener('mouseout', leave); window.clearTimeout(timer); };
  }, []);
  useEffect(() => {
    if (!ask) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAsk(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [ask]);

  const cta = (label = 'Start free') => (
    <Link to={START_URL} className="inline-flex items-center gap-3 bg-signal text-white px-8 py-4 text-lg font-bold uppercase hover:bg-black">{label} <ArrowRight className="w-5 h-5" /></Link>
  );
  const mark = (v: boolean | string) => v === true ? <Check className="w-5 h-5 text-signal mx-auto" aria-label="Yes" /> : v === false ? <Minus className="w-5 h-5 opacity-40 mx-auto" aria-label="No" /> : <span className="font-tech text-[10px] uppercase opacity-70">{v}</span>;

  return (
    <div className="min-h-screen bg-concrete text-rebar flex flex-col">
      <div className="sticky top-0 z-40"><OfferBar /></div>
      <header className="px-5 sm:px-10 py-4 flex items-center justify-between gap-4 border-b-2 border-black">
        <Link to="/" aria-label="Woriki home"><LogoA className="w-[92px] text-[11px]" /></Link>
        <Link to="/login?next=/app" className="label text-[11px] underline underline-offset-4 hover:text-signal">Already selling? Sign in</Link>
      </header>

      <main className="flex-1">
        {/* The promise */}
        <section className="grid lg:grid-cols-[1.15fr_1fr] border-b-2 border-black">
          <div className="px-5 sm:px-10 py-10 lg:py-16 grid content-center gap-7 max-w-3xl min-w-0">
            <p className="label text-signal">Stock · orders · delivery · for wholesalers</p>
            <h1 className="text-[13vw] sm:text-7xl lg:text-[5.6vw] font-extrabold uppercase tracking-tightest leading-[0.86] [text-wrap:balance]">
              Stock. Orders. Delivery. <span className="text-signal">One place.</span>
            </h1>
            <p className="text-lg leading-relaxed max-w-xl">Free forever. Your money goes straight to you.</p>
            <div className="grid gap-2 justify-items-start">
              {cta()}
              <span className="font-tech text-[10px] uppercase opacity-60">Free forever · no card · your email and a code</span>
            </div>
            <LivePulse />
          </div>
          <div className="group relative min-h-[360px] lg:min-h-[600px] overflow-hidden bg-rebar border-t-2 lg:border-t-0 lg:border-l-2 border-black" aria-hidden>
            <img src="/img/hero-trader.webp" alt="" className="mono-img absolute inset-0 w-full h-full object-cover object-[50%_25%]" fetchPriority="high" />
            <div className="absolute left-5 right-5 sm:right-auto bottom-5 sm:w-80 bg-concrete border-beam shadow-[6px_6px_0_#000] grid">
              <p className="label text-[10px] px-4 pt-4">Order WRK-48213 · Balogun</p>
              <ol className="px-4 py-3 grid gap-1.5 font-tech text-[11px] uppercase">
                {[['10:42', 'Stock held · 24 pcs'], ['10:47', 'Paid · straight to your account'], ['13:05', 'Packed · courier booked by itself'], ['Next day', 'Delivered · buyer tracked it']].map(([t, s]) => (
                  <li key={t} className="flex gap-3"><span className="w-16 shrink-0 opacity-60">{t}</span><span>{s}</span></li>
                ))}
              </ol>
              <p className="bg-black text-white font-tech text-[10px] uppercase px-4 py-2">Example order · nobody called to ask</p>
            </div>
          </div>
        </section>

        <Ticker />

        {/* The offer, while it is open */}
        {open && offer && (
          <section className="bg-black text-concrete border-b-2 border-black px-5 sm:px-10 py-10 grid lg:grid-cols-[1.2fr_1fr] gap-8 items-center">
            <div className="grid gap-3">
              <p className="label text-signal">Only {offer.places} places · {offer.left} left</p>
              <h2 className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{offer.percent}% off Pro for your first {offer.payments} months.</h2>
              <p className="opacity-80 max-w-xl">Open your store while places last and, if you ever choose Pro, your first {offer.payments} monthly payments are half price. You never have to go Pro: Free runs your store and keeps running it.</p>
            </div>
            <div className="grid gap-4 justify-items-start">
              <Clock until={offer.ends} size="lg" />
              {cta('Take a place, start free')}
              <p className="font-tech text-[10px] uppercase opacity-60">A place is yours when your store opens to buyers · one per owner</p>
            </div>
          </section>
        )}

        <People />

        {/* The problems sellers told us about */}
        <section className="border-b-2 border-black" aria-labelledby="start-pains">
          <div className="px-5 sm:px-10 pt-12 pb-8 grid lg:grid-cols-[1fr_1.2fr] gap-4 items-end">
            <div>
              <p className="label text-signal mb-2">What sellers told us</p>
              <h2 id="start-pains" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">Six headaches. Fixed.</h2>
            </div>
            <p className="opacity-80 max-w-xl">Built around what wholesalers in Lagos markets said every other tool gets wrong.</p>
          </div>
          <ol className="grid sm:grid-cols-2 lg:grid-cols-3 gap-0.5 bg-black border-t-2 border-black">
            {pains.map((p, i) => (
              <li key={p.was} className="bg-concrete hover:bg-white p-6 lg:p-8 grid gap-3 content-start">
                <span className="font-extrabold text-4xl text-signal leading-none">{String(i + 1).padStart(2, '0')}</span>
                <h3 className="text-lg font-extrabold uppercase tracking-tight"><s className="decoration-signal decoration-2">{p.was}</s></h3>
                <p className="text-sm leading-relaxed opacity-85">{p.fix}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* What runs by itself */}
        <section className="grid lg:grid-cols-2 border-b-2 border-black" aria-labelledby="start-auto">
          <div className="px-5 sm:px-10 py-12 grid gap-4 content-center">
            <p className="label text-signal">Automatic</p>
            <h2 id="start-auto" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">It runs by itself.</h2>
            <p className="opacity-80 max-w-md">You sell. Woriki does the counting, holding, booking and telling.</p>
          </div>
          <ul className="bg-white border-t-2 lg:border-t-0 lg:border-l-2 border-black px-5 sm:px-10 py-10 grid gap-4">
            {automatic.map((t) => <li key={t} className="flex gap-3"><Check className="w-5 h-5 text-signal shrink-0 mt-0.5" aria-hidden /><span className="font-medium">{t}</span></li>)}
          </ul>
        </section>

        {/* Where the money goes */}
        <section className="border-b-2 border-black bg-signal text-white" aria-labelledby="start-money">
          <div className="px-5 sm:px-10 pt-12 pb-8">
            <p className="label mb-2 opacity-90">Your money</p>
            <h2 id="start-money" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">Never passes through Woriki.</h2>
          </div>
          <ol className="grid md:grid-cols-3 gap-0.5 bg-black border-t-2 border-black">
            {[
              ['Card or transfer', 'Buyers pay into your own account at Bachs, our licensed payment provider. You withdraw to your bank.'],
              ['WhatsApp orders', 'Not set up for online payment yet? Buyers send the order to your WhatsApp and pay you directly. Woriki still records it, holds the pieces and tracks it.'],
              ['How Woriki earns', 'From Pro, which is optional. Woriki takes no cut of your sales and never sits on your money.'],
            ].map(([h, b]) => (
              <li key={h} className="bg-concrete text-rebar p-6 lg:p-8 grid gap-2 content-start">
                <h3 className="font-extrabold uppercase">{h}</h3>
                <p className="text-sm leading-relaxed opacity-85">{b}</p>
              </li>
            ))}
          </ol>
        </section>

        <Reviews />

        {/* Safe */}
        <section className="border-b-2 border-black bg-white" aria-label="Safe by design">
          <Link to="/security" className="group px-5 sm:px-10 py-6 flex flex-wrap items-center justify-between gap-4 hover:bg-black hover:text-white">
            <span className="flex items-center gap-4 min-w-0">
              <ShieldCheck className="w-8 h-8 text-signal shrink-0" aria-hidden />
              <span className="grid">
                <span className="text-xl lg:text-2xl font-extrabold uppercase tracking-tight">You and your buyers are safe.</span>
                <span className="text-sm opacity-80">Card details never reach Woriki, payments count only when the payment provider confirms them, no passwords to steal, every store walled off.</span>
              </span>
            </span>
            <span className="label text-[11px] inline-flex items-center gap-2">How we keep you safe <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" /></span>
          </Link>
        </section>

        {/* Free vs Pro */}
        <section className="grid md:grid-cols-2 gap-0.5 bg-black border-b-2 border-black" aria-label="Free and Pro">
          <div className="bg-concrete p-6 sm:p-10 grid gap-3 content-start">
            <p className="label text-signal">Free · forever</p>
            <p className="text-5xl font-extrabold tracking-tightest">₦0</p>
            <p className="opacity-80">Everything to start and make sales: your store, one stock count, wholesale prices, checkout, couriers and tracking. Unlimited orders.</p>
            <Link to="/pricing" className="justify-self-start label text-[11px] border-b-2 border-black pb-1 hover:text-signal hover:border-signal">See exactly what Free includes</Link>
          </div>
          <div className="bg-ink text-concrete p-6 sm:p-10 grid gap-3 content-start">
            <p className="label text-signal">Pro · when you grow</p>
            <p className="text-5xl font-extrabold tracking-tightest">₦25,000<span className="text-base opacity-70"> / month</span></p>
            <p className="opacity-80">For bigger catalogues and a team: no product limit, staff accounts, your own web address, an Instagram and Facebook shop, bulk tools. Try it free for 3 days.</p>
          </div>
        </section>

        {/* Comparison */}
        <section className="border-b-2 border-black px-5 sm:px-10 py-12 grid gap-6" aria-labelledby="start-compare">
          <h2 id="start-compare" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">How it compares.</h2>
          <div className="overflow-x-auto -mx-5 sm:mx-0 px-5 sm:px-0">
            <table className="w-full min-w-[560px] border-2 border-black text-sm">
              <thead><tr className="bg-black text-white font-tech text-[10px] uppercase">
                <th className="text-left p-3">What you need</th><th className="p-3">Notebook and WhatsApp</th><th className="p-3">Regular shop builders</th><th className="p-3 bg-signal">Woriki</th>
              </tr></thead>
              <tbody>
                {compare.map((r) => (
                  <tr key={r.row} className="border-t-2 border-black/15">
                    <td className="p-3 font-medium">{r.row}</td>
                    <td className="p-3 text-center">{mark(r.notebook)}</td>
                    <td className="p-3 text-center">{mark(r.builder)}</td>
                    <td className="p-3 text-center bg-white">{mark(r.woriki)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="font-tech text-[10px] uppercase opacity-60">“Regular shop builders”: general online store tools; what each offers varies.</p>
        </section>

        {/* Questions */}
        <section className="border-b-2 border-black px-5 sm:px-10 py-12 grid lg:grid-cols-[1fr_1.4fr] gap-8" aria-labelledby="start-faq">
          <div className="grid gap-3 content-start">
            <p className="label text-signal">Questions</p>
            <h2 id="start-faq" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">Straight answers.</h2>
            <Link to="/faq" className="justify-self-start label text-[11px] inline-flex items-center gap-2 border-b-2 border-black pb-1 hover:text-signal hover:border-signal">Every question <ArrowRight className="w-4 h-4" /></Link>
          </div>
          <ul className="border-2 border-black divide-y-2 divide-black bg-white">
            {questions.map((x, i) => (
              <li key={x.q}>
                <button onClick={() => setFaq(faq === i ? null : i)} aria-expanded={faq === i} className="w-full flex items-center justify-between gap-4 text-left px-5 py-4 font-bold uppercase text-sm">
                  {x.q} <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${faq === i ? 'rotate-180' : ''}`} />
                </button>
                {faq === i && <p className="px-5 pb-5 text-sm leading-relaxed opacity-85">{x.a}</p>}
              </li>
            ))}
          </ul>
        </section>

        {/* Last call */}
        <section className="grid lg:grid-cols-[1.1fr_1fr] border-b-2 border-black" aria-labelledby="start-last">
          <div className="px-5 sm:px-10 py-12 grid gap-5 content-center">
            <h2 id="start-last" className="text-4xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.88]">Open before the next market day.</h2>
            <p className="opacity-80 max-w-lg">Free forever, no card, live in minutes. Your money goes straight to you.</p>
            <div className="flex flex-wrap items-center gap-4">{cta()}{open && offer && <span className="font-tech text-[11px] uppercase">{offer.left} of {offer.places} offer places left</span>}</div>
          </div>
          <div className="bg-black text-concrete px-5 sm:px-10 py-10 grid gap-4 content-start" id="signup">
            <p className="label text-signal">We set it up with you</p>
            <h2 className="text-2xl lg:text-3xl font-extrabold uppercase tracking-tight leading-[0.95]">Rather we help you set it up?</h2>
            <p className="opacity-80 max-w-lg">Leave your WhatsApp number and what you sell. We call you, set up your store together, then you confirm your email and it is open.</p>
            <StoreSignup />
            <p className="font-tech text-[10px] uppercase opacity-60">By continuing you agree to the <Link to="/terms" className="underline">Terms</Link> and <Link to="/privacy" className="underline">Privacy policy</Link>.</p>
          </div>
        </section>
      </main>

      <footer className="px-5 sm:px-10 py-6 flex flex-wrap items-center justify-between gap-4 font-tech text-[10px] uppercase">
        <span className="opacity-70">Woriki · {COMPANY.operator} · {COMPANY.rc} · Lagos, Nigeria</span>
        <nav aria-label="More" className="flex flex-wrap gap-4">
          <Link to="/" className="hover:text-signal">Woriki home</Link>
          <Link to="/faq" className="hover:text-signal">FAQ</Link>
          <Link to="/contact" className="hover:text-signal">Contact</Link>
          <Link to="/terms" className="hover:text-signal">Terms</Link>
          <Link to="/privacy" className="hover:text-signal">Privacy</Link>
        </nav>
      </footer>

      {/* Before you go */}
      {ask && (
        <div className="fixed inset-0 z-[70] bg-black/70 grid place-items-center p-4" onClick={() => setAsk(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="pop-title" onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[92vh] overflow-y-auto grid md:grid-cols-[1fr_1.2fr] border-2 border-black shadow-[8px_8px_0_#000]">
            <div className="bg-signal text-white p-6 grid gap-3 content-start">
              <p className="label text-[10px]">Before you go</p>
              <p className="text-3xl font-extrabold uppercase tracking-tightest leading-[0.9]">We set up your store for you.</p>
              <ul className="grid gap-2 text-sm">
                {['Free forever, no card', 'We add your first products with you', 'Your money goes straight to you'].map((t) => <li key={t} className="flex gap-2"><Check className="w-4 h-4 shrink-0 mt-0.5" />{t}</li>)}
              </ul>
              {open && offer && <p className="font-tech text-[10px] uppercase border-t-2 border-white/40 pt-3">{offer.left} of {offer.places} places left at {offer.percent}% off Pro</p>}
            </div>
            <div className="bg-black text-concrete p-6 grid gap-4 content-start relative">
              <button onClick={() => setAsk(false)} aria-label="Close" className="absolute top-3 right-3 p-1 opacity-70 hover:opacity-100"><X className="w-5 h-5" /></button>
              <h2 id="pop-title" className="text-xl font-extrabold uppercase tracking-tight pr-8">Where should we call you?</h2>
              <StoreSignup />
              <button onClick={() => setAsk(false)} className="justify-self-start font-tech text-[10px] uppercase underline opacity-70">No thanks, keep reading</button>
              <Link to="/contact" onClick={() => setAsk(false)} className="justify-self-start font-tech text-[10px] uppercase flex items-center gap-2 opacity-70 hover:opacity-100"><MessageCircle className="w-3.5 h-3.5" /> Or ask us a question</Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
