import { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, Flag, MessagesSquare, X } from 'lucide-react';
import { buyer as supabase } from '../lib/supabase';
import { friendlyError } from '../lib/auth';
import Conversation, { type Message } from './Conversation';

type Thread = { id: string; store: string; store_slug: string; last_at: string; preview: string | null; unread: number };
type Open = { id: string; store: string; store_slug: string; verified: boolean; messages: Message[] };

/** My orders → Messages: what stores wrote to this email, with replies and a one-tap report. */
export default function BuyerMessages() {
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [reporting, setReporting] = useState(false);
  const [why, setWhy] = useState('');
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase!.rpc('my_threads');
    setThreads((data as Thread[]) ?? []);
  }, []);
  const show = useCallback(async (id: string) => {
    const { data } = await supabase!.rpc('my_thread', { p_thread: id });
    if (data) { setOpen(data as Open); setNote(null); load(); }
  }, [load]);
  useEffect(() => { load(); }, [load]);
  // Arriving from the email's link: scroll here.
  useEffect(() => { if (threads?.length && window.location.hash === '#messages') document.getElementById('messages')?.scrollIntoView(); }, [threads]);

  if (!threads || threads.length === 0) return null;
  const unread = threads.reduce((t, x) => t + (x.unread > 0 ? 1 : 0), 0);

  return (
    <section id="messages" className="grid gap-3 scroll-mt-20" aria-labelledby="messages-title">
      <h2 id="messages-title" className="text-2xl font-extrabold uppercase tracking-tight flex items-center gap-2"><MessagesSquare className="w-6 h-6" /> Messages
        {unread > 0 && <span className="bg-signal text-white text-xs px-2 py-0.5">{unread} new</span>}</h2>
      {open ? (
        <div className="border-beam bg-paper p-4 grid gap-3">
          <div className="flex items-center gap-2">
            <p className="flex-1 min-w-0 font-bold flex items-center gap-1.5">{open.store}{open.verified && <BadgeCheck className="w-4 h-4 text-emerald-600" aria-label="Verified store" />}</p>
            <button onClick={() => setOpen(null)} className="icon-btn" aria-label="Close conversation"><X className="w-4 h-4" /></button>
          </div>
          <Conversation me="buyer" messages={open.messages} placeholder="Reply to the store…" onSend={async (body) => {
            const { error } = await supabase!.rpc('buyer_reply', { p_thread: open.id, p_body: body });
            if (error) return friendlyError(error.message);
            await show(open.id);
            return null;
          }} />
          {note ? <p role="status" className="text-sm font-semibold">{note}</p> : reporting ? (
            <form className="grid gap-2 border-2 border-signal p-3" onSubmit={async (e) => {
              e.preventDefault();
              const { error } = await supabase!.rpc('report_thread', { p_thread: open.id, p_details: why || null });
              if (error) setNote(friendlyError(error.message));
              else { setNote('Thank you. Woriki has the messages and will look into it. Do not pay anything outside the checkout meanwhile.'); setReporting(false); setWhy(''); }
            }}>
              <label className="grid gap-1"><span className="label text-[10px]">What is wrong? (optional)</span>
                <textarea value={why} onChange={(e) => setWhy(e.target.value)} rows={2} maxLength={500} className="field" placeholder="e.g. they asked me to pay into another account" /></label>
              <p className="text-xs opacity-70">Woriki gets this conversation’s last 10 messages. The store is not told who reported it.</p>
              <div className="flex gap-2"><button className="bg-signal text-white px-4 py-2 label text-[10px]">Send report</button>
                <button type="button" onClick={() => setReporting(false)} className="border-beam px-4 py-2 label text-[10px]">Cancel</button></div>
            </form>
          ) : (
            <button onClick={() => setReporting(true)} className="justify-self-start text-sm flex items-center gap-1.5 underline opacity-80 hover:opacity-100"><Flag className="w-3.5 h-3.5" /> Report this store to Woriki</button>
          )}
        </div>
      ) : (
        <ul className="border-beam divide-y-2 divide-ink/10 bg-concrete">
          {threads.map((t) => (
            <li key={t.id}>
              <button onClick={() => show(t.id)} className="w-full text-left p-4 grid gap-0.5 hover:bg-paper">
                <span className="flex items-center gap-2"><b className="flex-1 truncate">{t.store}</b>
                  {t.unread > 0 && <span className="bg-signal text-white min-w-5 h-5 px-1 grid place-items-center text-[10px]" aria-label={`${t.unread} new`}>{t.unread}</span>}</span>
                <span className="text-sm opacity-70 truncate">{t.preview}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
