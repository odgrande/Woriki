import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, BadgeCheck, Clock, Globe, Lock, MessageCircle, Package, Smartphone, Store, Truck, Users,
} from 'lucide-react';
import PageShell from '../components/PageShell';
import { EmailLink } from '../components/SiteFooter';

// "Woriki in one minute": one seller, five panels. Built from icons and
// boxes so it stays sharp and readable at any screen size.
function Panel({ n, title, children, art, wide = false }: { n: number; title: string; children: ReactNode; art: ReactNode; wide?: boolean }) {
  return (
    <li className={`bg-concrete flex flex-col ${wide ? 'sm:col-span-2 lg:col-span-1' : ''}`}>
      <div className="aspect-[4/3] bg-white border-b-2 border-black grid place-items-center p-4 relative overflow-hidden">
        <span className="absolute top-3 left-3 font-tech text-[10px] uppercase bg-black text-white px-2 py-0.5">Step {n}</span>
        {art}
      </div>
      <div className="p-5 flex-1">
        <h3 className="font-extrabold uppercase text-lg leading-tight mb-2">{title}</h3>
        <p className="text-sm leading-relaxed opacity-80">{children}</p>
      </div>
    </li>
  );
}

function Bubble({ className = '', mine = false }: { className?: string; mine?: boolean }) {
  return <span className={`block h-3 rounded-full ${mine ? 'bg-signal ml-auto' : 'bg-black/80'} ${className}`} />;
}

const story = (
  <ol className="grid sm:grid-cols-2 lg:grid-cols-5 gap-0.5 bg-black border-beam">
    <Panel n={1} title="Before: chaos" art={
      <div className="w-24 h-36 border-[3px] border-black rounded-xl p-2 grid gap-1.5 content-start bg-concrete" aria-hidden>
        <Bubble className="w-14" /><Bubble mine className="w-10" /><Bubble className="w-16" />
        <Bubble mine className="w-12" /><Bubble className="w-9" /><Bubble mine className="w-14" /><Bubble className="w-11" />
        <span className="font-tech text-[9px] text-center mt-1">200 chats</span>
      </div>}>
      Mama Bisi sells beads at Balogun. She answers 200 WhatsApp chats a day, writes stock in a notebook, and once sold
      the same necklace to two people.
    </Panel>
    <Panel n={2} title="One link, one stock" art={
      <div className="grid grid-cols-[auto_auto_auto] items-center gap-3" aria-hidden>
        <div className="grid gap-2">
          {[Globe, MessageCircle, Store].map((I, i) => <span key={i} className="w-10 h-10 border-2 border-black grid place-items-center"><I className="w-5 h-5" /></span>)}
        </div>
        <ArrowRight className="w-6 h-6" />
        <div className="border-[3px] border-black px-3 py-2 text-center bg-concrete">
          <p className="text-3xl font-extrabold leading-none">240</p><p className="font-tech text-[9px] uppercase">pieces</p>
        </div>
      </div>}>
      She puts her beads on Woriki and shares one link. Website, WhatsApp and stall sales all come off the same count,
      so buyers only see what is really left.
    </Panel>
    <Panel n={3} title="The right price" art={
      <div className="grid gap-2 w-full max-w-[170px]" aria-hidden>
        <div className="border-2 border-black flex justify-between px-3 py-2 bg-concrete"><span className="font-tech text-[10px] uppercase">Walk-in</span><b>₦4,500</b></div>
        <div className="border-2 border-signal flex justify-between px-3 py-2 bg-signal text-white"><span className="font-tech text-[10px] uppercase flex items-center gap-1"><BadgeCheck className="w-3 h-3" />Wholesale</span><b>₦3,000</b></div>
      </div>}>
      Tunde resells in Onitsha. Mama Bisi approves him once, so he always sees the wholesale price. A walk-in buyer sees
      the normal price until they buy 12 or more.
    </Panel>
    <Panel n={4} title="Held, then paid" art={
      <div className="flex items-center gap-4" aria-hidden>
        <div className="w-20 h-20 rounded-full border-[3px] border-black grid place-items-center bg-concrete">
          <Clock className="w-8 h-8" />
        </div>
        <div className="grid gap-1"><span className="text-3xl font-extrabold">15:00</span>
          <span className="font-tech text-[10px] uppercase flex items-center gap-1"><Lock className="w-3 h-3" />Held for you</span></div>
      </div>}>
      Tunde orders 50 pieces. Woriki holds them for 15 minutes while he pays by card or transfer, so nobody else can buy
      them out from under him.
    </Panel>
    <Panel n={5} wide title="He can see it coming" art={
      <div className="w-full max-w-[180px] grid gap-3" aria-hidden>
        <Truck className="w-10 h-10 mx-auto" />
        <div className="grid grid-cols-4 gap-1">{[1, 1, 1, 0].map((on, i) => <span key={i} className={`h-2 ${on ? 'bg-signal' : 'bg-black/15'}`} />)}</div>
        <p className="font-tech text-[9px] uppercase text-center">At the park</p>
      </div>}>
      Her staff tick packaged, waybill sent, at the park. Tunde checks his tracking link instead of calling her fifty
      times.
    </Panel>
  </ol>
);

