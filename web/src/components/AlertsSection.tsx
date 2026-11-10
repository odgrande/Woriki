import { Link } from 'react-router-dom';
import { ArrowRight, BellRing } from 'lucide-react';
import { AppIcon } from './Logo';
import { START_URL } from './SiteHeader';
import { useSiteLang } from '../lib/siteLang';

// Phone alerts, on the home page and /start: the lock screen a seller (and a
// Pro store's buyer) sees. The alert words are the real ones Woriki sends.
const alerts: { when: string; title: string; body: string; pro?: boolean; buyer?: boolean }[] = [
  { when: 'now', title: 'New paid order · ₦72,000', body: 'Ada paid for WRK-48213. Pack it and mark it packed.' },
  { when: '9 min ago', title: 'Running low: Gold earrings', body: '3 left across your website, WhatsApp and stall.', pro: true },
  { when: 'Buyer’s phone', title: 'Your order is on the way', body: 'WRK-48213 from Mama Bisi Beads. Waybill GIG-48213 · GIG Logistics.', pro: true, buyer: true },
];

export default function AlertsSection({ compact = false }: { compact?: boolean }) {
  const { t } = useSiteLang();
  return (
    <section data-x="alerts" className="border-beam-b bg-rebar text-concrete grid lg:grid-cols-[1.1fr_1fr]" aria-labelledby="alerts-title">
      <div className={`px-6 lg:px-12 ${compact ? 'py-12' : 'py-14 lg:py-20'} grid gap-5 content-center`}>
        <p className="label text-signal flex items-center gap-2"><BellRing className="w-4 h-4" /> {t('Phone alerts · free')}</p>
        <h2 id="alerts-title" className="text-4xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Never miss an order.')}</h2>
        <p className="text-lg leading-relaxed opacity-85 max-w-xl">{t('Your phone pops up the moment an order comes in, like a WhatsApp message, even with Woriki closed. Free on every plan, with no app to install.')}</p>
        <ul className="grid gap-2 text-sm max-w-xl">
          <li className="flex gap-2"><span className="text-sm text-signal font-bold">✓</span>{t('New orders, the second they are paid or sent on WhatsApp')}</li>
          <li className="flex gap-2"><span className="text-sm text-signal font-bold">✓</span><span>{t('Low stock, wholesaler requests, buyer replies and your staff’s phones')} <span className="bg-concrete text-black font-tech text-[9px] px-1.5 py-0.5 align-middle">Pro</span></span></li>
          <li className="flex gap-2"><span className="text-sm text-signal font-bold">✓</span><span>{t('Your buyers get alerts too: paid, packed, on the way, delivered')} <span className="bg-concrete text-black font-tech text-[9px] px-1.5 py-0.5 align-middle">Pro</span></span></li>
        </ul>
        <Link to={START_URL} className="justify-self-start mt-2 flex items-center gap-3 bg-signal text-white px-7 py-4 font-bold uppercase hover:bg-white hover:text-black">{t('Start free')} <ArrowRight className="w-4 h-4" /></Link>
      </div>
      <div className="border-t-2 lg:border-t-0 lg:border-l-2 border-black/40 px-6 lg:px-12 py-12 grid place-items-center bg-black">
        <div data-x="phone" className="w-full max-w-[340px] border-[3px] border-concrete/80 rounded-[28px] p-4 pt-8 grid gap-3 bg-[#111]" aria-label={t('A phone with three Woriki alerts on it')} role="img">
          <p className="text-center text-5xl font-extrabold tracking-tight tabular-nums">10:42</p>
          <p className="text-center font-tech text-[10px] uppercase opacity-60 mb-3">{t('Friday · Balogun')}</p>
          {alerts.map((a, i) => (
            <div key={a.title} className="reveal-alert bg-concrete text-black border-2 border-black p-3 grid grid-cols-[auto_1fr] gap-3 items-start" style={{ animationDelay: `${0.2 + i * 0.35}s` }}>
              <AppIcon className="w-8" />
              <div className="min-w-0">
                <p className="flex justify-between gap-2 font-tech text-[9px] uppercase opacity-70"><span>Woriki{a.pro ? ' · Pro' : ''}</span><span>{t(a.when)}</span></p>
                <p className="font-bold text-sm leading-tight">{t(a.title)}</p>
                <p className="text-xs leading-snug opacity-80">{t(a.body)}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
