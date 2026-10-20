import { useState, type FormEvent } from 'react';
import {
  ArrowDownRight, ArrowRight, Boxes, Footprints, Gem, Menu, PackageCheck, Palette, Phone, Scissors,
  ShieldCheck, ShoppingBag, Smartphone, Sparkles, Store, Truck, Upload, Users, X,
} from 'lucide-react';
import { LogoA } from '../components/Logo';
import { supabase } from '../lib/supabase';

const nav = [
  { href: '#boxes', label: '[01] The six boxes' },
  { href: '#flow', label: '[02] How an order moves' },
  { href: '#facts', label: '[03] Facts' },
];

// The six things the wholesaler asked for, in her order.
const boxes = [
  {
    icon: Users, title: 'Wholesale at any quantity',
    body: 'Approve a customer as a wholesaler once. From then on they see wholesale prices on every order, even below your minimum.',
    tag: 'MOQ: your rule',
  },
  {
    icon: Boxes, title: 'One stock, every channel',
    body: 'Website, WhatsApp and shop-floor sales all come off the same count. A sale at the stall shows on the website straight away.',
    tag: 'No WhatsApp charges',
  },
  {
    icon: Upload, title: 'Upload without a class',
    body: 'Take photos, type the price, done. Add every colour and size of an item from one grid, or import a spreadsheet.',
    tag: 'Photos + CSV',
  },
  {
    icon: Palette, title: 'Colours that actually pop',
    body: 'Buyers tap a big colour swatch and the photo changes to that exact colour. No tiny dots, no wrong orders.',
    tag: 'Swatch = photo',
  },
  {
    icon: Store, title: 'One store, two doors',
    body: 'Retailers and wholesalers use the same link. What each one sees depends on how they registered.',
    tag: 'Retail + wholesale',
  },
  {
    icon: Truck, title: 'Delivery they can see',
    body: 'Packaged, waybill sent, at the park, delivered. Customers check one link instead of calling you fifty times.',
    tag: 'Tracking link',
  },
];

const flow = [
  {
    img: '/img/warehouse.webp', kicker: 'Step 1 · Checkout',
    title: 'Stock held for 15 minutes',
    body: 'When a buyer checks out, their pieces are set aside. Nobody else can buy them while they pay.',
    tags: ['Hold: 5–120 min', 'No overselling'],
  },
  {
    img: '/img/market-street.webp', kicker: 'Step 2 · Payment',
    title: 'Paid by Paystack',
    body: 'Card, bank transfer or USSD. If the hold runs out and money still arrives, Woriki fills the order if the stock is there and flags a refund if it is not.',
    tags: ['Card', 'Transfer', 'USSD'],
  },
  {
    img: '/img/goods-cart.webp', kicker: 'Step 3 · Delivery',
    title: 'From your shop to the park',
    body: 'Your staff tick each step and add the waybill number. The customer sees it on their tracking link.',
    tags: ['Waybill', 'Park pickup'],
  },
];

const people = [
  {
    img: '/img/buyer-gold.webp', name: 'The wholesaler', role: 'Buys to resell',
    lines: ['Sees: wholesale price', 'Buys: any quantity', 'Registers: once, you approve'],
  },
  {
    img: '/img/buyer-beads.webp', name: 'The retail buyer', role: 'Buys for themselves',
    lines: ['Sees: retail price', 'Unlocks wholesale: at your MOQ', 'Checks out: no account needed'],
  },
  {
    img: '/img/stall-turquoise.webp', name: 'Your shop staff', role: 'Runs the stall',
    lines: ['Records: shop sales', 'Updates: delivery steps', 'Edits stock: never by hand'],
  },
];

const facts = [
  ['Spec 01', 'Stock count', 'One number per item, all channels'],
  ['Spec 02', 'Online overselling', 'Blocked by the database'],
  ['Spec 03', 'Unpaid cart hold', '15 min default, you set it'],
  ['Spec 04', 'Payments', 'Paystack: card / transfer / USSD'],
  ['Spec 05', 'Wholesale pricing', 'By approved account or by MOQ'],
  ['Spec 06', 'Phone formats', '0803… and +234803… are one buyer'],
];

const trades = [
  { icon: Gem, label: 'Jewellery' },
  { icon: Scissors, label: 'Fabrics' },
  { icon: Footprints, label: 'Shoes' },
  { icon: ShoppingBag, label: 'Bags' },
  { icon: Sparkles, label: 'Beauty' },
  { icon: Smartphone, label: 'Phones' },
];

