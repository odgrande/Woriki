import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import PageShell from '../components/PageShell';

// Plan limits live in lib/plan.ts. They are announced, not enforced.
import { FREE_LIMITS } from '../lib/plan';

const everything = [
  'Online store with your logo, colours and layout',
  'One stock count for website, WhatsApp and stall',
  'Retail and wholesale prices, wholesaler approvals',
  'Card and bank transfer checkout, 15-minute stock holds',
  'Delivery tracking links with waybill numbers',
  'Stall sales without data, WhatsApp order links',
  'Product import from Shopify, WooCommerce or any spreadsheet, and export',
  'Light and dark dashboard, phone app for the shop',
  'A free listing on Woriki Market, found by market and goods',
  'Payments straight into your own account, withdrawn to your bank (opening soon)',
  'Email for every paid order, wholesaler request and delivery step',
];

const proList = [
  'Unlimited products and orders',
  'More staff accounts',
  'Your own web address (shop.yourname.com)',
  'Instagram and Facebook shop that follows your stock',
  'Low-stock alerts and a 7pm daily sales email',
  'Up to 20 shops and pickup points',
  'Featured spots on Woriki Market when you want them',
  'No Woriki badge on your store',
  'Priority help',
];

export default function Pricing() {
  return (
    <PageShell title="Free to start. Fair to grow." kicker="Pricing">
      <div className="grid gap-12 max-w-5xl">
        <p className="text-lg leading-relaxed max-w-[60ch] opacity-90">
          Every Woriki feature is free while you try it. When your store outgrows the free limits, you choose whether to
          upgrade. Woriki takes no cut of your sales during early access.
        </p>

        <div className="grid md:grid-cols-2 gap-0.5 bg-ink border-beam">
          <section className="bg-concrete p-6 lg:p-8 grid gap-5 content-start">
            <div>
              <p className="label text-signal mb-2">Free</p>
              <p className="text-5xl font-extrabold tracking-tightest">₦0</p>
              <p className="font-tech text-[10px] uppercase opacity-60 mt-1">Every feature included</p>
            </div>
            <ul className="grid gap-2 text-sm">
              <li className="flex gap-2"><Check className="w-4 h-4 shrink-0 text-signal" /> Up to {FREE_LIMITS.products} products</li>
              <li className="flex gap-2"><Check className="w-4 h-4 shrink-0 text-signal" /> Up to {FREE_LIMITS.ordersPerMonth} orders a month</li>
              <li className="flex gap-2"><Check className="w-4 h-4 shrink-0 text-signal" /> You and {FREE_LIMITS.staff} staff member{FREE_LIMITS.staff === 1 ? '' : 's'}</li>
              <li className="flex gap-2"><Check className="w-4 h-4 shrink-0 text-signal" /> One shop location</li>
              <li className="flex gap-2"><Check className="w-4 h-4 shrink-0 text-signal" /> "Store by Woriki" badge on your store</li>
            </ul>
            <Link to="/login?next=/app" className="justify-self-start bg-signal text-white px-6 py-3.5 font-bold uppercase">Open your store</Link>
          </section>
          <section className="bg-ink text-concrete p-6 lg:p-8 grid gap-5 content-start">
            <div>
              <p className="label text-signal mb-2">Pro</p>
              <p className="text-3xl font-extrabold tracking-tight">Price announced soon</p>
              <p className="font-tech text-[10px] uppercase opacity-60 mt-1">Monthly or yearly</p>
            </div>
            <ul className="grid gap-2 text-sm">
              {proList.map((p) => <li key={p} className="flex gap-2"><Check className="w-4 h-4 shrink-0 text-signal" /> {p}</li>)}
            </ul>
            <p className="text-sm opacity-80">We will tell every merchant at least 30 days before any limit applies to their store.</p>
          </section>
        </div>

        <section className="grid gap-4">
          <h2 className="text-2xl font-extrabold uppercase tracking-tight">Included on every plan</h2>
          <ul className="grid sm:grid-cols-2 gap-x-8 gap-y-2">
            {everything.map((e) => <li key={e} className="flex gap-2"><Check className="w-4 h-4 shrink-0 mt-1 text-signal" />{e}</li>)}
          </ul>
          <p className="text-sm opacity-70">Payment processing fees are charged by our payment provider on each payment, as on any platform.</p>
        </section>
      </div>
    </PageShell>
  );
}
