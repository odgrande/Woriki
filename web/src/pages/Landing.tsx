import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Menu, Phone, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { LogoA, Wordmark } from '../components/Logo';
import { naira } from '../lib/money';
import SiteFooter from '../components/SiteFooter';
import MarketClock from '../components/MarketClock';
import RevealText from '../components/RevealText';

const nav = [
  { href: '/about', label: 'About' },
  { href: '/market', label: 'Market' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/login?next=/app', label: 'Sign in' },
];

const markets = ['Balogun', 'Trade Fair', 'Idumota', 'Oke-Arin', 'Computer Village', 'Onitsha Main', 'Ariaria, Aba', 'Kurmi, Kano', 'Wuse, Abuja', 'Dugbe, Ibadan'];

const boxes = [
  ['Wholesale at any quantity', 'Approve a buyer as a wholesaler once. They see wholesale prices on every order, even below your minimum.'],
  ['One stock, every channel', 'Website, WhatsApp and shop-floor sales come off the same count. A sale at the stall shows online at once.'],
  ['Upload without a class', 'Take photos, type the price, done. Add every colour and size of an item from one grid, or import a spreadsheet.'],
  ['Colours that actually pop', 'Buyers tap a big swatch and the photo changes to that colour. No tiny dots, no wrong orders.'],
  ['One store, two doors', 'Retailers and wholesalers use the same link. What each sees depends on how they registered.'],
  ['Delivery they can see', 'Packaged, waybill sent, at the park, delivered. Customers check a link instead of calling you fifty times.'],
];

// Example colours for the swatch display. The filters stand in for the
// per-colour photos a merchant uploads.
const swatches = [
  { name: 'Gold', hex: '#D4AF37', filter: 'none' },
  { name: 'Silver', hex: '#C9CCD1', filter: 'grayscale(1) brightness(1.15) contrast(1.05)' },
  { name: 'Rose gold', hex: '#C98B8B', filter: 'sepia(.35) hue-rotate(-28deg) saturate(1.4)' },
  { name: 'Gunmetal', hex: '#4A4D52', filter: 'grayscale(1) brightness(.62) contrast(1.25)' },
];

// One item's stock, moved by every channel. Plays once, then rests.
const feed = [
  { channel: 'Website', delta: -2, who: 'Retail · Ikeja' },
  { channel: 'WhatsApp', delta: -12, who: 'Wholesale · Onitsha' },
  { channel: 'Shop stall', delta: -1, who: 'Walk-in' },
  { channel: 'Restock', delta: 48, who: 'From supplier' },
  { channel: 'Website', delta: -24, who: 'Wholesale · Abuja' },
];

const waybill = [
  { at: '10:42', step: 'Stock held', note: '15 min to pay' },
  { at: '10:47', step: 'Paid', note: 'Bank transfer', stamp: true },
  { at: '13:05', step: 'Packaged', note: '24 pcs, 1 carton' },
  { at: '14:20', step: 'Waybill sent', note: 'GIG-48213' },
  { at: 'Next day', step: 'At the park', note: 'Jibowu → Utako' },
  { at: 'Next day', step: 'Delivered', note: 'Signed by buyer' },
];

const receipt = [
  ['Stock count per item', '1'],
  ['Channels on that count', '3'],
  ['Unpaid cart hold', '15 MIN'],
  ['Wholesale unlock', 'ACCOUNT / MOQ'],
  ['Payments', 'CARD + TRANSFER'],
  ['Same webhook twice', 'CHARGED ONCE'],
  ['0803… vs +234803…', 'SAME BUYER'],
];

const people = [
  { img: '/img/buyer-gold.webp', pass: 'Wholesale', name: 'The reseller', lines: ['Wholesale price, any quantity', 'Registers once, you approve'] },
  { img: '/img/buyer-beads.webp', pass: 'Retail', name: 'The walk-in buyer', lines: ['Retail price, no account needed', 'Wholesale from your MOQ'] },
  { img: '/img/stall-turquoise.webp', pass: 'Staff', name: 'Your shop staff', lines: ['Records stall sales offline', 'Ticks each delivery step'] },
];

function useReducedMotion() {
  const [reduced] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  return reduced;
}

export default function Landing() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <header className="fixed top-0 inset-x-0 z-50 bg-concrete border-beam-b">
        <div className="flex items-stretch justify-between h-[68px] lg:h-[76px]">
          <a href="/" className="flex items-center px-4 lg:px-6 border-beam-r" aria-label="Woriki home">
            <LogoA className="w-[92px] lg:w-[104px] text-[11px] lg:text-[12px]" />
          </a>
          <div className="hidden lg:flex items-center px-6 mr-auto min-w-0">
            <MarketClock />
          </div>
          <nav aria-label="Main" className="hidden lg:flex items-stretch label">
            {nav.map((n) => (
              <a key={n.href} href={n.href} className="flex items-center px-6 border-l-2 border-black hover:bg-black hover:text-white">{n.label}</a>
            ))}
            <a href="#access" className="flex items-center gap-3 px-7 bg-signal text-white font-bold border-l-2 border-black hover:bg-black">
              Get early access <ArrowRight className="w-4 h-4" />
            </a>
          </nav>
          <button className="lg:hidden px-5 border-l-2 border-black" onClick={() => setOpen(!open)}
            aria-expanded={open} aria-controls="mobile-nav" aria-label={open ? 'Close menu' : 'Open menu'}>
            {open ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
        {open && (
          <nav id="mobile-nav" aria-label="Main" className="lg:hidden grid label border-t-2 border-black bg-concrete">
            {nav.map((n) => (
              <a key={n.href} href={n.href} onClick={() => setOpen(false)} className="px-5 py-4 border-b-2 border-black">{n.label}</a>
            ))}
            <a href="#access" onClick={() => setOpen(false)} className="px-5 py-4 bg-signal text-white font-bold">Get early access</a>
          </nav>
        )}
      </header>

      <main className="pt-[68px] lg:pt-[76px]">
        <Hero />
        <Ticker />
        <Boxes />
        <Colours />
        <Waybill />
        <People />
        <Receipt />
      </main>

      <SiteFooter>
        <section id="access" className="grid lg:grid-cols-[1.2fr_1fr] scroll-mt-20">
          <div className="p-6 lg:p-14 border-b-2 lg:border-b-0 lg:border-r-2 border-concrete/15">
            <p className="label text-signal mb-6">Open your store · free</p>
            <h2 className="text-5xl lg:text-7xl font-extrabold uppercase tracking-tightest leading-[0.88] mb-10 [text-wrap:balance]">
              Open before the next market day.
            </h2>
            <EarlyAccess />
          </div>
          <div className="p-6 lg:p-14 flex flex-col justify-between gap-10">
            <p className="text-lg leading-relaxed max-w-md opacity-80">
              Tell us your business, confirm your email with a code, and your store is live in minutes. Free, no card.
              We will also call you to help you set up, if you want.
            </p>
            <dl className="grid grid-cols-2 gap-6 font-tech text-xs uppercase">
              <div><dt className="opacity-50 mb-1">Based in</dt><dd className="font-sans font-bold text-sm">Lagos, Nigeria</dd></div>
              <div><dt className="opacity-50 mb-1">Built for</dt><dd className="font-sans font-bold text-sm">Wholesale and retail</dd></div>
            </dl>
          </div>
        </section>
      </SiteFooter>
    </>
  );
}

