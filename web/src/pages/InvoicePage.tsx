import { useEffect, useState } from 'react';
import PayBox from '../components/PayBox';
import { Link, useParams } from 'react-router-dom';
import { MessageCircle, Phone, Printer, Truck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { nairaExact } from '../lib/money';
import { waLink } from '../lib/whatsapp';

type Pub = {
  number: string; state: string; issue_date: string; due_date: string | null;
  store: { name: string; slug: string; logo_path: string | null; whatsapp: string | null; market: string | null; city: string | null };
  buyer: { name: string; business: string | null; address: string | null };
  lines: { description: string; quantity: number; unit_price_kobo: number }[];
  subtotal_kobo: number; discount_kobo: number; vat_percent: number; vat_kobo: number; delivery_kobo: number; total_kobo: number; paid_kobo: number; due_kobo: number;
  pay_note: string | null; notes: string | null; paid_at: string | null; woriki_line: boolean; buyer_says_paid_at?: string | null; pay_checked?: boolean;
  /** Goods given on credit and sent: the waybill photo the store took, who carries it, the driver's number. */
  goods?: { at: string; courier: string | null; waybill: string | null; photo_path: string | null; driver_phone: string | null; note?: string | null } | null;
};
const day = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' });
const STAMP: Record<string, string> = { paid: 'Paid', overdue: 'Overdue', part_paid: 'Part-paid', cancelled: 'Cancelled' };

/** woriki.app/i/TOKEN: the buyer's invoice. Prints on one clean page; "Save as PDF" in the print box makes the PDF. */
export default function InvoicePage() {
  const { token = '' } = useParams();
  const [i, setI] = useState<Pub | null | undefined>(undefined);
  useEffect(() => {
    if (!supabase) { setI(null); return; }
    supabase.rpc('invoice_public', { p_token: token }).then(({ data }) => setI((data as Pub) ?? null));
  }, [token]);
  useEffect(() => { if (i) document.title = `Invoice ${i.number} · ${i.store.name}`; }, [i]);
  if (i === undefined) return <p className="p-10 label">Opening the invoice…</p>;
  if (i === null) return (
    <div className="min-h-screen grid place-items-center p-6 text-center"><div className="grid gap-3">
      <h1 className="text-3xl font-extrabold uppercase">Invoice not found</h1><p className="opacity-70">Check the link from your message or email.</p></div></div>
  );
  const logo = i.store.logo_path ? supabase?.storage.from('products').getPublicUrl(i.store.logo_path).data.publicUrl : null;
  const where = [i.store.market, i.store.city].filter(Boolean).join(', ');
  return (
    <div className="min-h-screen bg-concrete text-rebar print:bg-white">
      <div className="no-print max-w-3xl mx-auto px-4 pt-6 flex flex-wrap gap-2 justify-end">
        <button onClick={() => window.print()} className="bg-ink text-concrete px-5 py-3 label text-[11px] flex items-center gap-2 hover:bg-signal"><Printer className="w-4 h-4" /> Print or save as PDF</button>
        {i.store.whatsapp && <a href={waLink(i.store.whatsapp, `Hello ${i.store.name}, about invoice ${i.number}.`)} target="_blank" rel="noreferrer" className="bg-[#25D366] text-black border-2 border-ink px-5 py-3 label text-[11px] flex items-center gap-2"><MessageCircle className="w-4 h-4" /> Message the store</a>}
      </div>
      {i.due_kobo > 0 && i.state !== 'paid' && i.state !== 'cancelled' && (
        <div className="max-w-3xl mx-auto px-4 mt-4">
          <PayBox kind="invoice" token={token} store={i.store.name} whatsapp={i.store.whatsapp} payNote={i.pay_note} checked={i.pay_checked} amountKobo={i.due_kobo}
            reference={i.number} buyer={i.buyer.business || i.buyer.name} saidAt={i.buyer_says_paid_at} />
        </div>
      )}
      <article className="max-w-3xl mx-auto bg-white border-2 border-ink my-6 print:my-0 print:border-0 p-6 sm:p-10 grid gap-8 relative">
        {STAMP[i.state] && <span className={`absolute top-6 right-6 rotate-[-6deg] border-4 px-3 py-1 font-extrabold uppercase text-xl ${i.state === 'paid' ? 'border-emerald-700 text-emerald-700' : 'border-signal text-signal'}`}>{STAMP[i.state]}</span>}
        <header className="grid sm:grid-cols-2 gap-6">
          <div className="grid gap-2 content-start">
            {logo && <img src={logo} alt="" className="w-16 h-16 object-contain" />}
            <p className="text-xl font-extrabold uppercase tracking-tight">{i.store.name}</p>
            {where && <p className="text-sm opacity-70">{where}</p>}
            {i.store.whatsapp && <p className="text-sm opacity-70">WhatsApp {i.store.whatsapp}</p>}
          </div>
          <div className="grid gap-1 content-start sm:text-right">
            <p className="text-4xl font-extrabold uppercase tracking-tightest">Invoice</p>
            <p className="font-tech text-sm">{i.number}</p>
            <p className="text-sm">Date: {day(i.issue_date)}</p>
            {i.due_date && <p className="text-sm font-bold">Due: {day(i.due_date)}</p>}
          </div>
        </header>
        <section className="grid gap-1">
          <p className="label text-[10px] opacity-60">Bill to</p>
          <p className="font-bold">{i.buyer.business || i.buyer.name}</p>
          {i.buyer.business && <p className="text-sm">{i.buyer.name}</p>}
          {i.buyer.address && <p className="text-sm opacity-80">{i.buyer.address}</p>}
        </section>
        <table className="w-full text-sm">
          <thead><tr className="border-b-2 border-ink font-tech text-[10px] uppercase text-left"><th className="py-2">Item</th><th className="py-2 text-right">Qty</th><th className="py-2 text-right">Price</th><th className="py-2 text-right">Amount</th></tr></thead>
          <tbody>
            {i.lines.map((l, k) => (
              <tr key={k} className="border-b border-ink/15 align-top"><td className="py-2 pr-3">{l.description}</td><td className="py-2 text-right tabular-nums">{l.quantity}</td>
                <td className="py-2 text-right tabular-nums whitespace-nowrap">{nairaExact(l.unit_price_kobo)}</td><td className="py-2 text-right tabular-nums whitespace-nowrap">{nairaExact(l.quantity * l.unit_price_kobo)}</td></tr>
            ))}
          </tbody>
        </table>
        <dl className="justify-self-end w-full sm:w-80 grid gap-1 text-sm">
          <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{nairaExact(i.subtotal_kobo)}</dd></div>
          {i.discount_kobo > 0 && <div className="flex justify-between"><dt>Discount</dt><dd className="tabular-nums">− {nairaExact(i.discount_kobo)}</dd></div>}
          {i.vat_kobo > 0 && <div className="flex justify-between"><dt>VAT {Number(i.vat_percent)}%</dt><dd className="tabular-nums">{nairaExact(i.vat_kobo)}</dd></div>}
          {i.delivery_kobo > 0 && <div className="flex justify-between"><dt>Delivery</dt><dd className="tabular-nums">{nairaExact(i.delivery_kobo)}</dd></div>}
          <div className="flex justify-between border-t-2 border-ink pt-2 text-lg font-extrabold"><dt>Total</dt><dd className="tabular-nums">{nairaExact(i.total_kobo)}</dd></div>
          {i.paid_kobo > 0 && <div className="flex justify-between"><dt>Paid</dt><dd className="tabular-nums">{nairaExact(i.paid_kobo)}</dd></div>}
          {i.paid_kobo > 0 && i.due_kobo > 0 && <div className="flex justify-between font-bold"><dt>Still due</dt><dd className="tabular-nums">{nairaExact(i.due_kobo)}</dd></div>}
        </dl>
        {(i.pay_note && i.state !== 'paid' && i.state !== 'cancelled') && (
          <section className="border-2 border-ink p-4 grid gap-1 print:grid"><p className="label text-[10px]">How to pay</p><p className="whitespace-pre-wrap">{i.pay_note}</p>
            <p className="text-xs opacity-70">You pay {i.store.name} directly. Woriki does not take or hold this payment.</p></section>
        )}
        {i.goods && (
          <section className="border-2 border-ink p-4 grid gap-3 print:hidden" aria-label="Your goods are on the way">
            <p className="font-extrabold uppercase flex items-center gap-2"><Truck className="w-5 h-5" aria-hidden /> Your goods are on the way</p>
            <p className="text-sm">Sent {new Date(i.goods.at).toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long' })}{i.goods.courier ? ` with ${i.goods.courier}` : ''}{i.goods.waybill ? ` · waybill ${i.goods.waybill}` : ''}.</p>
            {i.goods.note && <p className="text-sm font-bold">{i.goods.note}</p>}
            {i.goods.driver_phone && (
              <a href={`tel:${i.goods.driver_phone}`} className="flex items-center justify-between gap-3 border-2 border-ink px-3 h-12 hover:bg-ink hover:text-concrete">
                <span className="flex items-center gap-2 font-bold"><Phone className="w-4 h-4" aria-hidden /> Call the driver</span><b className="tabular-nums">{i.goods.driver_phone}</b>
              </a>
            )}
            {i.goods.photo_path && supabase && (() => {
              const url = supabase.storage.from('waybills').getPublicUrl(i.goods.photo_path).data.publicUrl;
              return <a href={url} target="_blank" rel="noreferrer" className="grid gap-1"><img src={url} alt="Waybill photo" loading="lazy" className="w-full max-h-80 object-contain bg-ink border-2 border-ink" /><span className="font-tech text-[10px] uppercase opacity-60">Waybill photo · tap to open</span></a>;
            })()}
          </section>
        )}
        {i.notes && <p className="text-sm whitespace-pre-wrap opacity-80">{i.notes}</p>}
        {i.woriki_line && <p className="font-tech text-[10px] uppercase opacity-50 text-center">Invoice made with <Link to="/" className="underline">Woriki</Link></p>}
      </article>
    </div>
  );
}
