import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check } from 'lucide-react';
import PageShell from '../components/PageShell';
import { START_URL } from '../components/SiteHeader';

// Where sellers come from, and exactly what to do from each.
const sources = [
  { key: 'shopify', name: 'Shopify', steps: ['In Shopify, open Products and tap Export. Choose “All products” and “CSV for Excel”.', 'In Woriki, open Switch & import and drop the file in. Colours, prices, stock and photos are matched for you.', 'Check the list, tap Add. Then point your own web address to Woriki (Pro), or share your new link.'] },
  { key: 'woo', name: 'WooCommerce', steps: ['In WordPress, go to Products, then Export, and download the CSV.', 'Drop it into Switch & import. Variations become colours of one product.', 'Check, add, and send your buyers the new link.'] },
  { key: 'sheet', name: 'Excel or Google Sheets', steps: ['Save your sheet as CSV (File, then Download or Save as, then CSV).', 'Drop it in and tell us which column is the name, price, colour and stock.', 'Check the preview, tap Add. Or start from our template.'] },
  { key: 'meta', name: 'Facebook or Instagram shop', steps: ['In Meta Commerce Manager, open Catalogue, then Items, and download the items as a CSV file.', 'Drop it into Switch & import. Titles, prices, colours, sizes, stock and photo links are matched for you.', 'Check the list and tap Add. Live syncing with Instagram is coming once Meta approves Woriki.'] },
  { key: 'whatsapp', name: 'WhatsApp or Instagram', steps: ['Pick the product photos from your phone gallery, up to 60 at once.', 'Each photo becomes a product, with its colour read from the photo. Same name, two photos: one product in two colours.', 'Set the price once, tap Add, then send the ready-made message to your contacts.'] },
  { key: 'book', name: 'A notebook', steps: ['Type or paste your price list, one item per line, like “Gold hoops - 4500”.', 'Add colours in brackets and “wholesale 3000 from 12” if you have them. We read it as you type.', 'Check the list and tap Add. Photos can come later.'] },
];

const comes = [
  ['Products and colours', 'Every colour and size, with its own photo and swatch.'],
  ['Prices', 'Normal and wholesale prices, and your wholesale minimum.'],
  ['Stock counts', 'One count for WhatsApp, website and the stall from day one.'],
  ['Photos', 'From your export, or straight from your phone.'],
  ['Your buyers', 'A ready message with your store link and wholesale link.'],
  ['Your web address', 'Keep the address you already own, on Pro.'],
];

const faq = [
  ['How long does it take?', 'Most sellers are done in an afternoon. A shop with 100 items from Shopify takes a few minutes to import and a little longer to check.'],
  ['Do I lose my old orders?', 'No. Your past orders stay where they are. New orders come to Woriki, with tracking from the first one.'],
  ['Do my buyers need an app or an account?', 'No. They open your link, pay you by card or transfer (or send the order to your WhatsApp), and get a tracking link. Resellers sign in once to get wholesale prices. Your money goes straight to you, never through Woriki.'],
  ['What does it cost to switch?', 'Nothing. Woriki Free has everything to run a store. Pro is ₦25,000 a month, or ₦20,000 a month paid yearly, when you want your own web address, an Instagram shop and more. Try it free for 3 days.'],
];

