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
    review_note: string | null; match: 'store' | 'business'; business_name: string | null; with_bachs?: boolean } | null;
  bank_ready_at: string | null; on_hold: boolean;
  direct?: boolean;
  payouts: { id: number; reference: string; amount_kobo: number; status: 'requested' | 'processing' | 'paid' | 'declined' | 'cancelled' | 'failed'; requested_at: string;
    via: 'woriki' | 'bachs'; fee_kobo: number | null;
    decided_at: string | null; transfer_ref: string | null; note: string | null; bank: string }[];
};
type CodeResult = { ok: boolean; why?: string; left?: number; reference?: string; amount_kobo?: number };
type Bank = { code: string; name: string };
// The banks and money apps most sellers use, shown first (matched on the provider's names).
const POPULAR = [/^opay/i, /^moniepoint/i, /^gtbank plc/i, /^access bank nigeria/i, /^zenith bank/i, /^united bank for africa/i, /^first bank of nigeria/i,
  /^kuda/i, /^palmpay/i, /^wema/i, /^fidelity bank$/i, /^fcmb plc/i, /^sterling bank$/i, /^stanbic ibtc bank/i, /^union bank/i, /^polaris/i, /^providus/i, /^ecobank$/i];
/** The store's own Bachs balance (verified stores), from connect-payouts. */
type Own = { available_kobo: number; pending_kobo: number; disputes_kobo: number; next: { date: string; kobo: number }[]; fee_kobo: number };

const when = (iso: string) => new Date(iso).toLocaleString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const STATUS: Record<string, string> = { requested: 'With Woriki', processing: 'On its way', paid: 'Sent', declined: 'Not sent', cancelled: 'Cancelled', failed: 'Failed' };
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
 * The store's money and how it leaves. A verified store holds its money in
 * its own payment account (Bachs); until then Woriki holds it. Either way it
 * goes only to the store's business account that the bank named and Woriki
 * approved, with a code emailed to the owner each time.
 */