function Hero() {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(reduced ? feed.length : 0);
  const [tier, setTier] = useState<'retail' | 'wholesale'>('retail');
  const start = 251;
  const onHand = start + feed.slice(0, shown).reduce((s, f) => s + f.delta, 0);

  useEffect(() => {
    if (reduced || shown >= feed.length) return;
    const t = window.setTimeout(() => setShown((n) => n + 1), shown === 0 ? 900 : 1300);
    return () => window.clearTimeout(t);
  }, [shown, reduced]);

  return (
    <section className="border-beam-b grid lg:grid-cols-[1.35fr_1fr]">
      <div className="p-5 sm:p-8 lg:p-12 lg:border-beam-r border-beam-b lg:border-b-0 flex flex-col gap-10 min-w-0">
        <MarketClock className="lg:hidden -mb-4" />
        <RevealText className="text-[15vw] sm:text-[11vw] lg:text-[7.4vw] font-extrabold uppercase tracking-tightest leading-[0.84]" stagger={0.09}>
          One stock.<br /><span className="text-signal">Every</span> buyer.
        </RevealText>
        <p className="text-base lg:text-lg font-medium leading-relaxed max-w-xl">
          Woriki runs your wholesale and retail store from one stock count. Wholesalers see their price, retailers see
          theirs, and WhatsApp, website and shop-floor sales all come off the same number.
        </p>

        {/* The stock ledger: one number, every channel. */}
        <div className="border-beam bg-white grid sm:grid-cols-[auto_1fr] mt-auto">
          <div className="p-5 sm:border-beam-r border-beam-b sm:border-b-0 bg-slab">
            <p className="label text-[10px] mb-2">HOOP-GLD-M · on hand</p>
            <p key={onHand} className={`text-7xl font-extrabold tracking-tightest [font-variant-numeric:tabular-nums] ${shown ? 'bump' : ''}`}>
              {onHand}
            </p>
            <p className="font-tech text-[10px] uppercase opacity-60 mt-2">Twisted hoops · gold</p>
          </div>
          <ol className="font-tech text-xs uppercase divide-y-2 divide-black/10 min-w-0" aria-label="Sales and restocks on this item">
            {feed.slice(0, shown).reverse().map((f, i) => (
              <li key={shown - i} className={`flex items-center justify-between gap-3 px-4 py-2.5 ${i === 0 && !reduced ? 'feed-in' : ''}`}>
                <span className="font-bold truncate">{f.channel}</span>
                <span className="opacity-60 truncate hidden sm:inline">{f.who}</span>
                <span className={`font-bold [font-variant-numeric:tabular-nums] ${f.delta > 0 ? '' : 'text-signal'}`}>
                  {f.delta > 0 ? `+${f.delta}` : f.delta}
                </span>
              </li>
            ))}
            {shown === 0 && <li className="px-4 py-2.5 opacity-50">Waiting for the first sale…</li>}
          </ol>
        </div>
      </div>

      <div className="relative group min-h-[420px] lg:min-h-0 overflow-hidden bg-rebar">
        <img src="/img/market-aerial.webp" alt="Umbrellas, stalls and traffic in a Lagos market seen from above"
          className="mono-img absolute inset-0 w-full h-full object-cover" fetchPriority="high" />
        {/* Swing tag: the same item, two prices. */}
        <div className="absolute left-5 bottom-5 right-5 sm:right-auto sm:w-72 bg-concrete border-beam shadow-[6px_6px_0_#000]">
          <div className="flex items-center gap-2 px-4 pt-4">
            <span className="w-3 h-3 rounded-full border-2 border-black" aria-hidden />
            <span className="label text-[10px]">Price tag · same item</span>
          </div>
          <div className="grid grid-cols-2 m-4 border-beam label text-[10px]" role="tablist" aria-label="Buyer type">
            {(['retail', 'wholesale'] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tier === t} onClick={() => setTier(t)}
                className={`py-2 ${tier === t ? 'bg-black text-white' : 'hover:bg-white'} ${t === 'wholesale' ? 'border-l-2 border-black' : ''}`}>
                {t}
              </button>
            ))}
          </div>
          <div className="px-4 pb-4">
            <p className="text-4xl font-extrabold tracking-tightest [font-variant-numeric:tabular-nums]">
              {naira(tier === 'retail' ? 450000 : 300000)}
            </p>
            <p className="font-tech text-[10px] uppercase opacity-70 mt-1">
              {tier === 'retail' ? 'Walk-in price · or wholesale from 12 pcs' : 'Approved wholesaler · any quantity'}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function Ticker() {
  const row = [...markets, ...markets];
  return (
    <section aria-label="Markets Woriki is built for" className="ticker-wrap bg-black text-concrete border-beam-b overflow-hidden">
      <ul className="ticker flex w-max font-tech text-xs uppercase tracking-widest">
        {row.map((m, i) => (
          <li key={i} className="flex items-center gap-6 px-6 py-3 whitespace-nowrap" aria-hidden={i >= markets.length}>
            <span className="w-1.5 h-1.5 bg-signal" aria-hidden /> {m}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Boxes() {
  return (
    <section id="boxes" className="border-beam-b scroll-mt-20">
      <div className="grid lg:grid-cols-[1fr_2fr] border-beam-b">
        <h2 className="p-6 lg:p-12 text-5xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.88] lg:border-beam-r border-beam-b lg:border-b-0">
          Ticks all the boxes.
        </h2>
        <p className="p-6 lg:p-12 text-lg font-medium leading-relaxed max-w-2xl self-end">
          Store builders are made for shops that sell one piece at a time. Wholesalers sell by the dozen, to resellers and
          walk-in buyers on the same day. These are the six things they asked for.
        </p>
      </div>
      <ol className="grid sm:grid-cols-2 lg:grid-cols-3 gap-0.5 bg-black">
        {boxes.map(([title, body], i) => (
          <li key={title} className="group bg-concrete hover:bg-white p-6 lg:p-8 flex gap-5">
            <svg viewBox="0 0 32 32" className="tick w-9 h-9 shrink-0 border-beam bg-white group-hover:border-signal" aria-hidden>
              <path d="M7 16.5 13.5 23 25 9" fill="none" stroke="#FF3300" strokeWidth="4" strokeLinecap="square"
                style={{ animationDelay: `${0.6 + i * 0.18}s` }} />
            </svg>
            <div>
              <h3 className="font-bold text-lg uppercase leading-tight mb-2">{title}</h3>
              <p className="text-sm leading-relaxed opacity-80">{body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Colours() {
  const [pick, setPick] = useState(0);
  const s = swatches[pick];
  return (
    <section id="colours" className="border-beam-b grid lg:grid-cols-2 scroll-mt-20">
      <div className="p-6 lg:p-12 flex flex-col justify-between gap-10 lg:border-beam-r border-beam-b lg:border-b-0">
        <div>
          <p className="label text-signal mb-4">Box 04 · try it</p>
          <h2 className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-6">Tap a colour.<br />See that colour.</h2>
          <p className="text-base leading-relaxed max-w-md opacity-80">
            Swatches on Woriki are big enough to hit with a thumb, and every one switches the photo, so a buyer
            ordering 50 pieces knows exactly which colour is coming.
          </p>
        </div>
        <div>
          <p className="label text-[10px] mb-3">Twisted hoops · <span className="font-bold">{s.name}</span></p>
          <div className="grid grid-cols-4 gap-0.5 bg-black border-beam" role="radiogroup" aria-label="Colour">
            {swatches.map((sw, i) => (
              <button key={sw.name} role="radio" aria-checked={pick === i} aria-label={sw.name} onClick={() => setPick(i)}
                className={`relative h-20 sm:h-24 transition-[flex] ${pick === i ? 'outline outline-4 outline-signal -outline-offset-4' : ''}`}
                style={{ background: sw.hex }}>
                {pick === i && <span className="absolute bottom-1 left-1 bg-black text-white font-tech text-[9px] uppercase px-1">Picked</span>}
              </button>
            ))}
          </div>
          <p className="font-tech text-[10px] uppercase opacity-50 mt-3">Example item. Merchants upload one photo per colour.</p>
        </div>
      </div>
      <div className="relative min-h-[420px] overflow-hidden" style={{ background: s.hex }}>
        <img src="/img/gold-hoops.webp" alt={`Twisted hoop earrings in ${s.name.toLowerCase()}`} loading="lazy"
          className="absolute inset-0 w-full h-full object-cover transition-[filter] duration-300" style={{ filter: s.filter }} />
        <span key={pick} className="absolute top-5 right-5 bg-black text-white label text-[10px] px-3 py-2 feed-in">{s.name}</span>
      </div>
    </section>
  );
}

function Waybill() {
  return (
    <section id="waybill" className="border-beam-b bg-rebar text-concrete scroll-mt-20 grid lg:grid-cols-[1fr_1.6fr]">
      <div className="relative group min-h-[360px] lg:border-r-2 border-concrete/15 overflow-hidden">
        <img src="/img/goods-cart.webp" alt="A man pushing a loaded cart past traffic in Lagos" loading="lazy"
          className="mono-img absolute inset-0 w-full h-full object-cover" />
      </div>
      <div className="p-5 sm:p-8 lg:p-12">
        <p className="label text-signal mb-4">Box 06 · what your customer sees</p>
        <h2 className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-8">No more<br />"has it left?"</h2>

        <article className="relative bg-concrete text-rebar pl-6 perforated" aria-label="Example tracking page">
          <div className="border-l-2 border-dashed border-black/40">
            <header className="flex flex-wrap justify-between gap-3 px-5 py-4 border-b-2 border-dashed border-black/40 font-tech text-xs uppercase">
              <span><span className="opacity-60">Waybill</span> <b>WRK-4F2A91C0</b></span>
              <span>Balogun → Abuja</span>
            </header>
            <ol className="relative">
              {waybill.map((w, i) => (
                <li key={w.step} className="grid grid-cols-[72px_1fr] sm:grid-cols-[96px_1fr_auto] gap-x-4 items-center px-5 py-3 border-b border-black/10 last:border-b-0">
                  <span className="font-tech text-[10px] uppercase opacity-60">{w.at}</span>
                  <span className="flex items-center gap-3 font-bold uppercase text-sm">
                    <span className={`w-3 h-3 border-2 border-black ${i <= 3 ? 'bg-signal border-signal' : ''}`} aria-hidden />
                    {w.step}
                    {i === 3 && <span className="font-tech text-[9px] bg-black text-white px-1.5 py-0.5">Now</span>}
                  </span>
                  <span className="col-start-2 sm:col-start-auto font-tech text-[10px] uppercase opacity-60">{w.note}</span>
                </li>
              ))}
              <span className="absolute right-3 top-[66px] sm:right-auto sm:left-[44%] sm:top-12 rotate-[-14deg] border-4 border-signal text-signal font-extrabold text-lg sm:text-2xl px-2 sm:px-3 py-0.5 sm:py-1 tracking-widest opacity-80 pointer-events-none" aria-hidden>
                PAID
              </span>
            </ol>
          </div>
        </article>
        <p className="font-tech text-[10px] uppercase opacity-50 mt-4">Example. Your staff tick each step from the dashboard.</p>
      </div>
    </section>
  );
}

function People() {
  return (
    <section className="border-beam-b">
      <div className="px-6 lg:px-12 py-5 border-beam-b flex justify-between items-center bg-white">
        <h2 className="text-xl font-extrabold uppercase tracking-tight">Three passes, one store</h2>
        <span className="label text-[10px] hidden sm:inline">Hover a pass</span>
      </div>
      <div className="grid md:grid-cols-3 gap-0.5 bg-black">
        {people.map((p) => (
          <div key={p.name} tabIndex={0} className="group relative h-[440px] overflow-hidden bg-gray-300 focus:outline-none">
            <img src={p.img} alt="" loading="lazy" className="mono-img w-full h-full object-cover group-hover:scale-105" />
            <div className="absolute top-4 left-4 bg-concrete border-beam px-3 py-2 flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full border-2 border-black" aria-hidden />
              <span className="font-tech text-[10px] uppercase font-bold">Pass: {p.pass}</span>
            </div>
            <div className="absolute inset-0 bg-signal/90 opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition-opacity duration-200 flex flex-col justify-end p-6 text-white">
              <p className="text-3xl font-extrabold uppercase tracking-tightest leading-none mb-4">{p.name}</p>
              <ul className="font-tech text-xs uppercase space-y-1 border-t-2 border-white pt-3">
                {p.lines.map((l) => <li key={l}>{l}</li>)}
              </ul>
            </div>
            <p className="absolute inset-x-0 bottom-0 bg-black text-white px-5 py-3 font-bold uppercase group-hover:opacity-0 group-focus:opacity-0">{p.name}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function Receipt() {
  return (
    <section id="receipt" className="py-16 lg:py-24 px-4 scroll-mt-20 grid lg:grid-cols-2 gap-12 max-w-6xl mx-auto items-center">
      <div>
        <p className="label text-signal mb-4">The facts</p>
        <h2 className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-6">Printed, not promised.</h2>
        <p className="text-base leading-relaxed max-w-md opacity-80">
          These are the rules Woriki runs on. The stock rules are checked by automated tests that fire dozens of
          orders at the same moment. The last line is the one that matters.
        </p>
      </div>
      <div className="justify-self-center w-full max-w-sm bg-white torn pb-10 shadow-[8px_8px_0_#000] border-2 border-black border-b-0">
        <div className="px-6 pt-6 pb-4 text-center border-b-2 border-dashed border-black/40">
          <Wordmark className="w-28 h-auto mx-auto mb-2" />
          <p className="font-tech text-[10px] uppercase">Stall 14 · Balogun · Lagos</p>
        </div>
        <ul className="px-6 py-4 font-tech text-xs uppercase space-y-2">
          {receipt.map(([k, v]) => (
            <li key={k} className="flex items-end gap-2">
              <span className="shrink-0">{k}</span>
              <span className="flex-1 h-3 leaders opacity-40" aria-hidden />
              <span className="shrink-0 font-bold">{v}</span>
            </li>
          ))}
        </ul>
        <div className="mx-6 border-t-2 border-black pt-3 flex items-end justify-between font-tech uppercase">
          <span className="text-sm font-bold">Total oversold</span>
          <span className="text-4xl font-bold text-signal">0</span>
        </div>
        <p className="px-6 mt-4 font-tech text-[9px] uppercase opacity-60 text-center">Thank you. Come again on market day.</p>
      </div>
    </section>
  );
}

type FormState = { kind: 'idle' } | { kind: 'sending' } | { kind: 'email' } | { kind: 'code'; email: string } | { kind: 'error'; message: string; back?: 'details' | 'email' };

/**
 * The home page's sign-up, end to end: business details (we also get an
 * email so someone can call to help), then the merchant's email and a code,
 * then straight into store set-up with the details filled in.
 */
function EarlyAccess() {
  const navigate = useNavigate();
  const [state, setState] = useState<FormState>({ kind: 'idle' });
  const [code, setCode] = useState('');

  async function details(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const phone = String(data.get('phone') ?? '').replace(/[\s().-]/g, '');
    const business = String(data.get('business') ?? '').trim();
    const market = String(data.get('market') ?? '').trim();
    if (business.length < 2) { setState({ kind: 'error', message: 'Enter your business name.' }); return; }
    if (!/^\+?[0-9]{10,15}$/.test(phone)) { setState({ kind: 'error', message: 'Enter a phone number like 0803 123 4567.' }); return; }
    setState({ kind: 'sending' });
    // The database client loads only when someone actually signs up.
    const { supabase } = await import('../lib/supabase');
    if (!supabase) { setState({ kind: 'error', message: 'Sign-up is not connected yet. Please try again later.' }); return; }
    const { error } = await supabase.from('early_access').insert({ business_name: business, phone, sells: String(data.get('sells') ?? '').trim() || null, market: market || null });
    if (error) { setState({ kind: 'error', message: 'That did not go through. Check your connection and try again.' }); return; }
    try { sessionStorage.setItem('woriki-signup', JSON.stringify({ business, market, phone })); } catch { /* fine */ }
    // Already signed in? Go straight to set-up.
    const { data: s } = await supabase.auth.getSession();
    if (s.session) { navigate('/app/start'); return; }
    setState({ kind: 'email' });
  }

  async function email(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const addr = String(new FormData(e.currentTarget).get('email') ?? '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr)) { setState({ kind: 'error', message: 'Enter your email address.', back: 'email' }); return; }
    setState({ kind: 'sending' });
    const { supabase } = await import('../lib/supabase');
    const { error } = await supabase!.auth.signInWithOtp({ email: addr, options: { shouldCreateUser: true, emailRedirectTo: `${window.location.origin}/app/start` } });
    setState(error ? { kind: 'error', message: 'We could not send the code. Try again in a minute.', back: 'email' } : { kind: 'code', email: addr });
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (state.kind !== 'code') return;
    const { supabase } = await import('../lib/supabase');
    const { error } = await supabase!.auth.verifyOtp({ email: state.email, token: code.trim(), type: 'email' });
    if (error) { setState({ kind: 'error', message: 'That code did not work. Check the latest email.', back: 'email' }); return; }
    navigate('/app/start');
  }

  const field = 'w-full bg-transparent border-2 border-concrete/35 px-4 py-3 font-tech text-sm text-white placeholder:text-concrete/40 placeholder:uppercase focus:border-signal focus:outline-none';
  const btn = 'bg-signal text-white px-8 py-3 font-bold uppercase text-sm hover:bg-white hover:text-black disabled:opacity-60 flex items-center justify-center gap-2 shrink-0';
  const err = state.kind === 'error' && <p role="alert" className="font-tech text-xs text-signal">{state.message}</p>;

  if (state.kind === 'email' || (state.kind === 'error' && state.back === 'email')) {
    return (
      <form onSubmit={email} className="grid gap-3 max-w-xl" noValidate>
        <p className="font-tech text-xs uppercase text-signal">Step 2 of 2 · your email</p>
        <p className="opacity-80">We send a 6-digit code. No password to remember.</p>
        <div className="flex flex-col sm:flex-row gap-3">
          <input name="email" type="email" required autoComplete="email" aria-label="Email" placeholder="Email address" className={field} />
          <button className={btn}>Send code</button>
        </div>
        {err}
      </form>
    );
  }
  if (state.kind === 'code') {
    return (
      <form onSubmit={verify} className="grid gap-3 max-w-xl">
        <p className="font-tech text-xs uppercase text-signal">Check {state.email}</p>
        <div className="flex flex-col sm:flex-row gap-3">
          <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} inputMode="numeric" autoComplete="one-time-code" maxLength={10} aria-label="Code" placeholder="6-digit code" className={`${field} tracking-[0.4em]`} />
          <button className={btn}>Open my store</button>
        </div>
        <p className="font-tech text-[10px] uppercase opacity-60">Or tap the link in the email.</p>
      </form>
    );
  }
  return (
    <form onSubmit={details} className="grid gap-3 max-w-xl" noValidate>
      <input id="ea-business" name="business" aria-label="Business name" maxLength={120} placeholder="Business name" className={field} />
      <div className="grid sm:grid-cols-2 gap-3">
        <input id="ea-phone" name="phone" aria-label="WhatsApp number" inputMode="tel" autoComplete="tel" placeholder="WhatsApp number" className={field} />
        <input id="ea-market" name="market" aria-label="Market" maxLength={80} placeholder="Market (e.g. Balogun)" className={field} />
      </div>
      <div className="flex flex-col sm:flex-row gap-3">
        <input id="ea-sells" name="sells" aria-label="What you sell" maxLength={120} placeholder="What you sell" className={field} />
        <button type="submit" disabled={state.kind === 'sending'} className={btn}>
          <Phone className="w-4 h-4" /> {state.kind === 'sending' ? 'Saving…' : 'Open my store'}
        </button>
      </div>
      {err}
    </form>
  );
}
