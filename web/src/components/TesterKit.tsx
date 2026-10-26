import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { Check, ImagePlus, MessageSquareText, X } from 'lucide-react';
import { buyer, isShopperPath, supabase } from '../lib/supabase';
import { FELT, forgetTester, readTester, TESTER_CHANGED, type Felt } from '../lib/tester';

/** Shrinks a screenshot to at most 1600px WebP before upload. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('shrink'))), 'image/webp', 0.8));
}

const device = () => `${navigator.userAgent.match(/\(([^)]+)\)/)?.[1] ?? 'unknown'} · ${window.innerWidth}px`.slice(0, 200);

/**
 * For invited testers only (J3): counts the pages they open (path only) and
 * puts a small Feedback tab on the right edge of every page. Nothing shows for
 * anyone else.
 */
export default function TesterKit() {
  const { pathname } = useLocation();
  const [code, setCode] = useState(readTester);
  const [open, setOpen] = useState(false);
  const seen = useRef(new Set<string>());
  const client = isShopperPath(pathname) ? buyer : supabase;

  useEffect(() => {
    const r = () => setCode(readTester());
    window.addEventListener(TESTER_CHANGED, r);
    window.addEventListener('storage', r);
    return () => { window.removeEventListener(TESTER_CHANGED, r); window.removeEventListener('storage', r); };
  }, []);

  // One count per page per visit, so going back and forth is not a hundred views.
  useEffect(() => {
    if (!code || !client || seen.current.has(pathname)) return;
    seen.current.add(pathname);
    client.rpc('tester_seen', { p_code: code, p_path: pathname }).then(({ data }) => {
      if ((data as { ok?: boolean } | null)?.ok === false) forgetTester();   // switched off by the founders
    });
  }, [code, client, pathname]);

  if (!code || pathname.startsWith('/admin') || pathname === '/app/print') return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Send feedback to the Woriki team"
        className="fixed right-0 top-1/2 -translate-y-1/2 z-[60] bg-signal text-white font-tech text-[9px] uppercase tracking-wider px-1 py-2 flex flex-col items-center gap-1.5 shadow-[-2px_2px_0_#000] opacity-90 hover:opacity-100 hover:bg-black print:hidden">
        <MessageSquareText className="w-3 h-3" aria-hidden />
        <span className="[writing-mode:vertical-rl] rotate-180">Feedback</span>
      </button>
      {open && <FeedbackSheet code={code} page={pathname} client={client} onClose={() => setOpen(false)} />}
    </>
  );
}