type QA = { q: string; a: string; example?: string; soon?: boolean };

const groups: { title: string; icon: typeof Users; items: QA[] }[] = [
  {
    title: 'Woriki in plain words',
    icon: Users,
    items: [
      { q: 'What is Woriki?', a: 'An online shop and a stock book in one, made for people who sell in bulk and in single pieces. You add your goods once. Buyers see what is left, pick colours, pay, and follow their delivery. Your count updates itself.', example: 'If you sell 240 gold hoops, Woriki shows 240. When someone buys 12 on the website and a walk-in buys 2 at your stall, everyone now sees 226.' },
      { q: 'Who is it for?', a: 'Wholesalers and suppliers who sell to resellers and to walk-in buyers, the resellers who buy from them, and the shop staff who run the stall.', example: 'A fabric seller at Idumota, a phone-accessory supplier at Computer Village, or a jewellery wholesaler at Balogun who also sells single pieces on Instagram.' },
      { q: 'Do my buyers need an app or an account?', a: 'No. Buyers open your store link in any phone browser. Only resellers who want wholesale prices register, once.', example: 'You post your link in a WhatsApp status. A buyer taps it, picks 3 necklaces and pays, without downloading anything.' },
    ],
  },
  {
    title: 'For merchants',
    icon: Store,
    items: [
      { q: 'How do wholesale prices work?', a: 'Every item has a normal price, a wholesale price and a minimum quantity. Buyers you approve as wholesalers always get the wholesale price, even for a few pieces. Everyone else gets it once they reach your minimum, counted across all colours and sizes of that item. You can switch that second rule off.', example: 'Hoops are ₦4,500, or ₦3,000 wholesale from 12 pieces. Tunde (approved) buys 5: he pays ₦15,000. Ada (not registered) buys 5: she pays ₦22,500. If Ada buys 6 gold and 6 silver, that is 12, so she pays ₦3,000 each too.' },
      { q: 'What if two people want the last pieces at the same time?', a: 'Only one gets them. When a buyer checks out, their pieces are held for 15 minutes while they pay, and nobody else can buy held pieces. If they do not pay in time, the pieces go back on sale by themselves.', example: '10 bracelets are left. Chioma checks out all 10 at 2:00pm. Musa looks at 2:01pm and sees 0 left. If Chioma has not paid by 2:15pm, Musa sees 10 again.' },
      { q: 'Can I record sales from my stall, even without data?', a: 'Yes. Staff open Stock on the shop phone, choose the item and tap Record. With data, the website count drops at once. Without data, the sale is saved on the phone and sent the moment the network returns, and a sale sent twice is only counted once. Add Woriki to the phone\'s home screen and it opens even offline.', example: 'The network drops at 11am. Your staff record 3 rings sold. The top bar says "Offline · 3 changes saved on this phone". At 11:20 the network returns and the website shows 3 fewer rings by itself.' },
      { q: 'How do WhatsApp orders work? Do you charge for them?', a: 'No per-message charge. Every product has its own link to paste in a chat. If a buyer orders inside the chat, open WhatsApp order on your dashboard, enter their name, number and items: the stock is held at once and Woriki writes the message with a payment link and a tracking link for you to send.', example: 'A buyer types "I want 20 of the turquoise". You enter the order, tap "Open WhatsApp chat", and send the ready message. When they pay, the order shows as paid and the 20 come off your count.' },
      { q: 'How do I add my products?', a: 'Two ways. One by one: type the name, then one row per colour or size with its price, wholesale price, stock and photo. A preview beside the form shows exactly what buyers will see as you type. Or all at once: download the spreadsheet template, fill it in Excel or Google Sheets, and import it.', example: 'You have 40 items. You fill the template on your laptop one evening (one row per colour), import it, and all 40 are live with their stock. Photos can be added afterwards from your phone.' },
      { q: 'Can my staff use it too?', a: 'Yes. Staff can record stall sales, log WhatsApp orders and tick delivery steps. Only the owner changes the store name, logo, wholesale rules and other settings.', example: 'Your sales girl records sales on the shop phone while you approve wholesalers from home.' },
      { q: 'Can I add my logo and social media?', a: 'Yes. In Settings, upload your logo and add your Instagram, TikTok, Facebook and X. They show on your store page with a WhatsApp button that opens a chat with you.' },
      { q: 'How do I get paid?', a: 'Buyers pay through our payment provider, Bachs, by card or bank transfer in naira. Before public launch, each merchant gets their own payout account, so the money from your sales goes to your bank account, minus Woriki\'s fee.' },
      { q: 'What does Woriki cost?', a: 'We are agreeing pricing with our first merchants. You will know the exact fee before your store takes its first payment.' },
    ],
  },
  {
    title: 'For buyers',
    icon: Package,
    items: [
      { q: 'How do I pay?', a: 'On a secure payment page run by Bachs, by card or bank transfer in naira. Woriki never sees your card details.', example: 'You tap "Pay ₦9,000". The payment page opens with ₦9,000. You transfer to the account it shows, and you are taken to your tracking page.' },
      { q: 'How do I know where my order is?', a: 'After paying you get a tracking link. It shows each step: paid, packaged, waybill sent, at the park, delivered, with the waybill number once there is one.', example: 'Monday 10am: paid. Monday 1pm: packaged. Monday 2pm: waybill GIG-48213 sent. Tuesday: at the park. You pick it up.' },
      { q: 'I paid, but my order says the time ran out.', a: 'If the pieces are still available, your order is filled anyway. If they sold out in the meantime, your order is marked for a refund. Your tracking link shows which.', example: 'You were held 2 pieces, paid at minute 16, and both were still there: your order is paid as normal.' },
      { q: 'Do I need an account to buy?', a: 'No. But a free account keeps all your orders from every Woriki store in one place, with tracking and one-tap reorder, and fills in your name and phone at checkout.', example: 'You bought hoops from one store last month. On My orders you tap Reorder: the same items are back in your cart at today\'s price.' },
      { q: 'I resell. How do I get wholesale prices?', a: 'On the store page, tap "Reseller? Get wholesale prices", sign in and send your details. When the store approves you, you see wholesale prices on every order while signed in, even for a few pieces.' },
      { q: 'Who do I talk to about my goods?', a: 'The store you bought from handles the goods and the delivery. Their name is on your tracking link. If you cannot reach them, email us with your order reference (it starts with WRK-).' },
    ],
  },
];

