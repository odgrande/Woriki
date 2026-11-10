import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check } from 'lucide-react';
import PageShell from '../components/PageShell';
import { START_URL } from '../components/SiteHeader';
import Shape from '../components/Shape';
import { useSiteLang } from '../lib/siteLang';

// Where sellers come from, and exactly what to do from each.
const sources = [
  { key: 'shopify', name: 'Shopify', steps: ['In Shopify, open Products and tap Export. Choose “All products” and “CSV for Excel”.', 'In Woriki, open Switch & import and drop the file in. Colours, prices, stock and photos are matched for you.', 'Check the list, tap Add. Then point your own web address to Woriki (Pro), or share your new link.'] },
  { key: 'woo', name: 'WooCommerce', steps: ['In WordPress, go to Products, then Export, and download the CSV.', 'Drop it into Switch & import. Variations become colours of one product.', 'Check, add, and send your buyers the new link.'] },
  { key: 'sheet', name: 'Excel or Google Sheets', steps: ['Save your sheet as CSV (File, then Download or Save as, then CSV).', 'Drop it in and tell us which column is the name, price, colour and stock.', 'Check the preview, tap Add. Or start from our template.'] },
  { key: 'meta', name: 'Facebook or Instagram shop', steps: ['In Meta Commerce Manager, open Catalogue, then Items, and download the items as a CSV file.', 'Drop it into Switch & import. Titles, prices, colours, sizes, stock and photo links are matched for you.', 'Check the list and tap Add. Live syncing with Instagram is coming once Meta approves Woriki.'] },
  { key: 'whatsapp', name: 'WhatsApp or Instagram', steps: ['Pick the product photos from your phone gallery, up to 60 at once.', 'Each photo becomes a product, with its colour read from the photo. Same name, two photos: one product in two colours.', 'Set the price once, tap Add, then send the ready-made message to your contacts.'] },
  { key: 'book', name: 'A notebook', steps: ['Type or paste your price list, one item per line, like “Gold earrings - 4500”.', 'Add colours in brackets and “wholesale 3000 from 12” if you have them. We read it as you type.', 'Check the list and tap Add. Photos can come later.'] },
];

const comes = [
  ['Products and colours', 'Every colour and size, with its own photo and swatch.'],
  ['Prices', 'Normal and wholesale prices, and your wholesale minimum.'],
  ['Stock counts', 'One count for WhatsApp, website and the stall from day one.'],
  ['Photos', 'From your export, or straight from your phone.'],
  ['Your buyers', 'A ready message with your store link and wholesale link.'],
  ['Your web address', 'Keep the address you already own, on Pro.'],
];

// Woriki next to the two tools Nigerian sellers most often move from. Every
// cell is from that company's own pricing page as read on CHECKED, linked
// below; where they are cheaper, it says so.
const CHECKED = '29 October 2026';
const rivals = [
  { row: 'Free plan', woriki: 'Free forever, ₦0', bumpa: 'No free plan; free trial', shopify: 'No; 3-day trial, then US$1 a month for 3 months' },
  { row: 'Paid plan from', woriki: 'Pro ₦25,000 a month (₦20,000 paid yearly), optional', bumpa: 'Starter ₦5,000 a month (₦15,000 a quarter)', shopify: 'Basic US$27 a month (US$19 paid yearly)' },
  { row: 'Wholesale and retail prices', woriki: 'Every plan, Free included', bumpa: '“Wholesale Pricing (coming soon)”, a paid add-on below Scale', shopify: 'B2B catalogues, up to 3 below Plus' },
  { row: 'Courier booking and tracking', woriki: 'Every plan, Free included', bumpa: 'Growth plan and up', shopify: 'Not listed on the pricing page' },
  { row: 'Extra fee on each sale', woriki: 'None from Woriki', bumpa: 'Not stated on the pricing page', shopify: '2% on Basic with other payment providers' },
  { row: 'Staff accounts', woriki: 'You plus 2 on Pro, with permissions you choose', bumpa: '3 on Starter', shopify: 'None on Basic; 5 on Grow' },
  { row: 'Shop-floor sales', woriki: 'Included, even offline', bumpa: 'POS app and offline order recording', shopify: 'POS Pro add-on, US$89 a month per location' },
  { row: 'Prices in', woriki: 'Naira', bumpa: 'Naira', shopify: 'US dollars' },
];

