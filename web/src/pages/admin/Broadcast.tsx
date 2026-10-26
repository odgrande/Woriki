import { useState } from 'react';
import { Download } from 'lucide-react';
import { api, when, type Audience } from '../../lib/admin';
import { toCsv } from '../../lib/importers';

// Store names are typed by sellers: a cell starting with = + - @ would run as a formula in a spreadsheet.
const noFormula = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
import { NoticeCard } from '../../components/Announcements';
import { Confirm, Empty, Err, Head, Panel, Pill, useFlash, useLoad } from './ui';

const AUDIENCES: { v: Audience; label: string; note: string }[] = [
  { v: 'sellers', label: 'All sellers', note: 'Everyone on a store team, in their dashboard' },
  { v: 'everyone', label: 'Everyone', note: 'Sellers and signed-in buyers' },
  { v: 'buyers', label: 'All buyers', note: 'Signed-in buyers, on their account page' },
  { v: 'store', label: 'One store', note: 'That store’s whole team' },
  { v: 'user', label: 'One person', note: 'One account, by email' },
];

export default function Broadcast() {
  const list = useLoad(() => api.notices(), []);
  const [flash, say] = useFlash();
  const [f, setF] = useState({ audience: 'sellers' as Audience, title: '', body: '', level: 'info', ack: false, link: '', linkLabel: '', ends: '' });
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const [find, setFind] = useState('');
  const [found, setFound] = useState<{ id: string; name: string }[]>([]);
  const [sure, setSure] = useState(false);
  const [down, setDown] = useState<string | null>(null);
  const mkt = useLoad(() => api.marketingCount(), []);
  const [exporting, setExporting] = useState(false);
  const needsTarget = f.audience === 'store' || f.audience === 'user';
  const ready = f.title.trim() && f.body.trim() && (!needsTarget || target) && (!f.link || /^(https:\/\/|\/)\S+$/.test(f.link));

  async function search() {
    if (!find.trim()) return;
    if (f.audience === 'store') setFound((await api.stores(find, null, null)).slice(0, 8).map((s) => ({ id: s.id, name: `${s.name} · /s/${s.slug}` })));
    else setFound((await api.users(find, null)).slice(0, 8).map((u) => ({ id: u.id, name: u.email })));
  }

  async function send() {
    await api.announce({
      audience: f.audience, title: f.title, body: f.body, level: f.level, require_ack: f.ack || f.level === 'rule',
      merchant: f.audience === 'store' ? target?.id : null, user: f.audience === 'user' ? target?.id : null,
      link_url: f.link, link_label: f.linkLabel, ends_at: f.ends ? new Date(`${f.ends}T23:59:00+01:00`).toISOString() : null,
    });
    setF({ ...f, title: '', body: '', link: '', linkLabel: '', ends: '' }); setTarget(null); setFound([]); setFind('');
    say('Sent. It pops up the next time they open Woriki.'); list.reload();
  }

  return (
    <>
      <Head title="Broadcast" sub="A notice that pops up inside people’s dashboards. Not a chat: they read it, and for rules they tap “I understand”, which you can count." />
      <div className="grid xl:grid-cols-[1.2fr_1fr] gap-0.5 bg-ink border-beam-b">
        <Panel title="New notice">
          <div className="grid gap-1">
            <span className="label text-[10px]">Who gets it</span>
            <div className="grid sm:grid-cols-5 gap-0.5 bg-ink border-2 border-ink">
              {AUDIENCES.map((a) => (
                <button key={a.v} type="button" onClick={() => { setF({ ...f, audience: a.v }); setTarget(null); setFound([]); }}
                  className={`p-2.5 text-left ${f.audience === a.v ? 'bg-ink text-concrete' : 'bg-concrete hover:bg-paper'}`}>
                  <span className="label text-[10px] block">{a.label}</span>
                </button>
              ))}
            </div>
            <span className="muted">{AUDIENCES.find((a) => a.v === f.audience)?.note}</span>
          </div>
          {needsTarget && (
            <div className="grid gap-2">
              {target ? (
                <p className="flex justify-between gap-2 border-2 border-ink p-2.5 text-sm"><b className="truncate">{target.name}</b><button className="label text-[10px] hover:text-signal" onClick={() => setTarget(null)}>Change</button></p>
              ) : (
                <>
                  <form className="flex" onSubmit={(e) => { e.preventDefault(); search(); }}>
                    <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={f.audience === 'store' ? 'Store name or link' : 'Email'} className="field" />
                    <button className="btn border-l-0">Find</button>
                  </form>
                  {found.map((x) => <button key={x.id} onClick={() => setTarget(x)} className="text-left text-sm border-b border-ink/15 py-1.5 hover:text-signal">{x.name}</button>)}
                </>
              )}
            </div>
          )}
          <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={120} placeholder="Title, e.g. Payouts open on Monday" className="field" />
          <textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} maxLength={2000} rows={5} placeholder="Message. Plain words; new lines are kept." className="field" />
          <div className="grid sm:grid-cols-2 gap-2">
            <select value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })} className="field py-2 text-xs">
              <option value="info">Information</option><option value="success">Good news</option><option value="warning">Warning</option><option value="rule">Rule · they must agree</option>
            </select>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.ack || f.level === 'rule'} disabled={f.level === 'rule'} onChange={(e) => setF({ ...f, ack: e.target.checked })} /> Must tap “I understand”</label>
            <input value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} placeholder="Link (optional): /pricing or https://…" className="field py-2" />
            <input value={f.linkLabel} onChange={(e) => setF({ ...f, linkLabel: e.target.value })} maxLength={40} placeholder="Button text, e.g. See pricing" className="field py-2" />
            <label className="grid gap-1 sm:col-span-2"><span className="muted">Stop showing after (optional)</span>
              <input type="date" value={f.ends} onChange={(e) => setF({ ...f, ends: e.target.value })} className="field py-2 w-auto" /></label>
          </div>
          <button className="btn btn-accent justify-self-start" disabled={!ready} onClick={() => setSure(true)}>Send notice</button>
        </Panel>
        <Panel title="What they will see">
          <NoticeCard n={{ id: 'preview', title: f.title || 'Your title', body: f.body || 'Your message appears here.', level: f.level, require_ack: f.ack || f.level === 'rule', link_url: f.link || null, link_label: f.linkLabel || null, created_at: new Date().toISOString() }} onClose={() => {}} preview />
        </Panel>
      </div>
      <Panel title="Sent notices" note="seen · agreed">
        {list.error && <Err>{list.error}</Err>}
        {list.data?.length === 0 && <Empty>Nothing sent yet.</Empty>}
        <ul className="grid max-h-[560px] overflow-y-auto pr-1">
          {(list.data ?? []).map((n) => (
            <li key={n.id} className={`grid grid-cols-[1fr_auto] gap-3 py-3 border-b border-ink/15 ${n.revoked_at ? 'opacity-50' : ''}`}>
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2"><Pill v={n.level} /><b>{n.title}</b></span>
                <span className="block text-sm opacity-75 line-clamp-2 whitespace-pre-line">{n.body}</span>
                <span className="muted">To {n.target ?? n.audience} · {n.author ?? 'Admin'} · {when(n.created_at)} · seen by {n.seen}{n.require_ack ? ` · agreed ${n.acked}` : ''}{n.revoked_at ? ' · taken down' : ''}</span>
              </span>
              {!n.revoked_at && <button className="btn py-1 self-start" onClick={() => setDown(n.id)}>Take down</button>}
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Email list for news and offers" note={mkt.data?.last_export ? `last export ${when(mkt.data.last_export)}` : undefined}>
        {mkt.error && <Err>{mkt.error}</Err>}
        <p className="text-sm max-w-[70ch]">Only people who ticked “Send me Woriki news and offers” when they opened a store or signed in, or turned it on later, and who are not suspended or banned. Nobody is on it by default.</p>
        <div className="flex flex-wrap items-center gap-4">
          <span className="text-3xl font-extrabold tabular-nums">{mkt.data ? Number(mkt.data.yes) : '…'}</span>
          <span className="muted">said yes{mkt.data && Number(mkt.data.stopped) > 0 ? ` · ${Number(mkt.data.stopped)} stopped` : ''}</span>
          <button className="btn btn-dark ml-auto flex items-center gap-2" disabled={!mkt.data || Number(mkt.data.yes) === 0} onClick={() => setExporting(true)}><Download className="w-4 h-4" /> Download CSV</button>
        </div>
        <ul className="muted grid gap-1 list-disc pl-5">
          <li>Every email you send to this list must carry the person’s own unsubscribe link: it is in the <b>unsubscribe_url</b> column (use it as a merge field in your email tool).</li>
          <li>Download a fresh list before each send: people who unsubscribed drop off it straight away.</li>
          <li>Keep the file only in the email tool. Each download is written to the audit log with the reason.</li>
        </ul>
      </Panel>
      {exporting && <Confirm title="Download the email list" body="Say what it is for. It goes in the audit log." confirm="Download"
        onCancel={() => setExporting(false)} onConfirm={async (reason) => {
          const rows = await api.marketingExport(reason);
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([toCsv([['email', 'kind', 'stores', 'city', 'said_yes_at', 'source', 'unsubscribe_url'],
            ...rows.map((r) => [r.email, r.kind, r.stores ?? '', r.city ?? '', r.said_yes_at, r.source, r.unsubscribe_url].map(noFormula))])], { type: 'text/csv;charset=utf-8' }));
          a.download = `woriki-email-list-${new Date().toISOString().slice(0, 10)}.csv`;
          a.click(); URL.revokeObjectURL(a.href);
          setExporting(false); say(`Downloaded ${rows.length} people.`); mkt.reload();
        }} />}
      {sure && <Confirm title={`Send to ${target?.name ?? AUDIENCES.find((a) => a.v === f.audience)?.label}`} body="It pops up for them right away. You can take it down later." reason={false} confirm="Send"
        onCancel={() => setSure(false)} onConfirm={async () => { await send(); setSure(false); }} />}
      {down && <Confirm title="Take this notice down" reason={false} confirm="Take down" body="It stops showing. You can undo this from the audit log."
        onCancel={() => setDown(null)} onConfirm={async () => { await api.revokeNotice(down); setDown(null); say('Taken down.'); list.reload(); }} />}
      {flash}
    </>
  );
}
