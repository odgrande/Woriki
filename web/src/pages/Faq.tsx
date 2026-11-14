import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BadgeCheck, BookOpen, Clock, Globe, Lock, MessageCircle, Package, Smartphone, Store, Truck, Users } from 'lucide-react';
import PageShell from '../components/PageShell';
import HowItWorksFilm from '../components/HowItWorksFilm';
import { EmailLink } from '../components/SiteFooter';
import { st, useSiteLang } from '../lib/siteLang';

// "Woriki in one minute": one seller, five panels. Built from icons and
// boxes so it stays sharp and readable at any screen size.
function Panel({ n, title, children, art, wide = false }: { n: number; title: string; children: ReactNode; art: ReactNode; wide?: boolean }) {
  return (
    <li className={`bg-concrete flex flex-col ${wide ? 'sm:col-span-2 lg:col-span-1' : ''}`}>
      <div className="aspect-[4/3] bg-slab border-b-2 border-black grid place-items-center p-4 relative overflow-hidden">
        <span className="absolute top-3 left-3 font-tech text-[10px] uppercase bg-black text-white px-2 py-0.5">{st('Step {n}', { n })}</span>
        {art}
      </div>
      <div className="p-5 flex-1">
        <h3 className="font-extrabold uppercase text-lg leading-tight mb-2">{st(title)}</h3>
        <p className="text-sm leading-relaxed opacity-80">{typeof children === 'string' ? st(children) : children}</p>
      </div>
    </li>
  );
}

function Bubble({ className = '', mine = false }: { className?: string; mine?: boolean }) {
  return <span className={`block h-3 rounded-full ${mine ? 'bg-signal ml-auto' : 'bg-black/80'} ${className}`} />;
}

const Story = () => (
  <ol className="grid sm:grid-cols-2 lg:grid-cols-5 gap-0.5 bg-black border-beam">
    <Panel n={1} title="Before: chaos" art={
      <div className="grid justify-items-center gap-2" aria-hidden>
        <div className="w-24 h-36 border-[3px] border-black rounded-xl p-2 grid gap-1.5 content-start bg-concrete overflow-hidden">
          <Bubble className="w-14" /><Bubble mine className="w-10" /><Bubble className="w-16" />
          <Bubble mine className="w-12" /><Bubble className="w-9" /><Bubble mine className="w-14" /><Bubble className="w-11" />
        </div>
        <span className="font-tech text-[10px] uppercase">{st('200 chats a day')}</span>
      </div>}>
      {'Mama Bisi sells beads at Balogun. She answers 200 WhatsApp chats a day, writes stock in a notebook, and once sold the same necklace to two people.'}
    </Panel>
    <Panel n={2} title="One link, one stock" art={
      <div className="grid grid-cols-[auto_auto_auto] items-center gap-3" aria-hidden>
        <div className="grid gap-2">
          {[Globe, MessageCircle, Store].map((I, i) => <span key={i} className="w-10 h-10 border-2 border-black grid place-items-center"><I className="w-5 h-5" /></span>)}
        </div>
        <ArrowRight className="w-6 h-6" />
        <div className="border-[3px] border-black px-3 py-2 text-center bg-concrete">
          <p className="text-3xl font-extrabold leading-none">240</p><p className="font-tech text-[10px] uppercase">{st('pieces')}</p>
        </div>
      </div>}>
      {'She puts her beads on Woriki and shares one link. Website, WhatsApp and stall sales all come off the same count, so buyers only see what is really left.'}
    </Panel>
    <Panel n={3} title="The right price" art={
      <div className="grid gap-2 w-full max-w-[170px]" aria-hidden>
        <div className="border-2 border-black flex justify-between px-3 py-2 bg-concrete"><span className="font-tech text-[10px] uppercase">{st('Walk-in')}</span><b>₦4,500</b></div>
        <div className="border-2 border-signal flex justify-between px-3 py-2 bg-signal text-white"><span className="font-tech text-[10px] uppercase flex items-center gap-1"><BadgeCheck className="w-3 h-3" />{st('Wholesale')}</span><b>₦3,000</b></div>
      </div>}>
      {'Tunde resells in Onitsha. Mama Bisi approves him once, so he always sees the wholesale price. A walk-in buyer sees the normal price until they buy 12 or more.'}
    </Panel>
    <Panel n={4} title="Held, then paid" art={
      <div className="flex items-center gap-4" aria-hidden>
        <div className="w-20 h-20 rounded-full border-[3px] border-black grid place-items-center bg-concrete">
          <Clock className="w-8 h-8" />
        </div>
        <div className="grid gap-1"><span className="text-3xl font-extrabold">15:00</span>
          <span className="font-tech text-[10px] uppercase flex items-center gap-1"><Lock className="w-3 h-3" />{st('Held for you')}</span></div>
      </div>}>
      {'Tunde orders 50 pieces. Woriki holds them for 15 minutes while he pays, so nobody else can buy them out from under him.'}
    </Panel>
    <Panel n={5} wide title="He can see it coming" art={
      <div className="w-full max-w-[180px] grid gap-3" aria-hidden>
        <Truck className="w-10 h-10 mx-auto" />
        <div className="grid grid-cols-4 gap-1">{[1, 1, 1, 0].map((on, i) => <span key={i} className={`h-2 ${on ? 'bg-signal' : 'bg-black/15'}`} />)}</div>
        <p className="font-tech text-[10px] uppercase text-center">{st('At the park')}</p>
      </div>}>
      {'Her staff tick packaged, waybill sent, at the park. Tunde checks his tracking link instead of calling her fifty times.'}
    </Panel>
  </ol>
);

