import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookUser, Camera, Check, MapPin, MessageCircle, Truck } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { naira } from '../../lib/money';
import { savedWaLang, saveWaLang, waLink, WA_LANGS, type WaLang } from '../../lib/whatsapp';
import { PageHead } from './AppLayout';
import { useOrders, type OrderRowDb } from './data';
import { compress } from './ProductForm';

// /app/send: "Snap waybill". The goods go with the courier, bus or driver the
// store already uses, on a paper waybill. One photo of it (or of the bus and its
// plate) moves the order to Sent, and the buyer's tracking page shows the photo
// and the driver's number. No courier account, no typing; the number is optional.

// Who wholesalers send with, most used first. Anything else is typed.
const CARRIERS = ['GIG Logistics', 'GIGM bus', 'GUO', 'ABC Transport', 'Peace Mass', 'Chisco', 'Kwik', 'Bus park driver', 'My rider'];

type Contacts = { select: (props: string[], opts: { multiple: boolean }) => Promise<{ tel?: string[] }[]> };
const contactPicker = (): Contacts | null => (navigator as unknown as { contacts?: Contacts }).contacts ?? null;
const phoneOk = (p: string) => /^\+?\d{10,15}$/.test(p.replace(/[\s().-]/g, ''));
const buyerOf = (o: OrderRowDb) => (o.customers?.name ?? 'Buyer').trim();
const pieces = (o: OrderRowDb) => o.order_items.reduce((n, i) => n + i.quantity, 0);
const goingTo = (o: OrderRowDb) => o.delivery?.method === 'park' ? [o.delivery.park, o.delivery.city].filter(Boolean).join(', ')
  : [o.delivery?.city, o.delivery?.state].filter(Boolean).join(', ');

export default function SendGoods() {
  const { current } = useMerchant();
  const { data, error, reload } = useOrders(current?.id);
  const [open, setOpen] = useState<string | null>(null);
  // Paid and waiting to leave the shop; pickups are collected, not sent.
  const toSend = useMemo(() => (data ?? []).filter((o) => ['paid', 'packaged'].includes(o.status) && !o.test && o.delivery?.method !== 'pickup' && !o.courier_order_id)
    .sort((a, b) => a.created_at.localeCompare(b.created_at)), [data]);
  const pickups = (data ?? []).filter((o) => ['paid', 'packaged'].includes(o.status) && o.delivery?.method === 'pickup').length;

  return (
    <>
      <PageHead title="Snap waybill" sub="Goods don go? Snap the waybill. The buyer sees the photo and the driver’s number on their tracking page." />
      {error && <p className="px-5 lg:px-8 text-signal text-sm">{error}</p>}
      {data && toSend.length === 0 && (
        <div className="p-5 lg:p-8 grid gap-3 max-w-xl">
          <p className="text-2xl font-extrabold uppercase tracking-tight">Nothing waiting to be sent.</p>
          <p className="opacity-80">Paid orders that go by courier, bus or your rider show here.{pickups > 0 ? ` ${pickups} order${pickups === 1 ? ' is' : 's are'} waiting for the buyer to collect, in Orders.` : ''}</p>
          <Link to="/app/orders" className="btn justify-self-start">Open orders</Link>
        </div>
      )}
      <ul className="grid gap-0.5 bg-ink border-beam-b">
        {toSend.map((o) => (
          <li key={o.id} className="bg-concrete">
            {open === o.id
              ? <Snap order={o} store={current?.name ?? ''} onDone={reload} onClose={() => setOpen(null)} />
              : (
                <button type="button" onClick={() => setOpen(o.id)} className="w-full text-left p-4 sm:px-8 flex items-center gap-4 hover:bg-paper min-h-[88px]">
                  <span className="w-14 h-14 bg-signal text-white grid place-items-center shrink-0"><Camera className="w-7 h-7" aria-hidden /></span>
                  <span className="grid gap-0.5 min-w-0 flex-1">
                    <span className="text-xl font-extrabold uppercase tracking-tight leading-tight truncate">{buyerOf(o)}</span>
                    <span className="text-sm opacity-80 truncate">{pieces(o)} piece{pieces(o) === 1 ? '' : 's'} · {naira(Number(o.subtotal_kobo))}{goingTo(o) ? ` · ${o.delivery?.method === 'park' ? 'Bus to ' : ''}${goingTo(o)}` : ''}</span>
                    <span className="font-tech text-[10px] uppercase opacity-60">{o.reference}</span>
                  </span>
                </button>
              )}
          </li>
        ))}
      </ul>
    </>
  );
}

