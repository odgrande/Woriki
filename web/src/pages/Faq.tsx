import { Link } from 'react-router-dom';
import PageShell from '../components/PageShell';
import { COMPANY } from '../lib/company';

const groups: { title: string; items: [string, string][] }[] = [
  {
    title: 'For merchants',
    items: [
      ['What is Woriki?', 'A store and stock system for people who sell wholesale and retail. You get one online store, one stock count shared by your website, WhatsApp and shop-floor sales, wholesale prices for buyers you approve, and a tracking link for every order.'],
      ['Can I use it now?', 'We are opening Woriki to a small group of wholesalers first. Register on the home page and we will contact you to set up your store with you.'],
      ['How do wholesale prices work?', 'Each item has a retail price, a wholesale price and a minimum quantity. A buyer you approve as a wholesaler sees the wholesale price at any quantity. Anyone else gets it once they reach your minimum, counted across all colours and sizes of that item. You can switch the second rule off.'],
      ['What happens if two people buy the last pieces at the same time?', 'Only one of them gets them. When a buyer checks out, their pieces are held for 15 minutes while they pay. Nobody else can buy held pieces, and if the buyer does not pay in time the pieces go back on sale.'],
      ['Do I need data at the shop to record a sale?', 'Not for long. The shop app we are building records sales offline and sends them when the network returns. Woriki already counts a sale that is sent twice only once, so a shaky connection cannot double-count.'],
      ['Does Woriki charge for WhatsApp orders?', 'No. Your store link and product links work in any WhatsApp chat, and logging WhatsApp orders from the dashboard is on the way. We do not charge per message.'],
    ],
  },
  {
    title: 'For buyers',
    items: [
      ['How do I pay?', 'By card or bank transfer in naira, on a secure payment page run by our payment provider, Bachs. Woriki never sees your card details.'],
      ['How do I know my order has left?', 'After you pay you get a tracking link. It shows when your order is packaged, when the waybill is sent, when it reaches the park and when it is delivered.'],
      ['I paid but my order says expired.', 'If the stock is still there, your order is filled. If it sold out in the meantime, the order is marked for a refund. Either way you can see it on your tracking link.'],
      ['Who do I contact about my goods?', 'The store you bought from handles the goods and the delivery. If you cannot reach them, email us with your order reference.'],
    ],
  },
];

export default function Faq() {
  return (
    <PageShell title="Questions, answered." kicker="FAQ">
      <div className="max-w-4xl grid gap-14">
        {groups.map((g) => (
          <section key={g.title}>
            <h2 className="text-2xl font-extrabold uppercase tracking-tight mb-6">{g.title}</h2>
            <div className="border-beam-t">
              {g.items.map(([q, a]) => (
                <details key={q} className="group border-b-2 border-black">
                  <summary className="flex justify-between items-center gap-4 py-4 px-2 cursor-pointer list-none font-bold uppercase hover:bg-white">
                    {q}
                    <span className="font-tech text-xl leading-none group-open:rotate-45 transition-transform shrink-0" aria-hidden>+</span>
                  </summary>
                  <p className="px-2 pb-5 leading-relaxed opacity-80 max-w-[65ch]">{a}</p>
                </details>
              ))}
            </div>
          </section>
        ))}
        <p className="opacity-80">
          Something else? Email <a className="font-bold underline" href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a> or see the{' '}
          <Link to="/contact" className="font-bold underline">contact page</Link>.
        </p>
      </div>
    </PageShell>
  );
}