type QA = { q: string; a: string; example?: string; soon?: boolean };

const groups: { title: string; icon: typeof Users; items: QA[] }[] = [
  {
    title: 'Woriki in plain words',
    icon: Users,
    items: [
      { q: 'Is there a Woriki app?', a: 'Yes, and you install it from the website itself, no Play Store or App Store. On an Android phone or a computer, open woriki.app/download (Download the app, in the footer) and tap Install Woriki (or Install app in Chrome’s menu). On an iPhone, open woriki.app in Safari, tap Share, then Add to Home Screen. It opens in its own window with its own icon, is always the latest version, and takes almost no space. Buyers can install a single store the same way.', example: 'Mama Bisi taps Install on her Android phone. The next morning she opens Woriki from her home screen like any app and sees last night’s orders.' },
      { q: 'What is Woriki?', a: 'An online shop and a stock book in one, made for people who sell in bulk and in single pieces. You add your goods once. Buyers see what is left, pick colours, pay, and follow their delivery. Your count updates itself.', example: 'If you have 240 pieces of Ankara, Woriki shows 240. When someone buys 12 on the website and a customer buys 2 at your shop, everyone now sees 226.' },
      { q: 'Who is it for?', a: 'Wholesalers and suppliers who sell to resellers and to walk-in buyers, the resellers who buy from them, and the shop staff who run the stall.', example: 'A fabric seller at Idumota, a phone-accessory supplier at Computer Village, or a jewellery wholesaler at Balogun who also sells single pieces on Instagram.' },
      { q: 'Do my buyers need an app or an account?', a: 'No. Buyers open your store link in any phone browser. Only resellers who want wholesale prices register, once.', example: 'You post your link in a WhatsApp status. A buyer taps it, picks 3 necklaces and pays, without downloading anything.' },
    ],
  },
  {
    title: 'For merchants',
    icon: Store,
    items: [
      { q: 'How do wholesale prices work?', a: 'Every item has a normal price, a wholesale price and a minimum quantity. Buyers you approve as wholesalers always get the wholesale price, even for a few pieces. Everyone else gets it once they reach your minimum, counted across all colours and sizes of that item. You can switch that second rule off.', example: 'Ankara is ₦4,500 a piece, or ₦3,000 wholesale from 12 pieces. Tunde (approved) buys 5: he pays ₦15,000. Ada (not registered) buys 5: she pays ₦22,500. If Ada buys 6 red and 6 blue, that is 12, so she pays ₦3,000 each too.' },
      { q: 'What if two people want the last pieces at the same time?', a: 'Only one gets them. When a buyer checks out, their pieces are held for 15 minutes while they pay, and nobody else can buy held pieces. If they do not pay in time, the pieces go back on sale by themselves.', example: '10 bracelets are left. Chioma checks out all 10 at 2:00pm. Musa looks at 2:01pm and sees 0 left. If Chioma has not paid by 2:15pm, Musa sees 10 again.' },
      { q: 'Can I record sales from my stall, even without data?', a: 'Yes. Staff open Stock on the shop phone, choose the item and tap Record. With data, the website count drops at once. Without data, the sale is saved on the phone and sent the moment the network returns, and a sale sent twice is only counted once. Add Woriki to the phone\'s home screen and it opens even offline.', example: 'The network drops at 11am. Your staff record 3 rings sold. The top bar says "Offline · 3 changes saved on this phone". At 11:20 the network returns and the website shows 3 fewer rings by itself.' },
      { q: 'How do WhatsApp orders work? Do you charge for them?', a: 'No per-message charge. Every product has its own link to paste in a chat. If a buyer orders inside the chat, open WhatsApp order on your dashboard, enter their name, number and items: the stock is held at once and Woriki writes the message with how to pay you and a tracking link for you to send. Once your own payment account is active, the message can carry a card and transfer link instead.', example: 'A buyer types "I want 20 of the turquoise". You enter the order, tap "Open WhatsApp chat", and send the ready message. When they pay you, tap Payment received: the order shows as paid and the 20 come off your count.' },
      { q: 'How do I add my products?', a: 'Two ways. One by one: type the name, then one row per colour or size with its price, wholesale price, stock and photo. A preview beside the form shows exactly what buyers will see as you type. Or all at once: download the spreadsheet template, fill it in Excel or Google Sheets, and import it.', example: 'You have 40 items. You fill the template on your laptop one evening (one row per colour), import it, and all 40 are live with their stock. Photos can be added afterwards from your phone.' },
      { q: 'Will I know the moment an order comes in?', a: 'Yes. Turn on Phone alerts in Settings, on each phone you use, and your phone pops up the moment an order is paid or sent on WhatsApp, even with Woriki closed. It is free on every plan, and the email still comes. On Pro you also get low stock, wholesaler requests and buyer replies, your staff get the alerts their ticks allow, and your buyers can turn on alerts on their tracking page. On iPhone, add Woriki to the home screen first.', example: 'You are at the bank when Ada pays for 12 pieces. Your phone shows "New paid order · ₦36,000" and you call your sales girl to pack it before you get back.' },
      { q: "My shop is in Lagos and my buyer is in Ekiti. How does delivery work?", a: "The buyer picks at checkout. By courier: connect your Shipbubble account in Settings and buyers see live prices for their address (from your shop address, theirs and the weight), pick one and pay it with the goods, straight to you; Woriki books that courier the moment they pay. By bus park: they name the park they collect from and the bus they like; you put the goods on the bus and type the waybill. Or pickup from your shop. When a buyer did not pay for the courier, Woriki books by itself only up to the amount you set (₦10,000 to start).", example: "A trader in Ado-Ekiti orders 4 cartons. She sees GIG at ₦9,800, picks it and pays the goods plus ₦9,800 to you; GIG is booked at once. Another buyer picks Ajilosun Motor Park: you load the cartons on an Ekiti bus in Lagos, type the waybill, and he collects them the next day." },
      { q: 'Can I sell on credit and keep track of who owes me?', a: 'Yes, free. Make an invoice and tick “Goods given now”. The goods come off your stock, the buyer shows in Who owes you on your dashboard and in your 7pm email until they pay, and late payers with an email get a reminder by themselves. One tap sends a polite reminder on WhatsApp. When they pay in full, it becomes a normal order in your sales.' },
      { q: 'Can Woriki show my profit, not just my sales?', a: 'Yes. Add a cost price (what you paid per piece) to your products once. Woriki keeps it with every sale, so Today and your 7pm email show what you really made. Buyers never see your cost prices.' },
      { q: 'Will Woriki tell me before my stock runs out?', a: 'Yes. Stock shows how many days each item will last at your sales speed, and makes a reorder list you can send your supplier on WhatsApp, copy or print. Your 7pm email counts what runs out within a week.' },
      { q: 'What happens when a buyer does not pay, or leaves their cart?', a: 'A buyer who held items and has not paid after an hour gets one reminder email, while the items are still kept. You also get a Remind button that writes the WhatsApp message. Buyers signed in to your store who leave items in their cart get one email a few hours later.' },
      { q: 'Will Woriki ever ask for my code or for money?', a: 'Never. Woriki will never ask for your sign-in code, authenticator code or payout code, by phone, WhatsApp, email or in person, and never asks you to pay into any account. Your money never passes through us: buyers pay the store’s own account. Anyone who asks for a code or a payment “for Woriki” is a fraudster: do not share or pay, and report it.', example: 'Someone calls: “This is Woriki, your account is blocked, read me the code we just sent.” You hang up, because Woriki never asks for codes, and you report the number.' },
      { q: 'What if someone gets into my email?', a: "Your money stays safe. Setting up card payments, your bank account, withdrawals, changing where buyers pay you, deleting the store and adding staff all need the code from an authenticator app on your phone, which they do not have. Once you set it up, signing in needs it too, so your email alone is no longer enough to get in. If an authenticator is ever added or removed, you get an email, and your pay-to details and bank account stay locked for 72 hours. Every new sign-in is emailed to you, with a way to sign out everywhere else.", example: "Someone opens your Gmail on another phone and signs in to Woriki. You get an email: \"New sign-in to your Woriki account\". You open Woriki, sign out everywhere else and change your Gmail password. They never reach your money." },
      { q: 'I think a buyer is trying to scam me. What do I do?', a: 'Do not send the goods until the money shows in your own account or on the order. On the order, tap Report buyer and pick what happened (fake payment proof, reversed payment, fake order). It goes straight to the Woriki team, and serious ones alert every admin at once. Never take payment into an account someone else gives you.', example: 'A buyer sends a "transfer successful" screenshot, but nothing is in your account. You tap Report buyer and choose fake payment proof. The order stays unpaid and nothing leaves your stock.' },
      { q: 'I tapped Payment received, but the money never came. What now?', a: 'Open the order’s menu and tap Undo payment received. The pieces come back to your stock, held for that buyer, and the order waits for payment again. With automatic courier booking on, the courier is booked only 15 minutes after you confirm, so you have time to undo; if a courier was already booked, cancel it in Shipbubble or call the courier first. Then flag the buyer to Woriki. Before you ever confirm, check your own bank app: screenshots and forwarded SMS can be faked.', example: 'A buyer sends a screenshot and you tap Payment received in a hurry. Ten minutes later your bank app still shows nothing. You tap Undo: the 6 pieces are back on your shelf count and no courier comes.' },
      { q: 'I lost the phone with my authenticator.', a: 'Email support@woriki.app from your account’s email address. We check it is really you, for example with a call on your store’s WhatsApp number, then switch the authenticator off so you can sign in with an email code and set up a new one on your new phone.', example: 'Your phone is stolen at the park. From a friend’s phone you email support. After a short call to confirm it is you, you sign in and scan a new code on your new phone.' },
      { q: 'Can my staff use it too?', a: 'Yes, on Pro: you plus 2 staff (Enterprise has as many as you need). You tick what each person may do: record stock, handle orders, edit products, talk to buyers, or make invoices. Money, payouts, your plan and store settings always stay with you. On Free, the store is you alone.', example: 'Your sales girl records sales on the shop phone, and only that, while you approve wholesalers from home.' },
      { q: 'Can I add my logo and social media?', a: 'Yes. In Settings, upload your logo and add your Instagram, TikTok, Facebook and X. They show on your store page with a WhatsApp button that opens a chat with you.' },
      { q: 'How do I get paid?', a: 'Straight to you, never through Woriki. In Verify & get paid on your dashboard you open your own payment account with Bachs, our payment provider working with licensed banks, on its secure page. Once it is active, buyers pay by card or bank transfer in naira into your own balance and you withdraw to your bank. Until then, buyers send their order to your WhatsApp and pay you directly; Woriki still records the order, holds the pieces and tracks the delivery. Woriki takes no cut of your sales; Bachs charges its normal processing fee on each card or transfer payment.', example: 'A buyer pays ₦9,000 for 2 bracelets. The ₦9,000, minus the provider\'s fee, goes into your own balance, and you move it to your bank account.' },
      { q: 'What does Woriki cost?', a: 'Free to start: every product on sale with no limit, unlimited orders, 3 bundles, 1 featured product, your WhatsApp plus one social account, one shop location, and 20 new conversations with buyers a month (replies are always free). Pro is for growing wholesalers: staff accounts with a record of who sold what, up to 5 shops, your own web address and a business report every evening at 7pm. Pro is ₦15,000 a month, or ₦12,000 a month when you pay for a year (₦144,000). Sellers who open their store from another seller’s invite link get 20% off their first Pro payment.', example: 'You put your whole catalogue on for free. By month three two staff help at the stall and you want to see who sold what. That is when Pro makes sense, and you can try it free for 30 days first.' },
      { q: 'What is Woriki Market?', a: 'A free page where buyers find stores by market and by what they sell. Switch it on in Market & Pro. "Top" stores are ranked by real paid orders and deliveries on Woriki in the last 90 days, so nobody can buy the top spot. Featured spots are paid adverts and are always labelled.', example: 'A reseller in Onitsha opens Woriki Market, picks Balogun and Jewellery, and sees your store with "34 paid orders · 90 days". She taps it and asks for wholesale prices.' },
      { q: 'What does Pro add?', a: 'Your own web address, an Instagram and Facebook shop that follows your stock, an email the moment an item runs low, bulk order tools (pack, print and book couriers for many orders at once), ad images, up to 5 shops and pickup points, you plus 2 staff with the permissions you choose, no Woriki line, and unlimited products and orders.', example: 'You set "tell me at 3". Your last turquoise sets sell, two on WhatsApp and one at the stall, and you get "Running low: Turquoise set (3 left)" before anyone sees "sold out".' },
      { q: 'Can my store have its own web address?', a: 'Yes, on Pro. Buy a domain, add one CNAME record that points to woriki.pages.dev, type the address in Market & Pro, and we connect it with a padlock within a day. Same stock, checkout and tracking.', example: 'Ada buys adabeads.com and points shop.adabeads.com to Woriki. Her buyers type shop.adabeads.com and see her store.' },
      { q: 'Can I sell on Instagram with it?', a: 'Yes. Every plan shows your Instagram, TikTok and Facebook on your store. On Pro you also get a catalogue link: add it once in Meta Commerce Manager and your products can be tagged in Instagram posts. Meta re-reads it every day, so prices and sold-out items stay right.', example: 'You post a photo of 5 necklaces and tag each one. A follower taps the turquoise tag and lands on that necklace in your Woriki store, ready to pay.' },
      { q: 'I have more than one shop. Can buyers see them all?', a: 'Yes. Add each shop or pickup point in Settings with its area, hours and phone. They show on your store with a map link. One location is free; Pro allows 5 and Enterprise up to 50.', example: 'Main shop in Balogun, pickup point in Lekki. A Lekki buyer sees she can collect there instead of waiting for delivery.' },
    ],
  },
  {
    title: 'For buyers',
    icon: Package,
    items: [
      { q: 'How do I pay?', a: 'On a secure payment page run by Bachs, by card or bank transfer in naira, or, for stores that take orders on WhatsApp, straight to the store using the details it sends you. Woriki never sees your card details and never holds your money.', example: 'You tap "Pay ₦9,000". The payment page opens with ₦9,000. You transfer to the account it shows, and you are taken to your tracking page.' },
      { q: 'How do I know where my order is?', a: 'After paying you get a tracking link. It shows each step: paid, packaged, waybill sent, at the park, delivered, with the waybill number once there is one.', example: 'Monday 10am: paid. Monday 1pm: packaged. Monday 2pm: waybill GIG-48213 sent. Tuesday: at the park. You pick it up.' },
      { q: 'I paid, but my order says the time ran out.', a: 'If the pieces are still available, your order is filled anyway. If they sold out in the meantime, your order is marked for a refund. Your tracking link shows which.', example: 'You were held 2 pieces, paid at minute 16, and both were still there: your order is paid as normal.' },
      { q: "I live in another state. Can I collect from a bus park?", a: "Yes, when the store sends to bus parks. At checkout choose \"Send to a bus park\" and type the park, the town and a bus company you like. The store sends you the waybill number, and your tracking link tells you when it is at the park. The checkout shows whether the bus fee is on your order or paid at the park.", example: "You live in Ado-Ekiti and pick Ajilosun Motor Park. The store loads your cartons in Lagos on Tuesday and sends waybill EK-2214. On Wednesday your link says \"At the park\"; you show the waybill and your phone and collect them." },
      { q: 'Can I get alerts on my phone?', a: 'Yes, when the store is on Woriki Pro: tap "Turn on alerts" on your tracking page and your phone tells you when your order is paid, packed, on the way and delivered, even with the page closed. On iPhone, add the page to your home screen first. You still get the emails.', example: 'You turn on alerts on Monday. On Tuesday your phone shows "Your order is on the way" with the waybill number, and you plan your trip to the park.' },
      { q: 'I think a store scammed me. What do I do?', a: 'Use Report a problem (woriki.app/report) and pick what happened, with your order reference. It goes straight to the Woriki team. To stay safe, pay only on the store’s Woriki checkout page or to the account on your Woriki order page, never into an account someone sends you in a message.', example: 'After you paid, a "store" asks you to send ₦5,000 more to another account for delivery. You do not pay, and you report it with your WRK- number.' },
      { q: 'Do I need an account to buy?', a: 'No. But a free account keeps all your orders from every Woriki store in one place, with tracking and one-tap reorder, and fills in your name and phone at checkout.', example: 'You bought Ankara from one store last month. On My orders you tap Reorder: the same items are back in your cart at today\'s price.' },
      { q: 'I resell. How do I get wholesale prices?', a: 'On the store page, tap "Reseller? Get wholesale prices", sign in and send your details. When the store approves you, you see wholesale prices on every order while signed in, even for a few pieces.' },
      { q: 'How do I find a good wholesaler?', a: 'Open Woriki Market, choose a place and what you want to buy. Each store shows how many paid orders it has filled on Woriki in the last 90 days, so you can see who really sells.', example: 'You want bags from Trade Fair. You pick Trade Fair, Wholesale and Shoes & bags, and open the store at the top of the list.' },
      { q: 'Can I trust the reviews on Woriki?', a: 'Yes. Only a buyer whose order was delivered can review it, once, from their own order link. So every review is from a real purchase. Woriki hides reviews with insults or phone numbers.' },
      { q: 'Who do I talk to about my goods?', a: 'The store you bought from handles the goods and the delivery. Their name is on your tracking link. If you cannot reach them, email us with your order reference (it starts with WRK-).' },
    ],
  },
];

