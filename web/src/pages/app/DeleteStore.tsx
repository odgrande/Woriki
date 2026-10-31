import { NeedsAuthenticator } from '../../components/Authenticator';
import { useStrength } from '../../lib/security';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, RotateCcw, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { friendlyError } from '../../lib/auth';
import { naira } from '../../lib/money';

type Status = { name: string; delete_after: string | null; reason: string | null; by_woriki: boolean; open_orders: number; refunds_due: number; held_kobo?: number };

const REASONS = [
  ['not_selling', 'I am not selling any more'],
  ['too_expensive', 'It costs too much'],
  ['missing_features', 'Woriki is missing something I need'],
  ['hard_to_use', 'It is hard to use'],
  ['switching', 'I am moving to another platform'],
  ['other', 'Something else'],
] as const;

const day = (iso: string) => new Date(iso).toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' });

function useDeletion() {
  const { current } = useMerchant();
  const [st, setSt] = useState<Status | null>(null);
  const load = useCallback(() => {
    if (!current || !supabase) return;
    supabase.rpc('store_deletion_status', { p_merchant: current.id }).then(({ data }) => setSt(data as Status | null));
  }, [current]);
  useEffect(() => { load(); }, [load]);
  return { st, load };
}

async function restore(id: string) {
  const { error } = await supabase!.rpc('cancel_store_deletion', { p_merchant: id });
  return error ? friendlyError(error.message) : null;
}

/** Across the top of the dashboard while a store is closing. */
export function ClosingBanner() {
  const { current, reload } = useMerchant();
  const [err, setErr] = useState<string | null>(null);
  if (!current?.delete_after) return null;
  const woriki = current.delete_reason === 'woriki' || current.delete_reason === 'account_closed';
  return (
    <div className="border-beam-b bg-black text-white px-5 lg:px-8 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <span className="font-extrabold uppercase flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-signal shrink-0" /> {woriki ? 'Woriki is closing this store' : 'This store is closing'}</span>
      <span className="text-sm flex-1 min-w-[220px] opacity-80">Closed to buyers. It is erased on {day(current.delete_after)}. Export your orders before then if you want a copy.</span>
      {woriki
        ? <a href="mailto:support@woriki.app" className="bg-signal text-white px-4 h-9 grid place-items-center label text-[10px] hover:bg-white hover:text-black">Write to Woriki</a>
        : current.role === 'owner' && <button onClick={async () => { const e = await restore(current.id); setErr(e); if (!e) reload(); }} className="bg-signal text-white px-4 h-9 flex items-center gap-2 label text-[10px] hover:bg-white hover:text-black"><RotateCcw className="w-3.5 h-3.5" /> Restore my store</button>}
      {err && <span role="alert" className="w-full text-xs text-signal">{err}</span>}
    </div>
  );
}

