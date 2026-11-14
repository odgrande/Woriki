import { useMemo, useState } from 'react';
import { soon } from '../lib/flags';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import PageShell from '../components/PageShell';
import { START_URL } from '../components/SiteHeader';
import { FREE_LIMITS, PRO_LIMITS } from '../lib/plan';
import { useSiteLang } from '../lib/siteLang';

// Every Woriki feature, A to Z. Only what works today. "Free+" means it is on
// Free with a limit, and Pro lifts the limit.
type Plan = 'free' | 'pro' | 'both';
const F: [string, string, Plan, Record<string, number>?][] = [
  ['Install as an app', 'Woriki, or a single store for buyers, installs on a phone or computer from the website: its own icon and window, always up to date, no app store.', 'free'],
  ["Status page", "woriki.app/status shows that every part of Woriki is working, checked every 15 minutes, with the last 30 days. The Woriki team is told the moment something fails.", 'free'],
  ["Bus park delivery", "Buyers in other states pick the motor park they collect from and the bus they like; you type the waybill, they follow it to the park. Charge a bus fee at checkout, or they pay at the park.", 'free'],
  ["Courier prices at checkout", "Buyers see live courier prices for their address and pay the courier with the goods, straight to you, so delivery never comes out of your profit.", 'free'],
  ["Photos kept when you move", "Photos from your old Shopify or WooCommerce store are copied into Woriki, so they stay after the old store closes.", 'free'],
  ['Who owes me', 'Sell on credit: the goods come off stock, the buyer shows in Who owes you, and late payers are reminded by themselves.', 'free'],
  ['Profit every day', 'Add what you paid per piece once; Today and the 7pm email show what you really made.', 'free'],
  ['Running out', 'Days left for every item at your sales speed, and a reorder list to send your supplier.', 'free'],
  ['Reorder nudges', 'Regular buyers who are later than usual, and “Want the usual?” on WhatsApp in one tap.', 'pro'],
  ['Unpaid orders followed up', 'A buyer who held items and has not paid gets one reminder email; you get a one-tap WhatsApp reminder.', 'free'],
  ['Reviews from real buyers', 'Only a buyer with a delivered order can review, once: stars show on your store.', 'free'],
  ['Morning price list', 'At 7:30 every morning, today’s stock and prices as a picture for WhatsApp Status, and a PDF.', 'pro'],
  ['Monthly records', 'On the 1st, every sale of the month in one spreadsheet by email, for your books and tax.', 'pro'],
  ['Checkout bar', 'After Add to cart, a big Checkout bar on every page, so any buyer finds the way; signed-in buyers who leave items get one reminder.', 'free'],
  ['Two orders by mistake', 'A buyer whose phone already has an unpaid order with you is asked before a second one is made.', 'free'],
  ['Ad posts and Stories', 'Ready-made images of your products for Instagram, Facebook and WhatsApp Status.', 'pro'],
  ['Automatic courier booking', 'The courier the buyer paid for, or the cheapest up to your limit, booked the moment an order is paid, with your own courier account or Woriki Delivery.', 'free'],
  ['Dashboard in Pidgin, Yorùbá, Hausa or Igbo', 'Run your stall in the language you think in: Today, Speak sale, Bank alert, Snap waybill, Who owes me and Stock, with English for the rest while we translate it.', 'free'],
  ['Bank alert matching', 'Buyers pay the agreed price into your own bank account, nothing added. Share or paste the bank alert and Woriki shows every buyer it fits as a big button; tap the one who paid.', 'free'],
  ['Bank details checked by Woriki', 'Buyers only ever see bank details Woriki has checked. Changing them needs your authenticator code, and buyers keep seeing the old ones until Woriki approves.', 'free'],
  ['I have paid button', 'Invoices and tracking pages show your bank details with Copy account number, and an I have paid button that alerts you to check your bank app.', 'free'],
  ['Bus fees by zone', 'A different bus fee for each zone of states, so buyers see what the bus to their state really costs.', 'free'],
  ['Undo sent', 'Marked goods sent by mistake? Undo it within 48 hours; the photo leaves the buyer’s page.', 'free'],
  ['Daily business report', 'Every evening at 7pm, by email and phone alert: sales, money in, credit given, who owes you and who sold what.', 'pro'],
  ['Bank withdrawals', 'Withdraw to an account in your store’s name, your CAC business name, or your own name as verified with your ID, with emailed codes.', 'free'],
  ['Bulk order tools', 'Pack, print, book couriers and export hundreds of orders at once.', 'pro'],
  ['Bundles and sets', 'Sell a set at one price from the stock you already have. {free} on Free, unlimited on Pro.', 'both', { free: FREE_LIMITS.bundles }],
  ['Buyer accounts', 'Buyers see all their orders from your store in My orders, guest or signed in.', 'free'],
  ['Card and transfer checkout', 'Buyers pay into your own payment account, with the pieces held while they pay.', 'free'],
  ['Colour swatches', 'Tap a colour and the photo changes to that colour, so nobody orders the wrong one.', 'free'],
  ['Courier tracking', 'Live courier updates and a map on the buyer’s tracking page.', 'free'],
  ['Courier not updating?', 'Ask Woriki to check a quiet courier from the order; we move it on and the buyer is told.', 'free'],
  ['Daily sales email', 'What sold today, every evening at 7pm.', 'free'],
  ['Delivery or pickup', 'Buyers choose delivery or collect from one of your shops at checkout.', 'free'],
  ['Digital products', 'Sell e-books, courses and files; the download link goes out the moment they pay.', 'free'],
  ['Emails for every step', 'Order, wholesaler and delivery emails to you and your buyers, sent by themselves.', 'free'],
  ['Featured products', 'Put your best sellers first. {free} on Free, {pro} on Pro.', 'both', { free: FREE_LIMITS.featured, pro: PRO_LIMITS.featured }],
  ['Import and export', 'Bring products from Shopify, WooCommerce, a spreadsheet, a WhatsApp price list or your phone photos; export any time.', 'free'],
  ['Store in four languages', 'Buyers switch your store between English, Yoruba, Hausa and Igbo, from browsing to checkout and tracking.', 'free'],
  ['Instagram and Facebook shop', 'Your products on Instagram and Facebook, following your stock.', 'pro'],
  ['Invoices', 'Invoices sent as a link and PDF, paid to you, turned into orders when paid. {free} a month on Free; unlimited on Pro, with automatic reminders.', 'both', { free: FREE_LIMITS.invoices }],
  ['Invite sellers, earn Pro', 'Sellers who open a store from your link get 20% off Pro; you get a free month when they pay.', 'free'],
  ['Low-stock alerts', 'An email and a phone alert when a product runs low, before it sells out.', 'pro'],
  ['Messages with buyers', 'Talk to buyers inside Woriki, with scam warnings. {free} new conversations a month on Free, unlimited on Pro.', 'both', { free: FREE_LIMITS.conversations }],
  ['No Woriki line', 'Your store and invoices without “Built with Woriki”.', 'pro'],
  ['Offline stall sales', 'Record sales on the shop phone without data; they sync when the network is back.', 'free'],
  ['One stock count', 'Website, WhatsApp and stall sales all come off the same number.', 'free'],
  ['Own web address', 'shop.yourname.com, with your store on it.', 'pro'],
  ['Phone alerts', 'A pop-up on your phone the moment an order comes in, even with Woriki closed. Pro adds low stock, wholesaler requests, buyer replies, staff phones, and alerts for your buyers on their orders.', 'both'],
  ['Two-step sign-in', "An authenticator app on the owner’s phone guards the money: setting up card payments, the bank account, withdrawals, where buyers pay and adding staff all need its code. Set it up when you are ready.", 'free'],
  ['Sign-in alerts', 'An email for every new sign-in, your recent sign-ins in Settings, and sign out everywhere else in one tap.', 'free'],
  ['Undo a fake payment', 'Confirm a WhatsApp payment only after checking your bank app; tricked anyway? Undo it, the stock comes back, and the courier waits 15 minutes before booking.', 'free'],
  ['Pieces held while buyers pay', 'Nobody can buy what another buyer is paying for; unpaid holds go back on sale by themselves.', 'free'],
  ['Pro trial', 'Try every Pro feature free for 30 days.', 'free'],
  ['Products', 'No limit on any plan: your whole catalogue on sale.', 'both'],
  ['QR codes', 'Buyers scan a product and order on their phone; printable QR cards on Pro.', 'both'],
  ['Receipts and packing slips', 'A4, PDF or a POS thermal printer, in one tap.', 'free'],
  ['Report a buyer', 'Flag a buyer who sent fake payment proof or reversed a payment; Woriki looks into it.', 'free'],
  ['Retail and wholesale prices', 'One link, two prices: approved resellers see wholesale, everyone else retail, or wholesale from your minimum.', 'free'],
  ['Shops and pickup points', '{free} on Free, up to {pro} on Pro, with opening hours and a map.', 'both', { free: FREE_LIMITS.locations, pro: PRO_LIMITS.locations }],
  ['Social accounts on your store', 'Your WhatsApp plus {free} on Free; every account on Pro.', 'both', { free: FREE_LIMITS.socials }],
  ['Snap the waybill', 'Send with the courier, bus or rider you already use: one photo of the paper waybill marks the order sent, and the buyer sees the photo and the driver’s number on their tracking page.', 'free'],
  ['Today so far, and who sold what', 'One screen with what you sold, the money that came in, goods given on credit and who owes you, and what each person on your team sold today. At 7pm it pops up on your phone.', 'free'],
  ['Speak to record stock', 'Say it the way you talk, in Nigerian English or Pidgin: “sold three gold earrings for nine thousand”, “Chidi carry 5 cartons, him go pay Friday” (a sale on credit, straight onto Who owes me), “twenty turquoise don land”, “e remain four”. It listens until you tap, learns the words you use for your items, and saves only when you tap Save. You can type it too.', 'free'],
  ['Staff accounts with permissions', 'You plus {pro} staff on Pro (as many as you need on Enterprise). Tick what each may do: stock, orders, products, buyers or invoices. Money and settings stay with you.', 'pro', { pro: PRO_LIMITS.staff }],
  ['Store design', 'Your logo, banner, colours, about page and branches, so it looks like your own website.', 'free'],
  ['Tracking page', 'Every buyer gets a link that shows each step, so they stop calling to ask.', 'free'],
  ['Upload in minutes', 'Photos and a price from your phone, every colour and size in one grid.', 'free'],
  ['Verified seller badge', 'Shown when your identity is checked, so buyers trust you.', 'free'],
  ['WhatsApp orders', 'Orders from chats get a number, held pieces and a tracking link; payment received in one tap.', 'free'],
  ['WhatsApp updates', 'One tap writes the “packed”, “sent” or “delivered” message, in English or Pidgin.', 'free'],
  ['Wholesale minimums', 'Wholesale from a set quantity, or a wholesale-only store.', 'free'],
  ['Wholesaler approval', 'Resellers register once; you approve them and they see wholesale prices every time.', 'free'],
  ['Woriki Delivery', 'Woriki books the courier the buyer paid for at checkout.', 'free'],
  ['Woriki Market', 'Get found by buyers searching your market and goods. One store on Free; every store you own on Pro.', 'both'],
  ['Your money goes straight to you', 'Woriki never holds a store’s money. No fee from Woriki on your sales.', 'free'],
];

