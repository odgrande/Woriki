import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, Download, ExternalLink, MapPin, Package, Printer, RefreshCw, Truck } from 'lucide-react';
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
  { key: 'paid', label: 'Paid' }, { key: 'packaged', label: 'Packed' }, { key: 'dispatched', label: 'On the way' },
  { key: 'arrived', label: 'Nearly there' }, { key: 'delivered', label: 'Delivered' },
];
const HEADLINE: Record<string, string> = {
  pending_payment: 'Waiting for your payment', paid: 'Paid · packing soon', packaged: 'Packed and ready', dispatched: 'On the way to you',
  arrived: 'Nearly there', delivered: 'Delivered', expired: 'Payment time ran out', cancelled: 'Order cancelled', refund_due: 'Refund on the way', refunded: 'Refunded',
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

  // Map: real courier positions when we have them, else the city and the step.
  const map = useMemo(() => {
    const from = t.ship_from ?? placeOf(t.merchant_area, 'Lagos');
    const to = t.ship_to ?? placeOf(t.delivery?.city, t.delivery?.state);
    if (!from) return null;
    const exact = !!t.last_location;
    const now = t.last_location ?? (to && PROGRESS[t.status] !== undefined ? along(from, to, PROGRESS[t.status]) : null);
    return {
      from: { ...from, label: t.merchant, detail: t.merchant_area ?? undefined },
      to: to ? { ...to, label: pickup ? 'Pickup point' : 'Your delivery', detail: [t.delivery?.city, t.delivery?.state].filter(Boolean).join(', ') } : null,
      now: now && t.status !== 'delivered' && t.status !== 'pending_payment' ? { ...now, label: t.last_location?.label ?? HEADLINE[t.status] ?? 'Your order', detail: t.last_location?.at ? when(t.last_location.at) : undefined } : null,
      exact,
    };
  }, [t, pickup]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 grid gap-8">
      <div className="no-print grid gap-3">
        <p className="text-sm text-neutral-500">Order {t.reference}</p>
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">{t.customer_first_name ? `${t.customer_first_name}, ` : ''}{(HEADLINE[t.status] ?? t.status).toLowerCase()}</h1>
        {t.eta && t.status !== 'delivered' && <p className="text-neutral-600">Expected {new Date(t.eta).toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long' })}</p>}
        {t.payment_url && <a href={t.payment_url} className="justify-self-start bg-[var(--accent)] text-white px-6 py-3 font-semibold">Pay now · {naira(t.subtotal_kobo)}</a>}
      </div>

      {at >= 0 && (
        <ol className="no-print grid grid-cols-5 gap-2" aria-label="Progress">
          {STEPS.map((s, i) => (
            <li key={s.key} className="grid gap-2">
              <span className={`h-1.5 rounded-full ${i <= at ? 'bg-[var(--accent)]' : 'bg-neutral-200'}`} />
              <span className={`text-xs ${i === at ? 'font-semibold' : 'text-neutral-500'}`}>{s.label}</span>
            </li>
          ))}
        </ol>
      )}

      {map && t.status !== 'pending_payment' && (
        <section className="no-print border border-neutral-200 overflow-hidden">
          <Suspense fallback={<div className="h-[320px] bg-neutral-100 grid place-items-center text-sm text-neutral-500">Loading map…</div>}>
            <TrackMap from={map.from} to={map.to} now={map.now} exact={map.exact} accent={design.accent} />
          </Suspense>
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs text-neutral-500 bg-neutral-50">
            <span className="flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" /> Updates by itself{updated ? ` · checked ${updated.toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })}` : ''}</span>
            {t.tracking_url && <a href={t.tracking_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 underline">Courier tracking <ExternalLink className="w-3 h-3" /></a>}
          </div>
        </section>
      )}

      <div className="no-print grid lg:grid-cols-[1.2fr_1fr] gap-8">
        <section className="grid gap-4 content-start">
          <h2 className="font-semibold">History</h2>
          <ol className="grid gap-4 border-l-2 border-neutral-200 pl-5">
            {[...t.events].reverse().map((e, i) => (
              <li key={i} className="relative">
                <span className={`absolute -left-[27px] top-1 w-3 h-3 rounded-full ${i === 0 ? 'bg-[var(--accent)]' : 'bg-neutral-300'}`} />
                <p className="text-sm font-medium">{e.note ?? HEADLINE[e.status] ?? e.status}</p>
                <p className="text-xs text-neutral-500">{when(e.at)}{e.courier ? ` · ${e.courier}` : ''}{e.waybill_number ? ` · waybill ${e.waybill_number}` : ''}</p>
              </li>
            ))}
          </ol>
        </section>
        <section className="grid gap-4 content-start">
          <div className="bg-neutral-50 p-5 grid gap-3 text-sm">
            <p className="flex items-center gap-2 font-semibold">{pickup ? <MapPin className="w-4 h-4" /> : <Truck className="w-4 h-4" />} {pickup ? `Collect from ${t.delivery?.pickup ?? t.merchant}` : `Delivery to ${[t.delivery?.city, t.delivery?.state].filter(Boolean).join(', ') || 'you'}`}</p>
            {waybill && <p>Courier: <b>{waybill.courier ?? 'courier'}</b> · Waybill <b className="tabular-nums">{waybill.waybill_number}</b></p>}
          </div>
          <ul className="divide-y divide-neutral-100 border-y border-neutral-200">
            {t.items.map((i, k) => (
              <li key={k} className="flex items-center gap-3 py-3 text-sm">
                <span className="w-12 h-12 bg-neutral-100 shrink-0 overflow-hidden">{i.image_path && <img src={imageUrl(i.image_path)!} alt="" className="w-full h-full object-contain" />}</span>
                <span className="flex-1 min-w-0"><span className="block font-medium truncate">{i.name}</span><span className="text-neutral-500">{i.label} · × {i.quantity}</span></span>
                <span className="tabular-nums">{naira(i.unit_price_kobo * i.quantity)}</span>
              </li>
            ))}
          </ul>
          <p className="flex justify-between font-semibold"><span>Total</span><span className="tabular-nums">{naira(t.subtotal_kobo)}</span></p>
          {t.status !== 'pending_payment' && (
            <div className="flex flex-wrap gap-2">
              <button onClick={() => setPrinting(true)} className="flex items-center gap-2 border border-neutral-900 px-4 py-2.5 text-sm font-medium hover:bg-neutral-900 hover:text-white"><Download className="w-4 h-4" /> Receipt (PDF)</button>
              <button onClick={() => setPrinting(true)} className="flex items-center gap-2 border border-neutral-300 px-4 py-2.5 text-sm hover:border-neutral-900"><Printer className="w-4 h-4" /> Print</button>
            </div>
          )}
          <Link to={`${base}/`} className="text-sm underline underline-offset-4 text-neutral-600">Continue shopping</Link>
          {/* A quiet invitation: every buyer could be a seller. */}
          <a href="https://woriki.pages.dev/?ref=track" target="_blank" rel="noreferrer" className="mt-2 flex items-center justify-between gap-3 border border-neutral-200 px-4 py-3 text-xs text-neutral-600 hover:border-neutral-900">
            <span><b className="text-neutral-900">Sell online too?</b> Get a free store like this one, with live stock and tracking.</span>
            <span className="shrink-0 font-semibold text-neutral-900">Woriki →</span>
          </a>
        </section>
      </div>
      {printing && <div className="print-doc"><Receipt data={t} format="a4" /></div>}
    </div>
  );
}

/** /s/:slug/track — anyone with an order number can find their order. */
export function TrackLookup() {
  const { slug, head } = useStore();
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
  const field = 'w-full border border-neutral-300 px-4 py-3 outline-none focus:border-neutral-900';
  return (
    <div className="max-w-md mx-auto px-4 py-16 grid gap-6">
      <div className="text-center grid gap-2">
        <Package className="w-10 h-10 mx-auto text-[var(--accent)]" />
        <h1 className="text-3xl font-bold tracking-tight">Track your order</h1>
        <p className="text-neutral-600">Your order number is in your receipt, email or WhatsApp message.</p>
      </div>
      <form onSubmit={find} className="grid gap-3">
        <input name="ref" required placeholder="Order number, e.g. WRK-1A2B3C4D" autoCapitalize="characters" className={`${field} uppercase`} />
        <input name="last4" required inputMode="numeric" maxLength={4} pattern="[0-9]{4}" placeholder="Last 4 digits of your phone" className={field} />
        <button disabled={busy} className="bg-neutral-900 text-white py-3.5 font-medium disabled:opacity-60">{busy ? 'Looking…' : 'Track'}</button>
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      </form>
      <p className="text-xs text-neutral-500 text-center flex items-center justify-center gap-1.5"><Check className="w-3.5 h-3.5" /> {head?.name} orders only. Your details stay private.</p>
      <input type="hidden" value={slug} readOnly />
    </div>
  );
}
