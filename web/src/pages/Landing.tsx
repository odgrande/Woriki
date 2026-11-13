import { useEffect, useRef, useState } from 'react';
import { ArrowRight, BadgeCheck, Camera, MapPin, Mic, Store, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import SiteHeader, { START_URL } from '../components/SiteHeader';
import SiteBanner from '../components/SiteBanner';
import { naira } from '../lib/money';
import SiteFooter from '../components/SiteFooter';
import RevealText from '../components/RevealText';
import OfferBar from '../components/OfferBar';
import Photo from '../components/Photo';
import Shape from '../components/Shape';
import type { ShapeName } from '../lib/shapes';
import WorikiReceipt from '../components/WorikiReceipt';
import Reviews from '../components/Reviews';
import StoreSignup from '../components/StoreSignup';
import Ticker from '../components/MarketTicker';
import People from '../components/People';
import { useSiteLang } from '../lib/siteLang';
import { SiteLangNote } from '../components/SiteLang';
import AlertsSection from '../components/AlertsSection';
import AutomationSection from '../components/AutomationSection';
import { afterBoot, reducedMotion } from '../lib/reveal';

// Woriki's major features, a line each. Pro ones are marked.
const boxes: [string, string, boolean?][] = [
  ['One stock count', 'Website, WhatsApp and shop-floor sales come off the same number, even offline. Never sell what you do not have.'],
  ['Wholesale and retail prices', 'Approve a reseller once. They see wholesale prices on every order; everyone else sees retail.'],
  ['Runs by itself', 'Pieces held while buyers pay, couriers booked when an order is paid, your phone alerted the second an order comes in, buyers told every step.'],
  ['Upload in minutes', 'Photos and a price. Every colour and size from one grid, or import your price list.'],
  ['Paid straight to you', 'Card and transfer into your own payment account, or paid to you directly on WhatsApp. Woriki never holds your money.'],
  ["Couriers and bus parks", "Buyers in other states see courier prices at checkout and pay them with the goods, or pick the bus park they collect from. The waybill and tracking link go to your buyer."],
  ['WhatsApp updates, English or Pidgin', 'One tap tells your buyer it is packed, sent or delivered.'],
  ['Messages with buyers', 'Talk to buyers inside Woriki, with scam warnings that keep them safe.'],
  ['Bundles and sets', 'Sell a starter pack or a set at one price, from the stock you already have.'],
  ['Receipts, invoices and packing slips', 'Invoices sent on WhatsApp; receipts and slips printed for the counter or the carton.'],
  ['Woriki Market', 'Get found by buyers searching your market and city. Every store is checked by Woriki first.'],
  ['Your own address and Instagram shop', 'shop.yourname.com, and your products on Instagram and Facebook following your stock.', true],
];

const steps = [
  { icon: Mic, img: 'step-share', title: 'Speak the sale', body: 'Say “Chidi carry 5 cartons, him go pay Friday”. Woriki takes the cartons off your stock and puts Chidi on Who owes me.' },
  { icon: Wallet, img: 'step-photo', title: 'Get paid, matched', body: 'Buyers pay your own bank account an exact amount, like ₦150,014. Share the bank alert and Woriki shows who paid.' },
  { icon: Camera, img: 'step-deliver', title: 'Snap the waybill', body: 'One photo of the waybill and the order is sent. Your buyer sees it and the driver’s number, so they stop calling.' },
];

// One pair of earrings photographed in each colour, as a seller uploads them.
const swatches = [
  { name: 'Gold', hex: '#D4AF37', img: 'colour-gold' },
  { name: 'Silver', hex: '#C9CCD1', img: 'colour-silver' },
  { name: 'Rose gold', hex: '#C98B8B', img: 'colour-rose' },
  { name: 'Black', hex: '#1F1F1F', img: 'colour-black' },
];

const waybill = [
  { at: '10:42', step: 'Stock held', note: '15 min to pay' },
  { at: '10:47', step: 'Paid', note: 'Bank transfer', stamp: true },
  { at: '13:05', step: 'Packaged', note: '24 pcs, 1 carton' },
  { at: '14:20', step: 'Waybill sent', note: 'GIG-48213' },
  { at: 'Next day', step: 'At the park', note: 'Jibowu → Utako' },
  { at: 'Next day', step: 'Delivered', note: 'Signed by buyer' },
];

export default function Landing() {
  const { t } = useSiteLang();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { document.title = 'Woriki · Stock, debts and orders for wholesalers, by voice and photo'; }, []);
  // The page as an experience (lib/homeMotion): loads after the first paint, never for people who turn motion off.
  useEffect(() => {
    const el = root.current;
    if (!el || reducedMotion()) return;
    let stop: (() => void) | undefined;
    let gone = false;
    Promise.all([import('../lib/homeMotion'), afterBoot()])
      .then(([m]) => m.startHomeMotion(el))
      .then((undo) => { if (gone) undo(); else stop = undo; })
      .catch(() => { /* the page stays as it is */ });
    return () => { gone = true; stop?.(); };
  }, []);
  return (
    <div ref={root}>
      <SiteHeader fixed />
      <div data-x="progress" className="fixed inset-x-0 top-[68px] lg:top-[76px] h-[3px] bg-signal origin-left scale-x-0 z-40 pointer-events-none" aria-hidden />

      <main className="pt-[68px] lg:pt-[76px]">
        {/* The first view always ends on the market ticker: on desktop the hero fills the screen above it; on phones it sits under the buttons. */}
        <div className="lg:flex lg:flex-col lg:min-h-[calc(100svh-76px)]">
          <SiteLangNote />
          <SiteBanner />
          <OfferBar />
          <Hero />
          <Ticker className="hidden lg:block" />
        </div>
        <MoneyStrip />
        <HowItWorks />
        <AlertsSection />
        <AutomationSection />
        <People />
        <Colours />
        <Boxes />
        <Waybill />
        <Reviews />
        <Receipt />
        <MarketSection />
        <SwitchStrip />
      </main>

      <SiteFooter>
        <section id="access" className="grid lg:grid-cols-[1.2fr_1fr] scroll-mt-20">
          <div className="p-6 lg:p-14 border-b-2 lg:border-b-0 lg:border-r-2 border-concrete/15">
            <p className="label text-signal mb-6">{t('Open your store · free')}</p>
            <h2 className="text-5xl lg:text-7xl font-extrabold uppercase tracking-tightest leading-[0.88] mb-10 [text-wrap:balance]">
              {t('Open before the next market day.')}
            </h2>
            <StoreSignup />
          </div>
          <div className="p-6 lg:p-14 flex flex-col justify-between gap-10">
            <p className="text-lg leading-relaxed max-w-md opacity-80">
              {t('Tell us your business, confirm your email with a code, and your store is live in minutes. Free forever, no card, and your money goes straight to you.')}
            </p>
            <dl className="grid grid-cols-2 gap-6 font-tech text-xs uppercase">
              <div><dt className="opacity-50 mb-1">{t('Based in')}</dt><dd className="font-sans font-bold text-sm">{t('Lagos, Nigeria')}</dd></div>
              <div><dt className="opacity-50 mb-1">{t('Built for')}</dt><dd className="font-sans font-bold text-sm">{t('Wholesale and retail')}</dd></div>
            </dl>
          </div>
        </section>
      </SiteFooter>
    </div>
  );
}