// Built but held back for launch (lib/flags): not listed until they are switched on.
const HELD = new Set([
  ...(soon('couriers') ? ['Courier prices at checkout', 'Automatic courier booking', 'Courier tracking', 'Courier not updating?', 'Woriki Delivery'] : []),
  ...(soon('cards') ? ['Card and transfer checkout'] : []), ...(soon('bundles') ? ['Bundles and sets'] : []), ...(soon('market') ? ['Woriki Market'] : []),
]);
const SHOWN = F.filter(([title]) => !HELD.has(title));

const badge = (p: Plan, t: (s: string) => string) => p === 'pro'
  ? <span className="bg-black text-white font-tech text-[9px] px-1.5 py-0.5">{t('Pro')}</span>
  : p === 'both' ? <span className="border-2 border-black font-tech text-[9px] px-1 py-px">{t('Free · more on Pro')}</span>
  : <span className="border-2 border-signal text-signal font-tech text-[9px] px-1 py-px">{t('Free')}</span>;

export default function Features() {
  const { t, lang, v } = useSiteLang();
  const [show, setShow] = useState<'all' | 'free' | 'pro'>('all');
  const groups = useMemo(() => {
    const list = SHOWN.filter(([, , p]) => show === 'all' || (show === 'free' ? p !== 'pro' : p !== 'free'))
      .map(([title, d, p, v]) => [t(title), t(d, v), p] as [string, string, Plan])
      .sort((a, b) => a[0].localeCompare(b[0], lang === 'en' ? 'en' : lang));
    const by = new Map<string, typeof list>();
    // The letter without its tone mark (À, Á and A together), keeping dotted letters (Ẹ, Ọ, Ṣ) as their own.
    const letter = (name: string) => name.normalize('NFD').replace(/[̀́̄]/g, '').normalize('NFC').slice(0, 1).toUpperCase();
    for (const f of list) { const k = letter(f[0]); by.set(k, [...(by.get(k) ?? []), f]); }
    return [...by.entries()];
  }, [show, lang, v]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <PageShell title="Everything Woriki does." kicker="Features · A to Z">
      <div className="grid gap-10">
        <p className="text-lg leading-relaxed max-w-[62ch] opacity-90">{t('Free is free forever and has everything to start and make sales. Pro adds more for bigger catalogues and a team. Only what works today is listed here.')} <Link to="/docs" className="underline">{t('How to use each one: the guides.')}</Link></p>
        <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={t('Show')}>
          {([['all', 'Everything'], ['free', 'On Free'], ['pro', 'On Pro']] as const).map(([k, l]) => (
            <button key={k} role="radio" aria-checked={show === k} onClick={() => setShow(k)} className={`px-4 py-2 border-2 border-ink label text-[11px] ${show === k ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>{t(l)}</button>
          ))}
          <span className="font-tech text-[10px] uppercase opacity-60 ml-2">{t('{n} features', { n: SHOWN.length })}</span>
        </div>
        <nav aria-label={t('Letters')} className="flex flex-wrap gap-1">
          {groups.map(([k]) => <a key={k} href={`#letter-${k}`} className="w-8 h-8 grid place-items-center border-2 border-ink font-extrabold hover:bg-ink hover:text-concrete">{k}</a>)}
        </nav>
        <div className="grid gap-8">
          {groups.map(([k, items]) => (
            <section key={k} id={`letter-${k}`} className="grid sm:grid-cols-[64px_1fr] gap-3 scroll-mt-24" aria-label={k}>
              <p className="text-5xl font-extrabold text-signal leading-none">{k}</p>
              <ul className="grid md:grid-cols-2 gap-0.5 bg-ink border-beam">
                {items.map(([name, d, p]) => (
                  <li key={name} className="bg-concrete p-4 grid gap-1.5 content-start">
                    <span className="flex flex-wrap items-center gap-2"><b className="uppercase tracking-tight">{name}</b>{badge(p, t)}</span>
                    <span className="text-sm opacity-80 leading-relaxed">{d}</span>
                  </li>
                ))}
                {items.length % 2 === 1 && <li className="bg-concrete hidden md:block" aria-hidden />}
              </ul>
            </section>
          ))}
        </div>
        <div className="flex flex-wrap gap-3">
          <Link to={START_URL} className="flex items-center gap-3 bg-signal text-white px-7 py-4 font-bold uppercase hover:bg-ink">{t('Start free')} <ArrowRight className="w-4 h-4" /></Link>
          <Link to="/pricing" className="border-beam px-6 py-4 label hover:bg-ink hover:text-concrete">{t('Compare Free and Pro')}</Link>
        </div>
      </div>
    </PageShell>
  );
}