export function Snap({ order: o, store, onDone, onClose }: { order: OrderRowDb; store: string; onDone: () => void; onClose: () => void }) {
  const { current } = useMerchant();
  const camera = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [carrier, setCarrier] = useState(o.delivery?.company?.trim() || o.delivery?.courier?.trim() || '');
  const [driver, setDriver] = useState('');
  const [waybill, setWaybill] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [lang, setLang] = useState<WaLang>(savedWaLang);
  const picker = useMemo(contactPicker, []);

  function pick(f: File | undefined) {
    if (!f) return;
    if (!f.type.startsWith('image/')) { setErr('That is not a photo. Take a picture of the waybill.'); return; }
    setErr(null);
    setPhoto({ file: f, url: URL.createObjectURL(f) });
  }
  async function send() {
    if (!photo || !current || !supabase) return;
    if (driver.trim() && !phoneOk(driver)) { setErr('Check the driver’s number, or leave it empty.'); return; }
    if (!navigator.onLine) { setErr('Sending the photo needs internet. Try again when the network is back.'); return; }
    setBusy(true); setErr(null);
    try {
      const blob = await compress(photo.file);
      const path = `${current.id}/${crypto.randomUUID()}.webp`;
      const up = await supabase.storage.from('waybills').upload(path, blob, { contentType: 'image/webp', upsert: false });
      if (up.error) throw new Error('upload');
      const { error } = await supabase.rpc('send_with_photo', { p_order_id: o.id, p_courier: carrier.trim() || null, p_waybill: waybill.trim() || null, p_photo_path: path, p_driver_phone: driver.trim() || null });
      if (error) throw new Error(error.message.includes('bad_phone') ? 'Check the driver’s number.' : error.message.includes('invalid_status') ? 'This order has already moved on. Open it in Orders.' : 'Could not save. Try again.');
      setSent(true);
      onDone();
    } catch (x) {
      setErr((x as Error).message === 'upload' ? 'The photo did not upload. Check your network and try again.' : (x as Error).message);
    }
    setBusy(false);
  }

  const first = buyerOf(o).split(/\s+/)[0];
  const track = `${window.location.origin}/t/${o.tracking_token}`;
  const via = carrier.trim() ? ` with ${carrier.trim()}` : '';
  const message = lang === 'pcm'
    ? `Hello ${first}, na ${store}. Your goods (${o.reference}) don commot${via}.${waybill.trim() ? ` Waybill: ${waybill.trim()}.` : ''}${driver.trim() ? ` Driver number: ${driver.trim()}.` : ''} See the waybill photo and follow am here: ${track}`
    : `Hello ${first}, this is ${store}. Your goods (${o.reference}) are on their way${via}.${waybill.trim() ? ` Waybill: ${waybill.trim()}.` : ''}${driver.trim() ? ` Driver’s number: ${driver.trim()}.` : ''} See the waybill photo and track it here: ${track}`;

  if (sent) {
    return (
      <div className="p-4 sm:px-8 grid gap-3 max-w-xl" role="status">
        <p className="label text-[11px] flex items-center gap-2"><Check className="w-4 h-4 text-signal" aria-hidden /> Sent · {o.reference}</p>
        <p className="text-2xl font-extrabold uppercase tracking-tight leading-tight">{first}’s goods are on the way</p>
        <p className="text-sm opacity-80">The tracking page now shows the waybill photo{driver.trim() ? ' and the driver’s number' : ''}.{o.buyer_email ? ' Woriki emails the buyer too.' : ''}</p>
        {o.customers?.phone && (
          <>
            <a href={waLink(o.customers.phone, message)} target="_blank" rel="noreferrer" className="h-14 px-5 flex items-center justify-center gap-3 bg-signal text-white font-bold uppercase hover:bg-ink">
              <MessageCircle className="w-5 h-5" aria-hidden /> Tell {first} on WhatsApp
            </a>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="muted">Message in</span>
              {WA_LANGS.map((l) => (
                <button key={l.v} type="button" onClick={() => { setLang(l.v); saveWaLang(l.v); }} aria-pressed={lang === l.v}
                  className={`px-3 h-9 border-2 border-ink label text-[10px] ${lang === l.v ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>{l.label}</button>
              ))}
            </div>
          </>
        )}
        <button type="button" onClick={onClose} className="btn justify-self-start">Next order</button>
      </div>
    );
  }

  return (
    <div className="p-4 sm:px-8 grid gap-4 max-w-xl min-w-0 [&>*]:min-w-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xl font-extrabold uppercase tracking-tight leading-tight truncate">{buyerOf(o)}</p>
          <p className="text-sm opacity-80 flex items-center gap-1 min-w-0">{o.delivery?.method === 'park' ? <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden /> : <Truck className="w-3.5 h-3.5 shrink-0" aria-hidden />}<span className="truncate min-w-0">{goingTo(o) || 'Delivery'} · {o.reference}</span></p>
        </div>
        <button type="button" onClick={onClose} className="btn shrink-0">Close</button>
      </div>

      <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} aria-label="Waybill photo" />
      {photo ? (
        <div className="grid gap-2">
          <img src={photo.url} alt="Waybill photo" className="w-full max-h-72 object-contain bg-ink border-2 border-ink" />
          <button type="button" onClick={() => camera.current?.click()} className="btn justify-self-start">Take it again</button>
        </div>
      ) : (
        <button type="button" onClick={() => camera.current?.click()} className="h-40 bg-signal text-white grid place-items-center content-center gap-2 font-extrabold uppercase text-xl hover:bg-ink active:scale-[0.99]">
          <Camera className="w-12 h-12" aria-hidden /> Snap the waybill
          <span className="font-tech text-[11px] normal-case opacity-90 px-3 text-center">or the bus and its plate number</span>
        </button>
      )}

      <div className="grid gap-2">
        <span className="muted">Sent with</span>
        <div className="flex flex-wrap gap-2">
          {CARRIERS.map((c) => (
            <button key={c} type="button" onClick={() => setCarrier(carrier === c ? '' : c)} aria-pressed={carrier === c}
              className={`h-11 px-3 border-2 border-ink label text-[10px] ${carrier === c ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>{c}</button>
          ))}
        </div>
        <input value={CARRIERS.includes(carrier) ? '' : carrier} onChange={(e) => setCarrier(e.target.value)} maxLength={80} placeholder="Another company? Type it" aria-label="Courier or bus company" className="field h-12" />
      </div>
      <div className="grid gap-1">
        <span className="muted">Driver’s number (optional)</span>
        <div className="flex gap-2">
          <input value={driver} onChange={(e) => setDriver(e.target.value)} type="tel" inputMode="tel" placeholder="0803 123 4567" aria-label="Driver’s number" className="field h-12 min-w-0" />
          {picker && <button type="button" onClick={async () => { try { const [c] = await picker.select(['tel'], { multiple: false }); if (c?.tel?.[0]) setDriver(c.tel[0].replace(/[^\d+]/g, '')); } catch { /* closed */ } }} className="btn h-12 shrink-0" aria-label="Pick from your contacts"><BookUser className="w-5 h-5" aria-hidden /></button>}
        </div>
      </div>
      <input value={waybill} onChange={(e) => setWaybill(e.target.value)} maxLength={80} placeholder="Waybill number (optional)" aria-label="Waybill number" className="field h-12" />
      {err && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
      <button type="button" disabled={!photo || busy} onClick={send} className="h-14 bg-ink text-concrete font-bold uppercase hover:bg-signal disabled:opacity-40">
        {busy ? 'Sending…' : photo ? 'Goods don go · mark sent' : 'Snap the waybill first'}
      </button>
    </div>
  );
}
