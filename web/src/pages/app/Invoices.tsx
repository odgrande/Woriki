import { useEffect, useMemo, useState, type FormEvent } from 'react';
import PayDetailsGate from '../../components/PayDetailsGate';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Copy, ExternalLink, MessageCircle, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { nairaExact, parseNaira, koboToInput } from '../../lib/money';
import { friendlyError } from '../../lib/auth';
import { waLink } from '../../lib/whatsapp';
import { has } from '../../lib/plan';
import { PageHead } from './AppLayout';
import { useProducts } from './data';
import { owedMessage, type Owed } from './MoneyAndStock';
import { useAppT } from '../../lib/appLang';
import AddNumber from '../../components/AddNumber';

// Invoices: made here, sent as a link (and PDF) on WhatsApp or email, paid to
// the store directly. Paid in full, the product lines come off stock and the
// invoice becomes a paid order. Free: 10 a month; Pro: unlimited, with
// automatic overdue reminders.

export type Invoice = {
  id: string; number: string; token: string; status: 'draft' | 'sent' | 'paid' | 'cancelled';
  buyer_name: string; buyer_business: string | null; buyer_phone: string | null; buyer_email: string | null; buyer_address: string | null;
  issue_date: string; due_date: string | null; discount_kobo: number; delivery_kobo: number; vat_percent: number;
  subtotal_kobo: number; vat_kobo: number; total_kobo: number; paid_kobo: number; notes: string | null; pay_note: string | null;
  take_stock: boolean; order_id: string | null; sent_at: string | null; seen_at: string | null; paid_at: string | null; created_at: string;
  /** Goods given now, paid later (Who owes me): stock came off when it was sent. */ credit?: boolean; stock_taken_at?: string | null;
  /** The buyer tapped "I have paid" on their invoice page (the store still checks its bank app). */ buyer_says_paid_at?: string | null;
  invoice_lines?: { id: string; variant_id: string | null; description: string; quantity: number; unit_price_kobo: number; position: number }[];
  invoice_payments?: { id: string; amount_kobo: number; method: string; note: string | null; received_on: string; created_at: string }[];
};

const today = () => new Date(Date.now() + 36e5).toISOString().slice(0, 10);   // Lagos date
/** What the invoice shows now (the database works it out the same way). */
export function stateOf(i: Pick<Invoice, 'status' | 'due_date' | 'paid_kobo' | 'seen_at'>) {
  if (i.status !== 'sent') return i.status;
  if (i.due_date && i.due_date < today()) return 'overdue';
  if (i.paid_kobo > 0) return 'part_paid';
  return i.seen_at ? 'seen' : 'sent';
}
const LABEL: Record<string, string> = { draft: 'Draft', sent: 'Sent', seen: 'Seen', part_paid: 'Part-paid', overdue: 'Overdue', paid: 'Paid', cancelled: 'Cancelled' };
const TONE: Record<string, string> = { draft: 'border-ink', sent: 'border-ink', seen: 'border-ink bg-paper', part_paid: 'border-signal text-signal', overdue: 'bg-signal text-white border-signal', paid: 'bg-ink text-concrete border-ink', cancelled: 'border-ink opacity-50' };
export const Status = ({ s }: { s: string }) => <span className={`font-tech text-[10px] uppercase border-2 px-1.5 py-0.5 whitespace-nowrap ${TONE[s] ?? ''}`}>{LABEL[s] ?? s}</span>;
const day = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
const link = (i: Pick<Invoice, 'token'>) => `${window.location.origin}/i/${i.token}`;
const SELECT = '*, invoice_lines(*), invoice_payments(*)';

function errorText(m: string) {
  const map: Record<string, string> = {
    invoice_limit: 'Free stores make 10 invoices a month. Pro has no limit, and reminds late payers by itself.',
    lines_required: 'Add at least one line.', buyer_required: 'Type who the invoice is for.', bad_phone: 'Check the phone number.',
    bad_email: 'Check the email address.', discount_too_big: 'The discount is more than the items.', invoice_locked: 'This invoice is cancelled, so it cannot be changed.', pay_details_needed: 'Add where buyers pay you first (Settings → Where buyers pay you).', bad_date: 'The pay day cannot be before the invoice date.',
    phone_required: 'Add the buyer’s WhatsApp number.',
    nothing_to_pay: 'The invoice total is ₦0.', bad_amount: 'That is more than is still due.', line_description_required: 'Every line needs a description.',
  };
  const k = Object.keys(map).find((x) => m.includes(x));
  return k ? map[k] : friendlyError(m);
}

