import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookUser, Camera, Check, MapPin, MessageCircle, Share2, ShieldAlert, Truck, Undo2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { naira } from '../../lib/money';
import { savedWaLang, saveWaLang, waLink, WA_LANGS, type WaLang } from '../../lib/whatsapp';
import { useAppT } from '../../lib/appLang';
import AddNumber from '../../components/AddNumber';
import { PageHead } from './AppLayout';
import { useOrders, type OrderRowDb } from './data';
import { compress } from './ProductForm';

// /app/send: "Snap waybill". The goods go with the courier, bus or driver the
// store already uses, on a paper waybill. One photo of it (or of the bus and its
// plate) marks the goods sent, and the buyer sees the photo and the driver's number:
// on the tracking page for an order, on the invoice page for goods given on credit.
// No courier account, no typing; the number is optional.

// Who wholesalers send with, most used first. Anything else is typed.
const CARRIERS = ['GIG Logistics', 'GIGM bus', 'GUO', 'ABC Transport', 'Peace Mass', 'Chisco', 'Kwik', 'Bus park driver', 'Own rider'];
// Only for these is there one driver to call: the buyer gets their number.
const DRIVEN = ['Bus park driver', 'Own rider'];

type Contacts = { select: (props: string[], opts: { multiple: boolean }) => Promise<{ tel?: string[] }[]> };
const contactPicker = (): Contacts | null => (navigator as unknown as { contacts?: Contacts }).contacts ?? null;
const phoneOk = (p: string) => /^\+?\d{10,15}$/.test(p.replace(/[\s().-]/g, ''));

/** What can be sent: a paid order, or goods given on credit (an invoice). */
export type Shipment = {
  kind: 'order' | 'invoice'; id: string; ref: string; buyer: string; phone: string | null;
  pieces: number; kobo: number; where: string; park: boolean; carrier: string; link: string;
};
type CreditRow = { id: string; number: string; token: string; buyer_name: string; buyer_phone: string | null; total_kobo: number;
  stock_taken_at: string | null; invoice_lines: { quantity: number }[] };

const fromOrder = (o: OrderRowDb, origin: string): Shipment => ({
  kind: 'order', id: o.id, ref: o.reference, buyer: (o.customers?.name ?? 'Buyer').trim(), phone: o.customers?.phone ?? null,
  pieces: o.order_items.reduce((n, i) => n + i.quantity, 0), kobo: Number(o.subtotal_kobo),
  where: o.delivery?.method === 'park' ? [o.delivery.park, o.delivery.city].filter(Boolean).join(', ') : [o.delivery?.city, o.delivery?.state].filter(Boolean).join(', '),
  park: o.delivery?.method === 'park', carrier: o.delivery?.company?.trim() || o.delivery?.courier?.trim() || '', link: `${origin}/t/${o.tracking_token}`,
});
const fromCredit = (i: CreditRow, origin: string): Shipment => ({
  kind: 'invoice', id: i.id, ref: i.number, buyer: i.buyer_name.trim(), phone: i.buyer_phone,
  pieces: i.invoice_lines.reduce((n, l) => n + l.quantity, 0), kobo: Number(i.total_kobo), where: '', park: false, carrier: '', link: `${origin}/i/${i.token}`,
});

