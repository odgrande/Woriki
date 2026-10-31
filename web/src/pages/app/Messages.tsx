import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, MessagesSquare } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { friendlyError } from '../../lib/auth';
import Conversation, { type Message } from '../../components/Conversation';
import { PageHead } from './AppLayout';

type Thread = { id: string; buyer_email: string; buyer_name: string | null; last_at: string; preview: string | null; unread: number };
type Open = { id: string; buyer_email: string; buyer_name: string | null; messages: Message[] };
type NewTo = { orderId: string; reference: string; name: string };
type Allowance = { pro: boolean; limit: number | null; used: number; resets: string };

const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : new Date(iso).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
};

/**
 * Conversations with buyers. Start one from an order (Orders → ⋯ → Message
 * buyer); the buyer reads and answers in My orders and gets an email.
 */
export default function Messages() {
  const { current } = useMerchant();
  const [params, setParams] = useSearchParams();
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [newTo, setNewTo] = useState<NewTo | null>(null);
  const [allow, setAllow] = useState<Allowance | null>(null);

  const load = useCallback(async () => {
    if (!current) return;
    const [{ data }, a] = await Promise.all([supabase!.rpc('store_threads', { p_merchant: current.id }), supabase!.rpc('message_allowance', { p_merchant: current.id })]);
    setThreads((data as Thread[]) ?? []);
    setAllow((a.data as Allowance | null) ?? null);
  }, [current]);
  const show = useCallback(async (id: string) => {
    if (!current) return;
    const { data } = await supabase!.rpc('store_thread', { p_merchant: current.id, p_thread: id });
    if (data) { setOpen(data as Open); setNewTo(null); load(); }
  }, [current, load]);

  useEffect(() => { load(); const t = window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30_000); return () => window.clearInterval(t); }, [load]);
  // From an order: Orders → Message buyer opens a new message to that buyer.
  useEffect(() => {
    const order = params.get('order');
    if (!order) return;
    setNewTo({ orderId: order, reference: params.get('ref') ?? '', name: params.get('name') ?? 'the buyer' });
    setOpen(null);
    setParams({}, { replace: true });
  }, [params, setParams]);

  if (!current) return null;
  const list = (
    <ul className="divide-y-2 divide-ink/10" aria-label="Conversations">
      {threads?.map((t) => (
        <li key={t.id}>
          <button onClick={() => show(t.id)} className={`w-full text-left px-4 py-3 grid gap-0.5 hover:bg-paper ${open?.id === t.id ? 'bg-paper' : ''}`}>
            <span className="flex items-center gap-2"><b className="truncate flex-1">{t.buyer_name ?? t.buyer_email}</b>
              <span className="font-tech text-[10px] opacity-60">{ago(t.last_at)}</span>
              {t.unread > 0 && <span className="bg-signal text-white min-w-5 h-5 px-1 grid place-items-center text-[10px] tabular-nums" aria-label={`${t.unread} unread`}>{t.unread}</span>}</span>
            <span className="text-sm opacity-70 truncate">{t.preview}</span>
          </button>
        </li>
      ))}
    </ul>
  );

  const pane = newTo ? (
    <div className="grid gap-3 p-4">
      <p className="text-sm">New message to <b>{newTo.name}</b>{newTo.reference ? <> about <b>{newTo.reference}</b></> : null}. They get an email and read it in My orders.</p>
      {allow && allow.limit !== null && allow.used >= allow.limit && <p className="text-sm font-semibold">This month’s {allow.limit} new conversations are used (if you have written to this buyer before, it still goes). <Link to="/app/grow#upgrade" className="underline">Go Pro</Link> for unlimited.</p>}
      <Conversation me="store" messages={[]} placeholder="Write to the buyer…" onSend={async (body) => {
        const { data, error } = await supabase!.rpc('send_buyer_message', { p_merchant: current.id, p_order: newTo.orderId, p_body: body });
        if (error) return friendlyError(error.message);
        await show(data as string);
        return null;
      }} />
    </div>
  ) : open ? (
    <div className="grid gap-3 p-4">
      <div className="flex items-center gap-2">
        <button onClick={() => setOpen(null)} className="lg:hidden icon-btn" aria-label="Back to conversations"><ArrowLeft className="w-4 h-4" /></button>
        <p className="min-w-0"><b>{open.buyer_name ?? 'Buyer'}</b> <span className="text-sm opacity-70 break-all">{open.buyer_email}</span></p>
      </div>
      <Conversation me="store" messages={open.messages} placeholder="Reply…" onSend={async (body) => {
        const { error } = await supabase!.rpc('store_reply', { p_merchant: current.id, p_thread: open.id, p_body: body });
        if (error) return friendlyError(error.message);
        await show(open.id);
        return null;
      }} />
      <p className="text-xs opacity-60">Keep it about the order. Never ask a buyer to pay outside your Woriki checkout: they can report it to Woriki in one tap.</p>
    </div>
  ) : null;

  return (
    <>
      <PageHead title="Messages" sub="Write to buyers about their orders. They read and answer in My orders, and get an email.">
        {allow && allow.limit !== null && (
          <p className="text-sm text-right"><b className="tabular-nums">{allow.used} of {allow.limit}</b> new conversations this month<span className="block text-xs opacity-70">Replies are always free. {allow.used >= allow.limit ? <Link to="/app/grow#upgrade" className="underline font-semibold">Go Pro for unlimited</Link> : `Resets ${new Date(allow.resets).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}.`}</span></p>
        )}
      </PageHead>
      {threads && threads.length === 0 && !pane ? (
        <div className="p-5 lg:p-8 max-w-xl grid gap-2">
          <MessagesSquare className="w-8 h-8 opacity-40" />
          <p className="font-bold">No messages yet.</p>
          <p className="text-sm opacity-70">Open an order, tap ⋯ and choose “Message buyer”. Buyers who paid with an email get it.</p>
        </div>
      ) : (
        <div className="lg:grid lg:grid-cols-[320px_1fr] lg:min-h-[60vh] border-beam-b">
          <aside className={`${pane ? 'hidden lg:block' : ''} lg:border-r-2 border-ink`}>{list}</aside>
          <section className={pane ? '' : 'hidden lg:grid place-items-center p-8 opacity-60 text-sm'}>{pane ?? 'Choose a conversation.'}</section>
        </div>
      )}
    </>
  );
}
