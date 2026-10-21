import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useStore } from './context';
import { useT } from '../../lib/i18n';

/** The store's shipping, returns and privacy, in plain words: its own text where it wrote one. */
export default function StorePolicies() {
  const { head, design } = useStore();
  const { t } = useT();
  const { hash } = useLocation();
  const name = head?.name ?? 'This store';
  const pickups = (head?.locations ?? []).filter((l) => l.pickup);
  useEffect(() => { if (head) document.title = `Shipping, returns & privacy · ${head.name}`; }, [head]);
  useEffect(() => { if (hash) setTimeout(() => document.querySelector(hash)?.scrollIntoView({ block: 'start' }), 50); }, [hash]);

  const shipping = design.shipping
    ? [design.shipping]
    : [`${name} packs paid orders, usually within one working day, and sends them by courier or park waybill. Lagos usually takes 1 to 3 working days; other states 2 to 7.`,
       'The delivery fee is confirmed with you before your order is sent, unless you paid it at checkout. Your tracking page shows every step, with the courier and waybill once there is one.'];
  const returns = design.returns
    ? [design.returns]
    : ['Faulty, damaged or wrong items: tell us within 7 days of delivery, with a photo, and we replace or refund them, and pay the delivery back.',
       'Change of mind: ask us within 3 days. Unused items in their packaging may be accepted; you pay the delivery back.'];

  const sections: { id: string; h: string; p: string[] }[] = [
    { id: 'shipping', h: 'Shipping & delivery', p: [...shipping, ...(pickups.length ? [`Free pickup: ${pickups.map((p) => `${p.name} (${p.area}${p.hours ? `, ${p.hours}` : ''})`).join('; ')}.`] : []), 'Digital products have no delivery: the download link appears on your tracking page the moment you pay.'] },
    { id: 'returns', h: 'Returns & refunds', p: [...returns, 'If an item sells out before your payment lands, you get a full refund automatically. Faulty, damaged or not-as-described items can always be returned under Nigerian consumer law.'] },
    { id: 'privacy', h: 'Your privacy', p: [`When you order, ${name} keeps your name, phone, email if you give it, and your delivery address, to send your order and tell you where it is. Your card details go to the payment provider; ${name} never sees them.`, 'This shop only stores what it needs on your device: your cart, your sign-in if you sign in, and that you closed the cookie notice. No advertising or tracking cookies.'] },
    { id: 'prices', h: 'Prices, stock and payment', p: ['Prices are in naira. Stock is live: when you check out, your items are held for a few minutes while you pay by card or bank transfer.'] },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 lg:py-14 grid lg:grid-cols-[220px_1fr] gap-8 lg:gap-14">
      <nav aria-label="On this page" className="lg:sticky lg:top-24 self-start flex lg:flex-col flex-wrap gap-2">
        {sections.map((s) => <a key={s.id} href={`#${s.id}`} className="border-2 border-black px-3 py-2 font-tech text-[10px] uppercase hover:bg-black hover:text-white">{t(s.h)}</a>)}
      </nav>
      <div className="grid gap-10 min-w-0">
        <div>
          <p className="label text-[11px] text-[var(--accent)] mb-2">{name}</p>
          <h1 className="text-4xl sm:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Shipping, returns & privacy')}</h1>
        </div>
        {sections.map((s) => (
          <section key={s.id} id={s.id} className="grid gap-3 scroll-mt-24 border-t-2 border-black pt-6 max-w-[72ch]">
            <h2 className="text-xl font-extrabold uppercase tracking-tight">{t(s.h)}</h2>
            {s.p.map((t, i) => <p key={i} className="leading-relaxed opacity-90 whitespace-pre-line">{t}</p>)}
          </section>
        ))}
        <p className="font-tech text-[10px] uppercase opacity-60 border-t-2 border-black pt-6">
          This store runs on Woriki. <a href="https://woriki.pages.dev/shipping" target="_blank" rel="noreferrer" className="underline">Woriki shipping policy</a> · <a href="https://woriki.pages.dev/refunds" target="_blank" rel="noreferrer" className="underline">Woriki refunds policy</a> · <a href="https://woriki.pages.dev/privacy" target="_blank" rel="noreferrer" className="underline">Platform privacy</a> · <a href="https://woriki.pages.dev/terms" target="_blank" rel="noreferrer" className="underline">Platform terms</a>
        </p>
      </div>
    </div>
  );
}
