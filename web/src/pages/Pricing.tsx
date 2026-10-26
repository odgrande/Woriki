import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import PageShell from '../components/PageShell';
import { EmailLink } from '../components/SiteFooter';
import { ENTERPRISE_FEATURES, FREE_FEATURES, FREE_LIMITS, PRO_FEATURES, PRO_LIMITS } from '../lib/plan';

// Every line here comes from lib/plan.ts, the same list the dashboard locks
// use, so what is sold is exactly what opens.
export default function Pricing() {
  const [yearly, setYearly] = useState(true);
  const li = (t: string, k?: string) => <li key={k ?? t} className="flex gap-2"><Check className="w-4 h-4 shrink-0 mt-0.5 text-signal" />{t}</li>;
  return (
    <PageShell title="Free to start. Fair to grow." kicker="Pricing">
      <div className="grid gap-12">
        <p className="text-lg leading-relaxed max-w-[62ch] opacity-90">
          Free runs a real store. Pro does the busy work for you and helps you sell more. Enterprise is set up with you.
          Woriki takes no cut of your sales during early access; the payment provider charges its normal fee per payment.
        </p>

        <div className="justify-self-start flex border-beam" role="radiogroup" aria-label="Billing">
          <button role="radio" aria-checked={!yearly} onClick={() => setYearly(false)} className={`px-6 py-3 label ${!yearly ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>Monthly</button>
          <button role="radio" aria-checked={yearly} onClick={() => setYearly(true)} className={`px-6 py-3 label border-l-2 border-ink flex items-center gap-2 ${yearly ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>Yearly <span className="bg-signal text-white px-1.5 py-0.5 text-[9px]">Save 20%</span></button>
        </div>

        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-0.5 bg-ink border-beam">
          <section className="bg-concrete p-6 lg:p-8 grid gap-5 content-start">
            <div>
              <p className="label text-signal mb-2">Free</p>
              <p className="text-5xl font-extrabold tracking-tightest">₦0</p>
              <p className="font-tech text-[10px] uppercase opacity-60 mt-1">Free, always · everything to run your store</p>
            </div>
            <ul className="grid gap-2 text-sm">
              {li(`Up to ${FREE_LIMITS.products} products on sale, unlimited orders`)}
              {li(`${FREE_LIMITS.bundles} bundle, ${FREE_LIMITS.featured} featured product, WhatsApp + ${FREE_LIMITS.socials} social account`)}
              {li(`You and ${FREE_LIMITS.locations} shop location`)}
              {li(`Message buyers: ${FREE_LIMITS.conversations} new conversations a month, replies always free`)}
              {li('Delivery tracked by courier name and waybill you type')}
              {li('"Store built with Woriki" line on your store')}
            </ul>
            <Link to="/login?next=/app" className="justify-self-start bg-signal text-white px-6 py-3.5 font-bold uppercase hover:bg-ink">Open your store</Link>
          </section>

          <section className="bg-ink text-concrete p-6 lg:p-8 grid gap-5 content-start">
            <div>
              <p className="label text-signal mb-2">Pro</p>
              <p className="flex items-baseline gap-3 flex-wrap">
                {yearly && <s className="text-2xl font-bold opacity-50">₦25,000</s>}
                <span className="text-5xl font-extrabold tracking-tightest">{yearly ? '₦20,000' : '₦25,000'}</span>
                <span className="text-base font-bold opacity-70">/ month</span>
              </p>
              <p className="font-tech text-[10px] uppercase opacity-80 mt-1">{yearly ? 'Billed ₦240,000 once a year · you save ₦60,000' : 'Paid month by month · no contract'}</p>
            </div>
            <ul className="grid gap-2 text-sm">
              {li('Everything in Free')}
              {li('Unlimited products and orders')}
              {li('No product limit, unlimited bundles, every social account')}
              {li('Message as many buyers as you like')}
              {li(`Up to ${PRO_LIMITS.featured} featured products and ${PRO_LIMITS.staff} staff`)}
              {Object.entries(PRO_FEATURES).map(([k, t]) => li(t, k))}
            </ul>
            <Link to="/login?next=/app/grow" className="justify-self-start bg-signal text-white px-6 py-3.5 font-bold uppercase hover:bg-concrete hover:text-ink">Try Pro free for 3 days</Link>
            <p className="font-tech text-[10px] uppercase opacity-70 -mt-2">No card needed. It goes back to Free by itself after 3 days.</p>
            <p className="text-xs opacity-70">Pay by card or bank transfer. Pro switches on as soon as the payment lands.</p>
          </section>

          <section className="bg-concrete p-6 lg:p-8 grid gap-5 content-start">
            <div>
              <p className="label text-signal mb-2">Enterprise</p>
              <p className="text-3xl font-extrabold tracking-tight">Let's talk</p>
              <p className="font-tech text-[10px] uppercase opacity-60 mt-1">Big wholesalers, many shops, many brands</p>
            </div>
            <ul className="grid gap-2 text-sm">{ENTERPRISE_FEATURES.map((t) => li(t))}</ul>
            <EmailLink className="justify-self-start border-beam px-6 py-3 label hover:bg-ink hover:text-concrete">Talk to us</EmailLink>
          </section>
        </div>

        <section className="grid gap-4">
          <h2 className="text-2xl font-extrabold uppercase tracking-tight">Free includes</h2>
          <ul className="grid sm:grid-cols-2 gap-x-8 gap-y-2">{FREE_FEATURES.map((t) => li(t))}</ul>
          <p className="text-sm opacity-70">We tell every merchant at least 30 days before any Free limit applies to their store.</p>
        </section>
      </div>
    </PageShell>
  );
}
