import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Info, Scale, X } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as seller } from '../lib/supabase';

export type Notice = {
  id: string; title: string; body: string; level: string; require_ack: boolean;
  link_url: string | null; link_label: string | null; created_at: string; seen_at?: string | null; acked_at?: string | null;
};

const LOOK: Record<string, { bar: string; icon: typeof Info; label: string }> = {
  info: { bar: 'bg-ink text-concrete', icon: Info, label: 'From Woriki' },
  success: { bar: 'bg-emerald-600 text-white', icon: CheckCircle2, label: 'Good news from Woriki' },
  warning: { bar: 'bg-amber-400 text-black', icon: AlertTriangle, label: 'Important · from Woriki' },
  rule: { bar: 'bg-signal text-white', icon: Scale, label: 'New rule · from Woriki' },
};

/** One notice, as it pops up. Text is shown as plain text, never as HTML. */
export function NoticeCard({ n, onClose, preview = false }: { n: Notice; onClose: (ack: boolean) => void; preview?: boolean }) {
  const look = LOOK[n.level] ?? LOOK.info;
  const Icon = look.icon;
  const internal = n.link_url?.startsWith('/') && !n.link_url.startsWith('//');
  return (
    <div role={preview ? undefined : 'alertdialog'} aria-modal={preview ? undefined : true} aria-labelledby={`notice-${n.id}`}
      className="w-full max-w-md bg-concrete text-rebar border-2 border-ink shadow-[6px_6px_0_#000] grid">
      <div className={`px-5 py-3 flex items-center justify-between gap-3 ${look.bar}`}>
        <span className="label text-[10px] flex items-center gap-2"><Icon className="w-4 h-4" /> {look.label}</span>
        {!n.require_ack && <button onClick={() => onClose(false)} aria-label="Close" className="opacity-80 hover:opacity-100"><X className="w-4 h-4" /></button>}
      </div>
      <div className="p-5 grid gap-4">
        <h2 id={`notice-${n.id}`} className="text-2xl font-extrabold uppercase tracking-tight leading-tight break-words">{n.title}</h2>
        <p className="text-sm leading-relaxed whitespace-pre-line break-words opacity-90">{n.body}</p>
        <div className="flex flex-wrap gap-2 items-center">
          {n.link_url && (internal
            ? <Link to={n.link_url} onClick={() => onClose(false)} className="btn">{n.link_label || 'Open'}</Link>
            : <a href={n.link_url} target="_blank" rel="noopener noreferrer" className="btn">{n.link_label || 'Open'}</a>)}
          <button onClick={() => onClose(n.require_ack)} className="btn btn-dark ml-auto">{n.require_ack ? 'I understand' : 'OK'}</button>
        </div>
        <p className="muted">{new Date(n.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
      </div>
    </div>
  );
}

/**
 * Notices from Woriki for the signed-in person: each one pops up once, and
 * rules stay until they tap "I understand". Checked on open, every few
 * minutes, and when they come back to the tab.
 */
/** The seller's notices by default; /me passes the shopper side. */
export default function Announcements({ client = seller }: { client?: SupabaseClient | null }) {
  const supabase = client;
  const [queue, setQueue] = useState<Notice[]>([]);
  const load = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.rpc('my_announcements');
    const list = ((data ?? []) as Notice[]).filter((n) => (n.require_ack ? !n.acked_at : !n.seen_at));
    setQueue(list.reverse()); // oldest first
  }, [supabase]);
  useEffect(() => {
    load();
    const id = window.setInterval(load, 5 * 60_000);
    const back = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', back);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', back); };
  }, [load]);

  const n = queue[0];
  if (!n) return null;
  const close = async (ack: boolean) => {
    setQueue((q) => q.slice(1));
    await supabase?.rpc('mark_announcement', { p_id: n.id, p_ack: ack });
  };
  return (
    <div className="fixed inset-0 z-[80] bg-black/40 grid place-items-center p-4">
      <NoticeCard n={n} onClose={close} />
    </div>
  );
}
