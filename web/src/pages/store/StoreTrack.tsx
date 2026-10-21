import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Download, ExternalLink, MapPin, Printer, RefreshCw, Truck } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { naira } from '../../lib/money';
import { along, placeOf, PROGRESS } from '../../lib/places';
import StoreLayout, { Plain } from './StoreLayout';
import { imageUrl, useStore } from './context';
import { isWorikiHost } from '../../lib/domain';
import Receipt, { type ReceiptData } from '../../components/Receipt';

const TrackMap = lazy(() => import('../../components/TrackMap'));

export type Tracking = ReceiptData & {
  merchant_slug: string; merchant_area: string | null; status: string; customer_first_name: string;
  hold_expires_at: string | null; payment_url: string | null;
  delivery: { method: 'delivery' | 'pickup'; city?: string; state?: string; pickup?: string } | null;
  tracking_url: string | null; eta: string | null;
  ship_from: { lat: number; lng: number; label?: string } | null; ship_to: { lat: number; lng: number; label?: string } | null;
  last_location: { lat: number; lng: number; label?: string; at?: string } | null;
  events: { status: string; at: string; note: string | null; courier: string | null; waybill_number: string | null }[];
};

const STEPS = [
  { key: 'paid', label: 'Paid' }, { key: 'packaged', label: 'Packaged' }, { key: 'dispatched', label: 'Waybill sent' },
  { key: 'arrived', label: 'At the park' }, { key: 'delivered', label: 'Delivered' },
];
const HEADLINE: Record<string, string> = {
  pending_payment: 'Waiting for your payment', paid: 'Paid. Packing soon.', packaged: 'Packed and ready', dispatched: 'On the way',
  arrived: 'At the park', delivered: 'Delivered', expired: 'Payment time ran out', cancelled: 'Order cancelled', refund_due: 'Refund on the way', refunded: 'Refunded',
};
const when = (iso: string) => new Date(iso).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** /t/:token — the buyer's tracking link, shown inside the store it came from. */
export function TrackByToken() {
  const { token = '' } = useParams();
  const [t, setT] = useState<Tracking | null | undefined>(undefined);
  const [updated, setUpdated] = useState<Date | null>(null);
  useEffect(() => {
    if (!supabase) { setT(null); return; }
    let stop = false;
    const load = () => supabase!.rpc('order_tracking', { p_tracking_token: token }).then(({ data }) => {
      if (stop) return;
      setT(data ? { ...(data as Tracking), tracking_token: token } : null); setUpdated(new Date());
    });
    load();
    // Live: a payment or courier update shows up on its own.
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, 20_000);
    return () => { stop = true; window.clearInterval(id); };
  }, [token]);
  if (t === undefined) return <Plain title="Finding your order…" body="One moment." />;
  if (t === null) return <Plain title="Order not found" body="Check the link from your message or email." />;
  // On a store's own domain its pages sit at the root.
  const base = isWorikiHost(window.location.hostname) ? `/s/${t.merchant_slug}` : '';
  return <StoreLayout slug={t.merchant_slug} base={base} allowClosed><TrackView t={t} updated={updated} /></StoreLayout>;
}