export default function Faq() {
  return (
    <PageShell title="How Woriki works." kicker="FAQ · explained with examples">
      <section className="mb-16">
        <h2 className="text-2xl lg:text-3xl font-extrabold uppercase tracking-tight mb-2">Woriki in one minute</h2>
        <p className="opacity-70 mb-6 max-w-[65ch]">One seller, five steps. Mama Bisi and Tunde are examples, not real customers.</p>
        {story}
      </section>

      <div className="grid gap-14 max-w-4xl">
        {groups.map(({ title, icon: Icon, items }) => (
          <section key={title}>
            <h2 className="text-2xl font-extrabold uppercase tracking-tight mb-6 flex items-center gap-3">
              <Icon className="w-6 h-6 text-signal" /> {title}
            </h2>
            <div className="border-beam-t">
              {items.map((it) => (
                <details key={it.q} className="group border-b-2 border-black">
                  <summary className="flex justify-between items-center gap-4 py-4 px-2 cursor-pointer list-none font-bold uppercase hover:bg-white">
                    <span className="flex flex-wrap items-center gap-2">
                      {it.q}
                      {it.soon && <span className="font-tech text-[9px] border-2 border-black px-1.5 py-0.5 normal-case">Partly built</span>}
                    </span>
                    <span className="font-tech text-xl leading-none group-open:rotate-45 transition-transform shrink-0" aria-hidden>+</span>
                  </summary>
                  <div className="px-2 pb-5 grid gap-3 max-w-[68ch]">
                    <p className="leading-relaxed opacity-90">{it.a}</p>
                    {it.example && (
                      <p className="border-l-4 border-signal bg-white px-4 py-3 text-sm leading-relaxed">
                        <span className="label text-[10px] text-signal block mb-1">Example</span>{it.example}
                      </p>
                    )}
                  </div>
                </details>
              ))}
            </div>
          </section>
        ))}

        <div className="border-beam bg-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="font-semibold flex items-center gap-3"><Smartphone className="w-5 h-5" /> Still have a question?</p>
          <div className="flex flex-wrap gap-2">
            <EmailLink className="bg-signal text-white px-5 py-3 label font-bold hover:bg-black">Email us</EmailLink>
            <Link to="/contact" className="border-beam px-5 py-3 label hover:bg-black hover:text-white">Contact page</Link>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
