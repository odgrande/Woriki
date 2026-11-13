import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ClipboardPaste, ShieldAlert } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { naira } from '../../lib/money';
import { matchPayment, payExact, readAlert, type OpenInvoice, type OpenOrder } from '../../lib/payAlert';
import { useAppT } from '../../lib/appLang';
import { PageHead } from './AppLayout';
import { useOrders } from './data';

/** 150014 shows as 150,014 while it is typed. */
const grouped = (digits: string) => (digits === '' ? '' : Number(digits).toLocaleString('en-NG'));

/**
 * /app/alert: "Money don enter?" The seller shares their bank alert to Woriki
 * (Android: Share, then Woriki, once the app is installed), pastes it, or types the
 * amount (OPay, Moniepoint and PalmPay alerts cannot be copied). Woriki reads the amount
 * and lists the orders and credit invoices it fits; one tap opens the payment check for
 * that order. Free: no bank link, nothing leaves the phone except the lookup of the
 * store's own orders.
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
    supabase.from('invoices').select('id, number, buyer_name, total_kobo, paid_kobo').eq('merchant_id', current.id).eq('status', 'sent').limit(1000)
      .then(({ data }) => setInvoices(((data ?? []) as { id: string; number: string; buyer_name: string; total_kobo: number; paid_kobo: number }[])
        .map((i) => ({ id: i.id, number: i.number, buyer: i.buyer_name, dueKobo: Number(i.total_kobo) - Number(i.paid_kobo) }))));
  }, [current]);

  const open: OpenOrder[] = useMemo(() => (orders.data ?? [])
    .filter((o) => o.status === 'pending_payment' && o.pay_route === 'direct')
    .map((o) => ({ id: o.id, reference: o.reference, dueKobo: Number(o.subtotal_kobo) + Number(o.delivery_fee_kobo ?? 0), buyer: o.customers?.name ?? null })), [orders.data]);
  // A typed amount wins over the pasted text; either one is read the same way.
  const source = typed ? typed : text;
  const alert = useMemo(() => readAlert(source), [source]);
  const matches = useMemo(() => (alert.amountKobo && alert.credit !== false ? matchPayment(alert.amountKobo, open, invoices, alert.from) : []), [alert, open, invoices]);

  async function paste() {
    setPasteErr(null);
    try { const v = await navigator.clipboard.readText(); if (v.trim()) { setText(v); setTyped(''); } else setPasteErr(t('Nothing copied yet. Copy the bank SMS first: press and hold it, then Copy.')); }
    catch { setPasteErr(t('Your phone did not allow pasting here. Press and hold the box below, then Paste.')); }
  }

  return (
    <>
      <PageHead title={t('Bank alert')} guide="bank-alert" sub={t('Money don enter? Share or paste the bank alert, or type the amount, and Woriki finds the order it is for.')} />
      <div className="p-5 lg:p-8 grid gap-5 max-w-2xl">
        <button type="button" onClick={paste} className="h-16 bg-signal text-white font-extrabold uppercase text-lg flex items-center justify-center gap-3 hover:bg-ink active:scale-[0.99]">
          <ClipboardPaste className="w-6 h-6" aria-hidden /> {t('Paste bank alert')}
        </button>
        {pasteErr && <p role="alert" className="text-sm text-signal">{pasteErr}</p>}
        <label className="grid gap-1">
          <span className="label text-[10px]">{t('Or type the amount you received')}</span>
          <span className="flex items-center border-beam bg-paper">
            <span className="px-4 text-2xl font-extrabold">₦</span>
            <input value={grouped(typed)} onChange={(e) => setTyped(e.target.value.replace(/\D/g, '').slice(0, 12))} inputMode="numeric" placeholder="150,014"
              aria-label={t('Or type the amount you received')} className="h-16 w-full min-w-0 bg-transparent text-3xl font-extrabold tabular-nums outline-none pr-4" />
          </span>
        </label>
        <textarea value={text} onChange={(e) => { setText(e.target.value); setTyped(''); }} rows={3} placeholder={t('Or paste it here: Acct:012****789 Amt:NGN150,014.00 CR Desc:TRF FROM CHIDI…')} aria-label={t('Bank alert text')} className="field text-sm" />

        {source.trim() && (
          <section aria-live="polite" className="grid gap-4">
            {alert.amountKobo === null ? (
              <p className="border-2 border-ink p-4">{t('Woriki could not find an amount in this. Type the amount in the box above, or paste the whole alert with the Amt or ₦ line.')}</p>
            ) : alert.credit === false ? (
              <p className="border-2 border-ink p-4">{t('This looks like money going out ({amount}), not a payment to you.', { amount: naira(alert.amountKobo) })}</p>
            ) : (
              <>
                <div className="border-beam bg-ink text-concrete p-5 grid gap-1">
                  <span className="label text-[10px] opacity-70">{t('Money in')}</span>
                  <span className="text-4xl font-extrabold tabular-nums">{naira(alert.amountKobo)}</span>
                  {alert.from && <span className="font-tech text-xs uppercase opacity-80">{t('From {name}', { name: alert.from })}</span>}
                </div>
                {matches.length === 0 ? (
                  <p className="border-2 border-ink p-4">{t('No open order or invoice is waiting for {amount}.', { amount: naira(alert.amountKobo) })} <Link to="/app/stock?voice=1" className="underline font-bold">{t('Speak sale')}</Link></p>
                ) : (
                  <ul className="grid gap-3">
                    {matches.map((m) => (
                      <li key={m.kind + m.id} className="border-2 border-ink bg-concrete grid">
                        <div className="p-4 grid gap-1">
                          <span className="label text-[10px] opacity-70">{m.kind === 'order' ? t('Order') : t('Invoice')} {m.label} · {
                            m.how === 'exact' ? t('amount matches exactly') : m.how === 'tag' ? t('matches, with delivery added') : m.how === 'part' ? t('part payment') : t('same amount, without the tag')}</span>
                          <span className="text-2xl font-extrabold uppercase tracking-tight leading-tight">{m.buyer ?? t('Buyer')}</span>
                          <span className="text-sm opacity-80">{m.kind === 'order' ? t('Expected {amount}', { amount: naira(m.expectKobo) }) : t('Still owes {amount}', { amount: naira(m.expectKobo) })}</span>
                        </div>
                        <button type="button"
                          onClick={() => navigate(m.kind === 'order' ? `/app/orders?q=${encodeURIComponent(m.label)}&pay=${m.id}` : `/app/invoices/${m.id}?received=${alert.amountKobo}`)}
                          className="h-14 bg-ink text-concrete font-bold uppercase flex items-center justify-center gap-2 hover:bg-signal">
                          {t('Yes, this one')} <ArrowRight className="w-5 h-5" aria-hidden />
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
          <span>{t('Only use an alert from your own bank SMS or bank app. A screenshot or message a buyer sends you is not proof: fraudsters fake them.')}</span>
        </p>
        <details className="border-2 border-ink">
          <summary className="p-4 cursor-pointer label text-[11px] min-h-[52px] flex items-center">{t('How to share an alert in one tap')}</summary>
          <ol className="px-4 pb-4 grid gap-2 text-sm list-decimal pl-9">
            <li>{t('Install Woriki on your Android phone (menu: Install the app).')}</li>
            <li>{t('In your SMS or bank app, press and hold the credit alert, tap Share, then Woriki.')}</li>
            <li>{t('Woriki opens here with the alert read. Tap Yes, this one on the right order.')}</li>
          </ol>
          <p className="px-4 pb-4 text-sm opacity-80">{t('On iPhone: press and hold the alert, Copy, then tap Paste bank alert here. Alerts from OPay, Moniepoint or PalmPay: type the amount.')}</p>
        </details>
        {open.length > 0 && (
          <section className="grid gap-2">
            <h2 className="label text-[11px]">{t('Waiting for payment · {n}', { n: open.length })}</h2>
            <ul className="grid gap-0.5 bg-ink border-2 border-ink">
              {open.slice(0, 30).map((o) => (
                <li key={o.id} className="bg-concrete px-4 py-3 flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate"><b>{o.buyer ?? t('Buyer')}</b> · <span className="font-tech text-xs">{o.reference}</span></span>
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
