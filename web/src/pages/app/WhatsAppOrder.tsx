import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Copy, MessageCircle, Plus, Trash2, Wallet } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { naira } from '../../lib/money';
import { PageHead } from './AppLayout';
import { useProducts } from './data';
import { waLink } from '../../lib/whatsapp';

type Line = { variant_id: string; quantity: string };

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
  const [lines, setLines] = useState<Line[]>([{ variant_id: '', quantity: '1' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ pay: string; track: string; ref: string; total: number } | null>(null);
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
    const v = variants.find((x) => x.id === (l.variant_id || variants[0]?.id));
    return s + (v ? v.retail_price_kobo * (Number(l.quantity) || 0) : 0);
  }, 0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !current) return;
    setBusy(true); setError(null);
    const items = lines.map((l) => ({ variant_id: l.variant_id || variants[0]?.id, quantity: Number(l.quantity) })).filter((i) => i.variant_id && i.quantity > 0);
    const { data: res, error } = await supabase.functions.invoke('create-checkout', {
      body: { merchant: current.slug, name, phone, items, channel: 'whatsapp' },
    });
    setBusy(false);
    if (error || !res?.checkout_url) {
      let message = 'Could not create the order. Try again.';
      try { const b = await (error as { context?: Response })?.context?.json(); if (b?.error) message = b.error; } catch { /* default */ }
      setError(message); return;
    }
    setResult({ pay: res.checkout_url, track: res.tracking_url, ref: res.order_reference, total: res.subtotal_kobo ?? preview });
  }

  const draft = result
    ? `Hi ${name.split(' ')[0]}, your order ${result.ref} from ${current?.name} is ready. Your pieces are held for ${current?.hold_minutes ?? 15} minutes.\n\nPay here (card or transfer): ${result.pay}\n\nTrack your order: ${result.track}`
    : '';
  useEffect(() => { setText(draft); }, [draft]);
  const message = text || draft;

  if (result) {
    return (
      <>
        <PageHead title="Send it on WhatsApp" sub="The stock is held. Send this message to the buyer; when they pay, the order shows as paid here." />
        <div className="p-5 lg:p-8 max-w-2xl grid gap-4 min-w-0">
          <label className="grid gap-1.5 min-w-0"><span className="label text-[10px]">Message to the buyer · you can edit it</span>
            {/* Long payment links wrap inside the box on a phone instead of pushing the page sideways. */}
            <textarea value={message} onChange={(e) => { setText(e.target.value); setCopied(false); }} rows={9}
              className="w-full min-w-0 border-beam bg-paper p-4 font-tech text-xs leading-relaxed resize-y [overflow-wrap:anywhere]" /></label>
          <div className="grid sm:flex sm:flex-wrap gap-2">
            <a href={waLink(phone, message)} target="_blank" rel="noreferrer"
              className="bg-[#25D366] text-black px-5 py-3 label font-bold flex items-center justify-center gap-2"><MessageCircle className="w-4 h-4" /> Open WhatsApp chat</a>
            <button onClick={async () => { try { await navigator.clipboard.writeText(message); setCopied(true); } catch { /* manual */ } }}
              className="border-beam px-5 py-3 label flex items-center justify-center gap-2 hover:bg-ink hover:text-concrete"><Copy className="w-4 h-4" /> {copied ? 'Copied' : 'Copy message'}</button>
            <button onClick={() => { setResult(null); setName(''); setPhone(''); setLines([{ variant_id: '', quantity: '1' }]); setCopied(false); setText(''); }}
              className="border-beam px-5 py-3 label hover:bg-ink hover:text-concrete">New WhatsApp order</button>
          </div>
        </div>
      </>
    );
  }

  const input = 'border-beam bg-paper px-3 py-2.5 font-tech text-sm w-full min-w-0';
  if (online === false) {
    return (
      <>
        <PageHead title="WhatsApp order" sub="Payment links for WhatsApp buyers open once your own Bachs payment account is active." />
        <div className="p-5 lg:p-8 max-w-2xl grid gap-4">
          <div className="border-beam bg-paper p-5 grid gap-3">
            <p className="font-bold uppercase flex items-center gap-2"><Wallet className="w-5 h-5" /> Get your own payment account first</p>
            <p className="text-sm opacity-80">Card and transfer payments go straight into the store’s own Bachs account, never through Woriki. Until yours is active, agree WhatsApp orders in the chat and the buyer pays you directly. Your store page sends buyers’ orders to your WhatsApp the same way.</p>
            <Link to="/app/payouts" className="justify-self-start bg-signal text-white px-6 py-3 font-bold uppercase hover:bg-ink hover:text-concrete">Set up payments</Link>
          </div>
        </div>
      </>
    );
  }
  return (
    <>
      <PageHead title="WhatsApp order" sub="A buyer asked in a chat? Put the order in here. Stock is held at once and you get a payment link to send back. Wholesale prices apply automatically for approved buyers and quantities at your minimum." />
      <form onSubmit={submit} className="p-5 lg:p-8 max-w-3xl grid gap-5">
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="grid gap-1"><span className="label text-[10px]">Buyer's name</span><input id="wa-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Chioma Eze" className={input} /></label>
          <label className="grid gap-1"><span className="label text-[10px]">Buyer's WhatsApp number</span><input id="wa-phone" required inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0803 123 4567" className={input} /></label>
        </div>
        <div className="grid gap-2">
          <span className="label text-[10px]">Items</span>
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_72px_auto] gap-2">
              <select aria-label={`Item ${i + 1}`} value={l.variant_id || variants[0]?.id || ''} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, variant_id: e.target.value } : x)))} className={input}>
                {variants.map((v) => <option key={v.id} value={v.id}>{v.product} · {v.label} · {Math.max(v.stock_on_hand - v.stock_reserved, 0)} left</option>)}
              </select>
              <input aria-label={`Quantity ${i + 1}`} inputMode="numeric" value={l.quantity} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value.replace(/\D/g, '') } : x)))} className={input} />
              <button type="button" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label={`Remove item ${i + 1}`} className="px-3 border-beam disabled:opacity-30"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
          <button type="button" onClick={() => setLines([...lines, { variant_id: '', quantity: '1' }])} className="justify-self-start border-beam px-4 py-2 label flex items-center gap-2 hover:bg-ink hover:text-concrete"><Plus className="w-4 h-4" /> Add item</button>
        </div>
        <p className="font-tech text-xs uppercase opacity-70">About {naira(preview)} at normal prices. The exact total (with any wholesale price) is set when you create the order.</p>
        {error && <p role="alert" className="font-tech text-xs text-signal">{error}</p>}
        <button disabled={busy || variants.length === 0} className="justify-self-start bg-signal text-white px-8 py-3.5 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-60">
          {busy ? 'Holding stock…' : 'Hold stock and make payment link'}
        </button>
      </form>
    </>
  );
}
