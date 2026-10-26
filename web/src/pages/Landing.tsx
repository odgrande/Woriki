import { useEffect, useRef, useState, type FormEvent } from 'react';
import { rememberReturn } from '../components/AuthReturn';
import { ArrowRight, BadgeCheck, Camera, MapPin, Phone, Share2, Store, Wallet } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Wordmark } from '../components/Logo';
import SiteHeader, { START_URL } from '../components/SiteHeader';
import SiteBanner from '../components/SiteBanner';
import { naira } from '../lib/money';
import SiteFooter from '../components/SiteFooter';
import RevealText from '../components/RevealText';

const markets = ['Balogun', 'Trade Fair', 'Idumota', 'Oke-Arin', 'Computer Village', 'Onitsha Main', 'Ariaria, Aba', 'Kurmi, Kano', 'Wuse, Abuja', 'Dugbe, Ibadan'];

// Woriki's major features, a line each. Pro ones are marked.
const boxes: [string, string, boolean?][] = [
  ['Wholesale and retail prices', 'Approve a reseller once. They see wholesale prices on every order; everyone else sees retail.'],
  ['One stock count', 'Website, WhatsApp and shop-floor sales come off the same number. Never sell what you do not have.'],
  ['Upload in minutes', 'Photos and a price. Every colour and size from one grid, or import your price list.'],
  ['Card and bank transfer', 'Buyers pay on a secure page. An order is confirmed only when the money is.'],
  ['Couriers from the order', 'Connect your courier account and book from the order. The waybill and tracking link go to your buyer.'],
  ['WhatsApp updates, English or Pidgin', 'One tap tells your buyer it is packed, sent or delivered.'],
  ['Messages with buyers', 'Talk to buyers inside Woriki, with scam warnings that keep them safe.'],
  ['Bundles and sets', 'Sell a starter pack or a set at one price, from the stock you already have.'],
  ['Receipts and packing slips', 'Print for the shop counter or the carton, in one tap.'],
  ['Woriki Market', 'Get found by buyers searching your market and city. Verified stores only.'],
  ['Your own web address', 'shop.yourname.com, with your store on it.', true],
  ['Instagram and Facebook shop', 'Your products on Instagram and Facebook, following your stock.', true],
];

const steps = [
  { icon: Camera, img: '/img/step-photo.webp', title: 'Add your products', body: 'Take photos, type the prices. Your store is ready in minutes.' },
  { icon: Share2, img: '/img/step-share.webp', title: 'Share your link', body: 'Post it on WhatsApp, Instagram or your shop wall. Buyers order from their phones.' },
  { icon: Wallet, img: '/img/step-deliver.webp', title: 'Get paid, deliver', body: 'They pay by card or transfer, a courier picks it up, and they follow the delivery.' },
];