export default function SwitchPage() {
  const [from, setFrom] = useState(sources[0].key);
  const [now, setNow] = useState('');
  const src = sources.find((s) => s.key === from)!;
  const monthly = Number(now.replace(/[^\d]/g, '')) || 0;

  return (
    <PageShell title="Switch to Woriki." kicker="Move your shop in an afternoon">
      <div className="grid gap-16 lg:gap-24">
        <div className="grid lg:grid-cols-[1.3fr_1fr] gap-8 items-end">
          <p className="text-lg lg:text-xl leading-relaxed max-w-[56ch] opacity-90">
            Bring your products, colours, prices and photos from wherever they are today. Nothing is saved until you check it, and your buyers keep one link from then on.
          </p>
          <div className="flex flex-wrap gap-3 lg:justify-end">
            <Link to={START_URL} className="flex items-center gap-3 bg-signal text-white px-7 py-4 font-bold uppercase hover:bg-black">Start free <ArrowRight className="w-4 h-4" /></Link>
            <Link to="/login?next=/app/switch" className="border-beam px-6 py-[14px] label hover:bg-black hover:text-white">I have a store: open the tools</Link>
          </div>
        </div>

        <section className="grid gap-6">
          <h2 className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">Where do you sell now?</h2>
          <div className="flex flex-wrap border-beam bg-black gap-0.5" role="tablist" aria-label="Where you sell now">
            {sources.map((s) => (
              <button key={s.key} role="tab" aria-selected={from === s.key} onClick={() => setFrom(s.key)}
                className={`flex-1 min-w-[140px] px-4 py-4 label text-[11px] ${from === s.key ? 'bg-black text-white' : 'bg-concrete hover:bg-white'}`}>{s.name}</button>
            ))}
          </div>
          <ol key={src.key} className="grid md:grid-cols-3 gap-0.5 bg-black border-beam feed-in" role="tabpanel">
            {src.steps.map((t, i) => (
              <li key={t} className="bg-concrete p-6 lg:p-8 grid gap-4 content-start">
                <span className="text-5xl font-extrabold tracking-tightest text-signal">{i + 1}</span>
                <p className="leading-relaxed">{t}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="grid lg:grid-cols-[1fr_1.6fr] gap-8">
          <h2 className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">What comes with you</h2>
          <ul className="grid sm:grid-cols-2 gap-x-8 gap-y-6">
            {comes.map(([t, d]) => (
              <li key={t} className="flex gap-3"><Check className="w-5 h-5 shrink-0 text-signal mt-0.5" /><span><b className="block uppercase tracking-tight">{t}</b><span className="text-sm opacity-75">{d}</span></span></li>
            ))}
          </ul>
        </section>

        <section className="border-beam grid lg:grid-cols-2">
          <div className="p-6 lg:p-10 grid gap-4 content-start lg:border-beam-r border-beam-b lg:border-b-0">
            <p className="label text-signal">Cost check</p>
            <h2 className="text-3xl lg:text-4xl font-extrabold uppercase tracking-tightest leading-[0.9]">What do you pay now?</h2>
            <p className="opacity-75">Your store plan, apps and extra fees each month, in naira.</p>
            <label className="flex items-center border-beam bg-slab max-w-xs">
              <span className="px-4 font-tech text-sm opacity-60">₦</span>
              <input value={now} onChange={(e) => setNow(e.target.value)} inputMode="numeric" placeholder="45,000" aria-label="What you pay each month" className="py-3 pr-4 font-tech text-lg w-full outline-none bg-transparent" />
            </label>
          </div>
          <dl className="grid grid-rows-2">
            <div className="p-6 lg:p-10 border-beam-b">
              <dt className="label text-[11px]">On Woriki Free, a year</dt>
              <dd className="text-4xl lg:text-5xl font-extrabold tracking-tightest mt-2">You keep ₦{(monthly * 12).toLocaleString('en-NG')}</dd>
            </div>
            <div className="p-6 lg:p-10">
              <dt className="label text-[11px]">On Woriki Pro yearly (₦240,000)</dt>
              <dd className="text-4xl lg:text-5xl font-extrabold tracking-tightest mt-2">
                {monthly * 12 > 240000 ? `You keep ₦${(monthly * 12 - 240000).toLocaleString('en-NG')}` : monthly ? 'About the same, with more built in' : '—'}
              </dd>
            </div>
          </dl>
        </section>

        <section className="grid lg:grid-cols-[1fr_1.6fr] gap-8">
          <h2 className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">Questions</h2>
          <dl className="grid gap-0.5 bg-black border-beam">
            {faq.map(([q, a]) => (
              <div key={q} className="bg-concrete p-6"><dt className="font-extrabold uppercase tracking-tight">{q}</dt><dd className="opacity-80 mt-2 leading-relaxed">{a}</dd></div>
            ))}
          </dl>
        </section>

        <section className="bg-black text-concrete border-beam p-8 lg:p-14 grid lg:grid-cols-[1.4fr_1fr] gap-8 items-end">
          <h2 className="text-4xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.88]">Open before the next market day.</h2>
          <div className="grid gap-3 lg:justify-items-end">
            <Link to={START_URL} className="flex items-center gap-3 bg-signal text-white px-8 py-4 font-bold uppercase hover:bg-white hover:text-black">Start free <ArrowRight className="w-4 h-4" /></Link>
            <p className="font-tech text-[10px] uppercase opacity-60">Free plan · no card needed</p>
          </div>
        </section>
      </div>
    </PageShell>
  );
}
