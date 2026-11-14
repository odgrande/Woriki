import { Suspense, useEffect, useMemo, useState } from 'react';
import { lazyPage } from '../../lib/lazy';
import { Link, useParams } from 'react-router-dom';
import { Bus, Clock, Download, ExternalLink, MapPin, Phone, Printer, RefreshCw, Truck, MessageCircle } from 'lucide-react';
import { buyer as supabase } from '../../lib/supabase';
import { naira } from '../../lib/money';
import { along, placeOf, PROGRESS } from '../../lib/places';
import StoreLayout, { Plain } from './StoreLayout';
import { imageUrl, useStore } from './context';
import { isWorikiHost } from '../../lib/domain';
import Receipt, { type ReceiptData } from '../../components/Receipt';
import { headlineFor, stepsFor, when } from '../../lib/tracking';
import TrackForm from '../../components/TrackForm';
import { useT } from '../../lib/i18n';
import { waLink } from '../../lib/whatsapp';
import PayBox from '../../components/PayBox';
import { mmss, useSecondsLeft } from '../../components/Countdown';
import { OrderPhoneAlerts } from '../../components/PhoneAlerts';
import { ReviewBox } from '../../components/BuyerReviews';

const TrackMap = lazyPage(() => import('../../components/TrackMap'));

export type Tracking = ReceiptData & {
  digital_only?: boolean;
  merchant_slug: string; merchant_area: string | null; status: string; customer_first_name: string;
  hold_expires_at: string | null; payment_url: string | null;
  /** Paid to the store directly (agreed on WhatsApp); merchant_whatsapp is set only then. */ direct?: boolean; merchant_whatsapp?: string | null;
  /** While it waits for a direct payment: the store's bank details, and when the buyer said they paid. */ pay_note?: string | null; pay_checked?: boolean; buyer_says_paid_at?: string | null;
  /** park: sent by bus to a motor park (park, the bus company the buyer likes). */
  delivery: { method: 'delivery' | 'pickup' | 'park'; city?: string; state?: string; pickup?: string; courier?: string; park?: string; company?: string } | null;
  /** Woriki Delivery: what the buyer paid for the courier, and goods + delivery. */
  delivery_fee_kobo?: number; total_kobo?: number;
  /** Bundles as sold; their pieces carry the bundle_id. */
  bundles?: { bundle_id: string | null; name: string; price_kobo: number; quantity: number }[];
  tracking_url: string | null; eta: string | null;
  ship_from: { lat: number; lng: number; label?: string } | null; ship_to: { lat: number; lng: number; label?: string } | null;
  last_location: { lat: number; lng: number; label?: string; at?: string } | null;
  /** photo_path: the waybill photo the store took when it sent the goods; driver_phone: who carries them. */
  events: { status: string; at: string; note: string | null; courier: string | null; waybill_number: string | null; photo_path?: string | null; driver_phone?: string | null }[];
};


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
    // Back on the page (from WhatsApp or the bank app): the newest step at once.
    const back = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', back);
    return () => { stop = true; window.clearInterval(id); document.removeEventListener('visibilitychange', back); };
  }, [token]);
  if (t === undefined) return <Plain title="Finding your order…" body="One moment." />;
  if (t === null) return <Plain title="Order not found" body="Check the link from your message or email." />;
  // On a store's own domain its pages sit at the root.
  const base = isWorikiHost(window.location.hostname) ? `/s/${t.merchant_slug}` : '';
  return <StoreLayout slug={t.merchant_slug} base={base} allowClosed><TrackView t={t} updated={updated} /></StoreLayout>;
}

