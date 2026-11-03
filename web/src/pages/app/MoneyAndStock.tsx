import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, MessageCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { naira } from '../../lib/money';
import { waLink } from '../../lib/whatsapp';
import type { Merchant } from '../../lib/merchant';

export type Owed = { buyer: string; phone: string | null; owed_kobo: number; invoices: number; credit_invoices: number; oldest_due: string | null; days_overdue: number; token: string; number: string };
export type Forecast = { variant_id: string; product: string; label: string; available: number; sold_28d: number; days_left: number; reorder: number };
export type Due = { customer_id: string; name: string; phone: string; orders: number; every_days: number; last_order: string; days_since: number; usual: string | null };

const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

/** The one-tap WhatsApp reminder for money owed: polite, with the invoice link to pay from. */
export const owedMessage = (o: Owed, store: string, origin: string) =>
  `Hello ${o.buyer.split(/\s+/)[0]}, this is ${store}. A gentle reminder that ${naira(Number(o.owed_kobo))} is still due${o.invoices > 1 ? ` on ${o.invoices} invoices` : ` on invoice ${o.number}`}${o.days_overdue > 0 ? ` (${o.days_overdue} day${o.days_overdue === 1 ? '' : 's'} late)` : ''}. You can see it and how to pay here: ${origin}/i/${o.token}\nThank you!`;

/** "Want the usual?" for a regular buyer who is later than usual. */
export const reorderMessage = (d: Due, store: string, link: string) =>
  `Hello ${d.name.split(/\s+/)[0]}, it's ${store}. It's been ${d.days_since} days since your last order${d.usual ? ` (${d.usual})` : ''}. Want the usual? Order here: ${link}`;

/**
 * Today, "Money and stock": profit today, what buyers owe, what runs out this week and
 * who is due to reorder, with one-tap WhatsApp reminders. Each figure links to its page.
 */
