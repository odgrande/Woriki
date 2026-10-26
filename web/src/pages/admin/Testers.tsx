import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { api, when, type FeedbackRow, type TesterRow } from '../../lib/admin';
import { supabase } from '../../lib/supabase';
import { inviteMessage, showCode, testerLink, whatsappTo } from '../../lib/tester';
import { Chips, Confirm, Drawer, Empty, Err, Head, Panel, Pill, Scroll, useFlash, useLoad } from './ui';

const FELT: Record<string, { label: string; v: string }> = {
  easy: { label: 'Easy', v: 'active' }, okay: { label: 'Okay', v: 'free' },
  confusing: { label: 'Confusing', v: 'warning' }, broken: { label: 'Something broke', v: 'banned' },
};
const DELETE_AFTER_DAYS = 365;

/** Signed links to screenshots, good for an hour. */
function useShots(paths: string[]) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = paths.join('|');
  useEffect(() => {
    if (!supabase || paths.length === 0) return;
    supabase.storage.from('tester-shots').createSignedUrls(paths, 3600).then(({ data }) => {
      const m: Record<string, string> = {};
      for (const d of data ?? []) if (d.path && d.signedUrl) m[d.path] = d.signedUrl;
      setUrls(m);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return urls;
}

export default function Testers() {
  const list = useLoad(() => api.testers(), []);
  const [status, setStatus] = useState<'new' | null>('new');
  const feedback = useLoad(() => api.feedback(status), [status]);
  const [flash, say] = useFlash();
  const [f, setF] = useState({ name: '', reach: '', focus: '' });
  const [made, setMade] = useState<{ id: string; code: string; name: string; reach: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const rows = list.data ?? [];
  const joined = rows.filter((t) => t.joined_at).length;

  async function add() {
    try {
      const r = await api.addTester(f.name, f.reach, f.focus);
      setMade({ ...r, name: f.name, reach: f.reach }); setF({ name: '', reach: '', focus: '' }); list.reload();
    } catch (e) { say((e as Error).message); }
  }

  return (
    <>
      <Head title="Testers" sub="Invite-only testers: each person gets their own link, uses the real site and sends feedback from any page. Switch a link off at any time." />
      <div className="grid xl:grid-cols-[1fr_1.3fr] gap-0.5 bg-ink border-beam-b">
        <Panel title="Invite a tester">
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} placeholder="Name, e.g. Ada Obi" className="field" />
          <input value={f.reach} onChange={(e) => setF({ ...f, reach: e.target.value })} maxLength={120} placeholder="How you reach them: WhatsApp number or email (only founders see it)" className="field" />
          <textarea value={f.focus} onChange={(e) => setF({ ...f, focus: e.target.value })} maxLength={300} rows={2} placeholder="What to try first (they see this), e.g. Open a store and add 3 products" className="field" />
          <button className="btn btn-accent justify-self-start" disabled={!f.name.trim()} onClick={add}>Create their link</button>
          {made && <InviteBox code={made.code} name={made.name} reach={made.reach} />}
        </Panel>
        <Panel title="Feedback" note={<Chips value={status} onChange={setStatus} options={[{ v: 'new', label: 'New' }, { v: null, label: 'All' }]} />}>
          {feedback.error && <Err>{feedback.error}</Err>}
          {feedback.data?.length === 0 && <Empty>{status === 'new' ? 'No new feedback.' : 'No feedback yet.'}</Empty>}
          <FeedbackList rows={feedback.data ?? []} showTester onOpenTester={setOpen} onChanged={() => { feedback.reload(); list.reload(); }} say={say} />
        </Panel>
      </div>
      <div className="p-5 lg:px-8 border-beam-b flex flex-wrap gap-6 font-tech text-xs uppercase">
        <span>{rows.length} invited</span><span>{joined} joined</span><span>{rows.filter((t) => t.status === 'off').length} switched off</span>
      </div>
      {list.error && <Err>{list.error}</Err>}
      <Scroll>
        <table className="w-full text-sm min-w-[820px]">
          <thead className="label text-[10px] text-left">
            <tr>{['Tester', 'Link', 'Joined', 'Last seen', 'Days used', 'Pages', 'Feedback', 'Account / store'].map((h) => <th key={h} className="px-4 py-3 font-normal border-b-2 border-ink">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} onClick={() => setOpen(t.id)} className="border-b border-ink/15 hover:bg-paper cursor-pointer">
                <td className="px-4 py-3 font-bold">{t.name}</td>
                <td className="px-4 py-3"><Pill v={t.status === 'active' ? 'active' : 'cancelled'}>{t.status === 'active' ? 'on' : 'off'}</Pill></td>
                <td className="px-4 py-3 muted">{t.joined_at ? when(t.joined_at) : 'not yet'}</td>
                <td className="px-4 py-3 muted">{when(t.last_seen_at)}</td>
                <td className="px-4 py-3 tabular-nums">{t.days}</td>
                <td className="px-4 py-3 tabular-nums">{t.pages}</td>
                <td className="px-4 py-3 tabular-nums">{t.feedback}{t.new_feedback > 0 && <span className="ml-2"><Pill v="rule">{t.new_feedback} new</Pill></span>}</td>
                <td className="px-4 py-3 truncate max-w-[240px]">{t.stores ?? t.email ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.data && rows.length === 0 && <Empty>No testers yet. Invite the first one above.</Empty>}
      </Scroll>
      {open && rows.find((t) => t.id === open) && (
        <TesterDetail t={rows.find((t) => t.id === open)!} say={say}
          onChanged={() => { list.reload(); feedback.reload(); }} onClose={() => setOpen(null)} />
      )}
      {flash}
    </>
  );
}

function InviteBox({ code, name, reach }: { code: string; name: string; reach: string | null }) {
  const [copied, setCopied] = useState(false);
  const msg = inviteMessage(name, code);
  const to = whatsappTo(reach);
  return (
    <div className="border-2 border-ink bg-paper p-3 grid gap-2">
      <span className="label text-[10px]">Their link · code {showCode(code)}</span>
      <span className="font-tech text-xs break-all">{testerLink(code)}</span>
      <div className="flex flex-wrap gap-2">
        <a href={`https://wa.me/${to ?? ''}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer" className="btn btn-dark flex items-center gap-2 py-2">
          <MessageCircle className="w-4 h-4" /> {to ? 'Send on WhatsApp' : 'Share on WhatsApp'}
        </a>
        <button className="btn py-2" onClick={async () => { try { await navigator.clipboard.writeText(msg); setCopied(true); } catch { setCopied(false); } }}>{copied ? 'Copied' : 'Copy message'}</button>
      </div>
    </div>
  );
}

function FeedbackList({ rows, showTester, onOpenTester, onChanged, say }: {
  rows: FeedbackRow[]; showTester?: boolean; onOpenTester?: (id: string) => void; onChanged: () => void; say: (m: string) => void;
}) {
  const shots = useShots(rows.map((r) => r.shot_path).filter((p): p is string => Boolean(p)));
  const [notes, setNotes] = useState<Record<string, string>>({});
  async function mark(r: FeedbackRow, s: 'seen' | 'done' | 'new') {
    try { await api.setFeedback(r.id, s, notes[r.id] ?? r.admin_note); onChanged(); } catch (e) { say((e as Error).message); }
  }
  return (
    <ul className="grid max-h-[640px] overflow-y-auto pr-1">
      {rows.map((r) => {
        const fe = FELT[r.felt] ?? { label: r.felt, v: 'free' };
        const url = r.shot_path ? shots[r.shot_path] : null;
        return (
          <li key={r.id} className={`grid sm:grid-cols-[1fr_auto] gap-3 py-3 border-b border-ink/15 ${r.status === 'done' ? 'opacity-60' : ''}`}>
            <div className="min-w-0 grid gap-1">
              <span className="flex flex-wrap items-center gap-2">
                <Pill v={fe.v}>{fe.label}</Pill>
                {showTester && <button className="font-bold hover:text-signal" onClick={() => onOpenTester?.(r.tester_id)}>{r.tester}</button>}
                <span className="font-tech text-[11px] truncate">{r.page}</span>
              </span>
              {r.doing && <span className="text-sm"><span className="opacity-60">Doing:</span> {r.doing}</span>}
              {r.message && <span className="text-sm whitespace-pre-line">“{r.message}”</span>}
              <span className="muted">{when(r.created_at)}{r.device ? ` · ${r.device}` : ''} · {r.status}</span>
              <input value={notes[r.id] ?? r.admin_note ?? ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} maxLength={1000}
                placeholder="Note for the team (optional)" className="field py-1.5 text-xs" />
              <span className="flex gap-2">
                {r.status !== 'seen' && <button className="btn py-1" onClick={() => mark(r, 'seen')}>Seen</button>}
                {r.status !== 'done' && <button className="btn btn-dark py-1" onClick={() => mark(r, 'done')}>Done</button>}
                {r.status !== 'new' && <button className="btn py-1" onClick={() => mark(r, 'new')}>Back to new</button>}
              </span>
            </div>
            {r.shot_path && (url
              ? <a href={url} target="_blank" rel="noreferrer" className="block w-28 sm:w-32"><img src={url} alt="Tester screenshot" className="w-full max-h-48 object-contain border-2 border-ink bg-paper" /></a>
              : <span className="muted">Screenshot…</span>)}
          </li>
        );
      })}
    </ul>
  );
}

function TesterDetail({ t, onClose, onChanged, say }: { t: TesterRow; onClose: () => void; onChanged: () => void; say: (m: string) => void }) {
  const d = useLoad(() => api.tester(t.id), [t.id]);
  const fb = useLoad(() => api.feedback(null, t.id), [t.id]);
  const [focus, setFocus] = useState(t.focus ?? '');
  const [deleting, setDeleting] = useState(false);
  const due = t.joined_at ? new Date(Date.parse(t.joined_at) + DELETE_AFTER_DAYS * 86400000) : null;

  async function save(status: 'active' | 'off') {
    try { await api.setTester(t.id, status, focus); onChanged(); say(status === 'off' ? 'Link switched off. Their Feedback tab goes away.' : 'Saved.'); }
    catch (e) { say((e as Error).message); }
  }

  return (
    <Drawer title={t.name} onClose={onClose}>
      <div className="flex flex-wrap gap-2 items-center">
        <Pill v={t.status === 'active' ? 'active' : 'cancelled'}>{t.status === 'active' ? 'link on' : 'link off'}</Pill>
        <span className="muted">invited {when(t.created_at)} · {t.joined_at ? `joined ${when(t.joined_at)}` : 'not joined yet'} · last seen {when(t.last_seen_at)}</span>
      </div>
      {t.reach && <p className="text-sm">Reach them: <span className="font-tech">{t.reach}</span></p>}
      {(t.email || t.stores) && <p className="text-sm">Signed in as <span className="font-tech">{t.email ?? '—'}</span>{t.stores ? <> · store: <b>{t.stores}</b></> : ''}</p>}
      <InviteBox code={t.code} name={t.name} reach={t.reach} />

      <section className="grid gap-2">
        <h3 className="label text-[11px]">What to try first (they see this)</h3>
        <textarea value={focus} onChange={(e) => setFocus(e.target.value)} maxLength={300} rows={2} className="field" />
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => save(t.status)}>Save</button>
          {t.status === 'active'
            ? <button className="btn btn-accent" onClick={() => save('off')}>Switch link off</button>
            : <button className="btn btn-dark" onClick={() => save('active')}>Switch link on</button>}
        </div>
      </section>

      <section className="grid gap-2">
        <h3 className="label text-[11px]">What they used</h3>
        {d.error && <Err>{d.error}</Err>}
        {d.data && d.data.usage.length === 0 && <p className="muted">No pages yet.</p>}
        {d.data && d.data.usage.length > 0 && (
          <>
            <p className="muted">{t.days} day{t.days === 1 ? '' : 's'} · {t.views} page views · {t.pages} different pages. Only the address of each page is kept, never what they typed.</p>
            <ul className="grid gap-1 text-sm">
              {d.data.usage.map((u) => (
                <li key={u.path} className="grid grid-cols-[1fr_auto_auto] gap-3"><span className="font-tech text-xs truncate">{u.path}</span><span className="tabular-nums">{u.views}</span><span className="muted">{when(u.last_day)}</span></li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="grid gap-2">
        <h3 className="label text-[11px]">Their feedback</h3>
        {fb.data?.length === 0 && <p className="muted">Nothing sent yet.</p>}
        <FeedbackList rows={fb.data ?? []} onChanged={() => { fb.reload(); onChanged(); }} say={say} />
      </section>

      <section className="grid gap-2 border-t-2 border-ink pt-4">
        <h3 className="label text-[11px]">Testing over</h3>
        <p className="muted">Deletes this tester, their page counts, feedback and screenshots. The Privacy page promises this when testing ends{due ? `, and by ${due.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })} at the latest` : ''}.</p>
        {due && due.getTime() - Date.now() < 30 * 86400000 && <p className="text-sm text-signal font-bold">Due for deletion soon.</p>}
        <button className="btn btn-accent justify-self-start" onClick={() => setDeleting(true)}>Delete tester and their feedback</button>
      </section>
      {deleting && <Confirm title={`Delete ${t.name}`} danger confirm="Delete" body="Their link stops working and everything they sent is removed. This cannot be undone."
        onCancel={() => setDeleting(false)} onConfirm={async (reason) => {
          const shots = d.data?.shots ?? [];
          if (shots.length && supabase) {
            const { error } = await supabase.storage.from('tester-shots').remove(shots);
            if (error) throw new Error('The screenshots did not delete. Try again.');
          }
          await api.deleteTester(t.id, reason); setDeleting(false); onClose(); onChanged(); say('Deleted.');
        }} />}
    </Drawer>
  );
}
