import { Lock, MessageCircle, Package, Receipt } from 'lucide-react';
import PageShell from '../components/PageShell';
import TrackForm from '../components/TrackForm';
import { useSiteLang } from '../lib/siteLang';

const where: [typeof Package, string, string][] = [
  [Receipt, 'On your receipt', 'Printed or emailed after you paid, at the top.'],
  [MessageCircle, 'In the store’s message', 'WhatsApp or email from the store, with your tracking link.'],
  [Package, 'On the parcel', 'Packing slips from Woriki stores carry the number and a QR code.'],
];

/** /track — any Woriki order, from any store, with just the order number. */
export default function TrackPage() {
  const { t } = useSiteLang();
  return (
    <PageShell title="Where is my order?" kicker="Track an order">
      <div className="grid lg:grid-cols-[1fr_1.3fr] gap-10 lg:gap-16 items-start">
        <div className="grid gap-6 content-start">
          <p className="text-lg lg:text-xl leading-relaxed max-w-[48ch]">{t('Type the order number from any Woriki store. It starts with')} <b className="font-tech">WRK-</b>.</p>
          <ul className="border-beam divide-y-2 divide-black">
            {where.map(([Icon, title, d]) => (
              <li key={title} className="p-4 flex gap-4"><Icon className="w-5 h-5 shrink-0 text-signal mt-0.5" /><span><b className="block uppercase text-sm">{t(title)}</b><span className="text-sm opacity-75">{t(d)}</span></span></li>
            ))}
          </ul>
          <p className="font-tech text-[10px] uppercase opacity-60 flex items-center gap-2"><Lock className="w-3.5 h-3.5" /> {t('Your name, phone and address are never shown here.')}</p>
        </div>
        <div className="border-beam p-5 sm:p-8"><TrackForm site /></div>
      </div>
    </PageShell>
  );
}
