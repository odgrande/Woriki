import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { BookUser, MessageCircle, Mic } from 'lucide-react';
import { learnWords, matchBuyer, matchItems, parseVoice, pickReading, readSale, type Learned, type VoiceMove } from '../../lib/voiceStock';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { naira } from '../../lib/money';
import { savedWaLang, saveWaLang, waLink, WA_LANGS, type WaLang } from '../../lib/whatsapp';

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

type Buyer = { name: string; phone: string };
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
 * Speak to record: "sold three gold earrings for nine thousand", or a sale on
 * credit, "Chidi carry 5 cartons lace, him go pay Friday". Keeps listening
 * through pauses until the seller taps Done (or a minute passes), shows what it
 * heard and what it understood, and saves nothing until the seller taps Save.
 */
export function VoiceStock<T extends VoiceRow>({ storeId, rows, onSave, onChanged, onClose }: { storeId: string; rows: T[]; onSave: (row: T, kind: VoiceMove, n: number, amountKobo: number | null) => Promise<void>; onChanged?: () => void; onClose: () => void }) {
  const { current } = useMerchant();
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
  // The store's buyers, so a name said finds their WhatsApp number.
  const [buyers, setBuyers] = useState<Buyer[]>([]);
  useEffect(() => {
    supabase?.from('customers').select('name, phone').eq('merchant_id', storeId).not('phone', 'is', null).order('created_at', { ascending: false }).limit(2000)
      .then(({ data }) => setBuyers(((data ?? []) as { name: string | null; phone: string }[]).filter((b) => b.name).map((b) => ({ name: b.name!, phone: b.phone }))));
  }, [storeId]);
  const remember = (words: string[], row: T) => { const next = learnWords(learned, words, row); setLearned(next); saveLearned(storeId, next); };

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
        <p className="text-sm opacity-80 w-full max-w-[60ch]">Say it the way you talk: <i>“sold three gold earrings for nine thousand”</i>, <i>“Chidi carry 5 cartons lace, him go pay Friday”</i>, <i>“twenty turquoise don land”</i>. Take your time; it keeps listening until you tap.</p>
      </div>
      {!Ctor && <p className="text-sm">This browser can’t listen. Chrome on Android listens; on any phone you can type the same words here.</p>}
      <form onSubmit={submitTyped} className="flex gap-2 max-w-xl">
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Or type it: Chidi carry 3 cartons, pay Friday" aria-label="Type what happened" className="field" />
        <button className="btn whitespace-nowrap shrink-0">Read it</button>
      </form>
      {heard && <p className="font-tech text-xs uppercase" aria-live="polite"><span className="opacity-60">Heard: </span>“{heard}”</p>}
      {err && <p role="alert" className="text-sm text-signal">{err}</p>}
      {line && !listening && (
        <Confirm key={line} line={line} rows={rows} learned={learned} buyers={buyers} store={{ id: storeId, name: current?.name ?? 'your store' }}
          onSave={async (row, kind, n, amount, words) => {
            await onSave(row, kind, n, amount);
            // Remember how this seller says this item, so next time it is picked straight away.
            remember(words, row);
            setLine(null); setHeard(''); setTyped('');
          }}
          onCredit={(words, row) => { remember(words, row); setTyped(''); onChanged?.(); }}
          onCancel={() => { setLine(null); setHeard(''); }} />
      )}
    </section>
  );
}

/** Today's date in Lagos (UTC+1), as YYYY-MM-DD. */
const lagosToday = () => new Date(Date.now() + 36e5).toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayName = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const shortDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
/** 325000 shows as 325,000: big wholesale sums are easier to check. */
const grouped = (digits: string) => (digits === '' ? '' : Number(digits).toLocaleString('en-NG'));
const phoneOk =(p: string) => /^\+?\d{10,15}$/.test(p.replace(/[\s().-]/g, ''));

type Contacts = { select: (props: string[], opts: { multiple: boolean }) => Promise<{ name?: string[]; tel?: string[] }[]> };
const contactPicker = (): Contacts | null => (navigator as unknown as { contacts?: Contacts }).contacts ?? null;

