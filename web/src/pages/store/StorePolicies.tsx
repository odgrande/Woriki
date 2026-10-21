import { useEffect } from 'react';
import { useStore } from './context';

/** The store's own short privacy and buying terms, in plain words. */
export default function StorePolicies() {
  const { head } = useStore();
  const name = head?.name ?? 'This store';
  useEffect(() => { if (head) document.title = `Privacy & terms · ${head.name}`; }, [head]);
  const s = 'grid gap-2';
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-14 grid gap-8 text-neutral-700 leading-relaxed">
      <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-neutral-900">Privacy & terms</h1>
      <section className={s}>
        <h2 className="text-lg font-semibold text-neutral-900">What we keep</h2>
        <p>When you order, {name} keeps your name, phone, email if you give it, and your delivery address, to send your order and tell you where it is. Your card details go straight to the payment provider; {name} never sees them.</p>
      </section>
      <section className={s}>
        <h2 className="text-lg font-semibold text-neutral-900">Cookies and storage</h2>
        <p>This shop only stores what it needs to work on your device: your cart, your sign-in if you sign in, and that you closed the cookie notice. No advertising or tracking cookies.</p>
      </section>
      <section className={s}>
        <h2 className="text-lg font-semibold text-neutral-900">Prices, stock and payment</h2>
        <p>Prices are in naira. Stock is live: when you check out, your items are held for a few minutes while you pay. If an item sells out before your payment lands, you are refunded in full.</p>
      </section>
      <section className={s}>
        <h2 className="text-lg font-semibold text-neutral-900">Delivery and returns</h2>
        <p>Every order has a tracking page. For questions about your goods, delivery or a return, contact {name}{head?.whatsapp_phone ? ' on WhatsApp' : ''}; the store handles the goods and the delivery.</p>
      </section>
      <p className="text-sm text-neutral-500">This store runs on Woriki. <a href="https://woriki.pages.dev/privacy" target="_blank" rel="noreferrer" className="underline">Platform privacy policy</a> · <a href="https://woriki.pages.dev/terms" target="_blank" rel="noreferrer" className="underline">Platform terms</a></p>
    </div>
  );
}