function TrackView({ t, updated }: { t: Tracking; updated: Date | null }) {
  const { design, base } = useStore();
  const { t: tr } = useT();
  const [printing, setPrinting] = useState(false);
  // Placed while Woriki was in test mode: practice money, no real courier.
  const [isTest, setIsTest] = useState(false);
  useEffect(() => { supabase?.rpc('order_is_test', { p_tracking_token: t.tracking_token }).then(({ data }) => setIsTest(data === true)); }, [t.tracking_token]);
  useEffect(() => { document.title = `${HEADLINE[t.status] ?? 'Your order'} · ${t.reference}`; }, [t.status, t.reference]);
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 50);
    return () => window.removeEventListener('afterprint', done);
  }, [printing]);

  // Booked through a courier (Woriki Delivery or the store's own): door-to-door words.
  // A bus park order follows the park's steps (waybill, at the park); a courier's, the door's.
  const park = t.delivery?.method === 'park';
  const courier = !park && Boolean(t.tracking_url || t.delivery?.courier);
  const STEPS = stepsFor(courier);
  const HEADLINE = new Proxy({} as Record<string, string>, { get: (_o, k: string) => headlineFor(k, courier) });
  const at = STEPS.findIndex((s) => s.key === t.status);
  const waybill = [...t.events].reverse().find((e) => e.waybill_number || e.photo_path);
  const photo = waybill?.photo_path ? supabase?.storage.from('waybills').getPublicUrl(waybill.photo_path).data.publicUrl ?? null : null;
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
      to: to ? { ...to, label: pickup ? 'Pickup point' : park ? 'Bus park' : 'Your delivery', detail: park ? [t.delivery?.park, where].filter(Boolean).join(', ') : where } : null,
      now: now && t.status !== 'delivered' && t.status !== 'pending_payment' ? { ...now, label: t.last_location?.label ?? HEADLINE[t.status] ?? 'Your order', detail: t.last_location?.at ? when(t.last_location.at) : undefined } : null,
      exact,
    };
  }, [t, pickup, park, where]);

  return (
    <div className="max-w-2xl mx-auto px-4 py-10">
      <div className="no-print">
        {isTest && <p role="note" className="keep-light mb-4 bg-black text-white px-3 py-2 text-sm font-bold">{tr('Test order: no real money was paid and no real courier is sent.')}</p>}
        <p className="label text-[var(--accent)] mb-2">{t.merchant} · {t.reference}</p>
        <h1 className="text-4xl sm:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-6">
          {t.customer_first_name ? `${t.customer_first_name}, ` : ''}{tr(t.direct && t.status === 'pending_payment' ? 'Your order is with the store' : HEADLINE[t.status] ?? t.status).toLowerCase()}
        </h1>

        {t.direct && t.status === 'pending_payment' && (
          <div className="border-2 border-black p-4 mb-6 grid gap-3">
            <PayBox kind="order" token={t.tracking_token ?? ""} store={t.merchant} whatsapp={t.merchant_whatsapp ?? null} payNote={t.pay_note ?? null} checked={t.pay_checked}
              amountKobo={Number(t.total_kobo ?? t.subtotal_kobo)} reference={t.reference} buyer={t.customer_first_name} saidAt={t.buyer_says_paid_at} tr={tr} />
            <p className="text-xs opacity-80">{tr('Add any delivery fee {store} tells you.', { store: t.merchant })}</p>
            <p className="text-sm">{tr('{store} confirms your order and the delivery on WhatsApp and tells you how to pay them. Your pieces are held until {time}. You pay the store directly: Woriki does not take or hold this payment, and this page moves on when the store confirms it.', { store: t.merchant, time: t.hold_expires_at ? new Date(t.hold_expires_at).toLocaleString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '' })}</p>
            {t.merchant_whatsapp && <a href={waLink(t.merchant_whatsapp, tr('Hello {store}, about my order {ref}.', { store: t.merchant, ref: t.reference }))} target="_blank" rel="noreferrer" className="justify-self-start bg-[#25D366] text-black border-2 border-black px-5 h-11 font-bold uppercase text-sm flex items-center gap-2 hover:bg-black hover:text-white"><MessageCircle className="w-4 h-4" /> {tr('Message {store} on WhatsApp', { store: t.merchant })}</a>}
          </div>
        )}

        {t.payment_url && t.status === 'pending_payment' && <HoldCountdown until={t.hold_expires_at} url={t.payment_url} total={Number(t.total_kobo ?? t.subtotal_kobo)} />}

        <ol className="grid grid-cols-5 gap-1 mb-3" aria-label="Delivery progress">
          {STEPS.map((s, i) => (
            <li key={s.key} className="grid gap-1">
              <span className={`h-3 ${at >= 0 && i <= at ? 'bg-[var(--accent)]' : 'bg-black/15'}`} />
              <span className={`font-tech text-[9px] sm:text-[10px] uppercase ${i === at ? 'font-bold' : 'opacity-60'}`}>{tr(s.label)}</span>
            </li>
          ))}
        </ol>
        <p className="font-tech text-[10px] uppercase opacity-60 flex items-center gap-1.5 mb-8">
          <RefreshCw className="w-3 h-3" /> {tr('Updates by itself')}{updated ? ` · ${tr('checked {time}', { time: updated.toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' }) })}` : ''}
          {t.eta && t.status !== 'delivered' && <> · {tr('expected {date}', { date: new Date(t.eta).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' }) })}</>}
        </p>

        {supabase && t.tracking_token && !['delivered', 'cancelled', 'refunded', 'expired'].includes(t.status) && <OrderPhoneAlerts client={supabase} token={t.tracking_token} tr={tr} />}

        {supabase && t.tracking_token && t.status === 'delivered' && <ReviewBox client={supabase} token={t.tracking_token} tr={tr} />}

        {/* Digital items: the links, once paid. */}
        {t.items.some((i) => i.download_url) && (
          <section className="border-beam mb-6">
            <h2 className="label px-4 py-3 border-beam-b">{tr('Your downloads')}</h2>
            <ul className="divide-y-2 divide-black">
              {t.items.filter((i) => i.download_url).map((i, k) => (
                <li key={k} className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="font-bold uppercase text-sm min-w-0 truncate">{i.name}{i.label ? ` · ${i.label}` : ''}</span>
                  <a href={i.download_url!} target="_blank" rel="noreferrer noopener" className="shrink-0 bg-[var(--accent)] text-white px-4 h-10 grid place-items-center label text-[11px] hover:bg-black">{tr('Download')}</a>
                </li>
              ))}
            </ul>
            <p className="px-4 py-2 border-beam-t font-tech text-[10px] uppercase opacity-60">{tr('Keep this page: the link stays here.')}</p>
          </section>
        )}
        {!t.digital_only && (t.delivery || waybill) && (
          <div className="border-beam bg-concrete mb-6 font-tech text-xs uppercase divide-y-2 divide-black">
            {t.delivery && (
              <p className="p-4 flex items-center gap-2">
                {pickup ? <MapPin className="w-4 h-4 shrink-0" /> : park ? <Bus className="w-4 h-4 shrink-0" /> : <Truck className="w-4 h-4 shrink-0" />}
                {pickup ? <>{tr('Collect from')} <b>{t.delivery.pickup ?? t.merchant}</b></>
                  : park ? <span>{tr('By bus to')} <b>{[t.delivery.park, where].filter(Boolean).join(', ') || '—'}</b>{t.delivery.company ? <> · {t.delivery.company}</> : null}</span>
                  : <>{tr('Delivery to')} <b>{where || '—'}</b></>}
              </p>
            )}
            {waybill && (
              <div className="p-4 grid gap-3">
              <p className="flex justify-between gap-3 flex-wrap">
                <span>{waybill.waybill_number ? <>{tr('Waybill')} <b>{waybill.waybill_number}</b></> : tr('Sent')}</span>
                <span className="flex items-center gap-3">
                  {waybill.courier && <span>{waybill.courier}</span>}
                  {t.tracking_url && <a href={t.tracking_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 underline">{tr('Courier page')} <ExternalLink className="w-3 h-3" /></a>}
                </span>
              </p>
              {waybill.driver_phone && (
                <a href={`tel:${waybill.driver_phone}`} className="flex items-center justify-between gap-3 border-2 border-black px-3 h-12 normal-case hover:bg-black hover:text-white">
                  <span className="flex items-center gap-2"><Phone className="w-4 h-4" /> {tr('Call the driver')}</span><b className="[font-variant-numeric:tabular-nums]">{waybill.driver_phone}</b>
                </a>
              )}
              {photo && (
                <a href={photo} target="_blank" rel="noreferrer" className="grid gap-1">
                  <img src={photo} alt={tr('Waybill photo')} loading="lazy" className="w-full max-h-80 object-contain bg-black border-2 border-black" />
                  <span className="opacity-60">{tr('Waybill photo')} · {tr('tap to open')}</span>
                </a>
              )}
              </div>
            )}
          </div>
        )}

        <section className="border-beam bg-concrete mb-6">
          <h2 className="label px-4 py-3 border-beam-b">{tr('Items')}</h2>
          <ul className="divide-y divide-black/10">
            {(t.bundles ?? []).map((b, k) => (
              <li key={`b${k}`} className="px-4 py-3 flex items-start justify-between gap-3 text-sm">
                <span className="min-w-0">{b.quantity} × <b>{b.name}</b> <span className="font-tech text-[10px] uppercase opacity-60">· {tr('Bundle')}</span>
                  <span className="block text-xs opacity-60">{t.items.filter((i) => i.bundle_id && i.bundle_id === b.bundle_id).map((i) => `${Math.round(i.quantity / Math.max(b.quantity, 1))} × ${i.name}${i.label ? ` (${i.label})` : ''}`).join(', ')}</span></span>
                <span className="font-tech [font-variant-numeric:tabular-nums] shrink-0">{naira(b.quantity * Number(b.price_kobo))}</span>
              </li>
            ))}
            {t.items.filter((i) => !i.bundle_id || !(t.bundles ?? []).some((b) => b.bundle_id === i.bundle_id)).map((i, k) => (
              <li key={k} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-3 min-w-0">
                  {i.image_path && <img src={imageUrl(i.image_path)!} alt="" className="w-10 h-10 object-cover border-2 border-black bg-concrete shrink-0" />}
                  <span className="min-w-0">{i.quantity} × {i.name}{i.label && <span className="opacity-60"> · {i.label}</span>}</span>
                </span>
                <span className="font-tech [font-variant-numeric:tabular-nums] shrink-0">{naira(i.quantity * i.unit_price_kobo)}</span>
              </li>
            ))}
          </ul>
          {Number(t.delivery_fee_kobo ?? 0) > 0 && (
            <div className="px-4 py-2 border-beam-t flex justify-between text-sm">
              <span>{tr('Delivery')}{t.delivery?.courier ? ` · ${t.delivery.courier}` : ''}</span><span className="font-tech [font-variant-numeric:tabular-nums]">{naira(Number(t.delivery_fee_kobo))}</span>
            </div>
          )}
          <div className="px-4 py-3 border-beam-t flex justify-between font-bold uppercase">
            <span>{tr('Total')}</span><span className="[font-variant-numeric:tabular-nums]">{naira(Number(t.total_kobo ?? t.subtotal_kobo))}</span>
          </div>
        </section>

        {map && !t.digital_only && t.status !== 'pending_payment' && (
          <section className="border-beam bg-concrete mb-6 overflow-hidden">
            <h2 className="label px-4 py-3 border-beam-b">{tr('Where it is')}</h2>
            <Suspense fallback={<div className="h-[320px] grid place-items-center font-tech text-xs uppercase opacity-60">Loading map…</div>}>
              <TrackMap from={map.from} to={map.to} now={map.now} exact={map.exact} accent={design.accent} />
            </Suspense>
          </section>
        )}

        {t.status !== 'pending_payment' && (
          <div className="flex flex-wrap gap-2 mb-8">
            <button onClick={() => setPrinting(true)} className="flex items-center gap-2 border-beam bg-concrete px-4 py-2.5 label text-[11px] hover:bg-black hover:text-white"><Download className="w-4 h-4" /> {tr('Receipt (PDF)')}</button>
            <button onClick={() => setPrinting(true)} className="flex items-center gap-2 border-beam bg-concrete px-4 py-2.5 label text-[11px] hover:bg-black hover:text-white"><Printer className="w-4 h-4" /> {tr('Print')}</button>
          </div>
        )}

        <section>
          <h2 className="label mb-3">{tr('History')}</h2>
          <ul className="font-tech text-xs uppercase space-y-2">
            {[...t.events].sort((x, y) => Date.parse(y.at) - Date.parse(x.at)).map((e, i) => (
              <li key={i} className="flex gap-4">
                <span className="opacity-60 w-24 sm:w-28 shrink-0">{when(e.at)}</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{tr(HEADLINE[e.status] ?? e.status)}{e.note ? ` · ${e.note}` : ''}{e.waybill_number && !e.note?.includes(e.waybill_number) ? ` · waybill ${e.waybill_number}` : ''}</span>
              </li>
            ))}
          </ul>
        </section>

        <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 label">
          <Link to={`${base}/`} className="underline">{tr('Back to {store}', { store: t.merchant })}</Link>
          <Link to={`${base}/policies#returns`} className="underline">{tr('Problem with your order? Returns & refunds')}</Link>
        </div>

        {/* A quiet invitation: every buyer could be a seller. */}
        <a href="https://woriki.app/?ref=track" target="_blank" rel="noreferrer" className="mt-10 flex items-center justify-between gap-3 border-beam px-4 py-3 font-tech text-[10px] uppercase opacity-70 hover:opacity-100">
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
  const { t } = useT();
  useEffect(() => { if (head) document.title = `Track an order · ${head.name}`; }, [head]);
  return (
    <div className="max-w-2xl mx-auto px-4 py-10">
      <p className="label text-[var(--accent)] mb-2">{head?.name} · {t('Tracking')}</p>
      <h1 className="text-4xl sm:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-4">{t('Where is my order?')}</h1>
      <p className="opacity-70 mb-8">{t('Your order number is on your receipt, email or WhatsApp message. It starts with WRK.')}</p>
      <TrackForm />
    </div>
  );
}

/** The real stock hold, counting down: pay before it ends or the pieces go back on sale. */
function HoldCountdown({ until, url, total }: { until: string | null; url: string; total: number }) {
  const left = useSecondsLeft(until);
  const { t } = useT();
  if (left <= 0) return <p className="border-beam p-4 mb-6 font-tech text-xs uppercase">{t('The hold ended, so the pieces went back on sale. Order again from the store.')}</p>;
  return (
    <div className="border-beam mb-6 grid sm:grid-cols-[auto_1fr] items-stretch">
      <div className="bg-black text-white px-5 py-4 grid content-center">
        <span className="font-tech text-[10px] uppercase opacity-70 flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" /> {t('Held for you')}</span>
        <span className="text-4xl font-extrabold tabular-nums leading-none mt-1">{mmss(left)}</span>
      </div>
      <a href={url} className="bg-[var(--accent)] text-white grid content-center px-5 py-4 hover:bg-black">
        <span className="font-bold uppercase text-lg">{t('Pay {price} now', { price: naira(total) })}</span>
        <span className="text-sm opacity-90">{t('Pay before the time runs out, or the pieces go back on sale.')}</span>
      </a>
    </div>
  );
}
