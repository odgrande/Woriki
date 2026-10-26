import { useCallback, useEffect, useRef, useState } from 'react';
import { BadgeCheck, Clock, Landmark, Loader2, ShieldCheck, Wallet, XCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { friendlyError } from '../../lib/auth';
import { koboToInput, naira, parseNaira } from '../../lib/money';

export type Overview = {
  on_the_way_kobo: number; clearing_kobo: number; cleared_kobo: number; paid_out_kobo: number; requested_kobo: number;
  available_kobo: number; held_kobo: number; fees_kobo: number; fees_estimated_kobo: number;
  min_kobo: number; clear_days: number; bank_wait_hours: number; code_minutes: number; store_name: string;
  bank: { bank: string; last4: string; account_name: string; changed_at: string; status: 'pending' | 'approved' | 'rejected';
    review_note: string | null; match: 'store' | 'business'; business_name: string | null } | null;
  bank_ready_at: string | null; on_hold: boolean;
  payouts: { id: number; reference: string; amount_kobo: number; status: 'requested' | 'paid' | 'declined' | 'cancelled'; requested_at: string;
    decided_at: string | null; transfer_ref: string | null; note: string | null; bank: string }[];
};
type CodeResult = { ok: boolean; why?: string; left?: number; reference?: string; amount_kobo?: number };
type Bank = { code: string; name: string };

const when = (iso: string) => new Date(iso).toLocaleString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const STATUS: Record<string, string> = { requested: 'With Woriki', paid: 'Sent', declined: 'Not sent', cancelled: 'Cancelled' };
const CODE_WHY: Record<string, string> = {
  bad_code: 'That code is not right.', code_expired: 'That code has expired. Get a new one.',
  code_locked: 'Too many wrong tries. Get a new code.', no_code: 'That code was already used or replaced. Get a new one.',
};
// The email goes out at once instead of at the next minute.
const sendNow = () => { supabase?.functions.invoke('send-notifications', { body: {} }).catch(() => {}); };

/** The function's own error message, when it sent one. */
async function fnError(error: unknown, fallback: string): Promise<string> {
  try {
    const b = await (error as { context?: Response }).context?.json();
    if (b?.code && friendlyError(b.code) !== friendlyError('')) return friendlyError(b.code);
    if (b?.error) return friendlyError(b.error) !== friendlyError('') ? friendlyError(b.error) : b.error;
  } catch { /* keep the fallback */ }
  return fallback;
}

/**
 * Until the store's own payment account is ready, buyers pay into Woriki's
 * and Woriki owes it to the store. This shows what is held, and withdraws it
 * to a business account in the store's name that the bank named and Woriki
 * approved, with a code emailed to the owner each time.
 */
export default function HeldMoney({ merchantId, direct }: { merchantId: string; direct: boolean }) {
  const [o, setO] = useState<Overview | null>(null);
  const [amount, setAmount] = useState('');
  const [editing, setEditing] = useState(false);
  const [code, setCode] = useState<{ sentTo: string; amount: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase!.rpc('payout_overview', { p_merchant: merchantId });
    const v = data as Overview | null;
    setO(v);
    if (v) setAmount(v.available_kobo > 0 ? koboToInput(v.available_kobo) : '');
  }, [merchantId]);
  useEffect(() => { load(); }, [load]);

  if (!o) return null;
  // Paid directly and nothing left with Woriki: nothing to show.
  if (direct && o.held_kobo <= 0 && o.on_the_way_kobo <= 0 && o.payouts.length === 0) return null;

  const open = o.payouts.find((p) => p.status === 'requested');
  const kobo = parseNaira(amount);
  const blocked = o.on_hold ? 'Withdrawals are paused while Woriki looks into this store. Email support@woriki.app to sort it out.'
    : !o.bank ? 'Add the business bank account to send your money to, below.'
    : o.bank.status === 'pending' ? 'Woriki is checking your bank account. You can withdraw once it is approved.'
    : o.bank.status === 'rejected' ? 'Your bank account was not approved. Add a business account in your store’s name below.'
    : o.bank_ready_at ? `For your safety, a new bank account can receive money from ${when(o.bank_ready_at)}.`
    : open ? null
    : o.available_kobo < o.min_kobo ? `You can withdraw once ${naira(o.min_kobo)} or more is ready.` : null;

  async function withdraw() {
    if (kobo === null) { setErr('Type the amount in naira.'); return; }
    setBusy(true); setErr(null); setDone(null);
    const { data, error } = await supabase!.rpc('payout_withdraw_begin', { p_merchant: merchantId, p_amount_kobo: kobo });
    setBusy(false);
    if (error) { setErr(friendlyError(error.message)); return; }
    sendNow();
    setCode({ sentTo: (data as { sent_to: string }).sent_to, amount: kobo });
  }
  async function confirm(c: string): Promise<CodeResult> {
    const { data, error } = await supabase!.rpc('payout_withdraw_confirm', { p_merchant: merchantId, p_code: c });
    if (error) { setErr(friendlyError(error.message)); setCode(null); return { ok: false }; }
    const r = data as CodeResult;
    if (r.ok) {
      setCode(null);
      setDone(`Asked for ${naira(r.amount_kobo ?? 0)} (${r.reference}). Woriki sends it to your bank within 2 working days and emails you the transfer reference.`);
      load();
    }
    return r;
  }
  async function cancel(id: number) {
    setBusy(true); setErr(null);
    const { error } = await supabase!.rpc('cancel_payout', { p_merchant: merchantId, p_id: id });
    setBusy(false);
    if (error) setErr(friendlyError(error.message)); else { setDone(null); load(); }
  }

  const cell = 'p-4 grid gap-0.5 content-start';
  return (
    <section className="grid gap-4" aria-labelledby="held-money">
      <h2 id="held-money" className="text-xl font-extrabold uppercase tracking-tight flex items-center gap-2"><Wallet className="w-5 h-5" /> Money Woriki holds for you</h2>
      <div className="border-beam bg-paper grid sm:grid-cols-3 divide-y-2 sm:divide-y-0 sm:divide-x-2 divide-ink">
        <div className={`${cell} bg-ink text-concrete`}>
          <span className="label text-[10px] text-signal">Ready to withdraw</span>
          <span className="text-2xl font-extrabold tabular-nums">{naira(o.available_kobo)}</span>
          <span className="text-xs opacity-70">{o.clear_days} days after delivery</span>
        </div>
        <div className={cell}>
          <span className="label text-[10px]">Clearing</span>
          <span className="text-2xl font-extrabold tabular-nums">{naira(o.clearing_kobo)}</span>
          <span className="text-xs opacity-70">Delivered in the last {o.clear_days} days</span>
        </div>
        <div className={cell}>
          <span className="label text-[10px]">On the way</span>
          <span className="text-2xl font-extrabold tabular-nums">{naira(o.on_the_way_kobo)}</span>
          <span className="text-xs opacity-70">Paid, not delivered yet</span>
        </div>
      </div>
      <p className="text-xs opacity-70 -mt-2">
        These are after the payment provider’s fee on each order ({naira(o.fees_kobo)} so far{o.fees_estimated_kobo > 0 ? `; ${naira(o.fees_estimated_kobo)} of it estimated at 2% until the provider confirms the exact fee` : ''}).
        Paid out so far: {naira(o.paid_out_kobo)}. Refunded orders never count.
      </p>

      {code ? (
        <CodeBox what={`Send ${naira(code.amount)} to ${o.bank?.account_name ?? 'your bank'}`} sentTo={code.sentTo} minutes={o.code_minutes}
          onSubmit={confirm} onResend={withdraw} onCancel={() => setCode(null)} />
      ) : open ? (
        <div className="border-2 border-signal bg-paper p-4 flex flex-wrap items-center gap-3">
          <p className="text-sm flex-1 min-w-[220px]"><b>{naira(open.amount_kobo)}</b> ({open.reference}) to {open.bank} is with Woriki. We send it within 2 working days and email you the transfer reference.</p>
          <button disabled={busy} onClick={() => cancel(open.id)} className="border-beam px-4 py-2 label text-[10px] hover:bg-ink hover:text-concrete disabled:opacity-60">Cancel it</button>
        </div>
      ) : blocked ? <p className="text-sm font-semibold">{blocked}</p> : (
        <form onSubmit={(e) => { e.preventDefault(); withdraw(); }} className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 w-44"><span className="label text-[10px]">Amount (₦)</span>
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" className="field text-lg" aria-describedby="withdraw-hint" /></label>
          <button disabled={busy} className="bg-signal text-white px-6 py-3 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-60">
            {busy ? 'Sending code…' : `Withdraw to ${o.bank!.bank} ••••${o.bank!.last4}`}</button>
          <span id="withdraw-hint" className="text-xs opacity-70 w-full">Whole naira, from {naira(o.min_kobo)} up to {naira(o.available_kobo)}. We email you a code to confirm it.</span>
        </form>
      )}
      {done && <p role="status" className="text-sm font-semibold">{done}</p>}
      {err && <p role="alert" className="text-sm font-bold text-signal">{err}</p>}

      <div className="border-beam bg-paper p-4 grid gap-3">
        <h3 className="label text-[11px] flex items-center gap-2"><Landmark className="w-4 h-4" /> Your business bank account</h3>
        {o.bank && !editing ? (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <p className="flex-1 min-w-[200px]"><b>{o.bank.account_name}</b><span className="block text-sm">{o.bank.bank} ••••{o.bank.last4}</span>
                <span className="block text-xs opacity-70">Name from the bank · added {when(o.bank.changed_at)}</span></p>
              <button disabled={!!open} onClick={() => setEditing(true)} className="border-beam px-4 py-2 label text-[10px] hover:bg-ink hover:text-concrete disabled:opacity-50"
                title={open ? 'Wait until your withdrawal is sent' : undefined}>Change</button>
            </div>
            {o.bank.status === 'approved' && <p className="text-sm flex items-center gap-2"><BadgeCheck className="w-4 h-4 text-emerald-600" /> Approved by Woriki</p>}
            {o.bank.status === 'pending' && <p className="text-sm flex items-center gap-2"><Clock className="w-4 h-4" /> Woriki is checking it, usually within 1 working day. We email you either way.</p>}
            {o.bank.status === 'rejected' && <p className="text-sm text-signal font-semibold flex items-start gap-2"><XCircle className="w-4 h-4 mt-0.5 shrink-0" /> Not approved{o.bank.review_note ? `: ${o.bank.review_note}` : '.'}</p>}
          </div>
        ) : <BankForm merchantId={merchantId} storeName={o.store_name} minutes={o.code_minutes} waitHours={o.bank_wait_hours}
              onDone={() => { setEditing(false); load(); }} onCancel={o.bank ? () => setEditing(false) : undefined} />}
      </div>

      {o.payouts.length > 0 && (
        <div className="border-beam bg-paper overflow-x-auto">
          <table className="w-full text-sm min-w-[520px]">
            <thead><tr className="border-b-2 border-ink text-left label text-[10px]"><th className="p-3">Withdrawal</th><th className="p-3">Asked</th><th className="p-3 text-right">Amount</th><th className="p-3">Status</th></tr></thead>
            <tbody>
              {o.payouts.map((p) => (
                <tr key={p.id} className="border-b border-ink/10 align-top">
                  <td className="p-3 font-tech text-xs">{p.reference}<span className="block opacity-70">{p.bank}</span></td>
                  <td className="p-3 text-xs">{when(p.requested_at)}</td>
                  <td className="p-3 text-right tabular-nums font-semibold">{naira(p.amount_kobo)}</td>
                  <td className="p-3 text-xs"><b className={p.status === 'declined' ? 'text-signal' : ''}>{STATUS[p.status]}</b>
                    {p.transfer_ref && <span className="block">Ref {p.transfer_ref}</span>}
                    {p.note && <span className="block">{p.note}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** The 6-digit code from the owner's email. */
function CodeBox({ what, sentTo, minutes, onSubmit, onResend, onCancel }: {
  what: string; sentTo: string; minutes: number; onSubmit: (code: string) => Promise<CodeResult>; onResend: () => void; onCancel: () => void;
}) {
  const [c, setC] = useState('');
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const digits = c.replace(/\D/g, '');
  return (
    <form onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setWhy(null);
      const r = await onSubmit(digits);
      setBusy(false);
      if (!r.ok && r.why) setWhy(`${CODE_WHY[r.why] ?? 'That did not work.'}${r.why === 'bad_code' && r.left ? ` ${r.left} tr${r.left === 1 ? 'y' : 'ies'} left.` : ''}`);
    }} className="border-2 border-ink bg-paper p-4 grid gap-3">
      <p className="text-sm flex items-start gap-2"><ShieldCheck className="w-4 h-4 mt-0.5 shrink-0" /><span><b>{what}.</b> We emailed a 6-digit code to <b>{sentTo}</b>. It works for {minutes} minutes. Woriki never asks for it by phone or WhatsApp.</span></p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1"><span className="label text-[10px]">Code</span>
          <input ref={ref} value={c} onChange={(e) => setC(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={7}
            className="field w-40 text-2xl tracking-[.3em] font-tech" /></label>
        <button disabled={busy || digits.length !== 6} className="bg-ink text-concrete px-6 py-3 font-bold uppercase hover:bg-signal hover:text-white disabled:opacity-50">{busy ? 'Checking…' : 'Confirm'}</button>
        <button type="button" onClick={() => { setC(''); setWhy(null); onResend(); }} className="label text-[10px] underline px-1 py-3">Get a new code</button>
        <button type="button" onClick={onCancel} className="label text-[10px] underline px-1 py-3">Cancel</button>
      </div>
      {why && <p role="alert" className="text-sm font-bold text-signal">{why}</p>}
    </form>
  );
}

type Looked = { account_name: string; bank: string; match: 'store' | 'business' | null; store_name: string; looks_personal: boolean };

function BankForm({ merchantId, storeName, minutes, waitHours, onDone, onCancel }: {
  merchantId: string; storeName: string; minutes: number; waitHours: number; onDone: () => void; onCancel?: () => void;
}) {
  const [banks, setBanks] = useState<Bank[] | null>(null);
  const [bankCode, setBankCode] = useState('');
  const [num, setNum] = useState('');
  const [registered, setRegistered] = useState(false);
  const [bizName, setBizName] = useState('');
  const [bizNo, setBizNo] = useState('');
  const [looked, setLooked] = useState<Looked | null>(null);
  const [looking, setLooking] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const digits = num.replace(/\D/g, '');

  useEffect(() => {
    supabase!.functions.invoke('payout-bank', { body: { action: 'banks' } }).then(async ({ data, error }) => {
      if (error) { setErr(await fnError(error, 'Could not load the list of banks. Refresh to try again.')); return; }
      setBanks((data as { banks: Bank[] }).banks);
    });
  }, []);

  // Ask the bank for the account name as soon as there are 10 digits.
  useEffect(() => {
    setLooked(null); setErr(null);
    if (!bankCode || digits.length !== 10) return;
    const t = window.setTimeout(async () => {
      setLooking(true);
      const { data, error } = await supabase!.functions.invoke('payout-bank', {
        body: { action: 'resolve', merchant_id: merchantId, bank_code: bankCode, account_number: digits, business_name: registered ? bizName : null } });
      setLooking(false);
      if (error) { setErr(await fnError(error, 'We could not reach the bank. Try again.')); return; }
      setLooked(data as Looked);
    }, registered ? 700 : 150);
    return () => window.clearTimeout(t);
  }, [bankCode, digits, registered, bizName, merchantId]);

  const cacOk = /^(BN|RC|IT|LP|LLP)?[0-9]{4,9}$/i.test(bizNo.replace(/[^A-Za-z0-9]/g, ''));
  const needsCac = !!looked && (registered || looked.looks_personal);
  const canSave = !!looked?.match && (!needsCac || cacOk) && !busy;

  async function save() {
    setBusy(true); setErr(null);
    const { data, error } = await supabase!.functions.invoke('payout-bank', {
      body: { action: 'save', merchant_id: merchantId, bank_code: bankCode, account_number: digits,
        business_name: registered ? bizName : null, business_number: needsCac ? bizNo : null } });
    setBusy(false);
    if (error) { setErr(await fnError(error, 'That did not work. Try again.')); return; }
    setSentTo((data as { sent_to: string }).sent_to);
  }
  async function confirm(c: string): Promise<CodeResult> {
    const { data, error } = await supabase!.rpc('payout_bank_confirm', { p_merchant: merchantId, p_code: c });
    if (error) { setErr(friendlyError(error.message)); setSentTo(null); return { ok: false }; }
    const r = data as CodeResult;
    if (r.ok) onDone();
    return r;
  }

  if (sentTo && looked) return <CodeBox what={`Pay out to ${looked.account_name}`} sentTo={sentTo} minutes={minutes} onSubmit={confirm} onResend={save} onCancel={() => setSentTo(null)} />;

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (canSave) save(); }} className="grid gap-3">
      <p className="text-sm">Payouts go only to a <b>business account in your store’s name</b> ({storeName}) or your business name registered with CAC. Personal accounts are not accepted: it protects you and your buyers from fraud.</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="grid gap-1"><span className="label text-[10px]">Bank</span>
          <select value={bankCode} onChange={(e) => setBankCode(e.target.value)} className="field" required disabled={!banks}>
            <option value="">{banks ? 'Choose your bank' : 'Loading banks…'}</option>
            {banks?.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
          </select></label>
        <label className="grid gap-1"><span className="label text-[10px]">Account number (10 digits)</span>
          <input value={num} onChange={(e) => setNum(e.target.value)} inputMode="numeric" autoComplete="off" maxLength={13} className="field tracking-widest" required /></label>
      </div>

      {looking && <p className="text-sm flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Asking the bank for the account name…</p>}
      {looked && (
        <div className={`border-2 p-3 grid gap-1 ${looked.match ? 'border-emerald-600' : 'border-signal'}`} role="status">
          <span className="label text-[10px]">Account name from {looked.bank}</span>
          <span className="text-lg font-extrabold">{looked.account_name}</span>
          {looked.match === 'store' && <span className="text-sm flex items-center gap-1.5"><BadgeCheck className="w-4 h-4 text-emerald-600" /> Matches your store’s name</span>}
          {looked.match === 'business' && <span className="text-sm flex items-center gap-1.5"><BadgeCheck className="w-4 h-4 text-emerald-600" /> Matches your registered business name</span>}
          {!looked.match && <span className="text-sm font-semibold text-signal">This account is not in your store’s name ({looked.store_name}){registered ? ' or the business name you typed' : ''}. Use your business account, or say below that your business is registered under this name.</span>}
        </div>
      )}

      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={registered} onChange={(e) => setRegistered(e.target.checked)} className="w-4 h-4" />
        My business is registered with CAC under a different name</label>
      {(registered || needsCac) && (
        <div className="grid sm:grid-cols-2 gap-3">
          {registered && <label className="grid gap-1"><span className="label text-[10px]">Registered business name</span>
            <input value={bizName} onChange={(e) => setBizName(e.target.value)} maxLength={120} className="field" /></label>}
          <label className="grid gap-1"><span className="label text-[10px]">CAC number (BN or RC)</span>
            <input value={bizNo} onChange={(e) => setBizNo(e.target.value)} maxLength={14} placeholder="e.g. BN 3456789" className="field uppercase" /></label>
          {looked?.looks_personal && !registered && <p className="text-xs sm:col-span-2">This name has no business word in it (Ltd, Enterprises, Ventures…), so add the store’s CAC registration number. Woriki checks it.</p>}
        </div>
      )}

      <p className="text-xs opacity-70">Woriki checks every new bank account before any money goes to it. We email a code to confirm it, every owner of this store gets an email, and withdrawals to a new account open {waitHours} hours after it is added.</p>
      {err && <p role="alert" className="text-sm font-bold text-signal">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button disabled={!canSave} className="bg-ink text-concrete px-6 py-3 font-bold uppercase hover:bg-signal hover:text-white disabled:opacity-50">
          {busy ? 'Sending code…' : 'Save bank account'}</button>
        {onCancel && <button type="button" onClick={onCancel} className="border-beam px-5 py-3 label text-[10px] hover:bg-ink hover:text-concrete">Keep the old one</button>}
      </div>
    </form>
  );
}