export default function SendGoods() {
  const { current } = useMerchant();
  const { t } = useAppT();
  const { data, error, reload } = useOrders(current?.id);
  const [credit, setCredit] = useState<CreditRow[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const loadCredit = () => {
    if (!current || !supabase) return;
    // Goods given on credit in the last 60 days and not sent yet (needs migration 96: no rows before it).
    supabase.from('invoices').select('id, number, token, buyer_name, buyer_phone, total_kobo, stock_taken_at, invoice_lines(quantity)')
      .eq('merchant_id', current.id).eq('credit', true).in('status', ['sent', 'paid']).is('goods_sent_at', null)
      .gte('stock_taken_at', new Date(Date.now() - 60 * 864e5).toISOString()).order('stock_taken_at').limit(100)
      .then(({ data: rows, error: e }) => setCredit(e ? [] : (rows ?? []) as CreditRow[]));
  };
  useEffect(loadCredit, [current]); // eslint-disable-line react-hooks/exhaustive-deps
  const origin = window.location.origin;
  // Paid and waiting to leave the shop; pickups are collected, not sent.
  const list = useMemo(() => [
    ...(data ?? []).filter((o) => ['paid', 'packaged'].includes(o.status) && !o.test && o.delivery?.method !== 'pickup' && !o.courier_order_id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at)).map((o) => fromOrder(o, origin)),
    ...credit.map((i) => fromCredit(i, origin)),
  ], [data, credit, origin]);
  const pickups = (data ?? []).filter((o) => ['paid', 'packaged'].includes(o.status) && o.delivery?.method === 'pickup').length;

  return (
    <>
      <PageHead title={t('Snap waybill')} guide="snap-waybill" sub={t('Goods sent? Snap the waybill. The buyer sees the photo and the driver’s number.')} />
      {error && <p className="px-5 lg:px-8 text-signal text-sm">{error}</p>}
      {data && list.length === 0 && (
        <div className="p-5 lg:p-8 grid gap-3">
          <p className="text-2xl font-extrabold uppercase tracking-tight">{t('Nothing waiting to be sent.')}</p>
          <p className="opacity-80">{t('Paid orders, and goods given on credit, show here until they leave your shop.')}{pickups > 0 ? ` ${t('{n} waiting for the buyer to collect, in Orders.', { n: pickups })}` : ''}</p>
          <div className="flex flex-wrap gap-2"><Link to="/app/orders" className="btn">{t('Open orders')}</Link><Link to="/app/orders?tab=credit" className="btn">{t('Credit · unpaid')}</Link></div>
        </div>
      )}
      <ul className="grid gap-0.5 bg-ink border-beam-b">
        {list.map((s) => (
          <li key={s.kind + s.id} className="bg-concrete">
            {open === s.kind + s.id
              ? <Snap item={s} store={current?.name ?? ''} onDone={() => { reload(); loadCredit(); }} onClose={() => setOpen(null)} />
              : (
                <button type="button" onClick={() => setOpen(s.kind + s.id)} className="w-full text-left p-4 sm:px-8 flex items-center gap-4 hover:bg-paper min-h-[88px]">
                  <span className="w-14 h-14 bg-signal text-white grid place-items-center shrink-0"><Camera className="w-7 h-7" aria-hidden /></span>
                  <span className="grid gap-0.5 min-w-0 flex-1">
                    <span className="text-xl font-extrabold uppercase tracking-tight leading-tight truncate">{s.buyer}</span>
                    <span className="text-sm opacity-80 truncate">{t('{n} pieces', { n: s.pieces })} · {naira(s.kobo)}{s.where ? ` · ${s.park ? t('Bus to') + ' ' : ''}${s.where}` : ''}</span>
                    <span className="font-tech text-[10px] uppercase opacity-60">{s.ref}{s.kind === 'invoice' ? ` · ${t('on credit')}` : ''}</span>
                  </span>
                </button>
              )}
          </li>
        ))}
      </ul>
    </>
  );
}