// One pair of earrings photographed in each colour, as a seller uploads them.
const swatches = [
  { name: 'Gold', hex: '#D4AF37', img: '/img/colour-gold.webp' },
  { name: 'Silver', hex: '#C9CCD1', img: '/img/colour-silver.webp' },
  { name: 'Rose gold', hex: '#C98B8B', img: '/img/colour-rose.webp' },
  { name: 'Black', hex: '#1F1F1F', img: '/img/colour-black.webp' },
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
  useEffect(() => { document.title = 'Woriki · Your shop, online'; }, []);
  return (
    <>
      <SiteHeader fixed />

      <main className="pt-[68px] lg:pt-[76px]">
        <SiteBanner />
        <Hero />
        <Ticker />
        <HowItWorks />
        <People />
        <Colours />
        <Boxes />
        <Waybill />
        <Receipt />
        <MarketSection />
        <SwitchStrip />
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
  const [tier, setTier] = useState<'retail' | 'wholesale'>('retail');
  return (
    <section className="border-beam-b grid lg:grid-cols-[1.35fr_1fr]">
      <div className="p-5 sm:p-8 lg:p-12 lg:border-beam-r border-beam-b lg:border-b-0 flex flex-col justify-center gap-8 min-w-0">
        <RevealText className="text-[13vw] sm:text-[10vw] lg:text-[6.6vw] font-extrabold uppercase tracking-tightest leading-[0.86]" stagger={0.09}>
          Wholesale.<br />Retail.<br /><span className="text-signal">One store.</span>
        </RevealText>
        <p className="text-lg lg:text-xl font-medium leading-relaxed max-w-xl">
          Sell to walk-in buyers and resellers from one link. Each sees their own price and pays by card or transfer, every sale
          comes off the same stock, and couriers are booked from your dashboard while buyers follow their delivery live.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Link to={START_URL} className="flex items-center gap-3 bg-signal text-white px-7 py-4 font-bold uppercase hover:bg-black">Start free <ArrowRight className="w-4 h-4" /></Link>
          <Link to="/switch" className="border-beam px-6 py-[14px] label hover:bg-black hover:text-white">Switch to Woriki</Link>
          <p className="w-full font-tech text-[10px] uppercase opacity-60">Free plan · no card needed · live in minutes</p>
        </div>
      </div>

      <div className="relative group min-h-[420px] lg:min-h-[560px] overflow-hidden bg-rebar">
        <img src="/img/hero-trader.webp" alt="A trader at her fabric stall in a Lagos market, checking an order on her phone"
          className="mono-img absolute inset-0 w-full h-full object-cover object-[50%_25%]" fetchPriority="high" />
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

const people = [
  { img: '/img/buyer-gold.webp', pass: 'Wholesale', name: 'The reseller', lines: ['Wholesale price, any quantity', 'Registers once, you approve'] },
  { img: '/img/buyer-beads.webp', pass: 'Retail', name: 'The walk-in buyer', lines: ['Retail price, no account needed', 'Wholesale from your minimum'] },
  { img: '/img/stall-turquoise.webp', pass: 'Staff', name: 'Your shop staff', lines: ['Records stall sales, even offline', 'Ticks each delivery step'] },
];

/** One store, three kinds of people: each card turns orange with what they get. */
function People() {
  return (
    <section className="border-beam-b" aria-labelledby="people-title">
      <div className="px-6 lg:px-12 py-5 border-beam-b flex justify-between items-center bg-white">
        <h2 id="people-title" className="text-xl font-extrabold uppercase tracking-tight">Three passes, one store</h2>
        <span className="label text-[10px] hidden sm:inline">Tap or hover a pass</span>
      </div>
      <div className="grid md:grid-cols-3 gap-0.5 bg-black">
        {people.map((p) => (
          <div key={p.name} tabIndex={0} className="group relative h-[380px] lg:h-[440px] overflow-hidden bg-gray-300 focus:outline-none">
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

function HowItWorks() {
  return (
    <section id="how" className="border-beam-b scroll-mt-20" aria-labelledby="how-title">
      <div className="px-6 lg:px-12 pt-12 lg:pt-16 pb-8">
        <p className="label text-signal mb-3">How it works</p>
        <h2 id="how-title" className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">Three steps. That is all.</h2>
      </div>
      <ol className="grid md:grid-cols-3 gap-0.5 bg-black border-t-2 border-black">
        {steps.map(({ icon: Icon, img, title, body }, i) => (
          <li key={title} className="group bg-concrete grid content-start">
            <div className="aspect-[4/3] overflow-hidden border-b-2 border-black"><img src={img} alt="" loading="lazy" className="mono-img w-full h-full object-cover group-hover:scale-105" /></div>
            <div className="p-6 lg:p-8 grid gap-4 content-start">
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-6xl lg:text-7xl tracking-tightest text-signal leading-none">{String(i + 1).padStart(2, '0')}</span>
              <span className="w-12 h-12 border-beam bg-white grid place-items-center"><Icon className="w-5 h-5" aria-hidden /></span>
            </div>
            <h3 className="text-xl lg:text-2xl font-extrabold uppercase tracking-tight">{title}</h3>
            <p className="leading-relaxed opacity-80 max-w-sm">{body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Boxes() {
  return (
    <section id="boxes" className="border-beam-b scroll-mt-20" aria-labelledby="boxes-title">
      <div className="px-6 lg:px-12 pt-12 lg:pt-16 pb-8 grid lg:grid-cols-[1fr_1.2fr] gap-4 items-end">
        <div>
          <p className="label text-signal mb-3">What you get</p>
          <h2 id="boxes-title" className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">Everything you need to sell.</h2>
        </div>
        <p className="leading-relaxed opacity-80 max-w-xl">Made for traders who sell by the piece and by the dozen, to walk-in buyers and resellers on the same day. Free to start; Pro adds the extras.</p>
      </div>
      <ol className="grid sm:grid-cols-2 lg:grid-cols-3 gap-0.5 bg-black border-t-2 border-black">
        {boxes.map(([title, body, pro], i) => (
          <li key={title} className="group bg-concrete hover:bg-white p-6 lg:p-8 flex gap-4">
            <svg viewBox="0 0 32 32" className="tick w-8 h-8 shrink-0 border-beam bg-white group-hover:border-signal" aria-hidden>
              <path d="M7 16.5 13.5 23 25 9" fill="none" stroke="#FF3300" strokeWidth="4" strokeLinecap="square"
                style={{ animationDelay: `${0.4 + i * 0.08}s` }} />
            </svg>
            <div>
              <h3 className="font-bold uppercase leading-tight mb-1">{title}{pro && <span className="ml-2 align-middle bg-black text-white font-tech text-[9px] px-1.5 py-0.5">Pro</span>}</h3>
              <p className="text-sm leading-relaxed opacity-75">{body}</p>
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
          <p className="label text-signal mb-4">Colour photos · try it</p>
          <h2 className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-6">Tap a colour.<br />See that colour.</h2>
          <p className="text-base leading-relaxed max-w-md opacity-80">
            Big colour buttons that switch the photo. A buyer ordering 50 pieces knows exactly which colour is coming, and you stop getting wrong orders.
          </p>
        </div>
        <div>
          <p className="label text-[10px] mb-3">Drop earrings · <span className="font-bold">{s.name}</span></p>
          <div className="grid grid-cols-4 gap-0.5 bg-black border-beam" role="radiogroup" aria-label="Colour">
            {swatches.map((sw, i) => (
              <button key={sw.name} role="radio" aria-checked={pick === i} aria-label={sw.name} onClick={() => setPick(i)}
                className={`relative h-20 sm:h-24 transition-[flex] ${pick === i ? 'outline outline-4 outline-signal -outline-offset-4' : ''}`}
                style={{ background: sw.hex }}>
                {pick === i && <span className="absolute bottom-1 left-1 bg-black text-white font-tech text-[9px] uppercase px-1">Picked</span>}
              </button>
            ))}
          </div>
          <p className="font-tech text-[10px] uppercase opacity-50 mt-3">Example item. Sellers upload one photo per colour.</p>
        </div>
      </div>
      <div className="relative min-h-[420px] overflow-hidden" style={{ background: s.hex }}>
        {swatches.map((sw, i) => (
          <img key={sw.name} src={sw.img} alt={i === pick ? `Earrings in ${sw.name.toLowerCase()}` : ''} loading="lazy"
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${i === pick ? 'opacity-100' : 'opacity-0'}`} />
        ))}
        <span key={pick} className="absolute top-5 right-5 bg-black text-white label text-[10px] px-3 py-2 feed-in">{s.name}</span>
      </div>
    </section>
  );
}

function Waybill() {
  return (
    <section id="waybill" className="border-beam-b bg-rebar text-concrete scroll-mt-20 grid lg:grid-cols-[1fr_1.6fr]">
      <div className="relative group min-h-[360px] lg:border-r-2 border-concrete/15 overflow-hidden">
        <img src="/img/park-cartons.webp" alt="Cartons being loaded onto an interstate bus at a Lagos motor park" loading="lazy"
          className="mono-img absolute inset-0 w-full h-full object-cover" />
      </div>
      <div className="p-5 sm:p-8 lg:p-12">
        <p className="label text-signal mb-4">Delivery tracking · what your buyer sees</p>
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


type MarketStore = { slug: string; name: string; logo_path: string | null; market: string | null; city: string | null; tagline: string | null; is_example: boolean };
const MIN_STORES = 3; // fewer than this and the section shows the idea, not a thin list

/** Woriki Market: real, verified, listed stores, loaded only when the section comes near. */
function MarketSection() {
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
      <div className="group relative min-h-[460px] lg:min-h-[520px] overflow-hidden bg-rebar">
        <img src="/img/market-buyer.webp" alt="A buyer walking through a busy market lane, looking at her phone" loading="lazy"
          className="mono-img absolute inset-0 w-full h-full object-cover object-[35%_30%]" />
        <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/45 to-transparent" aria-hidden />
        <div className="relative p-6 lg:p-14 max-w-xl text-white grid gap-5 content-end min-h-[460px] lg:min-h-[520px]">
          <p className="label text-signal">Woriki Market</p>
          <h2 id="market-title" className="text-4xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.9]">Buyers find you here too.</h2>
          <p className="leading-relaxed opacity-90">
            One place where buyers look for stores by market and city: Balogun, Trade Fair, Onitsha and more. Only verified stores
            are listed, and the top lists are ranked by real orders, never by who paid.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link to="/market" className="flex items-center gap-3 bg-signal text-white px-6 py-3.5 font-bold uppercase hover:bg-white hover:text-black">Browse the Market <ArrowRight className="w-4 h-4" /></Link>
            <Link to={START_URL} className="border-2 border-white px-5 py-[12px] label hover:bg-white hover:text-black">List my store</Link>
          </div>
        </div>
      </div>
      {show && (
        <ul className="grid sm:grid-cols-2 lg:grid-cols-4 gap-0.5 bg-black border-t-2 border-black" aria-label="Stores on Woriki Market">
          {stores!.map((s) => (
            <li key={s.slug} className="bg-concrete">
              <Link to={`/s/${s.slug}`} className="group h-full p-5 grid gap-3 content-start hover:bg-white">
                <div className="flex items-center gap-3">
                  <span className="w-12 h-12 border-beam bg-white grid place-items-center overflow-hidden shrink-0">
                    {s.logo ? <img src={s.logo} alt="" loading="lazy" className="w-full h-full object-cover grayscale group-hover:grayscale-0 transition-[filter]" /> : <Store className="w-5 h-5 opacity-50" aria-hidden />}
                  </span>
                  <div className="min-w-0">
                    <p className="font-extrabold uppercase tracking-tight leading-tight [overflow-wrap:anywhere]">{s.name}</p>
                    <p className="font-tech text-[10px] uppercase opacity-70 flex items-center gap-1"><BadgeCheck className="w-3 h-3 text-emerald-600" /> Verified{s.market || s.city ? <><MapPin className="w-3 h-3 ml-1" /> {[s.market, s.city].filter(Boolean).join(', ')}</> : null}</p>
                  </div>
                </div>
                {s.tagline && <p className="text-sm opacity-80 line-clamp-2">{s.tagline}</p>}
                <span className="label text-[10px] inline-flex items-center gap-2 group-hover:text-signal">Visit store <ArrowRight className="w-3 h-3" /></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// The rules Woriki runs on, printed like a till receipt.
const receipt = [
  ['Stock count per item', '1'],
  ['Unpaid cart hold', '15 MIN'],
  ['Same payment message twice', 'CHARGED ONCE'],
  ['Card details we store', 'NONE'],
  ['Payouts to personal accounts', 'NONE'],
  ['Verified badge without ID', 'NEVER'],
];

function Receipt() {
  return (
    <section id="receipt" className="py-16 lg:py-20 px-4 scroll-mt-20 grid lg:grid-cols-2 gap-12 max-w-6xl mx-auto items-center">
      <div>
        <p className="label text-signal mb-4">Safe by design</p>
        <h2 className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-6">Printed, not promised.</h2>
        <p className="leading-relaxed max-w-md opacity-80 mb-6">
          Payments count only when the payment company confirms them. Money goes only to a store’s own business account,
          and the verified badge means the owner’s ID was checked.
        </p>
        <Link to="/security" className="inline-flex items-center gap-2 label border-b-2 border-black pb-1 hover:text-signal hover:border-signal">How we keep stores and buyers safe <ArrowRight className="w-4 h-4" /></Link>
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

function SwitchStrip() {
  return (
    <section className="border-beam-t border-beam-b bg-black text-white">
      <Link to="/switch" className="group px-6 lg:px-12 py-6 flex flex-wrap items-center justify-between gap-4 hover:bg-signal">
        <span className="text-xl lg:text-2xl font-extrabold uppercase tracking-tight">Already selling on Shopify, Excel or WhatsApp?</span>
        <span className="label text-[11px] inline-flex items-center gap-2">Move in an afternoon <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" /></span>
      </Link>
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
    rememberReturn('/app/start'); // wherever the link lands, it brings them to their new store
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
        <p className="opacity-80">We email you a sign-in link. Tap it and your store opens. No password to remember.</p>
        <div className="flex flex-col sm:flex-row gap-3">
          <input name="email" type="email" required autoComplete="email" aria-label="Email" placeholder="Email address" className={field} />
          <button className={btn}>Email me a link</button>
        </div>
        {err}
      </form>
    );
  }
  if (state.kind === 'code') {
    return (
      <form onSubmit={verify} className="grid gap-3 max-w-xl">
        <p className="font-tech text-xs uppercase text-signal">Check {state.email}</p>
        <p className="opacity-80">Tap the link in the email on this phone and your store opens. Check spam if it is not there in a minute.</p>
        <p className="font-tech text-[10px] uppercase opacity-60">Type the code from the email:</p>
        <div className="flex flex-col sm:flex-row gap-3">
          <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} inputMode="numeric" autoComplete="one-time-code" maxLength={10} aria-label="Code" placeholder="Code from the email" className={`${field} tracking-[0.4em]`} />
          <button className={btn}>Open my store</button>
        </div>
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
