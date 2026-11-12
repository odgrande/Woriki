import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ClipboardPaste, ShieldAlert } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { naira } from '../../lib/money';
import { matchPayment, payExact, readAlert, type OpenInvoice, type OpenOrder } from '../../lib/payAlert';
import { PageHead } from './AppLayout';
import { useOrders } from './data';

/**
 * /app/alert: "Money don enter?" The seller shares their bank alert to Woriki
 * (Android: Share, then Woriki, once the app is installed) or pastes it. Woriki
 * reads the amount and lists the orders and credit invoices it fits; one tap
 * opens the usual Payment received check for that order. Free: no bank link,
 * nothing leaves the phone except the lookup of the store's own orders.
 */
export default function BankAlert() {
  const { current } = useMerchant();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // A shared alert arrives as ?text= (and sometimes ?title=); both are read.
  const shared = [params.get('title'), params.get('text'), params.get('url')].filter(Boolean).join(' ');
  const [text, setText] = useState(shared);
  // Read once, then cleared from the address so the alert does not stay in the browser history.
  useEffect(() => { if (shared) navigate('/app/alert', { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [pasteErr, setPasteErr] = useState<string | null>(null);
  const orders = useOrders(current?.id);
  const [invoices, setInvoices] = useState<OpenInvoice[]>([]);
  useEffect(() => {
    if (!current || !supabase) return;
    supabase.from('invoices').select('id, number, buyer_name, total_kobo, paid_kobo').eq('merchant_id', current.id).eq('status', 'sent').limit(1000)
      .then(({ data }) => setInvoices(((data ?? []) as { id: string; number: string; buyer_name: string; total_kobo: number; paid_kobo: number }[])
        .map((i) => ({ id: i.id, number: i.number, buyer: i.buyer_name, dueKobo: Number(i.total_kobo) - Number(i.paid_kobo) }))));
  }, [current]);

  const open: OpenOrder[] = useMemo(() => (orders.data ?? [])
    .filter((o) => o.status === 'pending_payment' && o.pay_route === 'direct')
    .map((o) => ({ id: o.id, reference: o.reference, dueKobo: Number(o.subtotal_kobo) + Number(o.delivery_fee_kobo ?? 0), buyer: o.customers?.name ?? null })), [orders.data]);
  const alert = useMemo(() => readAlert(text), [text]);
  const matches = useMemo(() => (alert.amountKobo && alert.credit !== false ? matchPayment(alert.amountKobo, open, invoices, alert.from) : []), [alert, open, invoices]);

  async function paste() {
    setPasteErr(null);
    try { const t = await navigator.clipboard.readText(); if (t.trim()) setText(t); else setPasteErr('Nothing copied yet. Copy the bank SMS first: press and hold it, then Copy.'); }
    catch { setPasteErr('Your phone did not allow pasting here. Press and hold the box below, then Paste.'); }
  }

  return (
    <>
      <PageHead title="Bank alert" sub="Money don enter? Share or paste the bank alert and Woriki finds the order it is for." />
      <div className="p-5 lg:p-8 grid gap-5 max-w-2xl">
        <button type="button" onClick={paste} className="h-16 bg-signal text-white font-extrabold uppercase text-lg flex items-center justify-center gap-3 hover:bg-ink active:scale-[0.99]">
          <ClipboardPaste className="w-6 h-6" aria-hidden /> Paste bank alert
        </button>
        {pasteErr && <p role="alert" className="text-sm text-signal">{pasteErr}</p>}
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder="Or paste it here: Acct:012****789 Amt:NGN150,014.00 CR Desc:TRF FROM CHIDI…" aria-label="Bank alert text" className="field text-sm" />

        {text.trim() && (
          <section aria-live="polite" className="grid gap-4">
            {alert.amountKobo === null ? (
              <p className="border-2 border-ink p-4">Woriki could not find an amount in this. Paste the whole alert, with the <b>Amt</b> or <b>₦</b> line.</p>
            ) : alert.credit === false ? (
              <p className="border-2 border-ink p-4">This looks like money <b>going out</b> ({naira(alert.amountKobo)}), not a payment to you.</p>
            ) : (
              <>
                <div className="border-beam bg-ink text-concrete p-5 grid gap-1">
                  <span className="label text-[10px] opacity-70">Money in</span>
                  <span className="text-4xl font-extrabold tabular-nums">{naira(alert.amountKobo)}</span>
                  {alert.from && <span className="font-tech text-xs uppercase opacity-80">From {alert.from}</span>}
                </div>
                {matches.length === 0 ? (
                  <p className="border-2 border-ink p-4">No open order or invoice is waiting for {naira(alert.amountKobo)}. If it is for a sale you have not recorded yet, tap <Link to="/app/stock?voice=1" className="underline font-bold">Speak sale</Link>.</p>
                ) : (
                  <ul className="grid gap-3">
                    {matches.map((m) => (
                      <li key={m.kind + m.id} className="border-2 border-ink bg-concrete grid">
                        <div className="p-4 grid gap-1">
                          <span className="label text-[10px] opacity-70">{m.kind === 'order' ? 'Order' : 'Invoice'} {m.label}{m.how === 'exact' ? ' · amount matches exactly' : m.how === 'tag' ? ' · matches, with delivery added' : m.how === 'part' ? ' · part payment' : ' · same amount, without the tag'}</span>
                          <span className="text-2xl font-extrabold uppercase tracking-tight leading-tight">{m.buyer ?? 'Buyer'}</span>
                          <span className="text-sm opacity-80">{m.kind === 'order' ? `Expected ${naira(m.expectKobo)}` : `Still owes ${naira(m.expectKobo)}`}</span>
                        </div>
                        <button type="button"
                          onClick={() => navigate(m.kind === 'order' ? `/app/orders?q=${encodeURIComponent(m.label)}&pay=${m.id}` : `/app/invoices/${m.id}?received=${alert.amountKobo}`)}
                          className="h-14 bg-ink text-concrete font-bold uppercase flex items-center justify-center gap-2 hover:bg-signal">
                          Yes, this one <ArrowRight className="w-5 h-5" aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>
        )}

        <p className="text-sm flex gap-2 items-start border-l-4 border-signal pl-3">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-signal" aria-hidden />
          <span>Only use an alert from <b>your own</b> bank SMS or bank app. A screenshot or message a buyer sends you is not proof: fraudsters fake them.</span>
        </p>
        <details className="border-2 border-ink">
          <summary className="p-4 cursor-pointer label text-[11px] min-h-[52px] flex items-center">How to share an alert in one tap</summary>
          <ol className="px-4 pb-4 grid gap-2 text-sm list-decimal pl-9">
            <li>Install Woriki on your Android phone (menu: Install the app).</li>
            <li>In your SMS or bank app, press and hold the credit alert, tap <b>Share</b>, then <b>Woriki</b>.</li>
            <li>Woriki opens here with the alert read. Tap <b>Yes, this one</b> on the right order.</li>
          </ol>
          <p className="px-4 pb-4 text-sm opacity-80">On iPhone: press and hold the alert, Copy, then tap Paste bank alert here.</p>
        </details>
        {open.length > 0 && (
          <section className="grid gap-2">
            <h2 className="label text-[11px]">Waiting for payment · {open.length}</h2>
            <ul className="grid gap-0.5 bg-ink border-2 border-ink">
              {open.slice(0, 30).map((o) => (
                <li key={o.id} className="bg-concrete px-4 py-3 flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate"><b>{o.buyer ?? 'Buyer'}</b> · <span className="font-tech text-xs">{o.reference}</span></span>
                  <span className="font-bold tabular-nums whitespace-nowrap">{naira(payExact(o.dueKobo, o.reference))}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