const faq = [
  ['How long does it take?', 'Most sellers are done in an afternoon. A shop with 100 items from Shopify takes a few minutes to import and a little longer to check.'],
  ['Do I lose my old orders?', 'No. Your past orders stay where they are. New orders come to Woriki, with tracking from the first one.'],
  ['Do my buyers need an app or an account?', 'No. They open your link, pay you by card or transfer (or send the order to your WhatsApp), and get a tracking link. Resellers sign in once to get wholesale prices. Your money goes straight to you, never through Woriki.'],
  ['What does it cost to switch?', 'Nothing. Woriki Free has everything to run a store. Pro is ₦25,000 a month, or ₦20,000 a month paid yearly, when you want your own web address, an Instagram shop and more. Try it free for 30 days.'],
];

export default function SwitchPage() {
  const { t } = useSiteLang();
  const [from, setFrom] = useState(sources[0].key);
  const [now, setNow] = useState('');
  const src = sources.find((s) => s.key === from)!;
  const monthly = Number(now.replace(/[^\d]/g, '')) || 0;

  return (
    <PageShell title="Switch to Woriki." kicker="Move your shop in an afternoon">
      <div className="grid gap-16 lg:gap-24">
        <div className="grid lg:grid-cols-[1.3fr_1fr] gap-8 items-end">
          <p className="text-lg lg:text-xl leading-relaxed max-w-[56ch] opacity-90">
            {t('Bring your products, colours, prices and photos from wherever they are today. Nothing is saved until you check it, and your buyers keep one link from then on.')}
          </p>
          <div className="flex flex-wrap gap-3 lg:justify-end">
            <Link to={START_URL} className="flex items-center gap-3 bg-signal text-white px-7 py-4 font-bold uppercase hover:bg-black">{t('Start free')} <ArrowRight className="w-4 h-4" /></Link>
            <Link to="/login?next=/app/switch" className="border-beam px-6 py-[14px] label hover:bg-black hover:text-white">{t('I have a store: open the tools')}</Link>
          </div>
        </div>

        <section className="grid gap-6">
          <div className="grid gap-2">
            <p className="label text-signal flex items-center gap-2"><Shape name="chevrons" className="w-6 h-6" /> {t('Switch as easy as A, B, C')}</p>
            <h2 className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Where do you sell now?')}</h2>
          </div>
          <div className="flex flex-wrap border-beam bg-black gap-0.5" role="tablist" aria-label={t('Where do you sell now?')}>
            {sources.map((s) => (
              <button key={s.key} role="tab" aria-selected={from === s.key} onClick={() => setFrom(s.key)}
                className={`relative flex-1 min-w-[140px] px-4 py-4 label text-[11px] transition-colors duration-200 ${from === s.key ? 'bg-black text-white' : 'bg-concrete hover:bg-white'}`}>{t(s.name)}{from === s.key && <span className="absolute inset-x-0 bottom-0 h-1 bg-signal origin-left tab-bar" aria-hidden />}</button>
            ))}
          </div>
          <ol className="grid md:grid-cols-3 gap-0.5 bg-black border-beam" role="tabpanel">
            {src.steps.map((step, i) => (
              <li key={`${src.key}-${i}`} className="bg-concrete p-6 lg:p-8 grid gap-4 content-start">
                <span className="text-5xl font-extrabold tracking-tightest text-signal step-in" style={{ animationDelay: `${i * 70}ms` }}>{'ABC'[i]}</span>
                <p data-no-reveal className="leading-relaxed step-in" style={{ animationDelay: `${60 + i * 70}ms` }}>{t(step)}</p>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-3">
            <Link to={START_URL} className="flex items-center gap-3 bg-signal text-white px-6 py-3.5 font-bold uppercase hover:bg-black">{t('Start free, then step A')} <ArrowRight className="w-4 h-4" /></Link>
            <Link to="/login?next=/app/switch" className="label text-[11px] border-b-2 border-black pb-1 hover:text-signal hover:border-signal">{t('Already on Woriki? Open Switch & import')}</Link>
          </div>
        </section>

        <section className="grid gap-6" aria-labelledby="vs">
          <div className="grid gap-2">
            <p className="label text-signal">{t('Side by side')}</p>
            <h2 id="vs" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Woriki, Bumpa and Shopify.')}</h2>
            <p className="opacity-80 max-w-[62ch]">{t('Built for wholesalers: wholesale prices and courier booking on every plan, one stock count with the stall, no fee from Woriki on your sales, and your money goes straight to you. Bumpa’s first plan costs less than Woriki Pro; Woriki Free costs nothing.')}</p>
          </div>
          <div className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0">
            <table className="w-full min-w-[680px] border-2 border-black text-sm">
              <thead><tr className="bg-black text-white font-tech text-[10px] uppercase">
                <th className="text-left p-3 w-[22%]">&nbsp;</th><th className="text-left p-3 bg-signal">Woriki</th><th className="text-left p-3">Bumpa</th><th className="text-left p-3">Shopify</th>
              </tr></thead>
              <tbody>
                {rivals.map((r) => (
                  <tr key={r.row} className="border-t-2 border-black/15 align-top">
                    <th scope="row" className="text-left p-3 font-bold uppercase text-xs">{t(r.row)}</th>
                    <td className="p-3 bg-white font-semibold">{t(r.woriki)}</td>
                    <td className="p-3">{t(r.bumpa)}</td>
                    <td className="p-3">{t(r.shopify)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="font-tech text-[10px] uppercase opacity-60 leading-relaxed">
            {t('Bumpa and Shopify details from their own pricing pages, checked {date}:', { date: CHECKED })} <a href="https://www.getbumpa.com/pricing" target="_blank" rel="noreferrer" className="underline">getbumpa.com/pricing</a> · <a href="https://www.shopify.com/ng/pricing" target="_blank" rel="noreferrer" className="underline">shopify.com/ng/pricing</a>. {t('Prices and features change, so check their sites. Bumpa and Shopify are trademarks of their owners; Woriki is not connected with them.')}
          </p>
        </section>

        <section className="grid lg:grid-cols-[1fr_1.6fr] gap-8">
          <h2 className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('What comes with you')}</h2>
          <ul className="grid sm:grid-cols-2 gap-x-8 gap-y-6">
            {comes.map(([c, d]) => (
              <li key={c} className="flex gap-3"><Check className="w-5 h-5 shrink-0 text-signal mt-0.5" /><span><b className="block uppercase tracking-tight">{t(c)}</b><span className="text-sm opacity-75">{t(d)}</span></span></li>
            ))}
          </ul>
        </section>

        <section className="border-beam grid lg:grid-cols-2">
          <div className="p-6 lg:p-10 grid gap-4 content-start lg:border-beam-r border-beam-b lg:border-b-0">
            <p className="label text-signal">{t('Cost check')}</p>
            <h2 className="text-3xl lg:text-4xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('What do you pay now?')}</h2>
            <p className="opacity-75">{t('Your store plan, apps and extra fees each month, in naira.')}</p>
            <label className="flex items-center border-beam bg-slab max-w-xs">
              <span className="px-4 font-tech text-sm opacity-60">₦</span>
              <input value={now} onChange={(e) => setNow(e.target.value)} inputMode="numeric" placeholder="45,000" aria-label={t('What do you pay now?')} className="py-3 pr-4 font-tech text-lg w-full outline-none bg-transparent" />
            </label>
          </div>
          <dl className="grid grid-rows-2">
            <div className="p-6 lg:p-10 border-beam-b">
              <dt className="label text-[11px]">{t('On Woriki Free, a year')}</dt>
              <dd className="text-4xl lg:text-5xl font-extrabold tracking-tightest mt-2">{t('You keep {amount}', { amount: '₦' + (monthly * 12).toLocaleString('en-NG') })}</dd>
            </div>
            <div className="p-6 lg:p-10">
              <dt className="label text-[11px]">{t('On Woriki Pro yearly (₦240,000)')}</dt>
              <dd className="text-4xl lg:text-5xl font-extrabold tracking-tightest mt-2">
                {monthly * 12 > 240000 ? t('You keep {amount}', { amount: '₦' + (monthly * 12 - 240000).toLocaleString('en-NG') }) : monthly ? t('About the same, with more built in') : '—'}
              </dd>
            </div>
          </dl>
        </section>

        <section className="grid lg:grid-cols-[1fr_1.6fr] gap-8">
          <h2 className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Questions')}</h2>
          <dl className="grid gap-0.5 bg-black border-beam">
            {faq.map(([q, a]) => (
              <div key={q} className="bg-concrete p-6"><dt className="font-extrabold uppercase tracking-tight">{t(q)}</dt><dd className="opacity-80 mt-2 leading-relaxed">{t(a)}</dd></div>
            ))}
          </dl>
        </section>

        <section className="bg-black text-concrete border-beam p-8 lg:p-14 grid lg:grid-cols-[1.4fr_1fr] gap-8 items-end">
          <h2 className="text-4xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.88]">{t('Open before the next market day.')}</h2>
          <div className="grid gap-3 lg:justify-items-end">
            <Link to={START_URL} className="flex items-center gap-3 bg-signal text-white px-8 py-4 font-bold uppercase hover:bg-white hover:text-black">{t('Start free')} <ArrowRight className="w-4 h-4" /></Link>
            <p className="font-tech text-[10px] uppercase opacity-60">{t('Free plan · no card needed')}</p>
          </div>
        </section>
      </div>
    </PageShell>
  );
}