/** The message the seller sends the buyer from their own WhatsApp, in one tap. */
function creditMessage(lang: WaLang, o: { buyer: string; store: string; qty: number; item: string; owed: number; due: string; link: string }) {
  const first = o.buyer.split(/\s+/).find((w) => !/^(mama|papa|alhaji|alhaja|chief|madam|iya|baba)$/i.test(w)) ?? o.buyer;
  return lang === 'pcm'
    ? `Hello ${first}, na ${o.store} be this. You carry ${o.qty} × ${o.item}. ${naira(o.owed)} remain, pay by ${dayName(o.due)}. See am and how to pay here: ${o.link}\nThank you!`
    : `Hello ${first}, this is ${o.store}. You took ${o.qty} × ${o.item}. ${naira(o.owed)} to pay by ${dayName(o.due)}. See it and how to pay here: ${o.link}\nThank you!`;
}

type Done = { buyer: string; phone: string; qty: number; item: string; owed: number; due: string; link: string; left: number };

/** What Woriki understood, every part changeable, saved only on Save. */
function Confirm<T extends VoiceRow>({ line, rows, learned, buyers, store, onSave, onCredit, onCancel }: {
  line: string; rows: T[]; learned: Learned; buyers: Buyer[]; store: { id: string; name: string };
  onSave: (row: T, kind: VoiceMove, n: number, amountKobo: number | null, words: string[]) => Promise<void>;
  onCredit: (words: string[], row: T) => void; onCancel: () => void;
}) {
  const today = useMemo(lagosToday, []);
  const sale = useMemo(() => readSale(line, today), [line, today]);
  const p = useMemo(() => parseVoice(sale.rest), [sale]);
  const matches = useMemo(() => matchItems(p.words, rows, 5, learned), [p, rows, learned]);
  const known = useMemo(() => (sale.buyer ? matchBuyer(sale.buyer, buyers) : null), [sale, buyers]);
  const [kind, setKind] = useState<VoiceMove | null>(p.kind ?? (sale.credit || sale.buyer ? 'sale' : null));
  const [id, setId] = useState(matches[0]?.id ?? '');
  const [qty, setQty] = useState(p.qty === null ? '' : String(p.qty));
  const [paid, setPaid] = useState<string | null>(p.naira === null ? null : String(p.naira));
  // Paid now, or the buyer pays later (credit: Who owes me).
  const [later, setLater] = useState(sale.credit);
  const [buyer, setBuyer] = useState(known?.name ?? sale.buyer ?? '');
  const [phone, setPhone] = useState(known?.phone ?? '');
  const [due, setDue] = useState(sale.due ?? addDays(today, 7));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [lang, setLang] = useState<WaLang>(savedWaLang);
  const row = rows.find((r) => r.id === id);
  const suggested = row ? Math.round((Number(qty) || 0) * row.retail_price_kobo / 100) : 0;
  const amount = paid === null ? suggested : Number(paid);
  const others = rows.filter((r) => !matches.some((m) => m.id === r.id));
  const picker = useMemo(contactPicker, []);
  // Quick pay days: the one they said, tomorrow, a week, two weeks.
  const chips = [...new Set([sale.due, addDays(today, 1), addDays(today, 7), addDays(today, 14)].filter(Boolean) as string[])];

  // A known buyer's number fills in when the name is changed to theirs.
  function changeBuyer(name: string) {
    setBuyer(name);
    const m = matchBuyer(name, buyers);
    if (m && m.name.toLowerCase() === name.trim().toLowerCase()) setPhone(m.phone);
  }
  async function pickContact() {
    try {
      const [c] = await picker!.select(['name', 'tel'], { multiple: false });
      if (!c) return;
      if (c.tel?.[0]) setPhone(c.tel[0].replace(/[^\d+]/g, ''));
      if (c.name?.[0] && !buyer.trim()) setBuyer(c.name[0]);
    } catch { /* closed */ }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    const n = Number(qty);
    if (!kind) { setErr('Pick what happened: sold, arrived or counted.'); return; }
    if (!row) { setErr('Pick the item.'); return; }
    if (qty === '' || !Number.isInteger(n) || n < 0 || (kind !== 'count' && n === 0)) { setErr('Enter how many pieces.'); return; }
    if (kind === 'sale' && n > Math.max(row.stock_on_hand, 0)) { setErr(`Only ${Math.max(row.stock_on_hand, 0)} on hand for this item. Check the item and the number.`); return; }
    if (kind !== 'sale' || !later) {
      setBusy(true);
      await onSave(row, kind, n, kind === 'sale' ? amount * 100 : null, p.words);
      setBusy(false);
      return;
    }
    // On credit: an invoice marked "goods given now". Sending it takes the stock off and puts the buyer in Who owes me.
    if (!buyer.trim()) { setErr('Who took the goods? Type or say their name.'); return; }
    if (!phoneOk(phone)) { setErr('Add the buyer’s WhatsApp number, so Woriki can keep their record and remind them.'); return; }
    if (!(amount > 0)) { setErr('How much does the buyer owe?'); return; }
    if (!due || due < today) { setErr('Pick the day they will pay.'); return; }
    if (!navigator.onLine) { setErr('A sale on credit needs internet. Paid sales still save without it.'); return; }
    setBusy(true);
    const total = Math.round(amount * 100);
    const unit = Math.ceil(total / n);
    const item = `${row.product}${row.label && row.label !== 'Default' ? ` · ${row.label}` : ''}`;
    const { data: inv, error } = await supabase!.rpc('save_invoice', { p_merchant: store.id, p_id: null, p: {
      buyer_name: buyer.trim(), buyer_phone: phone.trim(), issue_date: today, due_date: due,
      discount_kobo: unit * n - total, delivery_kobo: 0, vat_percent: 0, take_stock: true, credit: true,
      lines: [{ variant_id: row.id, description: item, quantity: n, unit_price_kobo: unit }],
    } });
    if (error) { setBusy(false); setErr(creditError(error.message)); return; }
    const { data: sent, error: e2 } = await supabase!.rpc('send_invoice', { p_id: (inv as { id: string }).id });
    setBusy(false);
    if (e2) { setErr(`Saved as invoice ${(inv as { number: string }).number}, but the stock did not come off yet. Open Invoices and tap Send.`); return; }
    setDone({ buyer: buyer.trim(), phone: phone.trim(), qty: n, item, owed: total, due, link: (sent as { link: string }).link, left: row.stock_on_hand - n });
    onCredit(p.words, row);
  }

  if (done) {
    const text = creditMessage(lang, { ...done, store: store.name });
    return (
      <div className="border-2 border-ink bg-concrete grid max-w-2xl" role="status">
        <div className="bg-ink text-concrete px-4 py-3 label text-[11px]">Saved · on credit</div>
        <div className="p-4 grid gap-3">
          <p className="text-2xl font-extrabold uppercase tracking-tight leading-tight">{done.buyer} owes {naira(done.owed)}</p>
          <p className="text-sm">To pay by <b>{dayName(done.due)}</b>. {done.qty} × {done.item} came off your stock ({done.left} left). {done.buyer.split(/\s+/)[0]} is on Who owes me until they pay.</p>
          <a href={waLink(done.phone, text)} target="_blank" rel="noreferrer"
            className="h-14 px-5 flex items-center justify-center gap-3 bg-signal text-white font-bold uppercase hover:bg-ink">
            <MessageCircle className="w-5 h-5" aria-hidden /> Send {done.buyer.split(/\s+/)[0]} the invoice on WhatsApp
          </a>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="muted">Message in</span>
            {WA_LANGS.map((l) => (
              <button key={l.v} type="button" onClick={() => { setLang(l.v); saveWaLang(l.v); }} aria-pressed={lang === l.v}
                className={`px-3 h-9 border-2 border-ink label text-[10px] ${lang === l.v ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>{l.label}</button>
            ))}
          </div>
          <button type="button" onClick={onCancel} className="btn justify-self-start">Record another sale</button>
        </div>
      </div>
    );
  }

  const big = 'h-12 px-3 flex-1 label text-[11px] border-2 border-ink';
  return (
    <form onSubmit={save} className="border-2 border-ink bg-concrete p-4 grid gap-4 max-w-2xl" aria-label="Check and save">
      <p className="label text-[11px]">Check, then save</p>
      <div className="flex border-2 border-ink bg-paper -m-0.5" role="radiogroup" aria-label="What happened">
        {MOVES.map(([k, l]) => (
          <button type="button" key={k} role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
            className={`h-12 flex-1 label text-[11px] ${kind === k ? 'bg-ink text-concrete' : 'hover:bg-concrete'}`}>{l}</button>
        ))}
      </div>
      <label className="grid gap-1">
        <span className="muted">Item{matches.length === 0 ? ': none matched what was said, pick it (Woriki remembers your words next time)' : ''}</span>
        <select value={id} onChange={(e) => setId(e.target.value)} className="field h-12">
          <option value="">Pick the item</option>
          {matches.length > 0 && <optgroup label="Best match">{matches.map((r) => <option key={r.id} value={r.id}>{r.product} · {r.label} ({r.stock_on_hand} on hand)</option>)}</optgroup>}
          <optgroup label={matches.length ? 'Other items' : 'All items'}>{others.map((r) => <option key={r.id} value={r.id}>{r.product} · {r.label}</option>)}</optgroup>
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="grid gap-1"><span className="muted">{kind === 'count' ? 'Pieces counted' : 'Pieces'}</span>
          <input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} aria-label="Pieces" placeholder="0" className="field h-12 text-center text-lg font-bold" /></label>
        {kind === 'sale' && (
          <label className="grid gap-1"><span className="muted">{later ? 'They owe ₦' : 'Money received ₦'}</span>
            <input inputMode="numeric" value={grouped(paid ?? String(suggested))} onChange={(e) => setPaid(e.target.value.replace(/\D/g, ''))} aria-label={later ? 'Amount owed, naira' : 'Money received, naira'} className="field h-12 text-right text-lg font-bold tabular-nums" /></label>
        )}
      </div>
      {kind === 'sale' && (
        <div className="grid grid-cols-2 gap-0" role="radiogroup" aria-label="Paid now or later">
          <button type="button" role="radio" aria-checked={!later} onClick={() => setLater(false)} className={`${big} ${!later ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>Paid now</button>
          <button type="button" role="radio" aria-checked={later} onClick={() => setLater(true)} className={`${big} -ml-0.5 ${later ? 'bg-signal border-signal text-white' : 'hover:bg-paper'}`}>Will pay later</button>
        </div>
      )}
      {kind === 'sale' && later && (
        <fieldset className="grid gap-3 border-2 border-ink p-3">
          <legend className="label text-[10px] px-1">Who owes you</legend>
          <input value={buyer} onChange={(e) => changeBuyer(e.target.value)} list="woriki-buyers" maxLength={120} placeholder="Buyer’s name" aria-label="Buyer’s name" className="field h-12" />
          <datalist id="woriki-buyers">{buyers.slice(0, 300).map((b) => <option key={b.phone} value={b.name}>{b.phone}</option>)}</datalist>
          <div className="flex gap-2">
            <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder="WhatsApp number, e.g. 0803 123 4567" aria-label="Buyer’s WhatsApp number" className="field h-12 min-w-0" />
            {picker && <button type="button" onClick={pickContact} className="btn h-12 shrink-0 flex items-center gap-2" aria-label="Pick from your contacts"><BookUser className="w-5 h-5" aria-hidden /><span className="hidden sm:inline">Contacts</span></button>}
          </div>
          {known && known.name === buyer && known.phone === phone && <p className="text-xs opacity-70">Your buyer {known.name}, number from your records.</p>}
          <div className="grid gap-1">
            <span className="muted">Will pay by</span>
            <div className="flex flex-wrap gap-2">
              {chips.map((d) => (
                <button key={d} type="button" onClick={() => setDue(d)} aria-pressed={due === d}
                  className={`h-11 px-3 border-2 border-ink label text-[10px] ${due === d ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>
                  {d === addDays(today, 1) ? 'Tomorrow' : shortDay(d)}
                </button>
              ))}
              <input type="date" value={due} min={today} onChange={(e) => setDue(e.target.value)} aria-label="Pay day" className="field h-11 w-auto" />
            </div>
          </div>
        </fieldset>
      )}
      {row && kind && qty !== '' && (
        <p className="text-sm">
          {kind === 'sale' ? `${row.stock_on_hand} on hand becomes ${row.stock_on_hand - Number(qty)}.` : kind === 'restock' ? `${row.stock_on_hand} on hand becomes ${row.stock_on_hand + Number(qty)}.` : `The count is set to ${qty} (was ${row.stock_on_hand}).`}
          {kind === 'sale' && later && buyer.trim() && amount > 0 ? ` ${buyer.trim()} owes you ${naira(amount * 100)}.` : ''}
        </p>
      )}
      {err && <p role="alert" className="text-sm text-signal">{err}</p>}
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <button disabled={busy} className="h-14 bg-ink text-concrete font-bold uppercase hover:bg-signal disabled:opacity-60">{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={onCancel} className="btn h-14">Not right</button>
      </div>
    </form>
  );
}

function creditError(m: string) {
  if (m.includes('phone_required') || m.includes('bad_phone')) return 'Check the buyer’s WhatsApp number.';
  if (m.includes('buyer_required')) return 'Who took the goods? Type their name.';
  if (m.includes('forbidden')) return 'Only the store owner, or staff allowed to make invoices, can record a sale on credit.';
  return 'Could not save. Check your internet and try again.';
}