export function Snap({ item: s, store, onDone, onClose }: { item: Shipment; store: string; onDone: () => void; onClose: () => void }) {
  const { current } = useMerchant();
  const { t } = useAppT();
  const camera = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [carrier, setCarrier] = useState(s.carrier);
  const [driver, setDriver] = useState('');
  const [waybill, setWaybill] = useState('');
  const [note, setNote] = useState('');
  const driven = DRIVEN.includes(carrier);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [lang, setLang] = useState<WaLang>(savedWaLang);
  const picker = useMemo(contactPicker, []);

  function pick(f: File | undefined) {
    if (!f) return;
    if (!f.type.startsWith('image/')) { setErr(t('That is not a photo. Take a picture of the waybill.')); return; }
    setErr(null);
    setPhoto({ file: f, url: URL.createObjectURL(f) });
  }
  async function send() {
    if (!photo || !current || !supabase) return;
    if (driven && driver.trim() && !phoneOk(driver)) { setErr(t('Check the driver’s number, or leave it empty.')); return; }
    if (!navigator.onLine) { setErr(t('Sending the photo needs internet. Try again when the network is back.')); return; }
    setBusy(true); setErr(null);
    try {
      const blob = await compress(photo.file);
      const path = `${current.id}/${crypto.randomUUID()}.webp`;
      const up = await supabase.storage.from('waybills').upload(path, blob, { contentType: 'image/webp', upsert: false });
      if (up.error) throw new Error('upload');
      const args = { p_courier: carrier.trim() || null, p_waybill: waybill.trim() || null, p_photo_path: path, p_driver_phone: driven ? driver.trim() || null : null, p_note: note.trim() || null };
      const { error } = s.kind === 'order'
        ? await supabase.rpc('send_with_photo', { p_order_id: s.id, ...args })
        : await supabase.rpc('invoice_goods_sent', { p_id: s.id, ...args });
      if (error) throw new Error(error.message.includes('bad_phone') ? t('Check the driver’s number.') : error.message.includes('invalid_status') ? t('This has already moved on. Open it in Orders or Invoices.') : t('Could not save. Try again.'));
      setSent(true);
      onDone();
    } catch (x) {
      setErr((x as Error).message === 'upload' ? t('The photo did not upload. Check your network and try again.') : (x as Error).message);
    }
    setBusy(false);
  }

  // Sent by mistake: back to waiting, for 48 hours.
  const [undone, setUndone] = useState(false);
  async function undo() {
    if (!supabase) return;
    setBusy(true); setErr(null);
    const { error } = s.kind === 'order' ? await supabase.rpc('undo_sent', { p_order_id: s.id }) : await supabase.rpc('invoice_goods_unsent', { p_id: s.id });
    setBusy(false);
    if (error) { setErr(t('Could not undo. Open it in Orders.')); return; }
    setUndone(true); setSent(false); onDone();
  }
  // Android: the photo itself goes to WhatsApp with the message (pick the buyer's chat).
  async function share() {
    if (!photo) return;
    try {
      const file = new File([await compress(photo.file)], `waybill-${s.ref}.webp`, { type: 'image/webp' });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text: message });
      else await navigator.share({ text: message });
    } catch { /* closed */ }
  }
  const first = s.buyer.split(/\s+/)[0];
  const via = carrier.trim() ? ` with ${carrier.trim()}` : '';
  const message = lang === 'pcm'
    ? `Hello ${first}, na ${store}. Your goods (${s.ref}) don commot${via}.${waybill.trim() ? ` Waybill: ${waybill.trim()}.` : ''}${driven && driver.trim() ? ` Driver number: ${driver.trim()}.` : ''}${note.trim() ? ` ${note.trim()}.` : ''} See the waybill photo here: ${s.link}`
    : `Hello ${first}, this is ${store}. Your goods (${s.ref}) are on their way${via}.${waybill.trim() ? ` Waybill: ${waybill.trim()}.` : ''}${driven && driver.trim() ? ` Driver’s number: ${driver.trim()}.` : ''}${note.trim() ? ` ${note.trim()}.` : ''} See the waybill photo here: ${s.link}`;

  if (sent) {
    return (
      <div className="p-4 sm:px-8 grid gap-3" role="status">
        <p className="label text-[11px] flex items-center gap-2"><Check className="w-4 h-4 text-signal" aria-hidden /> {t('Sent')} · {s.ref}</p>
        <p className="text-2xl font-extrabold uppercase tracking-tight leading-tight">{t('{name}’s goods are on the way', { name: first })}</p>
        <p className="text-sm opacity-80">{s.kind === 'order' ? t('The tracking page now shows the waybill photo.') : t('The invoice page now shows the waybill photo.')}{driven && driver.trim() ? ` ${t('The driver’s number is there too.')}` : ''} {t('Send it to the buyer now:')}</p>
        {s.phone ? (
          <a href={waLink(s.phone, message)} target="_blank" rel="noreferrer" className="h-14 px-5 flex items-center justify-center gap-3 bg-signal text-white font-bold uppercase hover:bg-ink">
            <MessageCircle className="w-5 h-5" aria-hidden /> {t('Tell {name} on WhatsApp', { name: first })}
          </a>
        ) : s.kind === 'invoice' && current ? (
          <AddNumber merchantId={current.id} name={s.buyer} link={(ph) => waLink(ph, message)} label={t('Tell {name} on WhatsApp', { name: first })} />
        ) : null}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="muted">{t('Message in')}</span>
          {WA_LANGS.map((l) => (
            <button key={l.v} type="button" onClick={() => { setLang(l.v); saveWaLang(l.v); }} aria-pressed={lang === l.v}
              className={`px-3 h-9 border-2 border-ink label text-[10px] ${lang === l.v ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>{l.label}</button>
          ))}
        </div>
        {typeof navigator.share === 'function' && <button type="button" onClick={share} className="btn h-12"><Share2 className="w-4 h-4" aria-hidden /> {t('Share the waybill photo')}</button>}
        <div className="flex flex-wrap gap-2 mt-2">
          <button type="button" onClick={onClose} className="btn">{t('Next')}</button>
          <button type="button" disabled={busy} onClick={undo} className="btn ml-auto"><Undo2 className="w-4 h-4" aria-hidden /> {t('Sent by mistake? Undo')}</button>
        </div>
        {err && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
      </div>
    );
  }

  return (
    <div className="p-4 sm:px-8 grid gap-4 min-w-0 [&>*]:min-w-0">
      {undone && <p role="status" className="text-sm font-bold border-l-4 border-ink pl-3">{t('Undone. It is back to waiting to be sent.')}</p>}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xl font-extrabold uppercase tracking-tight leading-tight truncate">{s.buyer}</p>
          <p className="text-sm opacity-80 flex items-center gap-1 min-w-0">{s.park ? <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden /> : <Truck className="w-3.5 h-3.5 shrink-0" aria-hidden />}<span className="truncate min-w-0">{s.where || (s.kind === 'invoice' ? t('on credit') : t('Delivery'))} · {s.ref}</span></p>
        </div>
        <button type="button" onClick={onClose} className="btn shrink-0">{t('Close')}</button>
      </div>

      <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} aria-label={t('Waybill photo')} />
      {photo ? (
        <div className="grid gap-2">
          <img src={photo.url} alt={t('Waybill photo')} className="w-full max-h-72 object-contain bg-ink border-2 border-ink" />
          <button type="button" onClick={() => camera.current?.click()} className="btn justify-self-start">{t('Take it again')}</button>
        </div>
      ) : (
        <button type="button" onClick={() => camera.current?.click()} className="h-40 bg-signal text-white grid place-items-center content-center gap-2 font-extrabold uppercase text-xl hover:bg-ink active:scale-[0.99]">
          <Camera className="w-12 h-12" aria-hidden /> {t('Snap the waybill')}
          <span className="font-tech text-[11px] normal-case opacity-90 px-3 text-center">{t('or the bus and its plate number')}</span>
        </button>
      )}

      <div className="grid gap-2">
        <span className="muted">{t('Sent with')}</span>
        <div className="flex flex-wrap gap-2">
          {CARRIERS.map((c) => (
            <button key={c} type="button" onClick={() => setCarrier(carrier === c ? '' : c)} aria-pressed={carrier === c}
              className={`h-11 px-3 border-2 border-ink label text-[10px] ${carrier === c ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>{t(c)}</button>
          ))}
        </div>
        <input value={CARRIERS.includes(carrier) ? '' : carrier} onChange={(e) => setCarrier(e.target.value)} maxLength={80} placeholder={t('Another company? Type it')} aria-label={t('Courier or bus company')} className="field h-12" />
      </div>
      {driven && (
        <div className="grid gap-1">
          <span className="muted">{t('Driver’s number (optional)')}</span>
          <div className="flex gap-2">
            <input value={driver} onChange={(e) => setDriver(e.target.value)} type="tel" inputMode="tel" placeholder="0803 123 4567" aria-label={t('Driver’s number (optional)')} className="field h-12 min-w-0" />
            {picker && <button type="button" onClick={async () => { try { const [c] = await picker.select(['tel'], { multiple: false }); if (c?.tel?.[0]) setDriver(c.tel[0].replace(/[^\d+]/g, '')); } catch { /* closed */ } }} className="btn h-12 shrink-0" aria-label={t('Pick from your contacts')}><BookUser className="w-5 h-5" aria-hidden /></button>}
          </div>
        </div>
      )}
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder={t('Vehicle or driver (optional): White Sienna bus, plate ABC-123, driver Musa')} aria-label={t('Vehicle or driver (optional)')} className="field h-12" />
      <input value={waybill} onChange={(e) => setWaybill(e.target.value)} maxLength={80} placeholder={t('Waybill number (optional)')} aria-label={t('Waybill number (optional)')} className="field h-12" />
      {s.kind === 'order' && <p className="text-sm flex gap-2 items-start border-l-4 border-signal pl-3"><ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-signal" aria-hidden />{t('Confirm money is in your bank app before marking as sent.')}</p>}
      {err && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
      <button type="button" disabled={!photo || busy} onClick={send} className="h-14 bg-ink text-concrete font-bold uppercase hover:bg-signal disabled:opacity-40">
        {busy ? t('Sending…') : photo ? t('Mark as sent') : t('Snap the waybill first')}
      </button>
    </div>
  );
}
