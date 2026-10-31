import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Mic } from 'lucide-react';
import { learnWords, matchItems, parseVoice, pickReading, type Learned, type VoiceMove } from '../../lib/voiceStock';

// The phone's own speech recognition (no cost to the seller). Not in the
// standard DOM types yet, so only the parts we use are described here.
type Rec = {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean; length: number }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};
type RecCtor = new () => Rec;
const Recognition = (): RecCtor | null => {
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export type VoiceRow = { id: string; product: string; label: string; stock_on_hand: number; retail_price_kobo: number };
const MOVES: [VoiceMove, string][] = [['sale', 'Sold'], ['restock', 'Arrived'], ['count', 'Counted']];
const NO_MIC = 'Woriki can’t hear you yet. Tap the icon beside woriki.app in the address bar, open Permissions (or Site settings), set Microphone to Allow, then tap Speak again. Or type it below.';
const MIC_ERRORS: Record<string, string> = {
  'not-allowed': NO_MIC,
  'service-not-allowed': NO_MIC,
  'no-speech': 'Didn’t catch that. Tap Speak and talk a little closer to the phone.',
  'network': 'Speech needs internet on this phone. Type it below instead; it still saves offline.',
  'audio-capture': 'No microphone found on this device. Type it below instead.',
};
const MAX_LISTEN_MS = 60_000;

// Words a seller uses for their items, remembered on this phone only.
const learnKey = (store: string) => `woriki-voice-words:${store}`;
function loadLearned(store: string): Learned {
  try { return JSON.parse(localStorage.getItem(learnKey(store)) ?? '{}') as Learned; } catch { return {}; }
}
function saveLearned(store: string, l: Learned) {
  try { localStorage.setItem(learnKey(store), JSON.stringify(l)); } catch { /* storage blocked */ }
}

/**
 * Speak to record: "sold three gold earrings for nine thousand". Keeps listening
 * through pauses until the seller taps Done (or a minute passes), shows what it
 * heard and what it understood, and saves nothing until the seller taps Save.
 */
export function VoiceStock<T extends VoiceRow>({ storeId, rows, onSave, onClose }: { storeId: string; rows: T[]; onSave: (row: T, kind: VoiceMove, n: number, amountKobo: number | null) => Promise<void>; onClose: () => void }) {
  const Ctor = useMemo(Recognition, []);
  const rec = useRef<Rec | null>(null);
  const wanted = useRef(false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const [learned, setLearned] = useState<Learned>(() => loadLearned(storeId));

  useEffect(() => () => { wanted.current = false; rec.current?.abort(); }, []);

  function listen() {
    if (!Ctor) return;
    if (listening) { wanted.current = false; rec.current?.stop(); return; }
    // Each finished stretch of speech, with the phone's few guesses for it.
    const parts: string[][] = [];
    const startedAt = Date.now();
    let gotSpeech = false, failed = false;
    wanted.current = true;
    setErr(null); setHeard(''); setLine(null);

    const finish = () => {
      setListening(false);
      // Join the stretches, trying each guess for every stretch, and keep the one that fits this store best.
      const most = Math.max(1, ...parts.map((p) => p.length));
      const guesses = Array.from({ length: most }, (_, k) => parts.map((p) => p[k] ?? p[0]).join(' ').trim()).filter(Boolean);
      const best = pickReading(guesses, rows, learned);
      if (best) { setHeard(best); setLine(best); }
      else if (!gotSpeech && !failed) setErr(MIC_ERRORS['no-speech']);
    };

    const run = () => {
      const r = new Ctor();
      r.lang = 'en-NG'; r.interimResults = true; r.continuous = true; r.maxAlternatives = 5;
      const at = parts.length;
      r.onresult = (e) => {
        const mine: string[][] = [];
        let interim = '';
        // Rebuilt from the start each time: some phones resend earlier results.
        for (let i = 0; i < e.results.length; i++) {
          const res = e.results[i];
          if (res.isFinal) {
            const alts = Array.from({ length: res.length }, (_, k) => res[k].transcript.trim()).filter(Boolean);
            const prev = mine[mine.length - 1];
            // Android Chrome can repeat the whole phrase so far as a new result: keep only the longer one.
            if (prev && alts[0] && alts[0].toLowerCase().startsWith(prev[0].toLowerCase())) mine[mine.length - 1] = alts;
            else if (alts.length) mine.push(alts);
          } else interim += res[0].transcript;
        }
        parts.length = at;
        parts.push(...mine);
        if (mine.length || interim.trim()) gotSpeech = true;
        setHeard([...parts.map((p) => p[0]), interim.trim()].join(' ').trim());
      };
      r.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return; // a pause, or the seller stopped
        wanted.current = false; failed = true;
        setErr(MIC_ERRORS[e.error] ?? 'Speech stopped. Tap Speak to try again, or type it below.');
      };
      // Phones stop listening on their own after a pause; start again until the seller taps Done.
      r.onend = () => {
        if (wanted.current && Date.now() - startedAt < MAX_LISTEN_MS) { try { run(); return; } catch { /* finish below */ } }
        wanted.current = false;
        finish();
      };
      rec.current = r;
      r.start();
    };

    try { run(); setListening(true); } catch { wanted.current = false; setErr('Speech could not start. Type it below instead.'); }
  }

  const submitTyped = (e: FormEvent) => { e.preventDefault(); if (typed.trim()) { setHeard(typed.trim()); setLine(typed.trim()); } };

  return (
    <section aria-label="Speak to record" className="border-beam-b bg-paper px-5 lg:px-8 py-5 grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {Ctor && (
          <button type="button" onClick={listen} aria-pressed={listening}
            className={`h-14 px-5 flex items-center gap-3 border-2 border-ink font-bold uppercase ${listening ? 'bg-signal border-signal text-white' : 'bg-ink text-concrete hover:bg-signal hover:border-signal'}`}>
            {listening ? <span className="w-3 h-3 bg-white rounded-full animate-pulse" aria-hidden /> : <Mic className="w-5 h-5" />}
            {listening ? 'Listening… tap when done' : 'Tap and speak'}
          </button>
        )}
        <button type="button" onClick={onClose} className="btn ml-auto">Close</button>
        <p className="text-sm opacity-80 w-full max-w-[60ch]">Say what happened, how many and the item, the way you normally talk: <i>“sold three gold earrings for nine thousand”</i>, <i>“twenty turquoise don land”</i>, <i>“e remain four black bags”</i>. Take your time; it keeps listening until you tap.</p>
      </div>
      {!Ctor && <p className="text-sm">This browser can’t listen. Chrome on Android listens; on any phone you can type the same words here.</p>}
      <form onSubmit={submitTyped} className="flex gap-2 max-w-xl">
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Or type it: sold 3 gold earrings" aria-label="Type what happened" className="field" />
        <button className="btn whitespace-nowrap shrink-0">Read it</button>
      </form>
      {heard && <p className="font-tech text-xs uppercase" aria-live="polite"><span className="opacity-60">Heard: </span>“{heard}”</p>}
      {err && <p role="alert" className="text-sm text-signal">{err}</p>}
      {line && !listening && (
        <Confirm key={line} line={line} rows={rows} learned={learned}
          onSave={async (row, kind, n, amount, words) => {
            await onSave(row, kind, n, amount);
            // Remember how this seller says this item, so next time it is picked straight away.
            const next = learnWords(learned, words, row);
            setLearned(next); saveLearned(storeId, next);
            setLine(null); setHeard(''); setTyped('');
          }}
          onCancel={() => setLine(null)} />
      )}
    </section>
  );
}

