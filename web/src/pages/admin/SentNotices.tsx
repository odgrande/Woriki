import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { api, when, type NoticeRow } from '../../lib/admin';
import { Chips, Confirm, Drawer, Empty, Err, Pager, Panel, Pill, useDebounced, useLoad } from './ui';

const AUD: { v: string | null; label: string }[] = [
  { v: null, label: 'Anyone' }, { v: 'sellers', label: 'All sellers' }, { v: 'buyers', label: 'All buyers' },
  { v: 'everyone', label: 'Everyone' }, { v: 'store', label: 'One store' }, { v: 'user', label: 'One person' },
];
const STATE: { v: string | null; label: string }[] = [
  { v: null, label: 'All' }, { v: 'live', label: 'Showing' }, { v: 'ended', label: 'Ended' }, { v: 'down', label: 'Taken down' },
];
const SIZE = 25;

/** Broadcast → Sent notices: search, filters, pages, and who has not seen each one. */
export default function SentNotices({ refresh, say }: { refresh: number; say: (m: string) => void }) {
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const [aud, setAud] = useState<string | null>(null);
  const [state, setState] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [down, setDown] = useState<string | null>(null);
  const [people, setPeople] = useState<NoticeRow | null>(null);
  useEffect(() => { setOffset(0); }, [query, aud, state]);
  const list = useLoad(() => api.sentNotices(query, aud, state, SIZE, offset), [query, aud, state, offset, refresh]);
  const rows = list.data?.rows ?? [];

  return (
    <Panel title="Sent notices" note={list.data ? `${Number(list.data.total).toLocaleString('en-NG')} found` : undefined}>
      <div className="grid gap-2">
        <label className="relative max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, message, store or email" className="field pl-9" aria-label="Search sent notices" />
        </label>
        <Chips value={aud} onChange={setAud} options={AUD} />
        <Chips value={state} onChange={setState} options={STATE} />
      </div>
      {list.error && <Err>{list.error}</Err>}
      {list.data && rows.length === 0 && <Empty>{query || aud || state ? 'No notices match.' : 'Nothing sent yet.'}</Empty>}
      <ul className="grid -mx-5 lg:-mx-6">
        {rows.map((n) => {
          const ended = !n.revoked_at && n.ends_at && Date.parse(n.ends_at) <= Date.now();
          const pct = n.for > 0 ? Math.round((n.seen / n.for) * 100) : 0;
          return (
            <li key={n.id} className={`grid sm:grid-cols-[1fr_auto] gap-3 px-5 lg:px-6 py-3 border-b border-ink/15 ${n.revoked_at || ended ? 'opacity-60' : ''}`}>
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2"><Pill v={n.level} /><b>{n.title}</b></span>
                <span className="block text-sm opacity-75 line-clamp-2 whitespace-pre-line">{n.body}</span>
                <span className="muted">To {n.target ?? AUD.find((a) => a.v === n.audience)?.label ?? n.audience} · {n.author ?? 'Admin'} · {when(n.created_at)}{n.revoked_at ? ' · taken down' : ended ? ' · ended' : ''}</span>
                <button onClick={() => setPeople(n)} className="mt-1.5 flex items-center gap-2 text-left group" aria-label={`Who has seen ${n.title}`}>
                  <span className="w-24 h-1.5 bg-ink/15 shrink-0"><span className="block h-full bg-signal" style={{ width: `${pct}%` }} /></span>
                  <span className="font-tech text-[11px] uppercase group-hover:text-signal underline-offset-2 group-hover:underline">
                    Seen by {n.seen.toLocaleString('en-NG')} of {n.for.toLocaleString('en-NG')}{n.require_ack ? ` · agreed ${n.acked.toLocaleString('en-NG')}` : ''}
                  </span>
                </button>
              </span>
              {!n.revoked_at && !ended && <button className="btn py-1 self-start justify-self-start" onClick={() => setDown(n.id)}>Take down</button>}
            </li>
          );
        })}
      </ul>
      <div className="-mx-5 lg:-mx-6 -mb-5 lg:-mb-6"><Pager offset={offset} total={Number(list.data?.total ?? 0)} size={SIZE} onPage={setOffset} /></div>
      {down && <Confirm title="Take this notice down" reason={false} confirm="Take down" body="It stops showing. You can undo this from the audit log."
        onCancel={() => setDown(null)} onConfirm={async () => { await api.revokeNotice(down); setDown(null); say('Taken down.'); list.reload(); }} />}
      {people && <People n={people} onClose={() => setPeople(null)} />}
    </Panel>
  );
}

function People({ n, onClose }: { n: NoticeRow; onClose: () => void }) {
  const [which, setWhich] = useState<'unseen' | 'seen' | 'not_agreed'>('unseen');
  const [offset, setOffset] = useState(0);
  useEffect(() => { setOffset(0); }, [which]);
  const d = useLoad(() => api.noticePeople(n.id, which, 50, offset), [n.id, which, offset]);
  const opts = [
    { v: 'unseen' as const, label: 'Not seen', n: n.for - n.seen },
    { v: 'seen' as const, label: 'Seen', n: n.seen },
    ...(n.require_ack ? [{ v: 'not_agreed' as const, label: 'Not agreed yet', n: n.for - n.acked }] : []),
  ];
  return (
    <Drawer title={n.title} onClose={onClose}>
      <p className="muted">For {n.for.toLocaleString('en-NG')} {n.for === 1 ? 'person' : 'people'} today: {AUD.find((a) => a.v === n.audience)?.label ?? n.audience}{n.target ? ` (${n.target})` : ''}. People who joined after it was sent count too; they see it when they next open Woriki, while it is showing.</p>
      <Chips value={which} onChange={(v) => v && setWhich(v)} options={opts} />
      {d.error && <Err>{d.error}</Err>}
      {d.data && d.data.rows.length === 0 && <Empty>Nobody here.</Empty>}
      <ul className="grid text-sm">
        {(d.data?.rows ?? []).map((p) => (
          <li key={p.id} className="flex justify-between gap-3 py-2 border-b border-ink/15">
            <span className="font-tech text-xs truncate">{p.email}</span>
            <span className="muted shrink-0">{p.acked_at ? `agreed ${when(p.acked_at)}` : p.seen_at ? `seen ${when(p.seen_at)}` : 'not yet'}</span>
          </li>
        ))}
      </ul>
      <Pager offset={offset} total={Number(d.data?.total ?? 0)} size={50} onPage={setOffset} />
    </Drawer>
  );
}