function FeedbackSheet({ code, page, client, onClose }: { code: string; page: string; client: typeof supabase; onClose: () => void }) {
  const [doing, setDoing] = useState('');
  const [felt, setFelt] = useState<Felt | null>(null);
  const [message, setMessage] = useState('');
  const [shot, setShot] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function pick(f: File | null) {
    if (preview) URL.revokeObjectURL(preview);
    setShot(f); setPreview(f ? URL.createObjectURL(f) : null);
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!client) return;
    if (!felt) { setErr('Pick how it felt.'); return; }
    if (!doing.trim() && !message.trim()) { setErr('Say what you were doing, or write a few words.'); return; }
    setBusy(true); setErr(null);
    let path: string | null = null;
    if (shot) {
      try {
        const blob = await shrink(shot);
        path = `${code}/${crypto.randomUUID()}.webp`;
        const { error } = await client.storage.from('tester-shots').upload(path, blob, { contentType: 'image/webp' });
        if (error) path = null;
      } catch { path = null; }
      if (!path) { setBusy(false); setErr('The screenshot did not upload. Remove it and send without, or try a smaller one.'); return; }
    }
    const { error } = await client.rpc('tester_feedback_send', {
      p_code: code, p_page: page, p_doing: doing, p_felt: felt, p_message: message, p_shot: path, p_device: device(),
    });
    setBusy(false);
    if (error) {
      if (error.message.includes('tester_off')) { forgetTester(); onClose(); return; }
      setErr(error.message.includes('too_much') ? 'That is a lot of feedback for one day. Thank you! Send more tomorrow.' : 'That did not send. Try again.');
      return;
    }
    setSent(true);
  }

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="fb-title" onClick={(e) => e.stopPropagation()}
        className="cart-in w-full sm:w-[480px] max-h-[92vh] overflow-y-auto bg-concrete text-rebar border-2 border-black shadow-[6px_6px_0_#000]">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b-2 border-black">
          <h2 id="fb-title" className="font-extrabold uppercase tracking-tight">Feedback for Woriki</h2>
          <button onClick={onClose} aria-label="Close" className="p-1 hover:text-signal"><X className="w-5 h-5" /></button>
        </div>
        {sent ? (
          <div className="p-6 grid gap-3" role="status">
            <Check className="w-8 h-8 text-signal" aria-hidden />
            <p className="font-bold uppercase">Thank you. It went straight to the founders.</p>
            <p className="text-sm opacity-75">Keep going. Every note helps us fix things before everyone else arrives.</p>
            <button onClick={onClose} className="justify-self-start bg-black text-white px-6 py-3 font-bold uppercase hover:bg-signal">Back to Woriki</button>
          </div>
        ) : (
          <form onSubmit={send} className="p-5 grid gap-4">
            <p className="font-tech text-[10px] uppercase opacity-60 truncate">Page: {page}</p>
            <label className="grid gap-1.5"><span className="label text-[10px]">What were you doing?</span>
              <input value={doing} onChange={(e) => setDoing(e.target.value)} maxLength={500} placeholder="e.g. adding my second product" className="field" /></label>
            <fieldset className="grid gap-1.5">
              <legend className="label text-[10px] mb-1.5">How did it feel?</legend>
              <div className="grid grid-cols-2 gap-0.5 bg-black border-2 border-black">
                {FELT.map(([v, l]) => (
                  <button key={v} type="button" aria-pressed={felt === v} onClick={() => setFelt(v)}
                    className={`py-3 font-bold uppercase text-sm ${felt === v ? (v === 'broken' || v === 'confusing' ? 'bg-signal text-white' : 'bg-black text-white') : 'bg-concrete hover:bg-paper'}`}>{l}</button>
                ))}
              </div>
            </fieldset>
            <label className="grid gap-1.5"><span className="label text-[10px]">Tell us more <span className="opacity-50">(optional)</span></span>
              <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={3000} rows={4} placeholder="What you expected, what happened, what would make it better." className="field" /></label>
            <div className="grid gap-2">
              <span className="label text-[10px]">Screenshot <span className="opacity-50">(optional)</span></span>
              {preview ? (
                <div className="flex items-start gap-3">
                  <img src={preview} alt="Your screenshot" className="w-24 max-h-40 object-contain border-2 border-black bg-paper" />
                  <button type="button" onClick={() => pick(null)} className="label text-[10px] underline">Remove</button>
                </div>
              ) : (
                <label className="flex items-center gap-3 border-2 border-dashed border-black p-3 cursor-pointer hover:bg-paper">
                  <ImagePlus className="w-5 h-5 shrink-0" aria-hidden />
                  <span className="text-sm">Take a screenshot on your phone, then pick it here.</span>
                  <input type="file" accept="image/*" className="sr-only" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
                </label>
              )}
            </div>
            {err && <p role="alert" className="font-tech text-xs text-signal">{err}</p>}
            <button disabled={busy} className="bg-signal text-white h-12 font-bold uppercase hover:bg-black disabled:opacity-60">{busy ? 'Sending…' : 'Send feedback'}</button>
            <p className="font-tech text-[10px] uppercase opacity-60">Only the Woriki founders read this.</p>
          </form>
        )}
      </div>
    </div>
  );
}
