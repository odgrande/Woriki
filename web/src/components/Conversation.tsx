import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Send } from 'lucide-react';
import { asksForPayment } from '../lib/messages';

export type Message = { id: number; sender: 'store' | 'buyer'; body: string; order_ref: string | null; at: string };

const when = (iso: string) => new Date(iso).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * One conversation between a store and a buyer, for either side. `me` is
 * who is reading: their own messages sit on the right.
 */
export default function Conversation({ me, messages, onSend, placeholder, disabled }: {
  me: 'store' | 'buyer'; messages: Message[]; onSend: (body: string) => Promise<string | null>; placeholder: string; disabled?: string | null;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [messages.length]);

  return (
    <div className="grid gap-3">
      <ol className="grid gap-2 max-h-[55vh] overflow-y-auto p-1" aria-label="Messages">
        {messages.map((m) => {
          const mine = m.sender === me;
          const warn = me === 'buyer' && m.sender === 'store' && asksForPayment(m.body);
          return (
            <li key={m.id} className={`max-w-[85%] grid gap-1 ${mine ? 'justify-self-end' : 'justify-self-start'}`}>
              <div className={`px-3 py-2 border-2 border-ink whitespace-pre-wrap break-words text-sm ${mine ? 'bg-ink text-concrete' : 'bg-paper'}`}>{m.body}</div>
              {warn && <p className="text-xs font-semibold text-signal flex items-start gap-1.5"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                Pay only on the store’s Woriki checkout page. Never pay into a bank account sent in a message: Woriki cannot protect that money.</p>}
              <span className={`font-tech text-[10px] opacity-60 ${mine ? 'text-right' : ''}`}>{when(m.at)}{m.order_ref ? ` · ${m.order_ref}` : ''}</span>
            </li>
          );
        })}
        <div ref={end} />
      </ol>
      {disabled ? <p className="text-sm opacity-70">{disabled}</p> : (
        <form onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim()) return;
          setBusy(true); setErr(null);
          const problem = await onSend(text.trim());
          setBusy(false);
          if (problem) setErr(problem); else setText('');
        }} className="grid gap-2">
          <div className="flex gap-2 items-end">
            <label className="flex-1"><span className="sr-only">Message</span>
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={1000} placeholder={placeholder} className="field resize-y min-h-[48px]"
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) (e.currentTarget.form as HTMLFormElement | null)?.requestSubmit(); }} /></label>
            <button disabled={busy || !text.trim()} aria-label="Send" className="bg-signal text-white h-12 w-12 grid place-items-center shrink-0 disabled:opacity-50 hover:bg-ink"><Send className="w-4 h-4" /></button>
          </div>
          {err && <p role="alert" className="text-sm font-bold text-signal">{err}</p>}
        </form>
      )}
    </div>
  );
}