function TrackView({ t, updated }: { t: Tracking; updated: Date | null }) {
  const { design, base } = useStore();
  const [printing, setPrinting] = useState(false);
  useEffect(() => { document.title = `${HEADLINE[t.status] ?? 'Your order'} · ${t.reference}`; }, [t.status, t.reference]);
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 50);
    return () => window.removeEventListener('afterprint', done);
  }, [printing]);

  const at = STEPS.findIndex((s) => s.key === t.status);
  const waybill = [...t.events].reverse().find((e) => e.waybill_number);
  const pickup = t.delivery?.method === 'pickup';
  const where = [t.delivery?.city, t.delivery?.state].filter(Boolean).join(', ');

  // Map: real courier positions when we have them, else the city and the step.
  const map = useMemo(() => {
    const from = t.ship_from ?? placeOf(t.merchant_area, 'Lagos');
    const to = t.ship_to ?? placeOf(t.delivery?.city, t.delivery?.state);
    if (!from) return null;
    const exact = !!t.last_location;
    const now = t.last_location ?? (to && PROGRESS[t.status] !== undefined ? along(from, to, PROGRESS[t.status]) : null);
    return {
      from: { ...from, label: t.merchant, detail: t.merchant_area ?? undefined },
      to: to ? { ...to, label: pickup ? 'Pickup point' : 'Your delivery', detail: where } : null,
      now: now && t.status !== 'delivered' && t.status !== 'pending_payment' ? { ...now, label: t.last_location?.label ?? HEADLINE[t.status] ?? 'Your order', detail: t.last_location?.at ? when(t.last_location.at) : undefined } : null,
      exact,
    };
  }, [t, pickup, where]);

  return (
    <div className="max-w-2xl mx-auto px-4 py-10">
      <div className="no-print">
        <p className="label text-[var(--accent)] mb-2">{t.merchant} · {t.reference}</p>
        <h1 className="text-4xl sm:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-6">
          {t.customer_first_name ? `${t.customer_first_name}, ` : ''}{(HEADLINE[t.status] ?? t.status).toLowerCase()}
        </h1>

        {t.payment_url && (
          <a href={t.payment_url} className="block bg-[var(--accent)] text-white text-center py-4 font-bold uppercase mb-6 hover:bg-black">
            Pay {naira(t.subtotal_kobo)} now
          </a>
        )}

        <ol className="grid grid-cols-5 gap-1 mb-3" aria-label="Delivery progress">
          {STEPS.map((s, i) => (
            <li key={s.key} className="grid gap-1">
              <span className={`h-3 ${at >= 0 && i <= at ? 'bg-[var(--accent)]' : 'bg-black/15'}`} />
              <span className={`font-tech text-[9px] sm:text-[10px] uppercase ${i === at ? 'font-bold' : 'opacity-60'}`}>{s.label}</span>
            </li>
          ))}
        </ol>
        <p className="font-tech text-[10px] uppercase opacity-60 flex items-center gap-1.5 mb-8">
          <RefreshCw className="w-3 h-3" /> Updates by itself{updated ? ` · checked ${updated.toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })}` : ''}
          {t.eta && t.status !== 'delivered' && <> · expected {new Date(t.eta).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' })}</>}
        </p>

        {(t.delivery || waybill) && (
          <div className="border-beam bg-white mb-6 font-tech text-xs uppercase divide-y-2 divide-black">
            {t.delivery && (
              <p className="p-4 flex items-center gap-2">
                {pickup ? <MapPin className="w-4 h-4 shrink-0" /> : <Truck className="w-4 h-4 shrink-0" />}
                {pickup ? <>Collect from <b>{t.delivery.pickup ?? t.merchant}</b></> : <>Delivery to <b>{where || 'you'}</b></>}
              </p>
            )}
            {waybill && (
              <p className="p-4 flex justify-between gap-3 flex-wrap">
                <span>Waybill <b>{waybill.waybill_number}</b></span>
                <span className="flex items-center gap-3">
                  {waybill.courier && <span>{waybill.courier}</span>}
                  {t.tracking_url && <a href={t.tracking_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 underline">Courier page <ExternalLink className="w-3 h-3" /></a>}
                </span>
              </p>
            )}
          </div>
        )}

        <section className="border-beam bg-white mb-6">
          <h2 className="label px-4 py-3 border-beam-b">Items</h2>
          <ul className="divide-y divide-black/10">
            {t.items.map((i, k) => (
              <li key={k} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-3 min-w-0">
                  {i.image_path && <img src={imageUrl(i.image_path)!} alt="" className="w-10 h-10 object-contain border-2 border-black bg-white shrink-0" />}
                  <span className="min-w-0">{i.quantity} × {i.name}{i.label && <span className="opacity-60"> · {i.label}</span>}</span>
                </span>
                <span className="font-tech [font-variant-numeric:tabular-nums] shrink-0">{naira(i.quantity * i.unit_price_kobo)}</span>
              </li>
            ))}
          </ul>
          <div className="px-4 py-3 border-beam-t flex justify-between font-bold uppercase">
            <span>Total</span><span className="[font-variant-numeric:tabular-nums]">{naira(t.subtotal_kobo)}</span>
          </div>
        </section>

        {map && t.status !== 'pending_payment' && (
          <section className="border-beam bg-white mb-6 overflow-hidden">
            <h2 className="label px-4 py-3 border-beam-b">Where it is</h2>
            <Suspense fallback={<div className="h-[320px] grid place-items-center font-tech text-xs uppercase opacity-60">Loading map…</div>}>
              <TrackMap from={map.from} to={map.to} now={map.now} exact={map.exact} accent={design.accent} />
            </Suspense>
          </section>
        )}

        {t.status !== 'pending_payment' && (
          <div className="flex flex-wrap gap-2 mb-8">
            <button onClick={() => setPrinting(true)} className="flex items-center gap-2 border-beam bg-white px-4 py-2.5 label text-[11px] hover:bg-black hover:text-white"><Download className="w-4 h-4" /> Receipt (PDF)</button>
            <button onClick={() => setPrinting(true)} className="flex items-center gap-2 border-beam bg-white px-4 py-2.5 label text-[11px] hover:bg-black hover:text-white"><Printer className="w-4 h-4" /> Print</button>
          </div>
        )}

        <section>
          <h2 className="label mb-3">History</h2>
          <ul className="font-tech text-xs uppercase space-y-2">
            {[...t.events].sort((x, y) => Date.parse(y.at) - Date.parse(x.at)).map((e, i) => (
              <li key={i} className="flex gap-4">
                <span className="opacity-60 w-24 sm:w-28 shrink-0">{when(e.at)}</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{HEADLINE[e.status] ?? e.status}{e.note ? ` · ${e.note}` : ''}{e.waybill_number && !e.note?.includes(e.waybill_number) ? ` · waybill ${e.waybill_number}` : ''}</span>
              </li>
            ))}
          </ul>
        </section>

        <Link to={`${base}/`} className="inline-block mt-8 label underline">Back to {t.merchant}</Link>

        {/* A quiet invitation: every buyer could be a seller. */}
        <a href="https://woriki.pages.dev/?ref=track" target="_blank" rel="noreferrer" className="mt-10 flex items-center justify-between gap-3 border-beam px-4 py-3 font-tech text-[10px] uppercase opacity-70 hover:opacity-100">
          <span>Sell online too? Get a free store like this one.</span>
          <span className="shrink-0 font-bold">Woriki →</span>
        </a>
      </div>
      {printing && <div className="print-doc"><Receipt data={t} format="a4" /></div>}
    </div>
  );
}

/** /s/:slug/track — anyone with an order number can find their order. */
export function TrackLookup() {
  const { head } = useStore();
  const navigate = useNavigate();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (head) document.title = `Track an order · ${head.name}`; }, [head]);
  async function find(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!supabase) return;
    const d = new FormData(e.currentTarget);
    setBusy(true); setErr(null);
    const { data, error } = await supabase.rpc('track_lookup', { p_reference: String(d.get('ref') ?? ''), p_phone_last4: String(d.get('last4') ?? '') });
    setBusy(false);
    if (error) setErr(error.message.includes('too_many') ? 'Too many tries. Wait an hour, or use the link in your message.' : 'Check the order number: it looks like WRK-1A2B3C4D.');
    else if (!data) setErr('No order matches that number and phone. Check both and try again.');
    else navigate(`/t/${data as string}`);
  }
  const field = 'w-full border-beam bg-white px-4 py-3 outline-none focus:border-[var(--accent)]';
  return (
    <div className="max-w-2xl mx-auto px-4 py-10">
      <p className="label text-[var(--accent)] mb-2">{head?.name} · Tracking</p>
      <h1 className="text-4xl sm:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-4">Where is my order?</h1>
      <p className="opacity-70 mb-8">Your order number is on your receipt, email or WhatsApp message.</p>
      <form onSubmit={find} className="grid gap-3 max-w-md">
        <label className="grid gap-1"><span className="label text-[11px]">Order number</span>
          <input name="ref" required placeholder="WRK-1A2B3C4D" autoCapitalize="characters" className={`${field} uppercase font-tech`} /></label>
        <label className="grid gap-1"><span className="label text-[11px]">Last 4 digits of your phone</span>
          <input name="last4" required inputMode="numeric" maxLength={4} pattern="[0-9]{4}" placeholder="4567" className={`${field} font-tech`} /></label>
        <button disabled={busy} className="bg-black text-white py-4 font-bold uppercase hover:bg-[var(--accent)] disabled:opacity-60 mt-1">{busy ? 'Looking…' : 'Track my order'}</button>
        {err && <p role="alert" className="font-tech text-xs uppercase text-[var(--accent)]">{err}</p>}
      </form>
      <p className="font-tech text-[10px] uppercase opacity-60 mt-6">{head?.name} orders only. Your details stay private.</p>
    </div>
  );
}
