import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { LogoA } from '../components/Logo';
import StoreSignup from '../components/StoreSignup';

// woriki.app/start: the page ads, flyers and WhatsApp messages point to.
// One message, one form, nothing to wander off to.
const points = [
  'Your own store link to share on WhatsApp and Instagram',
  'Retail and wholesale prices on the same link',
  'Buyers pay by card or transfer; couriers booked from your phone',
];

export default function StartStore() {
  useEffect(() => { document.title = 'Open your store free · Woriki'; }, []);
  return (
    <div className="min-h-screen bg-concrete text-rebar grid lg:grid-cols-[1.1fr_1fr]">
      <main className="flex flex-col min-w-0">
        <header className="px-5 sm:px-10 py-5 flex items-center justify-between gap-4 border-b-2 border-black">
          <Link to="/" aria-label="Woriki home"><LogoA className="w-[92px] text-[11px]" /></Link>
          <Link to="/login?next=/app" className="label text-[11px] underline underline-offset-4 hover:text-signal">Already selling? Sign in</Link>
        </header>

        <div className="flex-1 px-5 sm:px-10 py-8 lg:py-14 grid content-center gap-6 lg:gap-8 max-w-2xl">
          <div className="grid gap-4">
            <p className="label text-signal">Free · no card · live in minutes</p>
            <h1 className="text-[13vw] sm:text-7xl lg:text-[5.6vw] font-extrabold uppercase tracking-tightest leading-[0.86] [text-wrap:balance]">
              Your shop online <span className="text-signal">today.</span>
            </h1>
            <p className="text-lg leading-relaxed max-w-xl">Put your goods online in minutes and share one link. Walk-in buyers see retail prices, resellers see wholesale, and every sale comes off the same stock.</p>
          </div>
          <ul className="grid gap-2 order-3 lg:order-2">
            {points.map((p) => (
              <li key={p} className="flex items-start gap-3"><Check className="w-5 h-5 text-signal shrink-0 mt-0.5" aria-hidden /><span className="font-medium">{p}</span></li>
            ))}
          </ul>
          <div className="bg-black text-concrete p-5 sm:p-7 grid gap-4 order-2 lg:order-3" id="signup">
            <p className="font-extrabold uppercase tracking-tight text-xl">Open my store</p>
            <StoreSignup />
            <p className="font-tech text-[10px] uppercase opacity-60">We will also call you to help you set up, if you want. By continuing you agree to the <Link to="/terms" className="underline">Terms</Link> and <Link to="/privacy" className="underline">Privacy policy</Link>.</p>
          </div>
        </div>
      </main>

      <aside className="group relative hidden lg:block overflow-hidden bg-rebar border-l-2 border-black" aria-hidden>
        <img src="/img/hero-trader.webp" alt="" className="mono-img absolute inset-0 w-full h-full object-cover object-[50%_25%]" fetchPriority="high" />
        <div className="absolute left-6 bottom-6 bg-concrete border-beam shadow-[6px_6px_0_#000] p-4 grid gap-2 w-72">
          <span className="label text-[10px]">Price tag · same item</span>
          <div className="grid grid-cols-2 gap-0.5 bg-black border-beam">
            <span className="bg-concrete p-3 grid"><span className="label text-[9px] opacity-70">Walk-in buyer</span><span className="text-2xl font-extrabold tabular-nums">₦4,500</span></span>
            <span className="bg-black text-white p-3 grid"><span className="label text-[9px] opacity-70">Wholesaler</span><span className="text-2xl font-extrabold tabular-nums">₦3,000</span></span>
          </div>
          <span className="font-tech text-[10px] uppercase opacity-60">Example item · each buyer sees their own price</span>
        </div>
      </aside>
    </div>
  );
}
