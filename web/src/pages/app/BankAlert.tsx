import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ClipboardPaste, ShieldAlert } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { naira } from '../../lib/money';
import { matchPayment, readAlert, type How, type OpenInvoice, type OpenOrder } from '../../lib/payAlert';
import { useAppT } from '../../lib/appLang';
import { PageHead } from './AppLayout';
import { useOrders } from './data';

/** 150000 shows as 150,000 while it is typed. */
const grouped = (digits: string) => (digits === '' ? '' : Number(digits).toLocaleString('en-NG'));
const WHY: Record<How, string> = {
  ref: 'its number is in the alert', phone: 'their phone is in the alert', exact: 'same amount',
  name: 'same name, a bit more (delivery?)', part: 'part payment',
};

/**
 * /app/alert: "Money came in?" The seller shares their bank alert to Woriki
 * (Android: Share, then Woriki), pastes it, or types the amount (OPay, Moniepoint
 * and PalmPay alerts cannot be copied). Buyers pay the agreed price, nothing added,
 * so Woriki shows every order and credit sale that fits as a big button with the
 * buyer's name: the seller taps the buyer who paid. One tap opens the payment check.
 */
export default function BankAlert() {
  const { current } = useMerchant();
  const { t } = useAppT();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // A shared alert arrives as ?text= (and sometimes ?title=); both are read.
  const shared = [params.get('title'), params.get('text'), params.get('url')].filter(Boolean).join(' ');
  const [text, setText] = useState(shared);
  const [typed, setTyped] = useState('');
  // Read once, then cleared from the address so the alert does not stay in the browser history.
  useEffect(() => { if (shared) navigate('/app/alert', { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [pasteErr, setPasteErr] = useState<string | null>(null);
  const orders = useOrders(current?.id);
  const [invoices, setInvoices] = useState<OpenInvoice[]>([]);
  useEffect(() => {
    if (!current || !supabase) return;
    supabase.from('invoices').select('id, number, buyer_name, buyer_phone, total_kobo, paid_kobo').eq('merchant_id', current.id).eq('status', 'sent').limit(1000)
      .then(({ data }) => setInvoices(((data ?? []) as { id: string; number: string; buyer_name: string; buyer_phone: string | null; total_kobo: number; paid_kobo: number }[])
        .map((i) => ({ id: i.id, number: i.number, buyer: i.buyer_name, phone: i.buyer_phone, dueKobo: Number(i.total_kobo) - Number(i.paid_kobo) }))));
  }, [current]);

  const open: OpenOrder[] = useMemo(() => (orders.data ?? [])
    .filter((o) => o.status === 'pending_payment' && o.pay_route === 'direct')
    .map((o) => ({ id: o.id, reference: o.reference, dueKobo: Number(o.subtotal_kobo) + Number(o.delivery_fee_kobo ?? 0), buyer: o.customers?.name ?? null, phone: o.customers?.phone ?? null })), [orders.data]);
  // A typed amount wins over the pasted text; either one is read the same way.
  const source = typed ? typed : text;
  const alert = useMemo(() => readAlert(source), [source]);
  const matches = useMemo(() => (alert.amountKobo && alert.credit !== false
    ? matchPayment(alert.amountKobo, open, invoices, alert.from, alert.ref, alert.phone) : []), [alert, open, invoices]);
  const go = (kind: 'order' | 'invoice', id: string, label: string) =>
    navigate(kind === 'order' ? `/app/orders?q=${encodeURIComponent(label)}&pay=${id}` : `/app/invoices/${id}${alert.amountKobo ? `?received=${alert.amountKobo}` : ''}`);

  async function paste() {
    setPasteErr(null);
    try { const v = await navigator.clipboard.readText(); if (v.trim()) { setText(v); setTyped(''); } else setPasteErr(t('Nothing copied yet. Copy the bank SMS first: press and hold it, then Copy.')); }
    catch { setPasteErr(t('Your phone did not allow pasting here. Press and hold the box below, then Paste.')); }
  }

  const waiting = [
    ...open.map((o) => ({ kind: 'order' as const, id: o.id, label: o.reference, buyer: o.buyer ?? t('Buyer'), due: o.dueKobo })),
    ...invoices.filter((i) => i.dueKobo > 0).map((i) => ({ kind: 'invoice' as const, id: i.id, label: i.number, buyer: i.buyer, due: i.dueKobo })),
  ];
  const buyerButton = (k: 'order' | 'invoice', id: string, label: string, buyer: string, due: number, why?: string) => (
    <li key={k + id}>
      <button type="button" onClick={() => go(k, id, label)}
        className="w-full min-h-[76px] px-4 py-3 border-2 border-ink bg-concrete hover:bg-ink hover:text-concrete text-left grid grid-cols-[1fr_auto] items-center gap-3">
        <span className="grid gap-0.5 min-w-0">
          <span className="text-xl font-extrabold uppercase tracking-tight leading-tight truncate">{buyer}</span>
          <span className="font-tech text-[10px] uppercase opacity-70 truncate">{k === 'order' ? t('Order') : t('On credit')} {label}{why ? ` · ${t(why)}` : ''}</span>
        </span>
        <span className="flex items-center gap-2 font-extrabold tabular-nums whitespace-nowrap">{naira(due)} <ArrowRight className="w-5 h-5" aria-hidden /></span>
      </button>
    </li>
  );

  return (
    <>
      <PageHead title={t('Bank alert')} guide="bank-alert" sub={t('Money came in? Share or paste the bank alert, or type the amount, then tap the buyer who paid.')} />
      <div className="p-5 lg:p-8 grid gap-6 lg:grid-cols-2 lg:items-start">
        <div className="grid gap-5 min-w-0">
          <button type="button" onClick={paste} className="h-16 bg-signal text-white font-extrabold uppercase text-lg flex items-center justify-center gap-3 hover:bg-ink active:scale-[0.99]">
            <ClipboardPaste className="w-6 h-6" aria-hidden /> {t('Paste bank alert')}
          </button>
          {pasteErr && <p role="alert" className="text-sm text-signal">{pasteErr}</p>}
          <label className="grid gap-1">
            <span className="label text-[10px]">{t('Or type the amount you received')}</span>
            <span className="flex items-center border-beam bg-paper">
              <span className="px-4 text-2xl font-extrabold">₦</span>
              <input value={grouped(typed)} onChange={(e) => setTyped(e.target.value.replace(/\D/g, '').slice(0, 12))} inputMode="numeric" placeholder="150,000"
                aria-label={t('Or type the amount you received')} className="h-16 w-full min-w-0 bg-transparent text-3xl font-extrabold tabular-nums outline-none pr-4" />
            </span>
          </label>
          <textarea value={text} onChange={(e) => { setText(e.target.value); setTyped(''); }} rows={3} placeholder={t('Or paste it here: Acct:012****789 Amt:NGN150,000.00 CR Desc:TRF FROM CHIDI…')} aria-label={t('Bank alert text')} className="field text-sm" />
          <p className="text-sm flex gap-2 items-start border-l-4 border-signal pl-3">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-signal" aria-hidden />
            <span>{t('Only use an alert from your own bank SMS or bank app. A screenshot or message a buyer sends you is not proof: fraudsters fake them.')}</span>
          </p>
          <details className="border-2 border-ink">
            <summary className="p-4 cursor-pointer label text-[11px] min-h-[52px] flex items-center">{t('How to share an alert in one tap')}</summary>
            <ol className="px-4 pb-4 grid gap-2 text-sm list-decimal pl-9">
              <li>{t('Install Woriki on your Android phone (menu: Install the app).')}</li>
              <li>{t('In your SMS or bank app, press and hold the credit alert, tap Share, then Woriki.')}</li>
              <li>{t('Woriki opens here with the alert read. Tap the buyer who paid.')}</li>
            </ol>
            <p className="px-4 pb-4 text-sm opacity-80">{t('On iPhone: press and hold the alert, Copy, then tap Paste bank alert here. Alerts from OPay, Moniepoint or PalmPay: type the amount.')}</p>
          </details>
        </div>

        <div className="grid gap-5 min-w-0">
          {source.trim() && (
            <section aria-live="polite" className="grid gap-3">
              {alert.amountKobo === null ? (
                <p className="border-2 border-ink p-4">{t('Woriki could not find an amount in this. Type the amount in the box, or paste the whole alert with the Amt or ₦ line.')}</p>
              ) : alert.credit === false ? (
                <p className="border-2 border-ink p-4">{t('This looks like money going out ({amount}), not a payment to you.', { amount: naira(alert.amountKobo) })}</p>
              ) : (
                <>
                  <div className="border-beam bg-ink text-concrete p-5 grid gap-1">
                    <span className="label text-[10px] opacity-70">{t('Money in')}</span>
                    <span className="text-4xl font-extrabold tabular-nums">{naira(alert.amountKobo)}</span>
                    {alert.from && <span className="font-tech text-xs uppercase opacity-80">{t('From {name}', { name: alert.from })}</span>}
                  </div>
                  {matches.length === 0
                    ? <p className="border-2 border-ink p-4">{t('No open order or credit sale is waiting for {amount}. If you know who paid, tap them below.', { amount: naira(alert.amountKobo) })}</p>
                    : <>
                        <h2 className="label text-[11px]">{matches.length > 1 ? t('Who paid you? Tap the buyer') : t('Is it this buyer? Tap to check and confirm')}</h2>
                        <ul className="grid gap-2">{matches.map((m) => buyerButton(m.kind, m.id, m.label, m.buyer ?? t('Buyer'), m.expectKobo, WHY[m.how]))}</ul>
                      </>}
                </>
              )}
            </section>
          )}
          {waiting.length > 0 && (
            <section className="grid gap-2">
              <h2 className="label text-[11px]">{t('Waiting for payment · {n}', { n: waiting.length })}</h2>
              <ul className="grid gap-2">{waiting.slice(0, 40).map((w) => buyerButton(w.kind, w.id, w.label, w.buyer, w.due))}</ul>
            </section>
          )}
          {orders.data && waiting.length === 0 && !source.trim() && <p className="border-2 border-ink p-4 text-sm">{t('Nobody is waiting to pay you right now.')}</p>}
        </div>
      </div>
    </>
  );
}