export default function Faq() {
  const { t } = useSiteLang();
  return (
    <PageShell title="How Woriki works." kicker="FAQ · explained with examples">
      <Link to="/docs" className="group mb-10 border-beam bg-slab hover:bg-black hover:text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 lg:p-6">
        <span className="flex items-start gap-4">
          <BookOpen className="w-8 h-8 shrink-0 text-signal" aria-hidden />
          <span>
            <span className="block font-extrabold uppercase text-lg tracking-tight">{t('Want it step by step?')}</span>
            <span className="block opacity-70 group-hover:opacity-90">{t('The guides walk you through every screen: your first products, orders, getting paid, couriers and bus parks.')}</span>
          </span>
        </span>
        <span className="label text-[11px] flex items-center gap-2 shrink-0">{t('Open the guides')} <ArrowRight className="w-4 h-4" /></span>
      </Link>
      <section className="mb-16">
        <h2 className="text-2xl lg:text-3xl font-extrabold uppercase tracking-tight mb-2">{t('Woriki in one minute')}</h2>
        <p className="opacity-70 mb-6 max-w-[65ch]">{t('One seller, five steps. Mama Bisi and Tunde are examples, not real customers.')}</p>
        <Story />
      </section>

      <section className="mb-16 border-beam p-6 lg:p-12" aria-label={t('One order, start to finish.')}>
        <p className="label text-signal mb-6">{t('Watch one order, start to finish')}</p>
        <HowItWorksFilm />
      </section>

      <div className="grid lg:grid-cols-2 gap-x-12 gap-y-14 items-start">
        {groups.map(({ title, icon: Icon, items }) => (
          <section key={title}>
            <h2 className="text-2xl font-extrabold uppercase tracking-tight mb-6 flex items-center gap-3">
              <Icon className="w-6 h-6 text-signal" /> {t(title)}
            </h2>
            <div className="border-beam-t">
              {items.map((it) => (
                <details key={it.q} className="group border-b-2 border-black">
                  <summary className="flex justify-between items-center gap-4 py-4 px-2 cursor-pointer list-none font-bold uppercase hover:bg-slab">
                    <span className="flex flex-wrap items-center gap-2">
                      {t(it.q)}
                      {it.soon && <span className="font-tech text-[9px] border-2 border-black px-1.5 py-0.5 normal-case">{t('Partly built')}</span>}
                    </span>
                    <span className="font-tech text-xl leading-none group-open:rotate-45 transition-transform shrink-0" aria-hidden>+</span>
                  </summary>
                  <div className="px-2 pb-5 grid gap-3 max-w-[68ch]">
                    <p className="leading-relaxed opacity-90">{t(it.a)}</p>
                    {it.example && (
                      <p className="border-l-4 border-signal bg-slab px-4 py-3 text-sm leading-relaxed">
                        <span className="label text-[10px] text-signal block mb-1">{t('Example')}</span>{t(it.example)}
                      </p>
                    )}
                  </div>
                </details>
              ))}
            </div>
          </section>
        ))}

        <div className="lg:col-span-2 border-beam bg-slab p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="grid gap-1">
            <p className="font-semibold flex items-center gap-3"><Smartphone className="w-5 h-5" /> {t('Still have a question?')}</p>
            <p className="text-sm opacity-80">{t('Write to')} <EmailLink show className="underline font-semibold" />. {t('Deliveries:')} <EmailLink to="shipping" show className="underline" />. {t('Refunds:')} <EmailLink to="refunds" show className="underline" />.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <EmailLink className="bg-signal text-white px-5 py-3 label font-bold hover:bg-black">{t('Email us')}</EmailLink>
            <Link to="/contact" className="border-beam px-5 py-3 label hover:bg-black hover:text-white">{t('Contact page')}</Link>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