export default function HeldMoney({ merchantId, direct }: { merchantId: string; direct: boolean }) {
  const [o, setO] = useState<Overview | null>(null);
  const [own, setOwn] = useState<Own | null>(null);
  const [ownErr, setOwnErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);

  const load = useCallback(async () => {
    const [{ data }, mine] = await Promise.all([
      supabase!.rpc('payout_overview', { p_merchant: merchantId }),
      direct ? supabase!.functions.invoke('connect-payouts', { body: { merchant_id: merchantId, action: 'overview' } }) : Promise.resolve(null),
    ]);
    setO(data as Overview | null);
    setCheckedAt(new Date());
    if (mine) {
      if (mine.error) setOwnErr(await fnError(mine.error, 'Could not read your balance from the payment provider.'));
      else { setOwn(mine.data as Own); setOwnErr(null); }
    }
  }, [merchantId, direct]);
  useEffect(() => { load(); }, [load]);
  // A withdrawal on its way: ask again every 30 seconds while the page is open (each ask also
  // checks with the payment provider), so it turns into "landed" by itself.
  const travelling = !!o?.payouts.some((p) => p.via === 'bachs' && (p.status === 'requested' || p.status === 'processing'));
  useEffect(() => {
    if (!travelling) return;
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30_000);
    return () => window.clearInterval(id);
  }, [travelling, load]);

  if (!o) return null;
  const open = o.payouts.find((p) => p.status === 'requested' || p.status === 'processing');
  // Only money Woriki took in before every store was paid into its own account (early orders).
  const worikiHeld = o.held_kobo > 0 || o.on_the_way_kobo > 0 || o.available_kobo > 0 || o.payouts.some((p) => p.via === 'woriki');
  const paidOut = (via: 'woriki' | 'bachs') => o.payouts.filter((p) => p.via === via && p.status === 'paid').reduce((t, p) => t + p.amount_kobo, 0);
  // Why the bank account cannot receive money yet, if it cannot.
  const bankBlock = o.on_hold ? 'Withdrawals are paused while Woriki looks into this store. Email support@woriki.app to sort it out.'
    : !o.bank ? 'Add the business bank account to send your money to, below.'
    : o.bank.status === 'pending' ? 'Woriki is checking your bank account. You can withdraw once it is approved.'
    : o.bank.status === 'rejected' ? 'Your bank account was not approved. Add a business account in your store’s name below.'
    : o.bank_ready_at ? `For your safety, a new bank account can receive money from ${when(o.bank_ready_at)}.` : null;
  const cell = 'p-4 grid gap-0.5 content-start';

  return (
    <div className="grid gap-8">
      {direct && (
        <section className="grid gap-4" aria-labelledby="own-money">
          <h2 id="own-money" className="text-xl font-extrabold uppercase tracking-tight flex items-center gap-2"><Wallet className="w-5 h-5" /> Your balance</h2>
          {ownErr && <p role="alert" className="text-sm font-bold text-signal">{ownErr}</p>}
          <div className="border-beam bg-paper grid sm:grid-cols-3 divide-y-2 sm:divide-y-0 sm:divide-x-2 divide-ink">
            <div className={`${cell} bg-ink text-concrete`}>
              <span className="label text-[10px] text-signal">Ready to withdraw</span>
              <span className="text-2xl font-extrabold tabular-nums">{own ? naira(own.available_kobo) : '…'}</span>
              <span className="text-xs opacity-70">After the payment provider’s fees</span>
            </div>
            <div className={cell}>
              <span className="label text-[10px]">Arriving</span>
              <span className="text-2xl font-extrabold tabular-nums">{own ? naira(own.pending_kobo) : '…'}</span>
              <span className="text-xs opacity-70">{own?.next[0] ? `Next on ${new Date(own.next[0].date).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' })}` : 'Paid, not settled yet'}</span>
            </div>
            <div className={cell}>
              <span className="label text-[10px]">Withdrawn</span>
              <span className="text-2xl font-extrabold tabular-nums">{naira(paidOut('bachs'))}</span>
              <span className="text-xs opacity-70">To your bank, through Woriki</span>
            </div>
          </div>
          {own && own.disputes_kobo > 0 && <p className="text-sm font-semibold">{naira(own.disputes_kobo)} is held while a buyer’s card dispute is open.</p>}
          {open ? <OpenPayout p={open} merchantId={merchantId} onDone={load} checkedAt={checkedAt} />
            : bankBlock ? <p className="text-sm font-semibold">{bankBlock}</p>
            : own && <Withdraw max={Math.max(own.available_kobo - own.fee_kobo, 0)} min={o.min_kobo} minutes={o.code_minutes} bank={o.bank!}
                note={`The bank transfer fee of ${naira(own.fee_kobo)} comes off your balance on top.`}
                begin={async (kobo) => {
                  const { data, error } = await supabase!.functions.invoke('connect-payouts', { body: { merchant_id: merchantId, action: 'withdraw_begin', amount_kobo: kobo } });
                  if (error) throw new Error(await fnError(error, 'That did not work. Try again.'));
                  return (data as { sent_to: string }).sent_to;
                }}
                confirm={async (c) => {
                  const { data, error } = await supabase!.functions.invoke('connect-payouts', { body: { merchant_id: merchantId, action: 'withdraw_confirm', code: c } });
                  if (error) throw new Error(await fnError(error, 'That did not work. Try again.'));
                  return data as CodeResult;
                }}
                sent={(r) => `${naira(r.amount_kobo ?? 0)} is on its way to ${o.bank!.account_name} (${r.reference}). Most transfers land within minutes; we email you when it does.`}
                onDone={load} />}
        </section>
      )}

      {!direct && !worikiHeld && (
        <p className="border-beam bg-paper p-4 text-sm">Until your own payment account is active, buyers order on WhatsApp and pay you directly. <b>Woriki never holds your money</b>: once you are verified, card and transfer payments land straight in your own account.</p>
      )}

      {worikiHeld && (
        <section className="grid gap-4" aria-labelledby="held-money">
          <h2 id="held-money" className="text-xl font-extrabold uppercase tracking-tight flex items-center gap-2"><Wallet className="w-5 h-5" /> {direct ? 'Money Woriki still holds for you' : 'Money Woriki holds for you'}</h2>
          {direct && <p className="text-sm -mt-2">From orders paid before your store was verified.</p>}
          <div className="border-beam bg-paper grid sm:grid-cols-3 divide-y-2 sm:divide-y-0 sm:divide-x-2 divide-ink">
            <div className={`${cell} ${direct ? '' : 'bg-ink text-concrete'}`}>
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
            After the payment provider’s fee on each order ({naira(o.fees_kobo)} so far{o.fees_estimated_kobo > 0 ? `; ${naira(o.fees_estimated_kobo)} of it estimated at 2% until the provider confirms it` : ''}).
            Paid out so far: {naira(paidOut('woriki'))}. Refunded orders never count.
          </p>
          {open ? (!direct && <OpenPayout p={open} merchantId={merchantId} onDone={load} />)
            : bankBlock ? (!direct && <p className="text-sm font-semibold">{bankBlock}</p>)
            : o.available_kobo < o.min_kobo ? <p className="text-sm">You can withdraw once {naira(o.min_kobo)} or more is ready.</p>
            : <Withdraw max={o.available_kobo} min={o.min_kobo} minutes={o.code_minutes} bank={o.bank!}
                note="Woriki sends it within 2 working days and emails you the transfer reference."
                begin={async (kobo) => {
                  const { data, error } = await supabase!.rpc('payout_withdraw_begin', { p_merchant: merchantId, p_amount_kobo: kobo });
                  if (error) throw new Error(friendlyError(error.message));
                  sendNow();
                  return (data as { sent_to: string }).sent_to;
                }}
                confirm={async (c) => {
                  const { data, error } = await supabase!.rpc('payout_withdraw_confirm', { p_merchant: merchantId, p_code: c });
                  if (error) throw new Error(friendlyError(error.message));
                  return data as CodeResult;
                }}
                sent={(r) => `Asked for ${naira(r.amount_kobo ?? 0)} (${r.reference}). Woriki sends it to your bank within 2 working days and emails you the transfer reference.`}
                onDone={load} />}
        </section>
      )}

      <section className="border-beam bg-paper p-4 grid gap-3" aria-labelledby="bank-account">
        <h3 id="bank-account" className="label text-[11px] flex items-center gap-2"><Landmark className="w-4 h-4" /> Your business bank account</h3>
        {o.bank && !editing ? (
          <div className="grid gap-3">
            <div className="grid sm:grid-cols-3 gap-3 text-sm">
              <span><span className="label text-[10px] block opacity-70">Account name</span><b className="text-base">{o.bank.account_name}</b></span>
              <span><span className="label text-[10px] block opacity-70">Bank</span>{o.bank.bank}</span>
              <span><span className="label text-[10px] block opacity-70">Account number</span><span className="font-tech tracking-widest">••••••{o.bank.last4}</span></span>
            </div>
            <p className="text-xs opacity-70">Name from the bank{o.bank.match === 'business' && o.bank.business_name ? ` · matches your registered business ${o.bank.business_name}` : ' · matches your store’s name'} · added {when(o.bank.changed_at)}</p>
            <div className="flex flex-wrap items-center gap-3">
              {o.bank.status === 'approved' && <p className="text-sm flex items-center gap-2 flex-1"><BadgeCheck className="w-4 h-4 text-emerald-600" /> Approved by Woriki</p>}
              {o.bank.status === 'pending' && <p className="text-sm flex items-center gap-2 flex-1"><Clock className="w-4 h-4" /> Woriki is checking it, usually within 1 working day. We email you either way.</p>}
              {o.bank.status === 'rejected' && <p className="text-sm text-signal font-semibold flex items-start gap-2 flex-1"><XCircle className="w-4 h-4 mt-0.5 shrink-0" /> Not approved{o.bank.review_note ? `: ${o.bank.review_note}` : '.'}</p>}
              <button disabled={!!open} onClick={() => setEditing(true)} className="border-beam px-4 py-2 label text-[10px] hover:bg-ink hover:text-concrete disabled:opacity-50"
                title={open ? 'Wait until your withdrawal is done' : undefined}>Change bank account</button>
            </div>
          </div>
        ) : <BankForm merchantId={merchantId} storeName={o.store_name} minutes={o.code_minutes} waitHours={o.bank_wait_hours}
              onDone={() => { setEditing(false); load(); }} onCancel={o.bank ? () => setEditing(false) : undefined} />}
      </section>

      {o.payouts.length > 0 && (
        <section className="grid gap-2" aria-labelledby="withdrawals">
          <h3 id="withdrawals" className="label text-[11px]">Withdrawals</h3>
          <div className="border-beam bg-paper overflow-x-auto">
            <table className="w-full text-sm min-w-[520px]">
              <thead><tr className="border-b-2 border-ink text-left label text-[10px]"><th className="p-3">Withdrawal</th><th className="p-3">Asked</th><th className="p-3 text-right">Amount</th><th className="p-3">Status</th></tr></thead>
              <tbody>
                {o.payouts.map((p) => (
                  <tr key={p.id} className="border-b border-ink/10 align-top">
                    <td className="p-3 font-tech text-xs">{p.reference}<span className="block opacity-70">{p.bank} · {p.via === 'bachs' ? 'from your balance' : 'from Woriki'}</span></td>
                    <td className="p-3 text-xs">{when(p.requested_at)}</td>
                    <td className="p-3 text-right tabular-nums font-semibold">{naira(p.amount_kobo)}{p.fee_kobo ? <span className="block text-xs font-normal opacity-70">+{naira(p.fee_kobo)} fee</span> : null}</td>
                    <td className="p-3 text-xs"><b className={p.status === 'declined' || p.status === 'failed' ? 'text-signal' : ''}>{STATUS[p.status]}</b>
                      {p.transfer_ref && <span className="block">Ref {p.transfer_ref}</span>}
                      {p.note && <span className="block">{p.note}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

/** A withdrawal that is under way. Woriki ones can still be cancelled. */
function OpenPayout({ p, merchantId, onDone, checkedAt = null }: { p: Overview['payouts'][number]; merchantId: string; onDone: () => void; checkedAt?: Date | null }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="border-2 border-signal bg-paper p-4 flex flex-wrap items-center gap-3">
      <p className="text-sm flex-1 min-w-[220px]"><b>{naira(p.amount_kobo)}</b> ({p.reference}) to {p.bank}{' '}
        {p.via === 'bachs' ? 'is on its way. Most transfers land within minutes; we email you when it does.' : 'is with Woriki. We send it within 2 working days and email you the transfer reference.'}</p>
      {p.via === 'bachs' && (
        <p className="w-full font-tech text-[10px] uppercase opacity-70 flex items-center gap-2">
          <Loader2 className="w-3 h-3 animate-spin" aria-hidden />
          {p.status === 'processing' ? 'With the bank now' : 'Sending to the bank'}{checkedAt ? ` · checked ${checkedAt.toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })}, again every 30 seconds` : ''}
        </p>
      )}
      {p.via === 'woriki' && p.status === 'requested' && <button disabled={busy} onClick={async () => {
        setBusy(true); setErr(null);
        const { error } = await supabase!.rpc('cancel_payout', { p_merchant: merchantId, p_id: p.id });
        setBusy(false);
        if (error) setErr(friendlyError(error.message)); else onDone();
      }} className="border-beam px-4 py-2 label text-[10px] hover:bg-ink hover:text-concrete disabled:opacity-60">Cancel it</button>}
      {err && <p role="alert" className="text-sm font-bold text-signal w-full">{err}</p>}
    </div>
  );
}

/** Amount, then the emailed code. */
function Withdraw({ max, min, minutes, bank, note, begin, confirm, sent, onDone }: {
  max: number; min: number; minutes: number; bank: NonNullable<Overview['bank']>; note: string;
  begin: (kobo: number) => Promise<string>; confirm: (code: string) => Promise<CodeResult>; sent: (r: CodeResult) => string; onDone: () => void;
}) {
  const [amount, setAmount] = useState(max > 0 ? koboToInput(Math.floor(max / 100) * 100) : '');
  const [code, setCode] = useState<{ sentTo: string; kobo: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const kobo = parseNaira(amount);
  const ask = async (k: number) => {
    setBusy(true); setErr(null); setDone(null);
    try { setCode({ sentTo: await begin(k), kobo: k }); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  if (max < min) return <p className="text-sm">You can withdraw once {naira(min)} or more is ready.</p>;
  return (
    <div className="grid gap-2">
      {code ? (
        <CodeBox what={`Send ${naira(code.kobo)} to ${bank.account_name}`} sentTo={code.sentTo} minutes={minutes}
          onSubmit={async (c) => {
            try {
              const r = await confirm(c);
              if (r.ok) { setCode(null); setDone(sent(r)); onDone(); }
              else if (r.why === 'refused') { setCode(null); setErr((r as { message?: string }).message ?? 'The payment provider refused it.'); }
              return r;
            } catch (e) { setCode(null); setErr((e as Error).message); return { ok: false }; }
          }}
          onResend={() => ask(code.kobo)} onCancel={() => setCode(null)} />
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (kobo === null || kobo % 100 !== 0 || kobo < min || kobo > max) { setErr(`Type a whole naira amount from ${naira(min)} to ${naira(max)}.`); return; } ask(kobo); }}
          className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 w-44"><span className="label text-[10px]">Amount (₦)</span>
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" className="field text-lg" /></label>
          <button disabled={busy} className="bg-signal text-white px-6 py-3 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-60">
            {busy ? 'Sending code…' : `Withdraw to ${bank.bank} ••••${bank.last4}`}</button>
          <span className="text-xs opacity-70 w-full">Whole naira, {naira(min)} to {naira(max)}. {note} We email you a code to confirm it.</span>
        </form>
      )}
      {done && <p role="status" className="text-sm font-semibold">{done}</p>}
      {err && <p role="alert" className="text-sm font-bold text-signal">{err}</p>}
    </div>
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

type Looked = { account_name: string; bank: string; match: 'store' | 'business' | 'owner' | null; store_name: string; looks_personal: boolean; owner_verified?: boolean };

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
      <p className="text-sm">Payouts go to an account in your store’s name ({storeName}), your business name registered with CAC, or <b>your own personal account</b> once your identity check has passed: the bank’s name for the account must be the name on your ID. No company account needed. Never anyone else’s account: it protects you and your buyers from fraud.</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="grid gap-1"><span className="label text-[10px]">Bank</span>
          <select value={bankCode} onChange={(e) => setBankCode(e.target.value)} className="field" required disabled={!banks}>
            <option value="">{banks ? 'Choose your bank' : 'Loading banks…'}</option>
            {banks && <optgroup label="Most used">{POPULAR.map((re) => banks.find((b) => re.test(b.name))).filter((b): b is Bank => !!b)
              .map((b) => <option key={'top-' + b.code} value={b.code}>{b.name}</option>)}</optgroup>}
            {banks && <optgroup label="All banks">{banks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}</optgroup>}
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
          {looked.match === 'owner' && <span className="text-sm flex items-center gap-1.5"><BadgeCheck className="w-4 h-4 text-emerald-600" /> Your own account: matches the name on your verified ID</span>}
          {!looked.match && <span className="text-sm font-semibold text-signal">This account is not in your store’s name ({looked.store_name}){registered ? ' or the business name you typed' : ''}{looked.owner_verified ? ' or the name on your verified ID' : ''}. {looked.owner_verified ? 'Use an account in one of those names.' : 'Use your business account, say below that your business is registered under this name, or finish your identity check to use your own personal account.'}</span>}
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