export default function Landing() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <header className="fixed top-0 left-0 w-full z-50 bg-concrete border-beam-b">
        <div className="flex flex-col lg:flex-row justify-between lg:items-stretch lg:h-20">
          <div className="flex items-center justify-between px-4 py-2 lg:py-0 lg:w-1/4 lg:border-beam-r">
            <a href="/" className="block lg:pl-4" aria-label="Woriki home"><LogoA size="sm" tagline={false} /></a>
            <button className="lg:hidden p-2 border-beam bg-white" onClick={() => setOpen(!open)}
              aria-expanded={open} aria-controls="mobile-nav" aria-label={open ? 'Close menu' : 'Open menu'}>
              {open ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
          <nav id="mobile-nav" aria-label="Main"
            className={`${open ? 'flex' : 'hidden'} lg:flex flex-col lg:flex-row flex-1 justify-end lg:items-stretch label border-t-2 lg:border-t-0 border-black`}>
            {nav.map((n) => (
              <a key={n.href} href={n.href} onClick={() => setOpen(false)}
                className="flex items-center px-8 py-4 lg:py-0 border-b-2 lg:border-b-0 lg:border-l-2 border-black hover:bg-black hover:text-white">
                {n.label}
              </a>
            ))}
            <a href="#access" onClick={() => setOpen(false)}
              className="flex items-center justify-between gap-3 px-8 py-4 lg:py-0 bg-signal text-white font-bold hover:bg-black lg:border-l-2 border-black">
              Get early access <ArrowRight className="w-4 h-4" />
            </a>
          </nav>
        </div>
      </header>

      <main className="pt-[66px] lg:pt-20">
        {/* Hero */}
        <section className="border-beam-b grid lg:grid-cols-[2fr_1fr]">
          <div className="group relative border-beam-b lg:border-b-0 lg:border-beam-r overflow-hidden h-[52vh] lg:h-[78vh] bg-rebar">
            <img src="/img/market-aerial.webp" alt="Umbrellas, stalls and traffic in a Lagos market seen from above"
              className="mono-img w-full h-full object-cover group-hover:scale-[1.03]" fetchPriority="high" />
            <div className="absolute bottom-0 left-0 bg-black text-white label px-4 py-2">
              Market day · Lagos Island
            </div>
          </div>
          <div className="p-6 lg:p-10 flex flex-col justify-between gap-10 bg-concrete">
            <div>
              <p className="label text-signal mb-4">Status: taking early merchants</p>
              <h1 className="text-5xl sm:text-6xl xl:text-7xl font-extrabold uppercase tracking-tightest leading-[0.9] [text-wrap:balance]">
                One stock. Every buyer.
              </h1>
              <div className="w-12 h-1 bg-signal my-6" />
              <p className="text-base font-medium leading-relaxed max-w-md">
                Woriki runs your wholesale and retail store from one stock count. Wholesalers see their price,
                retailers see theirs, and WhatsApp, website and shop-floor sales all come off the same number.
              </p>
            </div>
            <div>
              <p className="font-tech text-[10px] opacity-60 mb-3 uppercase">Coordinate: 6.4541° N, 3.3947° E · Balogun</p>
              <a href="#boxes" className="border-beam px-6 py-4 font-bold uppercase text-sm hover:bg-black hover:text-white flex items-center justify-between">
                See the six boxes <ArrowDownRight className="w-5 h-5" />
              </a>
            </div>
          </div>
        </section>

        {/* Trades */}
        <section className="border-beam-b">
          <div className="bg-black text-white px-6 py-2 label flex items-center gap-2 border-beam-b">
            <ShieldCheck className="w-3 h-3" /> Built for Balogun, Trade Fair, Idumota and every market like them
          </div>
          <ul className="grid grid-cols-3 lg:grid-cols-6 gap-0.5 bg-black">
            {trades.map(({ icon: Icon, label }) => (
              <li key={label}
                className="h-28 lg:h-32 bg-concrete flex flex-col items-center justify-center gap-2 text-rebar/60 hover:text-signal">
                <Icon className="w-10 h-10" strokeWidth={1.5} />
                <span className="label">{label}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* The six boxes */}
        <section id="boxes" className="border-beam-b scroll-mt-20">
          <div className="grid lg:grid-cols-3 border-beam-b">
            <div className="p-8 lg:p-12 lg:border-beam-r border-beam-b lg:border-b-0 flex flex-col justify-between gap-6">
              <h2 className="text-4xl font-extrabold uppercase tracking-tight leading-none">The six<br />boxes.</h2>
              <div className="border-beam-t pt-4">
                <span className="font-tech text-xs text-signal">/// What wholesalers keep asking for</span>
              </div>
            </div>
            <p className="lg:col-span-2 p-8 lg:p-12 text-lg font-medium leading-relaxed max-w-3xl">
              Store builders are made for shops that sell one piece at a time. Wholesalers sell by the dozen,
              to resellers and to walk-in buyers on the same day. Woriki is built around the six things
              they need, box by box.
            </p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-0.5 bg-black">
            {boxes.map(({ icon: Icon, title, body, tag }, i) => (
              <article key={title}
                className="p-8 lg:p-10 bg-concrete hover:bg-white">
                <p className="font-tech text-xs text-signal mb-6">Box {String(i + 1).padStart(2, '0')}</p>
                <h3 className="font-bold text-xl uppercase mb-4 flex items-center gap-2">
                  <Icon className="w-5 h-5 shrink-0" /> {title}
                </h3>
                <p className="text-sm font-medium leading-relaxed opacity-80 mb-8">{body}</p>
                <span className="tag bg-slab">{tag}</span>
              </article>
            ))}
          </div>
        </section>

        {/* How an order moves */}
        <section id="flow" className="border-beam-b bg-rebar scroll-mt-20">
          <div className="border-beam-b bg-concrete p-4 flex justify-between items-center sticky top-[66px] lg:top-20 z-30">
            <h2 className="text-2xl font-extrabold uppercase tracking-tight">How an order moves</h2>
            <span className="tag">Steps: 1–3</span>
          </div>
          {flow.map((f) => (
            <div key={f.title} className="group relative w-full h-[70vh] min-h-[420px] border-beam-b last:border-b-0 overflow-hidden">
              <img src={f.img} alt="" loading="lazy" className="mono-img absolute inset-0 w-full h-full object-cover" />
              <div className="absolute bottom-0 left-0 w-full lg:w-1/2 p-6 lg:p-10 bg-gradient-to-t from-black via-black/80 to-transparent text-white">
                <p className="font-tech text-xs text-signal mb-2 uppercase">{f.kicker}</p>
                <h3 className="text-4xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-4">{f.title}</h3>
                <p className="text-sm lg:text-base leading-relaxed opacity-90 max-w-lg mb-5">{f.body}</p>
                <div className="flex flex-wrap gap-2">
                  {f.tags.map((t) => <span key={t} className="tag border-white/60">{t}</span>)}
                </div>
              </div>
            </div>
          ))}
        </section>

        {/* Who it's for */}
        <section className="border-beam-b">
          <div className="p-4 border-beam-b bg-white">
            <h2 className="text-xl font-extrabold uppercase tracking-tight">Who uses it</h2>
          </div>
          <div className="grid md:grid-cols-3">
            {people.map((p, i) => (
              <div key={p.name}
                className={`relative h-[460px] overflow-hidden group bg-gray-200 border-black ${i < 2 ? 'border-b-2 md:border-b-0 md:border-r-2' : ''}`}>
                <img src={p.img} alt="" loading="lazy" className="mono-img w-full h-full object-cover group-hover:scale-105" />
                <div className="absolute inset-x-0 bottom-0 bg-black text-white px-5 py-3 group-hover:opacity-0">
                  <p className="font-bold uppercase">{p.name}</p>
                </div>
                <div className="absolute inset-0 bg-signal/90 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-200 flex flex-col justify-end p-6">
                  <div className="font-tech text-white">
                    <p className="text-2xl font-bold uppercase mb-1">{p.name}</p>
                    <p className="text-sm uppercase mb-4">{p.role}</p>
                    <div className="text-xs space-y-1 border-t border-white pt-2 uppercase">
                      {p.lines.map((l) => <p key={l}>{l}</p>)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Facts */}
        <section id="facts" className="py-20 px-4 lg:px-0 scroll-mt-20">
          <div className="max-w-4xl mx-auto">
            <h2 className="text-2xl font-extrabold uppercase mb-10 tracking-tight">The facts</h2>
            <div className="border-beam-t">
              {facts.map(([spec, label, value]) => (
                <div key={spec} className="group flex flex-col md:flex-row justify-between items-start md:items-center py-4 border-b-2 border-black hover:bg-signal hover:text-white px-2">
                  <div className="font-tech text-xs uppercase w-32 opacity-70 group-hover:opacity-100 mb-2 md:mb-0">{spec}</div>
                  <div className="flex-1 font-bold uppercase text-lg">{label}</div>
                  <div className="font-tech font-bold text-sm md:text-right">{value}</div>
                </div>
              ))}
            </div>
            <p className="mt-6 font-tech text-xs opacity-60 flex items-center gap-2">
              <PackageCheck className="w-4 h-4" /> Specs 01–03, 05 and 06 are checked by automated tests against a real database.
            </p>
          </div>
        </section>
      </main>

      <footer id="access" className="bg-black text-concrete grid lg:grid-cols-2 scroll-mt-20">
        <div className="p-8 lg:p-16 border-b-2 lg:border-b-0 lg:border-r-2 border-concrete/20">
          <h2 className="text-5xl lg:text-7xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-10">
            Built for the next market day.
          </h2>
          <EarlyAccess />
        </div>
        <div className="p-8 lg:p-16 flex flex-col justify-between gap-12">
          <div className="text-white"><LogoA size="md" /></div>
          <div className="grid sm:grid-cols-2 gap-8 font-tech text-xs uppercase">
            <div>
              <p className="opacity-50 mb-2">Based in</p>
              <p className="font-bold font-sans text-sm">Lagos, Nigeria</p>
            </div>
            <div>
              <p className="opacity-50 mb-2">For</p>
              <p className="font-bold font-sans text-sm">Wholesalers and retailers</p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row justify-between gap-2 font-tech text-[10px] opacity-40 uppercase border-t border-concrete/20 pt-6">
            <span>© {new Date().getFullYear()} Woriki</span>
            <span>Merchant Operating System</span>
          </div>
        </div>
      </footer>
    </>
  );
}

type FormState = { kind: 'idle' } | { kind: 'sending' } | { kind: 'done' } | { kind: 'error'; message: string };

function EarlyAccess() {
  const [state, setState] = useState<FormState>({ kind: 'idle' });

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const phone = String(data.get('phone') ?? '').replace(/[\s().-]/g, '');
    if (!/^\+?[0-9]{10,15}$/.test(phone)) {
      setState({ kind: 'error', message: 'Enter a phone number like 0803 123 4567.' });
      return;
    }
    if (!supabase) {
      setState({ kind: 'error', message: 'Sign-up is not connected yet. Please try again later.' });
      return;
    }
    setState({ kind: 'sending' });
    const { error } = await supabase.from('early_access').insert({
      business_name: String(data.get('business') ?? '').trim(),
      phone,
      sells: String(data.get('sells') ?? '').trim() || null,
      market: String(data.get('market') ?? '').trim() || null,
    });
    setState(error
      ? { kind: 'error', message: 'That did not go through. Check your connection and try again.' }
      : { kind: 'done' });
  }

  if (state.kind === 'done') {
    return (
      <div className="border-2 border-signal p-6 font-tech uppercase text-sm">
        <p className="text-signal font-bold mb-2">You are on the list.</p>
        <p className="opacity-80">We will call or WhatsApp you before your store opens.</p>
      </div>
    );
  }

  const field = 'w-full bg-transparent border-2 border-concrete/40 px-4 py-3 font-tech text-sm text-white placeholder:text-concrete/40 placeholder:uppercase focus:border-signal focus:outline-none';
  return (
    <form onSubmit={submit} className="grid gap-3 max-w-xl" noValidate>
      <label className="label opacity-70" htmlFor="ea-business">Get early access</label>
      <input id="ea-business" name="business" required minLength={2} maxLength={120} placeholder="Business name" className={field} />
      <div className="grid sm:grid-cols-2 gap-3">
        <input id="ea-phone" name="phone" required inputMode="tel" autoComplete="tel" placeholder="WhatsApp number" className={field} />
        <input id="ea-market" name="market" maxLength={80} placeholder="Market (e.g. Balogun)" className={field} />
      </div>
      <div className="flex flex-col sm:flex-row gap-3">
        <input id="ea-sells" name="sells" maxLength={120} placeholder="What you sell" className={field} />
        <button type="submit" disabled={state.kind === 'sending'}
          className="bg-white text-black px-8 py-3 font-bold uppercase text-sm hover:bg-signal hover:text-white disabled:opacity-60 flex items-center justify-center gap-2 shrink-0">
          <Phone className="w-4 h-4" /> {state.kind === 'sending' ? 'Sending…' : 'Join'}
        </button>
      </div>
      {state.kind === 'error' && <p role="alert" className="font-tech text-xs text-signal">{state.message}</p>}
    </form>
  );
}
