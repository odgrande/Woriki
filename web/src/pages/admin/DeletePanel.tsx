import { useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { friendlyError } from '../../lib/auth';

/**
 * Woriki Control: delete a store or an account. In 30 days (the owner can
 * still export, Woriki can still cancel) or now (only when the owner asked
 * for it, or the law requires it). The name or email is typed to confirm;
 * the reason goes in the audit log.
 */
export default function DeletePanel({ what, confirmText, deleteAfter, blockedReason, onDelete, onCancel, say }: {
  what: 'store' | 'account';
  confirmText: string;
  deleteAfter: string | null;
  blockedReason?: string | null;
  onDelete: (typed: string, reason: string, now: boolean) => Promise<unknown>;
  onCancel: () => Promise<unknown>;
  say: (m: string) => void;
}) {
  const [mode, setMode] = useState<'later' | 'now' | null>(null);
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setErr(null);
    try { await fn(); say(ok); setMode(null); setTyped(''); setReason(''); }
    catch (x) { setErr(friendlyError((x as Error).message)); }
    setBusy(false);
  };
  const thing = what === 'store' ? 'store' : 'account';
  const asked = what === 'store' ? 'the store name' : 'the email address';

  return (
    <section className="grid gap-2 border-2 border-signal p-4">
      <h3 className="label text-[11px] text-signal flex items-center gap-2"><Trash2 className="w-3.5 h-3.5" /> Delete this {thing}</h3>
      {blockedReason ? <p className="text-sm opacity-80">{blockedReason}</p> : deleteAfter ? (
        <>
          <p className="text-sm">Deletes on <b>{new Date(deleteAfter).toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</b>. {what === 'store' ? 'Closed to buyers until then.' : 'Blocked until then.'}</p>
          <div className="flex flex-wrap gap-2">
            <button disabled={busy} className="btn" onClick={() => run(onCancel, 'Deletion cancelled. It is in the audit log.')}><RotateCcw className="w-3.5 h-3.5" /> Cancel deletion</button>
            <button disabled={busy} className="btn btn-accent" onClick={() => setMode('now')}>Erase now…</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm opacity-80">{what === 'store'
            ? 'Closes it to buyers at once. Erased after 30 days: link, products, photos, team, courier keys and buyers’ details. Order and payment amounts and dates stay, without anyone’s details.'
            : 'Blocks the account at once: no dashboard, no store data. Stores they own alone close with it. Staff places in other stores end now. After 30 days the account is erased and can no longer sign in.'}</p>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-dark" onClick={() => setMode('later')}>Delete in 30 days…</button>
            <button className="btn btn-accent" onClick={() => setMode('now')}>Erase now…</button>
          </div>
        </>
      )}
      {mode && (
        <div className="grid gap-3 bg-paper p-3 border-2 border-ink">
          <p className="text-sm font-bold">{mode === 'now' ? `Erase this ${thing} now. This cannot be undone.` : `Delete this ${thing} in 30 days.`}</p>
          {mode === 'now' && <p className="text-xs opacity-80">Use “now” only when the owner asked for it in writing, or the law requires it.</p>}
          <label className="grid gap-1"><span className="label text-[10px]">Reason · goes in the audit log{what === 'store' && mode === 'later' ? ' and the owner’s email' : ''}</span>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} className="field" /></label>
          <label className="grid gap-1"><span className="label text-[10px]">Type {asked}: <b className="normal-case">{confirmText}</b></span>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="field" /></label>
          {err && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
          <div className="flex gap-2 justify-end">
            <button className="btn" onClick={() => { setMode(null); setErr(null); }}>Keep it</button>
            <button disabled={busy || reason.trim().length < 3 || typed.trim().toLowerCase() !== confirmText.trim().toLowerCase()}
              className="btn btn-accent disabled:opacity-50"
              onClick={() => run(() => onDelete(typed, reason.trim(), mode === 'now'), mode === 'now' ? 'Erased. It is in the audit log.' : 'Deletion scheduled. The owner has been emailed.')}>
              {busy ? 'Working…' : mode === 'now' ? 'Erase now' : 'Delete in 30 days'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