/** What Woriki understood, every part changeable, saved only on Save. */
function Confirm<T extends VoiceRow>({ line, rows, learned, onSave, onCancel }: { line: string; rows: T[]; learned: Learned; onSave: (row: T, kind: VoiceMove, n: number, amountKobo: number | null, words: string[]) => Promise<void>; onCancel: () => void }) {
  const p = useMemo(() => parseVoice(line), [line]);
  const matches = useMemo(() => matchItems(p.words, rows, 5, learned), [p, rows, learned]);
  const [kind, setKind] = useState<VoiceMove | null>(p.kind);
  const [id, setId] = useState(matches[0]?.id ?? '');
  const [qty, setQty] = useState(p.qty === null ? '' : String(p.qty));
  const [paid, setPaid] = useState<string | null>(p.naira === null ? null : String(p.naira));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const row = rows.find((r) => r.id === id);
  const suggested = row ? Math.round((Number(qty) || 0) * row.retail_price_kobo / 100) : 0;
  const others = rows.filter((r) => !matches.some((m) => m.id === r.id));

  async function save(e: FormEvent) {
    e.preventDefault();
    const n = Number(qty);
    if (!kind) { setErr('Pick what happened: sold, arrived or counted.'); return; }
    if (!row) { setErr('Pick the item.'); return; }
    if (qty === '' || !Number.isInteger(n) || n < 0 || (kind !== 'count' && n === 0)) { setErr('Enter how many pieces.'); return; }
    if (kind === 'sale' && n > Math.max(row.stock_on_hand, 0)) { setErr(`Only ${Math.max(row.stock_on_hand, 0)} on hand for this item. Check the item and the number.`); return; }
    const naira = paid === null ? suggested : Number(paid);
    setBusy(true);
    await onSave(row, kind, n, kind === 'sale' ? naira * 100 : null, p.words);
    setBusy(false);
  }

  return (
    <form onSubmit={save} className="border-2 border-ink bg-concrete p-4 grid gap-3 max-w-2xl" aria-label="Check and save">
      <p className="label text-[11px]">Check, then save</p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex border-2 border-ink bg-paper" role="radiogroup" aria-label="What happened">
          {MOVES.map(([k, l]) => (
            <button type="button" key={k} role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
              className={`px-3 py-2 label text-[10px] ${kind === k ? 'bg-ink text-concrete' : 'hover:bg-concrete'}`}>{l}</button>
          ))}
        </div>
        <input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} aria-label="Pieces" placeholder="0" className="field w-20 text-center" />
        <span className="muted">{kind === 'count' ? 'pieces counted' : 'pieces'}</span>
      </div>
      <label className="grid gap-1">
        <span className="muted">Item{matches.length === 0 ? ': none matched what was said, pick it (Woriki remembers your words next time)' : ''}</span>
        <select value={id} onChange={(e) => setId(e.target.value)} className="field">
          <option value="">Pick the item</option>
          {matches.length > 0 && <optgroup label="Best match">{matches.map((r) => <option key={r.id} value={r.id}>{r.product} · {r.label} ({r.stock_on_hand} on hand)</option>)}</optgroup>}
          <optgroup label={matches.length ? 'Other items' : 'All items'}>{others.map((r) => <option key={r.id} value={r.id}>{r.product} · {r.label}</option>)}</optgroup>
        </select>
      </label>
      {kind === 'sale' && (
        <label className="flex items-center gap-2"><span className="muted">Money received ₦</span>
          <input inputMode="numeric" value={paid ?? String(suggested)} onChange={(e) => setPaid(e.target.value.replace(/\D/g, ''))} aria-label="Money received, naira" className="field w-32 text-right tabular-nums" /></label>
      )}
      {row && kind && qty !== '' && (
        <p className="text-sm">
          {kind === 'sale' ? `${row.stock_on_hand} on hand becomes ${row.stock_on_hand - Number(qty)}.` : kind === 'restock' ? `${row.stock_on_hand} on hand becomes ${row.stock_on_hand + Number(qty)}.` : `The count is set to ${qty} (was ${row.stock_on_hand}).`}
        </p>
      )}
      {err && <p role="alert" className="text-xs text-signal">{err}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className="btn btn-dark">{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={onCancel} className="btn">Not right</button>
      </div>
    </form>
  );
}