/** /app/invoices */
export default function Invoices() {
  const { current } = useMerchant();
  const [rows, setRows] = useState<Invoice[] | null>(null);
  const [tab, setTab] = useState('open');
  useEffect(() => {
    if (!supabase || !current) return;
    supabase.from('invoices').select('*').eq('merchant_id', current.id).order('created_at', { ascending: false }).limit(500)
      .then(({ data }) => setRows((data ?? []) as Invoice[]));
  }, [current]);
  if (!current) return null;
  const list = (rows ?? []).filter((i) => {
    const s = stateOf(i);
    return tab === 'all' || (tab === 'open' ? ['sent', 'seen', 'part_paid', 'overdue'].includes(s) : tab === s);
  });
  const owed = (rows ?? []).filter((i) => i.status === 'sent').reduce((t, i) => t + i.total_kobo - i.paid_kobo, 0);
  const late = (rows ?? []).filter((i) => stateOf(i) === 'overdue').reduce((t, i) => t + i.total_kobo - i.paid_kobo, 0);
  const pro = has(current.plan, 'invoice_reminders') || current.enterprise;
  const monthCount = (rows ?? []).filter((i) => !i.credit && i.created_at.slice(0, 7) === today().slice(0, 7)).length;
  return (
    <>
      <PageHead title="Invoices" sub="Make an invoice, send it on WhatsApp or by email, and record the money when it comes. Buyers pay you directly; paid invoices take stock off and become orders.">
        <Link to="/app/invoices/new" className="bg-signal text-white px-5 py-3 font-bold uppercase flex items-center gap-2 hover:bg-ink"><Plus className="w-4 h-4" /> New invoice</Link>
      </PageHead>
      <div className="grid sm:grid-cols-3 gap-0.5 bg-ink border-beam-b">
        <div className="bg-concrete p-5"><p className="label text-[10px]">Still to be paid</p><p className="text-2xl font-extrabold tabular-nums">{nairaExact(owed)}</p></div>
        <div className="bg-concrete p-5"><p className="label text-[10px]">Overdue</p><p className={`text-2xl font-extrabold tabular-nums ${late ? 'text-signal' : ''}`}>{nairaExact(late)}</p></div>
        <div className="bg-concrete p-5"><p className="label text-[10px]">This month</p><p className="text-2xl font-extrabold tabular-nums">{monthCount}{pro ? '' : <span className="text-base opacity-60"> of 10 on Free</span>}</p>
          {!pro && <Link to="/app/grow#upgrade" className="font-tech text-[10px] uppercase underline">Pro: unlimited, with automatic reminders</Link>}</div>
      </div>
      <WhoOwes merchantId={current.id} store={current.name} />
      <div className="px-5 lg:px-8 py-3 border-beam-b flex flex-wrap gap-1.5">
        {[['open', 'Waiting for money'], ['overdue', 'Overdue'], ['draft', 'Drafts'], ['paid', 'Paid'], ['all', 'All']].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 border-2 border-ink label text-[10px] ${tab === k ? 'bg-ink text-concrete' : ''}`}>{l}</button>
        ))}
      </div>
      {rows === null ? <p className="p-8 label">Loading…</p> : list.length === 0 ? (
        <div className="p-8 grid gap-3 justify-items-start">
          <p className="opacity-70">{rows.length === 0 ? 'No invoices yet. Make your first one: it takes a minute.' : 'Nothing here.'}</p>
          {rows.length === 0 && <Link to="/app/invoices/new" className="btn btn-accent"><Plus className="w-4 h-4" /> New invoice</Link>}
        </div>
      ) : (
        <ul className="divide-y-2 divide-ink border-beam-b">
          {list.map((i) => (
            <li key={i.id}>
              <Link to={`/app/invoices/${i.id}`} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 px-5 lg:px-8 py-4 hover:bg-paper">
                <span className="min-w-0"><span className="font-semibold truncate block">{i.buyer_business || i.buyer_name}{i.credit && <span className="ml-2 align-middle font-tech text-[9px] uppercase bg-ink text-concrete px-1.5">Credit</span>}</span>
                  <span className="font-tech text-[10px] uppercase opacity-60">{i.number} · {day(i.issue_date)}{i.due_date ? ` · due ${day(i.due_date)}` : ''}</span></span>
                <span className="text-right"><span className="block font-extrabold tabular-nums">{nairaExact(i.total_kobo)}</span><Status s={stateOf(i)} /></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Who owes you, by buyer: the most overdue first, with a one-tap WhatsApp reminder (a number box first for buyers saved by name). */
function WhoOwes({ merchantId, store }: { merchantId: string; store: string }) {
  const { t } = useAppT();
  const [owed, setOwed] = useState<Owed[] | null>(null);
  useEffect(() => {
    supabase?.rpc('who_owes_me', { p_merchant: merchantId }).then(({ data }) => setOwed((data ?? []) as Owed[]));
  }, [merchantId]);
  if (!owed || owed.length === 0) return <div id="owed" className="scroll-mt-24" />;
  const origin = window.location.origin;
  return (
    <section id="owed" className="p-5 lg:px-8 border-beam-b grid gap-3 scroll-mt-24">
      <h2 className="label text-[11px]">{t('Who owes you · {n}', { n: owed.length })}</h2>
      <ul className="grid sm:grid-cols-2 xl:grid-cols-3 gap-2">
        {owed.map((o) => (
          <li key={o.token} className="border-2 border-ink bg-paper p-3 grid gap-2">
            <span className="flex items-baseline justify-between gap-3 min-w-0">
              <span className="font-bold truncate">{o.buyer}</span>
              <span className="font-extrabold tabular-nums shrink-0">{nairaExact(Number(o.owed_kobo))}</span>
            </span>
            <span className={`font-tech text-[10px] uppercase ${o.days_overdue > 0 ? 'text-signal' : 'opacity-60'}`}>{o.days_overdue > 0 ? t('{n} days late', { n: o.days_overdue }) : o.oldest_due ? t('Due {day}', { day: day(o.oldest_due) }) : t('No due date')}{o.credit_invoices ? ` · ${t('on credit')}` : ''}</span>
            {o.phone
              ? <a href={waLink(o.phone, owedMessage(o, store, origin))} target="_blank" rel="noreferrer" className="h-11 flex items-center justify-center gap-2 bg-signal text-white label text-[11px] hover:bg-ink"><MessageCircle className="w-4 h-4" aria-hidden /> {t('Remind')}</a>
              : <AddNumber merchantId={merchantId} name={o.buyer} label={t('Remind')} link={(ph) => waLink(ph, owedMessage({ ...o, phone: ph }, store, origin))} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

type Line = { variant_id: string; description: string; quantity: string; price: string };
const blankLine: Line = { variant_id: '', description: '', quantity: '1', price: '' };

/** /app/invoices/new and /app/invoices/:id/edit */
export function InvoiceEdit() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { current } = useMerchant();
  const { data: products } = useProducts(current?.id);
  const variants = useMemo(() => (products ?? []).filter((p) => p.is_active).flatMap((p) => p.product_variants.map((v) => ({ ...v, product: p.name }))), [products]);
  const [f, setF] = useState({ buyer_name: '', buyer_business: '', buyer_phone: '', buyer_email: '', buyer_address: '', issue_date: today(), due_date: '', discount: '', delivery: '', vat: false, vatRate: '7.5', notes: '', pay_note: '', take_stock: true, credit: false });
  const [lines, setLines] = useState<Line[]>([{ ...blankLine }]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(!id);
  const [locked, setLocked] = useState(false);

  useEffect(() => { if (!id && current) setF((x) => ({ ...x, pay_note: current.pay_note ?? '' })); }, [id, current]);
  useEffect(() => {
    if (!id || !supabase) return;
    supabase.from('invoices').select(SELECT).eq('id', id).single().then(({ data }) => {
      const i = data as Invoice | null;
      if (!i) return;
      setF({ buyer_name: i.buyer_name, buyer_business: i.buyer_business ?? '', buyer_phone: i.buyer_phone ?? '', buyer_email: i.buyer_email ?? '', buyer_address: i.buyer_address ?? '',
        issue_date: i.issue_date, due_date: i.due_date ?? '', discount: i.discount_kobo ? koboToInput(i.discount_kobo) : '', delivery: i.delivery_kobo ? koboToInput(i.delivery_kobo) : '',
        vat: Number(i.vat_percent) > 0, vatRate: Number(i.vat_percent) > 0 ? String(Number(i.vat_percent)) : '7.5', notes: i.notes ?? '', pay_note: i.pay_note ?? '', take_stock: i.take_stock, credit: !!i.credit });
      setLocked(i.paid_kobo > 0 || Boolean(i.stock_taken_at) || i.status === 'paid');
      setLines([...(i.invoice_lines ?? [])].sort((a, b) => a.position - b.position).map((l) => ({ variant_id: l.variant_id ?? '', description: l.description, quantity: String(l.quantity), price: koboToInput(l.unit_price_kobo) })));
      setLoaded(true);
    });
  }, [id]);

  const k = (s: string) => parseNaira(s || '0') ?? NaN;
  const sub = lines.reduce((t, l) => t + (Number(l.quantity) || 0) * (k(l.price) || 0), 0);
  const disc = k(f.discount) || 0;
  const vatPct = f.vat ? Number(f.vatRate) || 0 : 0;
  const vat = Math.round(Math.max(sub - disc, 0) * vatPct / 100);
  const total = Math.max(sub - disc, 0) + vat + (k(f.delivery) || 0);
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [key]: e.target.value });
  const setLine = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !current) return;
    if (locked && id) {
      setBusy(true); setErr(null);
      const { error } = await supabase.rpc('update_invoice_details', { p_id: id, p: {
        buyer_name: f.buyer_name, buyer_business: f.buyer_business, buyer_phone: f.buyer_phone, buyer_email: f.buyer_email, buyer_address: f.buyer_address,
        due_date: f.due_date, notes: f.notes } });
      setBusy(false);
      if (error) { setErr(errorText(error.message)); return; }
      navigate(`/app/invoices/${id}`, { replace: true });
      return;
    }
    if (lines.some((l) => !l.description.trim() || !(Number(l.quantity) > 0) || Number.isNaN(k(l.price)))) { setErr('Every line needs a description, a quantity and a price.'); return; }
    setBusy(true); setErr(null);
    const { data, error } = await supabase.rpc('save_invoice', { p_merchant: current.id, p_id: id ?? null, p: {
      buyer_name: f.buyer_name, buyer_business: f.buyer_business, buyer_phone: f.buyer_phone, buyer_email: f.buyer_email, buyer_address: f.buyer_address,
      issue_date: f.issue_date, due_date: f.due_date, discount_kobo: disc, delivery_kobo: k(f.delivery) || 0, vat_percent: vatPct,
      notes: f.notes, take_stock: f.credit || f.take_stock, credit: f.credit,
      lines: lines.map((l) => ({ variant_id: l.variant_id || null, description: l.description, quantity: Number(l.quantity), unit_price_kobo: k(l.price) })),
    } });
    setBusy(false);
    if (error) { setErr(errorText(error.message)); return; }
    navigate(`/app/invoices/${(data as Invoice).id}`, { replace: true });
  }

  if (!current) return null;
  if (!loaded) return <p className="p-8 label">Loading…</p>;
  const input = 'field';
  return (
    <>
      <PageHead title={locked ? 'Edit details' : id ? 'Edit invoice' : 'New invoice'} back={id ? `/app/invoices/${id}` : '/app/invoices'} />
      <form onSubmit={save} className="p-5 lg:p-8 grid gap-8" noValidate>
        {locked && <p className="border-l-4 border-ink pl-3 text-sm">The goods have left your stock or money is recorded, so the items and amounts stay as they are. You can change the buyer’s details, the pay day, how to pay and the note.</p>}
        <section className="grid gap-3">
          <p className="label text-[10px]">Bill to</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <input value={f.buyer_name} onChange={set('buyer_name')} maxLength={120} placeholder="Buyer’s name" aria-label="Buyer’s name" className={input} required />
            <input value={f.buyer_business} onChange={set('buyer_business')} maxLength={120} placeholder="Business (optional)" aria-label="Business" className={input} />
            <input value={f.buyer_phone} onChange={set('buyer_phone')} inputMode="tel" placeholder="WhatsApp number" aria-label="Phone" className={input} />
            <input value={f.buyer_email} onChange={set('buyer_email')} type="email" placeholder="Email (to send it by email)" aria-label="Email" className={input} />
          </div>
          <input value={f.buyer_address} onChange={set('buyer_address')} maxLength={300} placeholder="Address (optional)" aria-label="Address" className={input} />
          <div className="grid grid-cols-2 gap-3 max-w-md">
            <label className="grid gap-1"><span className="label text-[10px]">Date</span><input type="date" value={f.issue_date} onChange={set('issue_date')} className={input} /></label>
            <label className="grid gap-1"><span className="label text-[10px]">Due</span><input type="date" value={f.due_date} onChange={set('due_date')} className={input} /></label>
          </div>
        </section>

        {locked ? (
          <section className="grid gap-1">
            <p className="label text-[10px]">Items · fixed</p>
            {lines.map((l, i) => <p key={i} className="text-sm">{l.quantity} × {l.description} @ ₦{l.price}</p>)}
            <p className="font-bold">Total {nairaExact(total)}</p>
          </section>
        ) : <>
        <section className="grid gap-2">
          <p className="label text-[10px]">Items</p>
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-2 sm:grid-cols-[minmax(0,1.6fr)_80px_130px_auto] gap-2 items-start border-beam sm:border-0 p-2 sm:p-0">
              <div className="col-span-2 flex items-center justify-between sm:hidden"><span className="label text-[10px]">Line {i + 1}</span>
                {lines.length > 1 && <button type="button" onClick={() => setLines(lines.filter((_, j) => j !== i))} className="label text-[10px] text-signal flex items-center gap-1 px-2 py-1 border-2 border-signal"><Trash2 className="w-3.5 h-3.5" /> Remove line</button>}</div>
              <div className="grid gap-1 col-span-2 sm:col-span-1 min-w-0">
                <select value={l.variant_id} aria-label={`Product ${i + 1}`} onChange={(e) => {
                  const v = variants.find((x) => x.id === e.target.value);
                  setLine(i, v ? { variant_id: v.id, description: `${v.product}${v.label ? ` · ${v.label}` : ''}`, price: koboToInput(v.retail_price_kobo) } : { variant_id: '' });
                }} className={input}>
                  <option value="">Type your own line…</option>
                  {variants.map((v) => <option key={v.id} value={v.id}>{v.product} · {v.label}</option>)}
                </select>
                <input value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} maxLength={200} placeholder="Description" aria-label={`Description ${i + 1}`} className={input} />
                {l.variant_id && (() => { const v = variants.find((x) => x.id === l.variant_id); return v ? (
                  <span className="font-tech text-[10px] uppercase opacity-70 flex flex-wrap gap-3">
                    <button type="button" className="underline" onClick={() => setLine(i, { price: koboToInput(v.retail_price_kobo) })}>Retail {nairaExact(v.retail_price_kobo)}</button>
                    <button type="button" className="underline" onClick={() => setLine(i, { price: koboToInput(v.wholesale_price_kobo) })}>Wholesale {nairaExact(v.wholesale_price_kobo)}</button>
                  </span>) : null; })()}
              </div>
              <input value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value.replace(/\D/g, '') })} inputMode="numeric" aria-label={`Quantity ${i + 1}`} placeholder="Qty" className={input} />
              <input value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} inputMode="decimal" aria-label={`Price ${i + 1}`} placeholder="Price each, ₦" className={input} />
              <button type="button" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label={`Remove line ${i + 1}`} className="hidden sm:block h-[46px] px-3 border-beam disabled:opacity-30 justify-self-end"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
          <button type="button" onClick={() => setLines([...lines, { ...blankLine }])} className="justify-self-start border-beam px-4 py-2 label flex items-center gap-2 hover:bg-ink hover:text-concrete"><Plus className="w-4 h-4" /> Add a line</button>
        </section>

        <section className="grid sm:grid-cols-2 gap-6">
          <div className="grid gap-3 content-start">
            <label className="grid gap-1"><span className="label text-[10px]">Discount, ₦</span><input value={f.discount} onChange={set('discount')} inputMode="decimal" placeholder="0" className={input} /></label>
            <label className="grid gap-1"><span className="label text-[10px]">Delivery, ₦</span><input value={f.delivery} onChange={set('delivery')} inputMode="decimal" placeholder="0" className={input} /></label>
            <label className="flex items-center gap-3"><input type="checkbox" checked={f.vat} onChange={(e) => setF({ ...f, vat: e.target.checked })} className="w-5 h-5 accent-[#FF3300]" />
              <span>Charge VAT at <input value={f.vatRate} onChange={set('vatRate')} inputMode="decimal" aria-label="VAT rate" className="border-b-2 border-ink bg-transparent w-12 text-center font-tech" />% <span className="opacity-60 text-sm">(only if you are VAT-registered)</span></span></label>
            <label className="flex items-start gap-3 border-2 border-ink p-3"><input type="checkbox" checked={f.credit} onChange={(e) => setF({ ...f, credit: e.target.checked })} className="mt-1 w-5 h-5 accent-[#FF3300]" />
              <span><b>Goods given now, the buyer pays later (credit)</b><span className="block text-sm opacity-70">The products come off stock when you send it, and the buyer shows in Who owes you until they pay. Needs their WhatsApp number. Late payers with an email are reminded by themselves. Free, and not counted in your invoices a month.</span></span></label>
            {!f.credit && <label className="flex items-start gap-3"><input type="checkbox" checked={f.take_stock} onChange={(e) => setF({ ...f, take_stock: e.target.checked })} className="mt-1 w-5 h-5 accent-[#FF3300]" />
              <span><b>When it is paid in full, take the products off stock</b><span className="block text-sm opacity-70">and turn it into a paid order you can pack, send and track.</span></span></label>}
          </div>
          <dl className="border-beam bg-paper p-4 grid gap-1.5 font-tech text-sm content-start">
            <div className="flex justify-between"><dt>Items</dt><dd className="tabular-nums">{nairaExact(sub)}</dd></div>
            {disc > 0 && <div className="flex justify-between"><dt>Discount</dt><dd className="tabular-nums">− {nairaExact(disc)}</dd></div>}
            {vat > 0 && <div className="flex justify-between"><dt>VAT {vatPct}%</dt><dd className="tabular-nums">{nairaExact(vat)}</dd></div>}
            {(k(f.delivery) || 0) > 0 && <div className="flex justify-between"><dt>Delivery</dt><dd className="tabular-nums">{nairaExact(k(f.delivery))}</dd></div>}
            <div className="flex justify-between border-t-2 border-ink pt-2 mt-1 text-lg font-bold"><dt>Total</dt><dd className="tabular-nums">{nairaExact(total)}</dd></div>
          </dl>
        </section>
        </>}

        <section className="grid gap-3">
          <div className="grid gap-1"><span className="label text-[10px]">How to pay you · shown on the invoice</span>
            <p className="border-beam bg-paper px-4 py-3 text-sm">{current.pay_note ?? 'No bank details yet.'} <Link to="/app/settings#pay-to" className="underline">{current.pay_note ? 'Change in Settings' : 'Add them in Settings'}</Link></p>
            <span className="text-xs opacity-70">Every invoice shows your store’s bank details, checked by Woriki, so nobody can put other details on one invoice.</span></div>
          <label className="grid gap-1"><span className="label text-[10px]">Note for the buyer (optional)</span>
            <textarea value={f.notes} onChange={set('notes')} maxLength={1000} rows={2} placeholder="e.g. Thank you for your business. Goods leave our shop once paid." className={input} /></label>
        </section>

        {err && <p role="alert" className="text-sm font-bold text-signal">{err}</p>}
        <div className="flex flex-wrap gap-2">
          <button disabled={busy} className="bg-signal text-white px-8 py-3.5 font-bold uppercase hover:bg-ink disabled:opacity-60">{busy ? 'Saving…' : locked ? 'Save details' : 'Save invoice'}</button>
          <Link to={id ? `/app/invoices/${id}` : '/app/invoices'} className="border-beam px-6 py-3.5 label">Cancel</Link>
        </div>
      </form>
    </>
  );
}

/** /app/invoices/:id — the invoice, sending it, and the money that came in. */
export function InvoiceView() {
  const { id } = useParams();
  const { current } = useMerchant();
  const [i, setI] = useState<Invoice | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Opened from the Bank alert page (?received=<kobo>): the amount from the alert is filled in.
  const [pay, setPay] = useState(() => { const k = Number(new URLSearchParams(window.location.search).get('received')); return { amount: k > 0 ? koboToInput(k) : '', method: 'transfer', note: k > 0 ? 'Matched from bank alert' : '' }; });
  const load = () => { if (supabase && id) supabase.from('invoices').select(SELECT).eq('id', id).single().then(({ data }) => setI(data as Invoice)); };
  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!current || !i) return <p className="p-8 label">Loading…</p>;
  const s = stateOf(i);
  const due = i.total_kobo - i.paid_kobo;
  const first = i.buyer_name.trim().split(/\s+/)[0];
  const text = `Hi ${first}, here is invoice ${i.number} from ${current.name}: ${nairaExact(due)}${i.due_date ? `, due ${day(i.due_date)}` : ''}.\n\n${link(i)}\n\n${i.pay_note ? `Pay to: ${i.pay_note}` : ''}`.trim();
  const remind = `Hi ${first}, a reminder about invoice ${i.number} from ${current.name}: ${nairaExact(due)} is still due${i.due_date ? ` (due ${day(i.due_date)})` : ''}.\n\n${link(i)}`;

  async function send() {
    setBusy(true); setMsg(null);
    const { data, error } = await supabase!.rpc('send_invoice', { p_id: i!.id });
    setBusy(false);
    if (error) { setMsg(errorText(error.message)); return; }
    setMsg((data as { emailed: boolean }).emailed ? `Ready. We emailed it to ${i!.buyer_email}; send it on WhatsApp too.` : 'Ready. Send it on WhatsApp or copy the link.');
    load();
  }
  async function record(e: FormEvent) {
    e.preventDefault();
    const amount = parseNaira(pay.amount);
    if (!amount) { setMsg('Type the amount you received.'); return; }
    setBusy(true); setMsg(null);
    const { data, error } = await supabase!.rpc('record_invoice_payment', { p_id: i!.id, p_amount_kobo: amount, p_method: pay.method, p_note: pay.note || null, p_received_on: null });
    setBusy(false);
    if (error) { setMsg(errorText(error.message)); return; }
    const r = data as Invoice;
    setMsg(r.status === 'paid' ? (r.order_id ? 'Paid in full. The products came off stock and it is now a paid order in Orders.' : 'Paid in full.') : 'Payment recorded.');
    setPay({ amount: '', method: 'transfer', note: '' }); load();
  }

  return (
    <>
      <PageHead title={i.number} sub={`${i.buyer_business || i.buyer_name} · ${nairaExact(i.total_kobo)}`} back="/app/invoices">
        <div className="flex flex-wrap items-center gap-2"><Status s={s} />
          {i.status !== 'draft' && <a href={link(i)} target="_blank" rel="noreferrer" className="btn py-2 px-3 text-[10px]"><ExternalLink className="w-3.5 h-3.5" /> Buyer’s page and PDF</a>}
          {i.status !== 'cancelled' && <Link to={`/app/invoices/${i.id}/edit`} className="btn py-2 px-3 text-[10px]">{i.paid_kobo > 0 || i.stock_taken_at || i.status === 'paid' ? 'Edit details' : 'Edit'}</Link>}
        </div>
      </PageHead>
      {i.buyer_says_paid_at && i.status === 'sent' && (
        <p role="note" className="mx-5 lg:mx-8 mt-4 bg-signal text-white px-4 py-3 text-sm font-bold">{i.buyer_name} says they have paid ({new Date(i.buyer_says_paid_at).toLocaleString('en-NG', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}). Check your own bank app; record it below only when you see the money.</p>
      )}
      <div className="p-5 lg:p-8 grid lg:grid-cols-[1.4fr_1fr] gap-6">
        <section className="border-beam bg-white grid content-start">
          <ul className="divide-y-2 divide-ink/10">
            {[...(i.invoice_lines ?? [])].sort((a, b) => a.position - b.position).map((l) => (
              <li key={l.id} className="px-4 py-3 flex justify-between gap-4 text-sm"><span>{l.quantity} × {l.description} <span className="opacity-60">@ {nairaExact(l.unit_price_kobo)}</span></span><span className="tabular-nums shrink-0">{nairaExact(l.quantity * l.unit_price_kobo)}</span></li>
            ))}
          </ul>
          <dl className="border-t-2 border-ink px-4 py-3 grid gap-1 font-tech text-sm">
            <div className="flex justify-between"><dt>Items</dt><dd>{nairaExact(i.subtotal_kobo)}</dd></div>
            {i.discount_kobo > 0 && <div className="flex justify-between"><dt>Discount</dt><dd>− {nairaExact(i.discount_kobo)}</dd></div>}
            {i.vat_kobo > 0 && <div className="flex justify-between"><dt>VAT {Number(i.vat_percent)}%</dt><dd>{nairaExact(i.vat_kobo)}</dd></div>}
            {i.delivery_kobo > 0 && <div className="flex justify-between"><dt>Delivery</dt><dd>{nairaExact(i.delivery_kobo)}</dd></div>}
            <div className="flex justify-between font-bold text-base border-t-2 border-ink pt-1"><dt>Total</dt><dd>{nairaExact(i.total_kobo)}</dd></div>
            {i.paid_kobo > 0 && <div className="flex justify-between"><dt>Paid</dt><dd>{nairaExact(i.paid_kobo)}</dd></div>}
            {i.paid_kobo > 0 && due > 0 && <div className="flex justify-between font-bold text-signal"><dt>Still due</dt><dd>{nairaExact(due)}</dd></div>}
          </dl>
          <p className="px-4 pb-4 text-xs opacity-70">{[i.buyer_phone, i.buyer_email, i.buyer_address].filter(Boolean).join(' · ')}{i.due_date ? ` · due ${day(i.due_date)}` : ''}{i.seen_at ? ' · the buyer has opened it' : ''}</p>
        </section>

        <aside className="grid gap-4 content-start">
          {i.status === 'draft' && (
            <div className="border-beam bg-paper p-4 grid gap-2">
              <p className="font-bold uppercase">Send it</p>
              <p className="text-sm opacity-80">The buyer gets a page with the items and how to pay you, which they can print or save as a PDF.{i.buyer_email ? ' We email it too.' : ''}</p>
              <PayDetailsGate><button disabled={busy} onClick={send} className="btn btn-accent justify-self-start">{busy ? 'Getting it ready…' : 'Make it ready to send'}</button></PayDetailsGate>
            </div>
          )}
          {i.status === 'sent' && (
            <div className="border-beam bg-paper p-4 grid gap-2">
              <p className="font-bold uppercase">{s === 'overdue' ? 'Remind them' : 'Send it'}</p>
              <PayDetailsGate><div className="flex flex-wrap gap-2">
                {i.buyer_phone && <a href={waLink(i.buyer_phone, s === 'overdue' ? remind : text)} target="_blank" rel="noreferrer" className="bg-[#25D366] text-black border-2 border-ink px-4 py-2 label text-[10px] flex items-center gap-2"><MessageCircle className="w-3.5 h-3.5" /> {s === 'overdue' ? 'Remind on WhatsApp' : 'Send on WhatsApp'}</a>}
                <button onClick={async () => { try { await navigator.clipboard.writeText(link(i)); setMsg('Link copied.'); } catch { /* manual */ } }} className="btn py-2 px-3 text-[10px]"><Copy className="w-3.5 h-3.5" /> Copy link</button>
              </div></PayDetailsGate>
              {!(has(current.plan, 'invoice_reminders') || current.enterprise) && i.buyer_email && <p className="text-xs opacity-70">On Pro, Woriki emails late payers a reminder by itself.</p>}
            </div>
          )}
          {i.status === 'sent' && (
            <form onSubmit={record} className="border-beam bg-white p-4 grid gap-2">
              <p className="font-bold uppercase">Money received</p>
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <input value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} inputMode="decimal" placeholder={`₦ ${koboToInput(due)}`} aria-label="Amount received" className="field" />
                <select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} aria-label="How" className="field">
                  <option value="transfer">Transfer</option><option value="cash">Cash</option><option value="pos">POS</option><option value="other">Other</option>
                </select>
              </div>
              <input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} maxLength={200} placeholder="Note, e.g. transfer reference" aria-label="Note" className="field" />
              <div className="flex flex-wrap gap-2">
                <button disabled={busy} className="btn btn-dark">Record</button>
                <button type="button" disabled={busy} onClick={() => setPay({ ...pay, amount: koboToInput(due) })} className="btn">All of it ({nairaExact(due)})</button>
              </div>
            </form>
          )}
          {(i.invoice_payments ?? []).length > 0 && (
            <div className="border-beam bg-paper p-4 grid gap-1 text-sm">
              <p className="label text-[10px]">Payments</p>
              {(i.invoice_payments ?? []).map((p) => <p key={p.id}>{day(p.received_on)} · {nairaExact(p.amount_kobo)} · {p.method}{p.note ? ` · ${p.note}` : ''}</p>)}
            </div>
          )}
          {i.order_id && <Link to="/app/orders" className="border-beam bg-ink text-concrete p-4 text-sm">Now a paid order: pack it and send it from Orders.</Link>}
          {msg && <p role="status" className="text-sm font-bold">{msg}</p>}
          {i.paid_kobo === 0 && !['paid', 'cancelled'].includes(i.status) && <CancelInvoice i={i} onDone={load} onError={(m) => setMsg(errorText(m))} />}
        </aside>
      </div>
    </>
  );
}

/** Cancelling sits on its own at the bottom, and asks first: it cannot be tapped by mistake next to Save or Record. */
function CancelInvoice({ i, onDone, onError }: { i: Invoice; onDone: () => void; onError: (m: string) => void }) {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const back = i.credit && i.stock_taken_at;
  return (
    <div className="mt-8 border-t-2 border-dashed border-ink pt-4 grid gap-2">
      {!ask ? (
        <button type="button" onClick={() => setAsk(true)} className="justify-self-start border-2 border-signal text-signal px-4 h-11 label text-[10px] flex items-center gap-2"><Trash2 className="w-4 h-4" /> Cancel this invoice</button>
      ) : (
        <div role="alertdialog" aria-label={`Cancel ${i.number}`} className="border-2 border-signal p-4 grid gap-3">
          <p className="text-sm"><b>Cancel {i.number}?</b> The buyer’s link will say it is cancelled.{back ? ' The goods go back into your stock.' : ''} This cannot be undone.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setAsk(false)} className="btn h-12">Keep it</button>
            <button type="button" disabled={busy} onClick={async () => { setBusy(true); const { error } = await supabase!.rpc('cancel_invoice', { p_id: i.id }); setBusy(false); if (error) onError(error.message); else { setAsk(false); onDone(); } }}
              className="btn btn-accent h-12">{busy ? 'Cancelling…' : 'Yes, cancel it'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
