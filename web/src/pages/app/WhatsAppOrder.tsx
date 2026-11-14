import { useEffect, useMemo, useState, type FormEvent } from 'react';
import PayDetailsGate from '../../components/PayDetailsGate';
import { Link } from 'react-router-dom';
import { Copy, MessageCircle, Search, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { naira } from '../../lib/money';
import { PageHead } from './AppLayout';
import { useProducts } from './data';
import { waLink } from '../../lib/whatsapp';

type Line = { variant_id: string; quantity: string };
type Known = { name: string; phone: string };

/**
 * A buyer asked on WhatsApp. Staff put the order in here: stock is held at
 * once, and Woriki makes a payment link to paste back into the chat. No
 * per-message charge: it is an ordinary WhatsApp message you send yourself.
 */
export default function WhatsAppOrder() {
  const { current } = useMerchant();
  const { data } = useProducts(current?.id);
  const variants = useMemo(() => (data ?? []).filter((p) => p.is_active).flatMap((p) => p.product_variants.map((v) => ({ ...v, product: p.name }))), [data]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [find, setFind] = useState('');
  // Buyers the store already knows: their number fills in from their name.
  const [known, setKnown] = useState<Known[]>([]);
  useEffect(() => {
    if (!supabase || !current) return;
    supabase.from('customers').select('name, phone').eq('merchant_id', current.id).not('phone', 'is', null).order('created_at', { ascending: false }).limit(2000)
      .then(({ data }) => setKnown(((data ?? []) as { name: string | null; phone: string }[]).filter((b) => b.name).map((b) => ({ name: b.name!, phone: b.phone }))));
  }, [current]);
  const found = useMemo(() => {
    const q = find.trim().toLowerCase();
    if (!q) return [];
    return variants.filter((v) => `${v.product} ${v.label}`.toLowerCase().includes(q)).slice(0, 20);
  }, [find, variants]);
  const add = (id: string) => { setLines((ls) => ls.some((l) => l.variant_id === id) ? ls : [...ls, { variant_id: id, quantity: '1' }]); setFind(''); };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ pay: string; track: string; ref: string; total: number; until?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  // The message can be edited before it goes: what is in the box is what is sent.
  const [text, setText] = useState('');
  // Payment links only for a store paid into its own Bachs account (Woriki never takes in a store's money).
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => {
    if (!supabase || !current) return;
    supabase.rpc('store_pays_online', { p_merchant_slug: current.slug }).then(({ data }) => setOnline(data !== false));
  }, [current]);

  const preview = lines.reduce((s, l) => {
    const v = variants.find((x) => x.id === l.variant_id);
    return s + (v ? v.retail_price_kobo * (Number(l.quantity) || 0) : 0);
  }, 0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !current) return;
    setBusy(true); setError(null);
    const items = lines.map((l) => ({ variant_id: l.variant_id, quantity: Number(l.quantity) })).filter((i) => i.variant_id && i.quantity > 0);
    if (!items.length) { setBusy(false); setError('Search and add at least one item.'); return; }
    const { data: res, error } = await supabase.functions.invoke('create-checkout', {
      body: { merchant: current.slug, name, phone, items, channel: 'whatsapp' },
    });
    setBusy(false);
    if (!error && res?.direct) {
      // Paid to the store directly: saved and held, no payment link.
      setResult({ pay: '', track: res.tracking_url, ref: res.order_reference, total: res.subtotal_kobo ?? preview,
        until: new Date(res.hold_expires_at).toLocaleString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) });
      return;
    }
    if (error || !res?.checkout_url) {
      let message = 'Could not create the order. Try again.';
      try { const b = await (error as { context?: Response })?.context?.json(); if (b?.error) message = b.error; } catch { /* default */ }
      setError(message); return;
    }
    setResult({ pay: res.checkout_url, track: res.tracking_url, ref: res.order_reference, total: res.subtotal_kobo ?? preview });
  }

  const draft = result?.until
    ? `Hi ${name.split(' ')[0]}, your order ${result.ref} from ${current?.name} is saved: ${naira(result.total)}. Your pieces are held until ${result.until}.

Amount to pay: ${naira(result.total)}.
${current?.pay_note ? `Pay to: ${current.pay_note}` : 'We will send our account details here.'}

Track your order: ${result.track}`
    : result
    ? `Hi ${name.split(' ')[0]}, your order ${result.ref} from ${current?.name} is ready. Your pieces are held for ${current?.hold_minutes ?? 15} minutes.\n\nPay here (card or transfer): ${result.pay}\n\nTrack your order: ${result.track}`
    : '';
  useEffect(() => { setText(draft); }, [draft]);
  const message = text || draft;

  if (result) {
    return (
      <>
        <PageHead title="Send it on WhatsApp" sub={result.until ? 'The stock is held. Send this message; when the money is in your account, open the order and tap Payment received.' : 'The stock is held. Send this message to the buyer; when they pay, the order shows as paid here.'} />
        <div className="p-5 lg:p-8 grid gap-4 min-w-0">
          <label className="grid gap-1.5 min-w-0"><span className="label text-[10px]">Message to the buyer · you can edit it</span>
            {/* Long payment links wrap inside the box on a phone instead of pushing the page sideways. */}
            <textarea value={message} onChange={(e) => { setText(e.target.value); setCopied(false); }} rows={9}
              className="w-full min-w-0 border-beam bg-paper p-4 font-tech text-xs leading-relaxed resize-y [overflow-wrap:anywhere]" /></label>
          <div className="grid sm:flex sm:flex-wrap gap-2">
            <a href={waLink(phone, message)} target="_blank" rel="noreferrer"
              className="bg-[#25D366] text-black px-5 py-3 label font-bold flex items-center justify-center gap-2"><MessageCircle className="w-4 h-4" /> Open WhatsApp chat</a>
            <button onClick={async () => { try { await navigator.clipboard.writeText(message); setCopied(true); } catch { /* manual */ } }}
              className="border-beam px-5 py-3 label flex items-center justify-center gap-2 hover:bg-ink hover:text-concrete"><Copy className="w-4 h-4" /> {copied ? 'Copied' : 'Copy message'}</button>
            <button onClick={() => { setResult(null); setName(''); setPhone(''); setLines([]); setCopied(false); setText(''); }}
              className="border-beam px-5 py-3 label hover:bg-ink hover:text-concrete">New WhatsApp order</button>
          </div>
        </div>
      </>
    );
  }

  const input = 'border-beam bg-paper px-3 py-2.5 font-tech text-sm w-full min-w-0';
  return (
    <>
      <PageHead title="WhatsApp order" sub={online === false
        ? 'A buyer asked in a chat? Put the order in here. Stock is held at once and you get a ready message with your payment details and their tracking link. They pay you directly. Wholesale prices apply automatically.'
        : 'A buyer asked in a chat? Put the order in here. Stock is held at once and you get a payment link to send back. Wholesale prices apply automatically for approved buyers and quantities at your minimum.'} />
      {online === false && !current?.pay_note && <p className="mx-5 lg:mx-8 mt-4 text-sm border-l-4 border-signal pl-3">Add how buyers pay you in <Link to="/app/settings" className="underline">Settings</Link>, and Woriki puts it in every reply.</p>}
      <form onSubmit={submit} className="p-5 lg:p-8 grid gap-5">
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="grid gap-1"><span className="label text-[10px]">Buyer's name</span><input id="wa-name" required value={name} list="wa-known" onChange={(e) => { setName(e.target.value); const k = known.find((b) => b.name.toLowerCase() === e.target.value.trim().toLowerCase()); if (k) setPhone(k.phone); }} placeholder="Chioma Eze" className={input} />
            <datalist id="wa-known">{known.slice(0, 300).map((b) => <option key={b.phone} value={b.name}>{b.phone}</option>)}</datalist></label>
          <label className="grid gap-1"><span className="label text-[10px]">Buyer's WhatsApp number</span><input id="wa-phone" required inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0803 123 4567" className={input} /></label>
        </div>
        <div className="grid gap-2">
          <span className="label text-[10px]">Items · search and tap to add</span>
          <span className="flex items-center border-beam bg-paper"><Search className="w-4 h-4 mx-3 opacity-60" aria-hidden />
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Type lace, ankara, carton…" aria-label="Search items" className="h-12 w-full min-w-0 bg-transparent outline-none pr-3" /></span>
          {found.length > 0 && (
            <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {found.map((v) => (
                <li key={v.id}><button type="button" onClick={() => add(v.id)} className="w-full min-h-[52px] px-3 py-2 text-left border-2 border-ink bg-concrete hover:bg-ink hover:text-concrete grid">
                  <span className="font-bold leading-tight">{v.product}{v.label && v.label !== 'Default' ? ` · ${v.label}` : ''}</span>
                  <span className="font-tech text-[10px] uppercase opacity-70">{naira(v.retail_price_kobo)} · {Math.max(v.stock_on_hand - v.stock_reserved, 0)} left</span>
                </button></li>
              ))}
            </ul>
          )}
          {find.trim() && found.length === 0 && <p className="text-sm">No item with that name.</p>}
          {lines.map((l, i) => {
            const v = variants.find((x) => x.id === l.variant_id);
            return (
              <div key={l.variant_id} className="grid grid-cols-[minmax(0,1fr)_80px_auto] gap-2 items-center border-2 border-ink bg-paper p-2">
                <span className="min-w-0 font-bold truncate">{v ? `${v.product}${v.label && v.label !== 'Default' ? ` · ${v.label}` : ''}` : 'Item'}</span>
                <input aria-label={`Quantity ${i + 1}`} inputMode="numeric" value={l.quantity} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value.replace(/\D/g, '') } : x)))} className={`${input} text-center font-bold`} />
                <button type="button" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label={`Remove item ${i + 1}`} className="h-11 px-3 border-2 border-ink"><Trash2 className="w-4 h-4" /></button>
              </div>
            );
          })}
        </div>
        <p className="font-tech text-xs uppercase opacity-70">About {naira(preview)} at normal prices. The exact total (with any wholesale price) is set when you create the order.</p>
        {error && <p role="alert" className="font-tech text-xs text-signal">{error}</p>}
        <PayDetailsGate what="Buyers pay you by bank transfer: the WhatsApp message carries your bank details. Add them once, then hold the stock.">
        <button disabled={busy || variants.length === 0} className="justify-self-start bg-signal text-white px-8 py-3.5 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-60">
          {busy ? 'Holding stock…' : online === false ? 'Hold stock and write the message' : 'Hold stock and make payment link'}
        </button>
        </PayDetailsGate>
      </form>
    </>
  );
}
