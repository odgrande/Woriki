import { useState } from 'react';
import { Check, Copy, MessageCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { waLink } from '../lib/whatsapp';
import { splitBank } from './BankDetails';

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
type Tr = (s: string, v?: Record<string, string | number>) => string;
const plain: Tr = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => String(v?.[k] ?? ''));

/**
 * Top of an invoice or a tracking page while the buyer still has to pay: the amount, the
 * store's bank details with "Copy account number", and one big "I have paid" button that
 * tells the store (an alert, and a ready WhatsApp message from the buyer's own phone).
 * Saying it never marks anything paid: the store checks its own bank app first.
 */
export default function PayBox({ kind, token, store, whatsapp, payNote, checked, amountKobo, reference, buyer, saidAt, tr = plain }: {
  kind: 'order' | 'invoice'; token: string; store: string; whatsapp: string | null; payNote: string | null; checked?: boolean;
  amountKobo: number; reference: string; buyer?: string | null; saidAt?: string | null; tr?: Tr;
}) {
  const bank = splitBank(payNote);
  const number = bank?.number ?? /\b\d{10}\b/.exec(payNote ?? '')?.[0] ?? null;
  const [copied, setCopied] = useState(false);
  const [told, setTold] = useState(Boolean(saidAt));
  const msg = tr('Hello {store}, I have paid {amount} for {ref}{who}. Please check your bank app and confirm.', {
    store, amount: naira(amountKobo), ref: reference, who: buyer ? ` (${buyer})` : '' });

  async function copy() {
    if (!number) return;
    try { await navigator.clipboard.writeText(number); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* the number is on screen */ }
  }
  // The alert goes to the store whether or not WhatsApp opens; the link itself opens WhatsApp.
  function paid() {
    setTold(true);
    supabase?.rpc('buyer_says_paid', { p_kind: kind, p_token: token }).then(() => undefined, () => undefined);
  }

  return (
    <section className="border-2 border-black grid print:hidden" aria-label={tr('How to pay')}>
      <div className="bg-black text-white p-4 grid gap-1">
        <span className="font-tech text-[10px] uppercase opacity-70">{tr('Amount to pay')}</span>
        <span className="text-3xl sm:text-4xl font-extrabold tabular-nums">{naira(amountKobo)}</span>
        <span className="text-xs opacity-80">{tr('Pay {store} directly. Woriki does not take or hold this payment.', { store })}</span>
      </div>
      {payNote ? (
        <div className="p-4 grid gap-3">
          {bank ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="opacity-70">{tr('Bank')}</dt><dd className="font-bold">{bank.bank}</dd>
              <dt className="opacity-70">{tr('Account number')}</dt><dd className="font-extrabold text-xl tabular-nums tracking-wider">{bank.number}</dd>
              <dt className="opacity-70">{tr('Account name')}</dt><dd className="font-bold">{bank.name}{checked && <span className="block font-tech text-[10px] uppercase opacity-70">{tr('Checked with the bank')}</span>}</dd>
            </dl>
          ) : <p className="whitespace-pre-wrap font-bold">{payNote}</p>}
          {number && (
            <button type="button" onClick={copy} className="h-12 border-2 border-black font-bold uppercase text-sm flex items-center justify-center gap-2 hover:bg-black hover:text-white">
              {copied ? <><Check className="w-4 h-4" aria-hidden /> {tr('Copied')}</> : <><Copy className="w-4 h-4" aria-hidden /> {tr('Copy account number')}</>}
            </button>
          )}
        </div>
      ) : <p className="p-4 text-sm">{tr('{store} sends their account details on WhatsApp.', { store })}</p>}
      <div className="p-4 pt-0 grid gap-2">
        {whatsapp
          ? <a href={waLink(whatsapp, msg)} target="_blank" rel="noreferrer" onClick={paid}
              className="h-14 bg-[#25D366] text-black border-2 border-black font-extrabold uppercase flex items-center justify-center gap-2 hover:bg-black hover:text-white">
              <MessageCircle className="w-5 h-5" aria-hidden /> {tr('I have paid · tell {store}', { store })}
            </a>
          : <button type="button" onClick={paid} disabled={told} className="h-14 bg-black text-white font-extrabold uppercase disabled:opacity-60">{tr('I have paid · tell {store}', { store })}</button>}
        {told && <p role="status" className="text-sm font-bold">{tr('{store} has been told. They confirm once they see the money in their bank app.', { store })}</p>}
      </div>
    </section>
  );
}