/** A number that rolls to its new value (the price tag), instead of jumping. */
function useRolling(target: number, ms = 520) {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const a = from.current;
    if (a === target) return;
    if (reducedMotion()) { from.current = target; setValue(target); return; }
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const v = a + (target - a) * (1 - Math.pow(1 - k, 3));
      from.current = v;
      setValue(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

function Hero() {
  const { t: tr } = useSiteLang();
  const [tier, setTier] = useState<'retail' | 'wholesale'>('retail');
  const price = useRolling(tier === 'retail' ? 450000 : 300000);
  return (
    <section className="border-beam-b grid lg:grid-cols-[1.35fr_1fr] lg:flex-1">
      <div className="p-5 sm:p-8 lg:p-12 lg:border-beam-r border-beam-b lg:border-b-0 flex flex-col justify-center gap-6 sm:gap-8 min-w-0">
        <RevealText key={tr('Wholesale.')} className="text-[13vw] sm:text-[10vw] lg:text-[6.6vw] font-extrabold uppercase tracking-tightest leading-[0.86]" stagger={0.09}>
          {tr('Wholesale.')}<br />{tr('Retail.')}<br /><span className="text-signal">{tr('One store.')}</span>
        </RevealText>
        <p data-reveal="up" className="text-xl lg:text-2xl font-medium leading-snug max-w-md">{tr('Every carton counted, every debtor remembered, every payment found. You just talk and snap.')}</p>
        <div className="flex flex-wrap items-center gap-3">
          <Link to={START_URL} className="flex items-center gap-3 bg-signal text-white px-7 py-4 font-bold uppercase hover:bg-black">{tr('Start free')} <ArrowRight className="w-4 h-4" /></Link>
          <Link to="/switch" className="border-beam px-6 py-[14px] label hover:bg-black hover:text-white">{tr('Switch to Woriki')}</Link>
          {/* Phones get the short form; the money promise has its own strip just below. */}
          <p className="w-full font-tech text-[10px] uppercase opacity-60">
            <span className="sm:hidden">{tr('Free forever, no card')}</span>
            <span className="hidden sm:inline">{tr('Free forever · no card needed · Woriki never holds your money')}</span>
          </p>
        </div>
      </div>
      <Ticker className="lg:hidden" />

      <div data-x="hero-photo" className="relative group min-h-[420px] lg:min-h-[560px] overflow-hidden bg-rebar">
        <Photo name="hero-trader" full={1100} widths={[480, 800]} sizes="(min-width: 1024px) 43vw, 60vw"
          alt={tr('A trader at her fabric stall in a Lagos market, checking an order on her phone')}
          className="mono-img absolute inset-0 w-full h-full object-cover object-[50%_25%]" fetchPriority="high" />
        {/* Swing tag: the same item, two prices. */}
        <div data-x="tag" className="absolute left-5 bottom-5 right-5 sm:right-auto sm:w-72 bg-concrete border-beam shadow-[6px_6px_0_#000]">
          <div className="flex items-center gap-2 px-4 pt-4">
            <span className="w-3 h-3 rounded-full border-2 border-black" aria-hidden />
            <span className="label text-[10px]">{tr('Price tag · same item')}</span>
          </div>
          <div className="grid grid-cols-2 m-4 border-beam label text-[10px]" role="tablist" aria-label={tr('Buyer type')}>
            {(['retail', 'wholesale'] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tier === t} onClick={() => setTier(t)}
                className={`py-2 ${tier === t ? 'bg-black text-white' : 'hover:bg-white'} ${t === 'wholesale' ? 'border-l-2 border-black' : ''}`}>
                {tr(t)}
              </button>
            ))}
          </div>
          <div className="px-4 pb-4">
            <p className="text-4xl font-extrabold tracking-tightest [font-variant-numeric:tabular-nums]">
              {naira(Math.round(price / 100) * 100)}
            </p>
            <p className="font-tech text-[10px] uppercase opacity-70 mt-1">
              {tr(tier === 'retail' ? 'Walk-in price · or wholesale from 12 pcs' : 'Approved wholesaler · any quantity')}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Said plainly, near the top: Woriki is the stock and order system, never the bank. */
function MoneyStrip() {
  const { t } = useSiteLang();
  return (
    <section data-x="wipe" className="border-beam-b grid md:grid-cols-[auto_1fr] bg-signal text-white" aria-label={t('Your money')}>
      <p data-reveal="" className="px-6 lg:px-12 py-5 md:border-r-2 border-black text-2xl lg:text-3xl font-extrabold uppercase tracking-tight leading-none self-center">{t('Your money never passes through Woriki.')}</p>
      <p className="px-6 lg:px-12 py-5 text-sm lg:text-base leading-relaxed self-center"><span data-x="hl" className="hl">{t('Buyers pay you directly by bank transfer, or by card through Bachs and its licensed banking partners. Woriki keeps your stock, orders and deliveries in order.')}</span> <Link to="/terms#how-stores-get-paid" className="underline font-bold">{t('How stores get paid')}</Link></p>
    </section>
  );
}

function HowItWorks() {
  const { t } = useSiteLang();
  return (
    <section id="how" className="border-beam-b scroll-mt-20" aria-labelledby="how-title">
      <div className="px-6 lg:px-12 pt-12 lg:pt-16 pb-8">
        <p className="label text-signal mb-3">{t('How it works')}</p>
        <h2 id="how-title" className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Three steps. That is all.')}</h2>
      </div>
      <ol className="relative grid md:grid-cols-3 gap-0.5 bg-black border-t-2 border-black">
        <span data-x="how-beam" className="absolute inset-x-0 -top-[2px] h-[2px] bg-signal origin-left scale-x-0 z-10" aria-hidden />
        {steps.map(({ icon: Icon, img, title, body }, i) => (
          <li key={title} className="group bg-concrete grid content-start">
            <div data-x-img={i * 0.15} className="aspect-[4/3] overflow-hidden border-b-2 border-black"><Photo name={img} full={800} sizes="(min-width: 768px) 33vw, 60vw" alt="" loading="lazy" className="mono-img w-full h-full object-cover group-hover:scale-105" /></div>
            <div data-x-item className="p-6 lg:p-8 grid gap-4 content-start">
            <div className="flex items-center justify-between">
              <span data-x="num" className="font-extrabold text-6xl lg:text-7xl tracking-tightest text-signal leading-none">{String(i + 1).padStart(2, '0')}</span>
              <span className="w-12 h-12 border-beam bg-white grid place-items-center"><Icon className="w-5 h-5" aria-hidden /></span>
            </div>
            <h3 className="text-xl lg:text-2xl font-extrabold uppercase tracking-tight">{t(title)}</h3>
            <p className="leading-relaxed opacity-80 max-w-sm">{t(body)}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

// The shapes for "What you get", in order (from shapes.gallery, as on /start); three come back, far apart.
const boxShapes: ShapeName[] = ['checker', 'dot', 'spiral', 'arrow', 'target', 'chevrons', 'asterisk', 'star', 'rings', 'arrow', 'target', 'star'];

function Boxes() {
  const { t } = useSiteLang();
  return (
    <section id="boxes" className="border-beam-b scroll-mt-20" aria-labelledby="boxes-title">
      <div className="px-6 lg:px-12 pt-12 lg:pt-16 pb-8 grid lg:grid-cols-[1fr_1.2fr] gap-4 items-end">
        <div>
          <p className="label text-signal mb-3">{t('What you get')}</p>
          <h2 id="boxes-title" className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Everything you need to sell.')}</h2>
        </div>
        <p className="leading-relaxed max-w-xl"><span data-x="hl" className="hl hl-soft">{t('Made for traders who sell by the piece and by the dozen, to walk-in buyers and resellers on the same day. Free to start; Pro adds the extras.')}</span></p>
      </div>
      <ol className="grid sm:grid-cols-2 lg:grid-cols-3 gap-0.5 bg-black border-t-2 border-black">
        {boxes.map(([title, body, pro], i) => (
          <li key={title} data-x-item className="bg-concrete hover:bg-white p-6 lg:p-8 grid gap-3 content-start">
            <span className="flex items-center justify-between">
              <span data-x="num" className="font-extrabold text-4xl text-signal leading-none">{String(i + 1).padStart(2, '0')}</span>
              <span data-x="pop" className="inline-block"><Shape name={boxShapes[i % boxShapes.length]} className="w-10 h-10 text-signal" /></span>
            </span>
            <h3 className="text-lg font-extrabold uppercase tracking-tight leading-tight">{t(title)}{pro && <span className="ml-2 align-middle bg-black text-white font-tech text-[9px] px-1.5 py-0.5">Pro</span>}</h3>
            <p className="text-sm leading-relaxed opacity-85">{t(body)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Colours() {
  const { t } = useSiteLang();
  const [pick, setPick] = useState(0);
  const [prev, setPrev] = useState<number | null>(null);
  const [tapped, setTapped] = useState(false);
  const at = useRef(0);
  const box = useRef<HTMLElement>(null);
  const show = (i: number) => { if (i === at.current) return; setPrev(at.current); at.current = i; setPick(i); };
  // While the section is on screen the photos take turns, until the visitor taps a colour themselves.
  useEffect(() => {
    const el = box.current;
    if (tapped || !el || reducedMotion() || !('IntersectionObserver' in window)) return;
    let id = 0;
    const io = new IntersectionObserver(([e]) => {
      window.clearInterval(id);
      if (e.isIntersecting) id = window.setInterval(() => show((at.current + 1) % swatches.length), 2200);
    }, { threshold: 0.45 });
    io.observe(el);
    return () => { io.disconnect(); window.clearInterval(id); };
  }, [tapped]);
  const s = swatches[pick];
  return (
    <section ref={box} id="colours" className="border-beam-b grid lg:grid-cols-2 scroll-mt-20">
      <div className="p-6 lg:p-12 flex flex-col justify-between gap-10 lg:border-beam-r border-beam-b lg:border-b-0">
        <div>
          <p className="label text-signal mb-4">{t('Colour photos · try it')}</p>
          <h2 className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-6">{t('Tap a colour.')}<br />{t('See that colour.')}</h2>
          <p className="text-base leading-relaxed max-w-md opacity-80">
            {t('Big colour buttons that switch the photo. A buyer ordering 50 pieces knows exactly which colour is coming, and you stop getting wrong orders.')}
          </p>
        </div>
        <div>
          <p className="label text-[10px] mb-3">{t('Drop earrings')} · <span className="font-bold">{t(s.name)}</span></p>
          <div className="grid grid-cols-4 gap-0.5 bg-black border-beam" role="radiogroup" aria-label={t('Colour')}>
            {swatches.map((sw, i) => (
              <button key={sw.name} role="radio" aria-checked={pick === i} aria-label={t(sw.name)} onClick={() => { setTapped(true); show(i); }}
                className={`relative h-20 sm:h-24 transition-[flex] ${pick === i ? 'outline outline-4 outline-signal -outline-offset-4' : ''}`}
                style={{ background: sw.hex }}>
                {pick === i && <span className="absolute bottom-1 left-1 bg-black text-white font-tech text-[9px] uppercase px-1">{t('Picked')}</span>}
              </button>
            ))}
          </div>
          <p className="font-tech text-[10px] uppercase opacity-50 mt-3">{t('Example item. Sellers upload one photo per colour.')}</p>
        </div>
      </div>
      <div className="relative min-h-[420px] overflow-hidden" style={{ background: s.hex }}>
        {swatches.map((sw, i) => (
          <Photo key={sw.name} name={sw.img} full={620} sizes="(min-width: 1024px) 50vw, 60vw" alt={i === pick ? `Earrings in ${sw.name.toLowerCase()}` : ''} loading="lazy"
            className={`absolute inset-0 w-full h-full object-cover ${i === pick ? `z-10 ${prev === null ? '' : 'colour-in'}` : i === prev ? 'z-0' : 'opacity-0'}`} />
        ))}
        <span key={pick} className="absolute z-20 top-5 right-5 bg-black text-white label text-[10px] px-3 py-2 feed-in">{t(s.name)}</span>
      </div>
    </section>
  );
}

function Waybill() {
  const { t } = useSiteLang();
  return (
    <section id="waybill" className="border-beam-b bg-rebar text-concrete scroll-mt-20 grid lg:grid-cols-[1fr_1.6fr]">
      <div className="relative group min-h-[360px] min-w-0 lg:border-r-2 border-concrete/15 overflow-hidden">
        <Photo name="park-cartons" full={1000} widths={[480, 800]} sizes="(min-width: 1024px) 38vw, 60vw" alt={t('Cartons being loaded onto an interstate bus at a Lagos motor park')} loading="lazy"
          data-x-par className="mono-img absolute inset-0 w-full h-full object-cover" />
      </div>
      <div className="p-5 sm:p-8 lg:p-12 min-w-0">
        <p className="label text-signal mb-4">{t('Delivery tracking · what your buyer sees')}</p>
        <h2 className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-8">{t('No more')}<br />{t('"has it left?"')}</h2>

        <article className="relative bg-concrete text-rebar pl-6 perforated" aria-label={t('Example tracking page')}>
          <div className="border-l-2 border-dashed border-black/40">
            <header className="flex flex-wrap justify-between gap-3 px-5 py-4 border-b-2 border-dashed border-black/40 font-tech text-xs uppercase">
              <span><span className="opacity-60">{t('Waybill')}</span> <b>WRK-4F2A91C0</b></span>
              <span>Balogun → Abuja</span>
            </header>
            <ol data-x="wb" className="relative">
              {waybill.map((w, i) => (
                <li key={w.step} data-x="wb-row" className="grid grid-cols-[72px_1fr] sm:grid-cols-[96px_1fr_auto] gap-x-4 items-center px-5 py-3 border-b border-black/10 last:border-b-0">
                  <span className="font-tech text-[10px] uppercase opacity-60">{t(w.at)}</span>
                  <span className="flex items-center gap-3 font-bold uppercase text-sm">
                    <span data-x="wb-dot" data-done={i <= 3 ? '1' : undefined} className={`w-3 h-3 border-2 border-black ${i <= 3 ? 'bg-signal border-signal' : ''}`} aria-hidden />
                    {t(w.step)}
                    {i === 3 && <span data-x="wb-now" className="inline-block font-tech text-[9px] bg-black text-white px-1.5 py-0.5">{t('Now')}</span>}
                    {w.stamp && <span data-x="wb-stamp" className="sm:hidden inline-block rotate-[-8deg] border-2 border-signal text-signal font-extrabold text-[10px] tracking-widest px-1" aria-hidden>{t('PAID')}</span>}
                  </span>
                  <span className="col-start-2 sm:col-start-auto font-tech text-[10px] uppercase opacity-60">{t(w.note)}</span>
                </li>
              ))}
              <span data-x="wb-stamp" className="hidden sm:inline-block absolute sm:left-[44%] sm:top-12 rotate-[-14deg] border-4 border-signal text-signal font-extrabold text-lg sm:text-2xl px-2 sm:px-3 py-0.5 sm:py-1 tracking-widest opacity-80 pointer-events-none" aria-hidden>
                {t('PAID')}
              </span>
            </ol>
          </div>
        </article>
        <p className="font-tech text-[10px] uppercase opacity-50 mt-4">{t('Example. Your staff tick each step from the dashboard.')}</p>
      </div>
    </section>
  );
}


type MarketStore = { slug: string; name: string; logo_path: string | null; market: string | null; city: string | null; tagline: string | null; is_example: boolean; verified?: boolean };
const MIN_STORES = 3; // fewer than this and the section shows the idea, not a thin list

/** Woriki Market: real, verified, listed stores, loaded only when the section comes near. */
function MarketSection() {
  const { t } = useSiteLang();
  const ref = useRef<HTMLElement>(null);
  const [stores, setStores] = useState<(MarketStore & { logo: string | null })[] | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const { supabase } = await import('../lib/supabase');
      if (!supabase) return;
      const { data } = await supabase.rpc('market_directory');
      const real = ((data as MarketStore[] | null) ?? []).filter((s) => !s.is_example).slice(0, 4);
      setStores(real.map((s) => ({ ...s, logo: !s.logo_path ? null : s.logo_path.startsWith('/') || s.logo_path.startsWith('http') ? s.logo_path : supabase.storage.from('products').getPublicUrl(s.logo_path).data.publicUrl })));
    }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const show = stores && stores.length >= MIN_STORES;

  return (
    <section ref={ref} id="market" className="border-beam-b scroll-mt-20" aria-labelledby="market-title">
      <div className="group relative min-h-[460px] lg:min-h-[520px] overflow-hidden bg-black">
        <Photo name="market-buyer" full={1112} widths={[480, 800]} sizes="(min-width: 1024px) 100vw, 60vw" alt={t('A buyer walking through a busy market lane, looking at her phone')} loading="lazy"
          data-x="zoom" className="mono-img absolute inset-0 w-full h-full object-cover object-[35%_30%]" />
        <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/45 to-transparent" aria-hidden />
        <div data-x="rise" className="relative p-6 lg:p-14 max-w-xl text-white grid gap-5 content-end min-h-[460px] lg:min-h-[520px]">
          <p className="label text-signal">{t('Woriki Market')}</p>
          <h2 id="market-title" className="text-4xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Buyers find you here too.')}</h2>
          <p className="leading-relaxed opacity-90">
            {t('One place where buyers look for stores by market and city: Balogun, Trade Fair, Onitsha and more. Woriki checks every store before it is listed, and the top lists are ranked by real orders, never by who paid.')}
          </p>
          <div className="flex flex-wrap gap-3">
            <Link to="/market" className="flex items-center gap-3 bg-signal text-white px-6 py-3.5 font-bold uppercase hover:bg-white hover:text-black">{t('Browse the Market')} <ArrowRight className="w-4 h-4" /></Link>
            <Link to={START_URL} className="border-2 border-white px-5 py-[12px] label hover:bg-white hover:text-black">{t('List my store')}</Link>
          </div>
        </div>
      </div>
      {show && (
        <ul className="grid sm:grid-cols-2 lg:grid-cols-4 gap-0.5 bg-black border-t-2 border-black" aria-label={t('Stores on Woriki Market')}>
          {stores!.map((s) => (
            <li key={s.slug} className="bg-concrete">
              <Link to={`/s/${s.slug}`} className="group h-full p-5 grid gap-3 content-start hover:bg-white">
                <div className="flex items-center gap-3">
                  <span className="w-12 h-12 border-beam bg-white grid place-items-center overflow-hidden shrink-0">
                    {s.logo ? <img src={s.logo} alt="" loading="lazy" className="w-full h-full object-cover grayscale group-hover:grayscale-0 transition-[filter]" /> : <Store className="w-5 h-5 opacity-50" aria-hidden />}
                  </span>
                  <div className="min-w-0">
                    <p className="font-extrabold uppercase tracking-tight leading-tight [overflow-wrap:anywhere]">{s.name}</p>
                    <p className="font-tech text-[10px] uppercase opacity-70 flex items-center gap-1">{s.verified && <><BadgeCheck className="w-3 h-3 text-emerald-600" /> {t('Verified')}</>}{s.market || s.city ? <><MapPin className="w-3 h-3 ml-1" /> {[s.market, s.city].filter(Boolean).join(', ')}</> : null}</p>
                  </div>
                </div>
                {s.tagline && <p className="text-sm opacity-80 line-clamp-2">{s.tagline}</p>}
                <span className="label text-[10px] inline-flex items-center gap-2 group-hover:text-signal">{t('Visit store')} <ArrowRight className="w-3 h-3" /></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// The rules Woriki runs on, printed like a till receipt.

function Receipt() {
  const { t } = useSiteLang();
  return (
    <section id="receipt" className="py-16 lg:py-20 px-4 scroll-mt-20 grid lg:grid-cols-2 gap-12 max-w-6xl mx-auto items-center">
      <div data-x="rise">
        <p className="label text-signal mb-4">{t('Safe by design')}</p>
        <h2 className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-6">{t('Printed, not promised.')}</h2>
        <p className="leading-relaxed max-w-md opacity-80 mb-6">
          {t('Payments count only when the payment company confirms them. A store’s money goes straight to the store, never through Woriki, and the verified badge means the owner’s ID was checked.')}
        </p>
        <Link to="/security" className="inline-flex items-center gap-2 label border-b-2 border-black pb-1 hover:text-signal hover:border-signal">{t('How we keep stores and buyers safe')} <ArrowRight className="w-4 h-4" /></Link>
      </div>
      <div data-x="rise" className="justify-self-center w-full max-w-sm"><WorikiReceipt /></div>
    </section>
  );
}

function SwitchStrip() {
  const { t } = useSiteLang();
  return (
    <section data-x="wipe" className="border-beam-t border-beam-b bg-black text-white">
      <Link to="/switch" className="group px-6 lg:px-12 py-6 flex flex-wrap items-center justify-between gap-4 hover:bg-signal">
        <span className="text-xl lg:text-2xl font-extrabold uppercase tracking-tight">{t('Already selling on Shopify, Excel or WhatsApp?')}</span>
        <span className="label text-[11px] inline-flex items-center gap-2">{t('Move in an afternoon')} <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" /></span>
      </Link>
    </section>
  );
}