/** Settings → Delete this store: a reason, a note, the name typed, 30 days to change your mind. */
export default function DeleteStore() {
  const { current, reload } = useMerchant();
  const { st, load } = useDeletion();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (st && window.location.hash === '#delete') document.getElementById('delete')?.scrollIntoView({ block: 'start' }); }, [st]);
  if (!current || current.role !== 'owner' || !st) return null;

  async function remove() {
    if (!reason) { setErr('Choose a reason.'); return; }
    setBusy(true); setErr(null);
    const { error } = await supabase!.rpc('request_store_deletion', { p_merchant: current!.id, p_confirm: typed, p_reason: reason, p_note: note || null });
    setBusy(false);
    if (error) { setErr(friendlyError(error.message)); return; }
    setOpen(false); load(); reload();
  }

  const waiting = st.open_orders + st.refunds_due;
  const held = st.held_kobo ?? 0;
  return (
    <section id="delete" className="p-5 lg:p-8 max-w-3xl grid gap-4 scroll-mt-20">
      <h2 className="text-xl font-extrabold uppercase tracking-tight flex items-center gap-2 text-signal"><Trash2 className="w-5 h-5" /> Delete this store</h2>
      <StepUp what="Deleting the store" />
      {st.delete_after ? (
        <div className="border-2 border-signal bg-paper p-4 grid gap-3">
          <p><b>{st.name}</b> is closed to buyers and will be erased on <b>{day(st.delete_after)}</b>.</p>
          {st.by_woriki
            ? <p className="text-sm">Woriki is closing this store. If you think this is a mistake, write to <a className="underline" href="mailto:support@woriki.app">support@woriki.app</a> before then.</p>
            : <button disabled={busy} onClick={async () => { setBusy(true); const e = await restore(current.id); setBusy(false); setErr(e); if (!e) { load(); reload(); } }}
                className="justify-self-start bg-ink text-concrete px-6 py-3 font-bold uppercase flex items-center gap-2 hover:bg-signal hover:text-white"><RotateCcw className="w-4 h-4" /> Restore my store</button>}
        </div>
      ) : !open ? (
        <>
          <p className="text-sm opacity-80 max-w-[62ch]">The store closes to buyers at once and leaves Woriki Market. You have 30 days to change your mind and restore it in one tap. After that we erase it: its link, products and photos, team, and your buyers’ details. We keep only what tax law requires: order and payment amounts and dates, with no names or numbers.</p>
          {waiting > 0
            ? <p className="text-sm font-semibold">First finish {st.open_orders > 0 ? `${st.open_orders} paid order${st.open_orders === 1 ? '' : 's'} still on the way` : ''}{st.open_orders > 0 && st.refunds_due > 0 ? ' and ' : ''}{st.refunds_due > 0 ? `${st.refunds_due} refund${st.refunds_due === 1 ? '' : 's'} due` : ''}: buyers who paid come first. <Link to="/app/orders" className="underline">Open orders</Link></p>
            : held > 0
            ? <p className="text-sm font-semibold">Woriki still holds {naira(held)} for this store. Withdraw it first: it is yours. <Link to="/app/payouts" className="underline">Verify &amp; get paid</Link></p>
            : <button onClick={() => setOpen(true)} className="justify-self-start border-2 border-signal text-signal px-6 py-3 font-bold uppercase hover:bg-signal hover:text-white">Delete this store…</button>}
        </>
      ) : (
        <div className="border-2 border-signal bg-paper p-4 grid gap-4">
          <fieldset className="grid gap-1.5">
            <legend className="label text-[10px] mb-2">Why are you leaving? It helps us do better.</legend>
            {REASONS.map(([v, label]) => (
              <label key={v} className={`flex items-center gap-3 border-2 border-ink px-3 py-2.5 text-sm cursor-pointer ${reason === v ? 'bg-ink text-concrete' : 'bg-concrete'}`}>
                <input type="radio" name="delete-reason" checked={reason === v} onChange={() => setReason(v)} className="w-4 h-4 accent-[#FF3300]" /> {label}
              </label>
            ))}
          </fieldset>
          <label className="grid gap-1"><span className="label text-[10px]">Anything else we should know? (optional)</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} className="field" /></label>
          <label className="grid gap-1"><span className="label text-[10px]">Type <b className="normal-case">{st.name}</b> to confirm</span>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="field" /></label>
          {err && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
          <div className="flex flex-wrap gap-2">
            <button onClick={() => { setOpen(false); setErr(null); }} className="btn">Keep my store</button>
            <button disabled={busy || typed.trim().toLowerCase() !== st.name.trim().toLowerCase()} onClick={remove} className="btn btn-accent disabled:opacity-50">{busy ? 'Deleting…' : 'Delete my store'}</button>
          </div>
        </div>
      )}
      {err && !open && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
    </section>
  );
}

/** The authenticator prompt, when this session has not typed the code yet. */
function StepUp({ what }: { what: string }) {
  const { s, refresh } = useStrength();
  return <NeedsAuthenticator s={s} refresh={refresh} what={what} />;
}