export default function MoneyAndStock({ merchant }: { merchant: Merchant }) {
  const [profit, setProfit] = useState<{ sales: number; profit: number; covered: number } | null>(null);
  const [owed, setOwed] = useState<Owed[] | null>(null);
  const [soon, setSoon] = useState<Forecast[] | null>(null);
  const [due, setDue] = useState<Due[] | null>(null);
  const pro = merchant.plan === 'pro' || merchant.enterprise;
  const origin = window.location.origin;
  const storeLink = `${origin}/s/${merchant.slug}`;

  useEffect(() => {
    if (!supabase) return;
    let live = true;
    const id = merchant.id;
    supabase.rpc('profit_between', { p_merchant: id, p_from: startOfToday().toISOString(), p_to: new Date(Date.now() + 60_000).toISOString() })
      .then(({ data }) => { const r = (data as { sales_kobo: number; profit_kobo: number; covered_kobo: number }[] | null)?.[0]; if (live) setProfit(r ? { sales: Number(r.sales_kobo), profit: Number(r.profit_kobo), covered: Number(r.covered_kobo) } : null); });
    supabase.rpc('who_owes_me', { p_merchant: id }).then(({ data }) => { if (live) setOwed((data ?? []) as Owed[]); });
    supabase.rpc('stock_forecast', { p_merchant: id }).then(({ data }) => { if (live) setSoon(((data ?? []) as Forecast[]).filter((f) => f.days_left <= 7)); });
    supabase.rpc('reorder_due', { p_merchant: id }).then(({ data }) => { if (live) setDue((data ?? []) as Due[]); });
    return () => { live = false; };
  }, [merchant.id]);

  const owedTotal = (owed ?? []).reduce((t, o) => t + Number(o.owed_kobo), 0);
  const late = (owed ?? []).filter((o) => o.days_overdue > 0).length;

  return (
    <>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-0.5 bg-ink border-beam-b" aria-label="Money and stock">
        <Cell label="Profit today" to="/app/products" value={profit && profit.covered > 0 ? naira(profit.profit) : '—'}
          note={!profit ? '' : profit.covered === 0 ? 'Add cost prices to see it' : profit.covered < profit.sales ? `on ${naira(profit.covered)} with a cost price` : 'on everything sold'} />
        <Cell label="Buyers owe you" to="/app/invoices#owed" value={owed ? naira(owedTotal) : '—'} hot={late > 0}
          note={owed && owed.length ? `${owed.length} buyer${owed.length === 1 ? '' : 's'}${late ? ` · ${late} late` : ''}` : 'Credit sales show here'} />
        <Cell label="Runs out this week" to="/app/stock#running-out" value={soon ? String(soon.length) : '—'} hot={(soon?.length ?? 0) > 0}
          note={soon && soon.length ? `${soon[0].product}${soon[0].label ? ` · ${soon[0].label}` : ''} first` : 'At today’s sales speed'} />
        <Cell label="Due to reorder" to="#due" value={due ? String(due.length) : '—'} note={pro ? 'Regular buyers, later than usual' : 'Pro: see who, one tap to remind'} />
      </div>

      {((owed?.length ?? 0) > 0 || (due?.length ?? 0) > 0) && (
        <div className="grid xl:grid-cols-2 gap-0.5 bg-ink border-beam-b">
          <section className="bg-concrete p-5 lg:p-6 grid gap-4 content-start min-w-0">
            <Head title="Who owes you" to="/app/invoices#owed" label="All invoices" />
            {owed && owed.length > 0 ? (
              <ul className="grid gap-2">
                {owed.slice(0, 5).map((o) => (
                  <li key={o.token} className="border-2 border-ink bg-paper p-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 items-center">
                    <span className="font-bold truncate">{o.buyer}</span>
                    <span className="font-extrabold tabular-nums">{naira(Number(o.owed_kobo))}</span>
                    <span className={`font-tech text-[10px] uppercase ${o.days_overdue > 0 ? 'text-signal' : 'opacity-60'}`}>
                      {o.days_overdue > 0 ? `${o.days_overdue} day${o.days_overdue === 1 ? '' : 's'} late` : o.oldest_due ? `Due ${new Date(o.oldest_due + 'T12:00:00').toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}` : 'No due date'}
                      {o.invoices > 1 ? ` · ${o.invoices} invoices` : ''}
                    </span>
                    {o.phone
                      ? <a href={waLink(o.phone, owedMessage(o, merchant.name, origin))} target="_blank" rel="noreferrer" className="justify-self-end label text-[10px] flex items-center gap-1 hover:text-signal"><MessageCircle className="w-3.5 h-3.5" aria-hidden /> Remind</a>
                      : <span />}
                  </li>
                ))}
              </ul>
            ) : <p className="muted">Nobody owes you. Sell on credit from Invoices: tick “Goods given now”.</p>}
            <p className="muted">Late buyers with an email get a reminder by themselves. Tap Remind to send one on WhatsApp.</p>
          </section>
          <section id="due" className="bg-concrete p-5 lg:p-6 grid gap-4 content-start min-w-0 scroll-mt-24">
            <Head title="Due to reorder" to="/app/wholesalers" label="Buyers" />
            {!due || due.length === 0 ? <p className="muted">Buyers with three or more orders show here when they are later than usual.</p>
              : pro ? (
                <ul className="grid gap-2">
                  {due.slice(0, 5).map((d) => (
                    <li key={d.customer_id} className="border-2 border-ink bg-paper p-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 items-center">
                      <span className="font-bold truncate">{d.name}</span>
                      <a href={waLink(d.phone, reorderMessage(d, merchant.name, storeLink))} target="_blank" rel="noreferrer" className="label text-[10px] flex items-center gap-1 hover:text-signal"><MessageCircle className="w-3.5 h-3.5" aria-hidden /> Want the usual?</a>
                      <span className="font-tech text-[10px] uppercase opacity-60 col-span-2">Every {d.every_days} days · last {d.days_since} days ago{d.usual ? ` · ${d.usual}` : ''}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="border-2 border-ink p-4 grid gap-2">
                  <p><b>{due.length} regular buyer{due.length === 1 ? ' is' : 's are'} later than usual.</b> On Pro you see who, and one tap sends “Want the usual?” on WhatsApp.</p>
                  <Link to="/app/grow#upgrade" className="justify-self-start btn btn-accent">See Pro</Link>
                </div>
              )}
          </section>
        </div>
      )}
    </>
  );
}

function Cell({ label, value, note, to, hot = false }: { label: string; value: string; note: string; to: string; hot?: boolean }) {
  const body = (
    <>
      <span className="label text-[10px]">{label}</span>
      <span className={`text-2xl sm:text-3xl xl:text-4xl font-extrabold tracking-tightest tabular-nums break-words ${hot ? 'text-signal group-hover:text-white' : ''}`}>{value}</span>
      <span className="font-tech text-[10px] uppercase opacity-60 min-h-[1.2em] break-words">{note}</span>
    </>
  );
  const cls = `group p-5 flex flex-col gap-3 bg-concrete min-w-0 ${hot ? 'hover:bg-signal hover:text-white' : 'hover:bg-paper'}`;
  return to.startsWith('#') ? <a href={to} className={cls}>{body}</a> : <Link to={to} className={cls}>{body}</Link>;
}

function Head({ title, to, label }: { title: string; to: string; label: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="label text-[11px]">{title}</h2>
      <Link to={to} className="label text-[10px] opacity-60 hover:opacity-100 hover:text-signal inline-flex items-center gap-1">{label} <ArrowUpRight className="w-3 h-3" aria-hidden /></Link>
    </div>
  );
}
