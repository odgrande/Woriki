import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Wordmark } from '../components/Logo';
import { naira } from '../lib/money';
import { supabase } from '../lib/supabase';

type Tracking = {
  reference: string; merchant: string; merchant_slug: string; status: string; customer_first_name: string;
  subtotal_kobo: number; hold_expires_at: string | null; payment_url: string | null;
  items: { name: string; label: string; quantity: number; unit_price_kobo: number; price_tier: string }[];
  events: { status: string; at: string; note: string | null; courier: string | null; waybill_number: string | null }[];
};

const steps = [
  { key: 'paid', label: 'Paid' },
  { key: 'packaged', label: 'Packaged' },
  { key: 'dispatched', label: 'Waybill sent' },
  { key: 'arrived', label: 'At the park' },
  { key: 'delivered', label: 'Delivered' },
];

const headline: Record<string, string> = {
  pending_payment: 'Waiting for your payment',
  paid: 'Paid. Packing soon.',
  packaged: 'Packed and ready',
  dispatched: 'On the way',
  arrived: 'At the park',
  delivered: 'Delivered',
  expired: 'Payment time ran out',
  cancelled: 'Order cancelled',
  refund_due: 'Refund on the way',
  refunded: 'Refunded',
};

const when = (iso: string) => new Date(iso).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function Track() {
  const { token = '' } = useParams();
  const [t, setT] = useState<Tracking | null | undefined>(undefined);

  useEffect(() => {
    if (!supabase) { setT(null); return; }
    let stop = false;
    const load = () => supabase!.rpc('order_tracking', { p_tracking_token: token }).then(({ data }) => { if (!stop) setT((data as Tracking) ?? null); });
    load();
    // A payment confirmation can land a few seconds after Bachs redirects back.
    const id = window.setInterval(load, 8000);
    return () => { stop = true; window.clearInterval(id); };
  }, [token]);

  if (t === undefined) return <Shell><p className="font-tech text-xs uppercase">Finding your order…</p></Shell>;
  if (t === null) return <Shell><p>We could not find that order. Check the link from your message.</p></Shell>;

  const at = steps.findIndex((s) => s.key === t.status);
  const done = (i: number) => at >= 0 && i <= at;
  const waybill = [...t.events].reverse().find((e) => e.waybill_number);

  return (
    <Shell>
      <p className="label text-signal mb-2">{t.merchant} · {t.reference}</p>
      <h1 className="text-4xl sm:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-6">
        {t.customer_first_name}, {headline[t.status]?.toLowerCase() ?? t.status}
      </h1>

      {t.payment_url && (
        <a href={t.payment_url} className="block bg-signal text-white text-center py-4 font-bold uppercase mb-6 hover:bg-black">
          Pay {naira(t.subtotal_kobo)} now
        </a>
      )}

      <ol className="grid grid-cols-5 gap-1 mb-8" aria-label="Delivery progress">
        {steps.map((s, i) => (
          <li key={s.key} className="grid gap-1">
            <span className={`h-3 ${done(i) ? 'bg-signal' : 'bg-black/15'}`} />
            <span className={`font-tech text-[9px] sm:text-[10px] uppercase ${i === at ? 'font-bold' : 'opacity-60'}`}>{s.label}</span>
          </li>
        ))}
      </ol>

      {waybill && (
        <div className="border-beam bg-white p-4 mb-6 font-tech text-xs uppercase flex justify-between gap-3 flex-wrap">
          <span>Waybill <b>{waybill.waybill_number}</b></span>
          {waybill.courier && <span>{waybill.courier}</span>}
        </div>
      )}

      <section className="border-beam bg-white mb-6">
        <h2 className="label px-4 py-3 border-beam-b">Items</h2>
        <ul className="divide-y divide-black/10">
          {t.items.map((i) => (
            <li key={i.name + i.label} className="px-4 py-3 flex justify-between gap-3 text-sm">
              <span>{i.quantity} × {i.name} <span className="opacity-60">· {i.label}</span></span>
              <span className="font-tech [font-variant-numeric:tabular-nums]">{naira(i.quantity * i.unit_price_kobo)}</span>
            </li>
          ))}
        </ul>
        <div className="px-4 py-3 border-beam-t flex justify-between font-bold uppercase">
          <span>Total</span><span className="[font-variant-numeric:tabular-nums]">{naira(t.subtotal_kobo)}</span>
        </div>
      </section>

      <section>
        <h2 className="label mb-3">History</h2>
        <ul className="font-tech text-xs uppercase space-y-2">
          {[...t.events].reverse().map((e, i) => (
            <li key={i} className="flex gap-4"><span className="opacity-60 w-24 sm:w-28 shrink-0">{when(e.at)}</span><span className="min-w-0 [overflow-wrap:anywhere]">{headline[e.status] ?? e.status}{e.note ? ` · ${e.note}` : ''}</span></li>
          ))}
        </ul>
      </section>

      <Link to={`/s/${t.merchant_slug}`} className="inline-block mt-8 label underline">Back to {t.merchant}</Link>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-beam-b px-4 lg:px-6 h-16 flex items-center"><Link to="/" aria-label="Woriki"><Wordmark className="h-8 w-auto" /></Link></header>
      <main className="max-w-2xl mx-auto px-4 py-10">{children}</main>
    </div>
  );
}
