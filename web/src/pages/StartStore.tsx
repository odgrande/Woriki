import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, MessageCircle } from 'lucide-react';
import { LogoA } from '../components/Logo';
import StoreSignup from '../components/StoreSignup';
import { START_URL } from '../components/SiteHeader';
import { COMPANY } from '../lib/company';

// woriki.app/start: the page ads, flyers and WhatsApp messages point to.
// One clear action (Start free), how it works, and a "we set it up with you"
// form for anyone who would rather be called. No site menu to wander off to.
const points = [
  'Your own store link to share on WhatsApp and Instagram',
  'Retail and wholesale prices on the same link',
  'Buyers pay by card or transfer; couriers booked from your phone',
];
const steps = [
  { img: '/img/step-photo.webp', title: 'Add your products', body: 'Photos and prices, from your phone.' },
  { img: '/img/step-share.webp', title: 'Share your link', body: 'On WhatsApp, Instagram or your shop wall.' },
  { img: '/img/step-deliver.webp', title: 'Get paid, deliver', body: 'Buyers pay, a courier picks it up, they track it.' },
];

export default function StartStore() {
  useEffect(() => { document.title = 'Open your store free · Woriki'; }, []);
  return (
    <div className="min-h-screen bg-concrete text-rebar flex flex-col">
      <header className="px-5 sm:px-10 py-4 flex items-center justify-between gap-4 border-b-2 border-black">
        <Link to="/" aria-label="Woriki home"><LogoA className="w-[92px] text-[11px]" /></Link>
        <Link to="/login?next=/app" className="label text-[11px] underline underline-offset-4 hover:text-signal">Already selling? Sign in</Link>
      </header>

      <main className="flex-1">
        <section className="grid lg:grid-cols-[1.1fr_1fr] border-b-2 border-black">
          <div className="px-5 sm:px-10 py-10 lg:py-16 grid content-center gap-7 max-w-2xl">
            <div className="grid gap-4">
              <p className="label text-signal">Free · no card · live in minutes</p>
              <h1 className="text-[13vw] sm:text-7xl lg:text-[5.6vw] font-extrabold uppercase tracking-tightest leading-[0.86] [text-wrap:balance]">
                Your shop online <span className="text-signal">today.</span>
              </h1>
              <p className="text-lg leading-relaxed max-w-xl">Put your goods online in minutes and share one link. Walk-in buyers see retail prices, resellers see wholesale, and every sale comes off the same stock.</p>
            </div>
            <div className="grid gap-2 justify-items-start">
              <Link to={START_URL} className="flex items-center gap-3 bg-signal text-white px-8 py-4 text-lg font-bold uppercase hover:bg-black">Start free <ArrowRight className="w-5 h-5" /></Link>
              <span className="font-tech text-[10px] uppercase opacity-60">Your email and a code. No password, no card.</span>
            </div>
            <ul className="grid gap-2">
              {points.map((p) => (
                <li key={p} className="flex items-start gap-3"><Check className="w-5 h-5 text-signal shrink-0 mt-0.5" aria-hidden /><span className="font-medium">{p}</span></li>
              ))}
            </ul>
          </div>
          <div className="group relative hidden lg:block overflow-hidden bg-rebar border-l-2 border-black min-h-[560px]" aria-hidden>
            <img src="/img/hero-trader.webp" alt="" className="mono-img absolute inset-0 w-full h-full object-cover object-[50%_25%]" fetchPriority="high" />
            <div className="absolute left-6 bottom-6 bg-concrete border-beam shadow-[6px_6px_0_#000] p-4 grid gap-2 w-72">
              <span className="label text-[10px]">Price tag · same item</span>
              <div className="grid grid-cols-2 gap-0.5 bg-black border-beam">
                <span className="bg-concrete p-3 grid"><span className="label text-[9px] opacity-70">Walk-in buyer</span><span className="text-2xl font-extrabold tabular-nums">₦4,500</span></span>
                <span className="bg-black text-white p-3 grid"><span className="label text-[9px] opacity-70">Wholesaler</span><span className="text-2xl font-extrabold tabular-nums">₦3,000</span></span>
              </div>
              <span className="font-tech text-[10px] uppercase opacity-60">Example item · each buyer sees their own price</span>
            </div>
          </div>
        </section>

        <section className="border-b-2 border-black" aria-labelledby="start-how">
          <div className="px-5 sm:px-10 pt-10 pb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="label text-signal mb-2">How it works</p>
              <h2 id="start-how" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">Three steps.</h2>
            </div>
            <Link to="/faq" className="label text-[11px] inline-flex items-center gap-2 border-b-2 border-black pb-1 hover:text-signal hover:border-signal">Every question answered <ArrowRight className="w-4 h-4" /></Link>
          </div>
          <ol className="grid sm:grid-cols-3 gap-0.5 bg-black border-t-2 border-black">
            {steps.map((s, i) => (
              <li key={s.title} className="group bg-concrete grid content-start">
                <div className="aspect-[16/10] overflow-hidden border-b-2 border-black"><img src={s.img} alt="" loading="lazy" className="mono-img w-full h-full object-cover group-hover:scale-105" /></div>
                <div className="p-5 grid gap-1">
                  <span className="font-extrabold text-4xl text-signal leading-none">{String(i + 1).padStart(2, '0')}</span>
                  <h3 className="text-lg font-extrabold uppercase tracking-tight">{s.title}</h3>
                  <p className="text-sm opacity-80">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="grid lg:grid-cols-[1.1fr_1fr] border-b-2 border-black" aria-labelledby="start-help">
          <div className="bg-black text-concrete px-5 sm:px-10 py-10 grid gap-4 content-start" id="signup">
            <p className="label text-signal">We set it up with you</p>
            <h2 id="start-help" className="text-3xl lg:text-4xl font-extrabold uppercase tracking-tight leading-[0.95]">Rather we help you set it up?</h2>
            <p className="opacity-80 max-w-lg">Leave your WhatsApp number and what you sell. We call you to set up your store together, then you confirm your email and it is open.</p>
            <StoreSignup />
            <p className="font-tech text-[10px] uppercase opacity-60">By continuing you agree to the <Link to="/terms" className="underline">Terms</Link> and <Link to="/privacy" className="underline">Privacy policy</Link>.</p>
          </div>
          <div className="px-5 sm:px-10 py-10 grid gap-4 content-center">
            <MessageCircle className="w-8 h-8 text-signal" aria-hidden />
            <h2 className="text-2xl font-extrabold uppercase tracking-tight">Confused? Talk to us.</h2>
            <p className="opacity-80 max-w-md">Not sure Woriki fits your business, or stuck on a step? Ask us anything and a person from Woriki answers.</p>
            <Link to="/contact" className="justify-self-start flex items-center gap-3 border-2 border-black px-6 py-3.5 font-bold uppercase hover:bg-black hover:text-white">Contact us <ArrowRight className="w-4 h-4" /></Link>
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
    </div>
  );
}
