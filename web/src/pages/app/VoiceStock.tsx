import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BookUser, MessageCircle, Mic } from 'lucide-react';
import { learnWords, matchBuyer, matchItems, parseVoice, pickReading, readSale, toPieces, type Learned, type Packs, type Unit, type VoiceMove } from '../../lib/voiceStock';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { naira } from '../../lib/money';
import { savedWaLang, saveWaLang, waLink, WA_LANGS, type WaLang } from '../../lib/whatsapp';
import { useAppT } from '../../lib/appLang';
import AddNumber from '../../components/AddNumber';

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
/** Who bought a paid sale: their name, and their number when Woriki knows it (links their buyer record). */
export type SaleBuyer = { name: string; phone: string | null } | null;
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
// Pieces in a carton (bag, bale…) of each item, once the seller has said it: also this phone only.
const packKey = (store: string) => `woriki-voice-packs:${store}`;
function loadPacks(store: string): Packs {
  try { return JSON.parse(localStorage.getItem(packKey(store)) ?? '{}') as Packs; } catch { return {}; }
}
function savePacks(store: string, v: Packs) {
  try { localStorage.setItem(packKey(store), JSON.stringify(v)); } catch { /* storage blocked */ }
}

/**
 * Speak to record: "sold three gold earrings for nine thousand", "Chidi buy 2 cartons for 40k",
 * or a sale on credit, "Chidi carry 5 cartons lace, him go pay Friday". Keeps listening
 * through pauses until the seller taps Done (or a minute passes), shows what it
 * heard and what it understood, and saves nothing until the seller taps Save.
 */
export function VoiceStock<T extends VoiceRow>({ storeId, rows, onSave, onChanged, onClose }: { storeId: string; rows: T[]; onSave: (row: T, kind: VoiceMove, n: number, amountKobo: number | null, buyer: SaleBuyer) => Promise<void>; onChanged?: () => void; onClose: () => void }) {
  const { current } = useMerchant();
  const { t } = useAppT();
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
      else if (!gotSpeech && !failed) setErr(t(MIC_ERRORS['no-speech']));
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
        setErr(t(MIC_ERRORS[e.error] ?? 'Speech stopped. Tap Speak to try again, or type it below.'));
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

    try { run(); setListening(true); } catch { wanted.current = false; setErr(t('Speech could not start. Type it below instead.')); }
  }

  const submitTyped = (e: FormEvent) => { e.preventDefault(); if (typed.trim()) { setHeard(typed.trim()); setLine(typed.trim()); } };

  return (
    <section aria-label={t('Speak sale')} className="border-beam-b bg-paper px-5 lg:px-8 py-5 grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {Ctor && (
          <button type="button" onClick={listen} aria-pressed={listening}
            className={`h-14 px-5 flex items-center gap-3 border-2 border-ink font-bold uppercase ${listening ? 'bg-signal border-signal text-white' : 'bg-ink text-concrete hover:bg-signal hover:border-signal'}`}>
            {listening ? <span className="w-3 h-3 bg-white rounded-full animate-pulse" aria-hidden /> : <Mic className="w-5 h-5" />}
            {listening ? t('Listening… tap when done') : t('Tap and speak')}
          </button>
        )}
        <button type="button" onClick={onClose} className="btn ml-auto">{t('Close')}</button>
        <p className="text-sm opacity-80 w-full">{t('Say it the way you talk:')} <i>“sold three gold earrings for nine thousand”</i>, <i>“Chidi carry 5 cartons lace, him go pay Friday”</i>, <i>“twenty turquoise don land”</i>. {t('Take your time; it keeps listening until you tap.')}</p>
      </div>
      {!Ctor && <p className="text-sm">{t('This browser can’t listen. Chrome on Android listens; on any phone you can type the same words here.')}</p>}
      <form onSubmit={submitTyped} className="flex gap-2">
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t('Or type it: Chidi carry 3 cartons, pay Friday')} aria-label={t('Type what happened')} className="field" />
        <button className="btn whitespace-nowrap shrink-0">{t('Read it')}</button>
      </form>
      {heard && <p className="font-tech text-xs uppercase" aria-live="polite"><span className="opacity-60">{t('Heard:')} </span>“{heard}”</p>}
      {err && <p role="alert" className="text-sm text-signal">{err}</p>}
      {line && !listening && (
        <Confirm key={line} line={line} rows={rows} learned={learned} buyers={buyers} store={{ id: storeId, name: current?.name ?? 'your store', payNote: current?.pay_note ?? null }}
          onSave={async (row, kind, n, amount, words, buyer) => {
            await onSave(row, kind, n, amount, buyer);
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
const phoneOk = (p: string) => /^\+?\d{10,15}$/.test(p.replace(/[\s().-]/g, ''));

type Contacts = { select: (props: string[], opts: { multiple: boolean }) => Promise<{ name?: string[]; tel?: string[] }[]> };
const contactPicker = (): Contacts | null => (navigator as unknown as { contacts?: Contacts }).contacts ?? null;

/** The message the seller sends the buyer from their own WhatsApp, in one tap. */
function creditMessage(lang: WaLang, o: { buyer: string; store: string; qty: number; item: string; owed: number; due: string; link: string; payNote?: string | null }) {
  const first = o.buyer.split(/\s+/).find((w) => !/^(mama|papa|alhaji|alhaja|chief|madam|iya|baba)$/i.test(w)) ?? o.buyer;
  return lang === 'pcm'
    ? `Hello ${first}, na ${o.store} be this. You carry ${o.qty} × ${o.item}. ${naira(o.owed)} remain, pay by ${dayName(o.due)}.${o.payNote ? `\nPay to: ${o.payNote}` : ''}\nSee am here: ${o.link}\nThank you!`
    : `Hello ${first}, this is ${o.store}. You took ${o.qty} × ${o.item}. ${naira(o.owed)} to pay by ${dayName(o.due)}.${o.payNote ? `\nPay to: ${o.payNote}` : ''}\nSee it here: ${o.link}\nThank you!`;
}

type Done = { buyer: string; phone: string; qty: number; item: string; owed: number; due: string; link: string; left: number };

/** What Woriki understood, as four big chips (item, how many, money, buyer): one tap opens that part to fix it with a thumb, without speaking again. Saved only on Save. */
type Chip = 'item' | 'qty' | 'amount' | 'buyer';
const PACK_NAME: Record<Unit, string> = { carton: 'carton', bag: 'bag', bale: 'bale', pack: 'pack', box: 'box', roll: 'roll', crate: 'crate', bundle: 'bundle', yard: 'yard' };
const half = (n: number) => (n === 0.5 ? '½' : Number.isInteger(n) ? String(n) : `${Math.floor(n)}½`);

function Confirm<T extends VoiceRow>({ line, rows, learned, buyers, store, onSave, onCredit, onCancel }: {
  line: string; rows: T[]; learned: Learned; buyers: Buyer[]; store: { id: string; name: string; payNote: string | null };
  onSave: (row: T, kind: VoiceMove, n: number, amountKobo: number | null, words: string[], buyer: SaleBuyer) => Promise<void>;
  onCredit: (words: string[], row: T) => void; onCancel: () => void;
}) {
  const { t } = useAppT();
  const today = useMemo(lagosToday, []);
  const sale = useMemo(() => readSale(line, today), [line, today]);
  const p = useMemo(() => parseVoice(sale.rest), [sale]);
  const matches = useMemo(() => matchItems(p.words, rows, 5, learned), [p, rows, learned]);
  const known = useMemo(() => (sale.buyer ? matchBuyer(sale.buyer, buyers) : null), [sale, buyers]);
  const [packs, setPacks] = useState<Packs>(() => loadPacks(store.id));
  const [kind, setKind] = useState<VoiceMove | null>(p.kind ?? (sale.credit || sale.buyer ? 'sale' : null));
  const [id, setId] = useState(matches[0]?.id ?? '');
  // How many pieces: "half carton" becomes pieces once Woriki knows how many are in this item's carton.
  const first = toPieces(p.qty ?? NaN, p.unit, matches[0]?.id ?? '', packs);
  const [qty, setQty] = useState(p.qty === null || first.pieces === null ? '' : String(first.pieces));
  const [qtyTouched, setQtyTouched] = useState(false);
  const [paid, setPaid] = useState<string | null>(p.naira === null ? null : String(p.naira));
  // Paid now, or the buyer pays later (credit: Who owes me).
  const [later, setLater] = useState(sale.credit);
  const [buyer, setBuyer] = useState(known?.name ?? sale.buyer ?? '');
  const [phone, setPhone] = useState(known?.phone ?? '');
  const [due, setDue] = useState(sale.due ?? addDays(today, 7));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Selling more than was counted: asked once, then saved (the item shows "recount").
  const [over, setOver] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [lang, setLang] = useState<WaLang>(savedWaLang);
  const [find, setFind] = useState('');
  const [perPack, setPerPack] = useState('');
  const row = rows.find((r) => r.id === id);
  const suggested = row ? Math.round((Number(qty) || 0) * row.retail_price_kobo / 100) : 0;
  const amount = paid === null ? suggested : Number(paid);
  const picker = useMemo(contactPicker, []);
  // Quick pay days: the one they said, tomorrow, a week, two weeks.
  const days = [...new Set([sale.due, addDays(today, 1), addDays(today, 7), addDays(today, 14)].filter(Boolean) as string[])];
  const needsPieces = p.unit && p.qty !== null && !qty;
  // The part to look at first: whatever Woriki could not work out.
  const [edit, setEdit] = useState<Chip | null>(() => !matches[0] ? 'item' : p.qty === null || first.pieces === null ? 'qty' : sale.credit && !(known?.name ?? sale.buyer) ? 'buyer' : null);

  // Another item picked: its own carton size turns the spoken amount into pieces again.
  function pickItem(next: string) {
    setId(next); setOver(false); setFind('');
    if (!qtyTouched && p.qty !== null) { const x = toPieces(p.qty, p.unit, next, packs); setQty(x.pieces === null ? '' : String(x.pieces)); }
    setEdit(null);
  }
  function setPieces(v: string) { setQty(v.replace(/\D/g, '').slice(0, 6)); setQtyTouched(true); setOver(false); }
  function bump(d: number) { setPieces(String(Math.max(0, (Number(qty) || 0) + d))); }
  // "Half carton is 12": Woriki remembers 24 to a carton of this item, on this phone.
  function savePack() {
    const n = Number(perPack);
    if (!row || !p.unit || !(n > 0) || p.qty === null) return;
    const per = Math.round(n / (p.qty || 1));
    const next = { ...packs, [row.id]: { ...(packs[row.id] ?? {}), [p.unit]: per } };
    setPacks(next); savePacks(store.id, next);
    setQty(String(n)); setQtyTouched(true); setPerPack(''); setEdit(null);
  }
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
    if (!kind) { setErr(t('Pick what happened: sold, arrived or counted.')); return; }
    if (!row) { setErr(t('Pick the item.')); setEdit('item'); return; }
    if (qty === '' || !Number.isInteger(n) || n < 0 || (kind !== 'count' && n === 0)) { setErr(t('Enter how many pieces.')); setEdit('qty'); return; }
    // More than was counted (a new item starts at 0): the sale still counts; the trader recounts later.
    if (kind === 'sale' && n > Math.max(row.stock_on_hand, 0) && !over) { setOver(true); return; }
    if (later && kind === 'sale' && phone.trim() && !phoneOk(phone)) { setErr(t('Check the number, like 0803 123 4567.')); setEdit('buyer'); return; }
    if (kind !== 'sale' || !later) {
      setBusy(true);
      const who: SaleBuyer = kind === 'sale' && buyer.trim() ? { name: buyer.trim(), phone: phoneOk(phone) ? phone.trim() : null } : null;
      await onSave(row, kind, n, kind === 'sale' ? amount * 100 : null, p.words, who);
      setBusy(false);
      return;
    }
    // On credit: an invoice marked "goods given now". Sending it takes the stock off and puts the buyer in Who owes me.
    if (!buyer.trim()) { setErr(t('Who took the goods? Type or say their name.')); setEdit('buyer'); return; }
    if (!(amount > 0)) { setErr(t('How much does the buyer owe?')); setEdit('amount'); return; }
    if (!due || due < today) { setErr(t('Pick the day they will pay.')); setEdit('buyer'); return; }
    if (!navigator.onLine) { setErr(t('A sale on credit needs internet. Paid sales still save without it.')); return; }
    setBusy(true);
    const total = Math.round(amount * 100);
    const unit = Math.ceil(total / n);
    const item = `${row.product}${row.label && row.label !== 'Default' ? ` · ${row.label}` : ''}`;
    // The store's bank details go on the invoice by themselves (save_invoice copies them).
    const { data: inv, error } = await supabase!.rpc('save_invoice', { p_merchant: store.id, p_id: null, p: {
      buyer_name: buyer.trim(), buyer_phone: phone.trim() || null, issue_date: today, due_date: due,
      discount_kobo: unit * n - total, delivery_kobo: 0, vat_percent: 0, take_stock: true, credit: true,
      lines: [{ variant_id: row.id, description: item, quantity: n, unit_price_kobo: unit }],
    } });
    if (error) { setBusy(false); setErr(t(creditError(error.message))); return; }
    const { data: sent, error: e2 } = await supabase!.rpc('send_invoice', { p_id: (inv as { id: string }).id });
    setBusy(false);
    if (e2) { setErr(t('Saved as invoice {number}, but the stock did not come off yet. Open Invoices and tap Send.', { number: (inv as { number: string }).number })); return; }
    setDone({ buyer: buyer.trim(), phone: phone.trim(), qty: n, item, owed: total, due, link: (sent as { link: string }).link, left: row.stock_on_hand - n });
    onCredit(p.words, row);
  }

  if (done) {
    const name = done.buyer.split(/\s+/)[0];
    const text = creditMessage(lang, { ...done, store: store.name, payNote: store.payNote });
    return (
      <div className="border-2 border-ink bg-concrete grid" role="status">
        <div className="bg-ink text-concrete px-4 py-3 label text-[11px]">{t('Saved · on credit')}</div>
        <div className="p-4 grid gap-3">
          <p className="text-2xl font-extrabold uppercase tracking-tight leading-tight">{t('{name} owes {amount}', { name: done.buyer, amount: naira(done.owed) })}</p>
          <p className="text-sm">{t('To pay by {day}. {qty} × {item} came off your stock ({left} left). {name} is on Who owes me until they pay.', { day: dayName(done.due), qty: done.qty, item: done.item, left: done.left, name })}</p>
          {!store.payNote && (
            <p className="text-sm border-l-4 border-signal pl-3">{t('Your bank details are not saved yet, so the invoice cannot say where to pay.')} <Link to="/app/settings#pay-to" className="underline font-bold">{t('Add your bank details')}</Link></p>
          )}
          {done.phone ? (
            <a href={waLink(done.phone, text)} target="_blank" rel="noreferrer"
              className="h-14 px-5 flex items-center justify-center gap-3 bg-signal text-white font-bold uppercase hover:bg-ink">
              <MessageCircle className="w-5 h-5" aria-hidden /> {t('Send {name} the invoice on WhatsApp', { name })}
            </a>
          ) : (
            <AddNumber merchantId={store.id} name={done.buyer} link={(ph) => waLink(ph, text)} label={t('Send {name} the invoice on WhatsApp', { name })} />
          )}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="muted">{t('Message in')}</span>
            {WA_LANGS.map((l) => (
              <button key={l.v} type="button" onClick={() => { setLang(l.v); saveWaLang(l.v); }} aria-pressed={lang === l.v}
                className={`px-3 h-9 border-2 border-ink label text-[10px] ${lang === l.v ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>{l.label}</button>
            ))}
          </div>
          <button type="button" onClick={onCancel} className="btn justify-self-start">{t('Record another sale')}</button>
        </div>
      </div>
    );
  }

  const sold = kind === 'sale';
  const chip = (k: Chip, label: string, value: string, missing: boolean) => (
    <button type="button" onClick={() => setEdit(edit === k ? null : k)} aria-expanded={edit === k}
      className={`min-h-[72px] p-3 text-left grid content-start gap-0.5 border-2 min-w-0 ${edit === k ? 'bg-ink text-concrete border-ink' : missing ? 'border-signal bg-paper' : 'border-ink bg-paper hover:bg-concrete'}`}>
      <span className={`label text-[10px] ${missing && edit !== k ? 'text-signal' : 'opacity-70'}`}>{label}</span>
      <span className="text-lg font-extrabold leading-tight break-words">{value}</span>
    </button>
  );
  const shown = find.trim() ? rows.filter((r) => `${r.product} ${r.label}`.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 30)
    : [...matches, ...rows.filter((r) => !matches.some((m) => m.id === r.id))].slice(0, 12);
  const big = 'h-12 px-3 flex-1 label text-[11px] border-2 border-ink';
  return (
    <form onSubmit={save} className="border-2 border-ink bg-concrete p-3 sm:p-4 grid gap-3" aria-label={t('Check, then save')}>
      <p className="label text-[11px]">{t('Check, then save · tap anything to fix it')}</p>
      <div className="flex border-2 border-ink bg-paper" role="radiogroup" aria-label={t('What happened')}>
        {MOVES.map(([k, l]) => (
          <button type="button" key={k} role="radio" aria-checked={kind === k} onClick={() => { setKind(k); setOver(false); }}
            className={`h-12 flex-1 label text-[11px] ${kind === k ? 'bg-ink text-concrete' : 'hover:bg-concrete'}`}>{t(l)}</button>
        ))}
      </div>
      <div className={`grid gap-2 ${sold ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-2'}`}>
        {chip('item', t('Item'), row ? `${row.product}${row.label && row.label !== 'Default' ? ` · ${row.label}` : ''}` : t('Tap to pick'), !row)}
        {chip('qty', kind === 'count' ? t('Pieces counted') : t('How many'),
          qty !== '' ? `${qty} ${t('pcs')}${p.unit && p.qty !== null && !qtyTouched ? ` (${half(p.qty)} ${t(PACK_NAME[p.unit])})` : ''}`
            : needsPieces ? `${half(p.qty!)} ${t(PACK_NAME[p.unit!])} = ?` : t('Tap to set'), qty === '')}
        {sold && chip('amount', later ? t('They owe') : t('Money received'), naira(amount * 100), !(amount > 0))}
        {sold && chip('buyer', later ? t('Who owes you') : t('Who bought'),
          buyer.trim() ? `${buyer.trim()}${later ? ` · ${shortDay(due)}` : ''}` : later ? t('Tap to add') : t('Optional'), later && !buyer.trim())}
      </div>

      {edit === 'item' && (
        <div className="grid gap-2 border-2 border-ink bg-paper p-3">
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('Search your items')} aria-label={t('Search your items')} className="field h-12" autoFocus={!matches.length} />
          {!find && matches.length === 0 && <p className="text-sm">{t('Nothing matched what was said. Pick it here and Woriki remembers your word next time.')}</p>}
          <ul className="grid sm:grid-cols-2 gap-2">
            {shown.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => pickItem(r.id)} aria-pressed={r.id === id}
                  className={`w-full min-h-[56px] px-3 py-2 text-left border-2 border-ink grid ${r.id === id ? 'bg-ink text-concrete' : 'bg-concrete hover:bg-paper'}`}>
                  <span className="font-bold leading-tight">{r.product}{r.label && r.label !== 'Default' ? ` · ${r.label}` : ''}</span>
                  <span className="font-tech text-[10px] uppercase opacity-70">{t('{n} on hand', { n: r.stock_on_hand })}{matches.some((m) => m.id === r.id) && !find ? ` · ${t('Best match')}` : ''}</span>
                </button>
              </li>
            ))}
          </ul>
          {find && shown.length === 0 && <p className="text-sm">{t('No item with that name.')}</p>}
        </div>
      )}

      {edit === 'qty' && (
        <div className="grid gap-3 border-2 border-ink bg-paper p-3">
          {needsPieces && row && (
            <div className="grid gap-2">
              <p className="text-sm font-bold">{t('{amount} {pack} of {item}: how many pieces is that?', { amount: half(p.qty!), pack: t(PACK_NAME[p.unit!]), item: row.product })}</p>
              <div className="flex gap-2">
                <input value={perPack} onChange={(e) => setPerPack(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" placeholder="12" aria-label={t('Pieces')} className="field h-14 text-2xl font-extrabold text-center min-w-0" />
                <button type="button" onClick={savePack} className="btn btn-dark h-14 shrink-0">{t('Use it')}</button>
              </div>
              <p className="text-xs opacity-70">{t('Woriki remembers it for this item, on this phone.')}</p>
            </div>
          )}
          <div className="grid grid-cols-[64px_1fr_64px] gap-2">
            <button type="button" onClick={() => bump(-1)} aria-label={t('One less')} className="h-16 border-2 border-ink text-3xl font-extrabold hover:bg-ink hover:text-concrete">−</button>
            <input inputMode="numeric" value={qty} onChange={(e) => setPieces(e.target.value)} aria-label={t('Pieces')} placeholder="0" className="field h-16 text-center text-3xl font-extrabold tabular-nums min-w-0" />
            <button type="button" onClick={() => bump(1)} aria-label={t('One more')} className="h-16 border-2 border-ink text-3xl font-extrabold hover:bg-ink hover:text-concrete">+</button>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {[5, 10, 12, 24].map((n) => <button key={n} type="button" onClick={() => setPieces(String(n))} className="h-11 border-2 border-ink font-bold hover:bg-ink hover:text-concrete">{n}</button>)}
          </div>
        </div>
      )}

      {edit === 'amount' && sold && (
        <div className="grid gap-2 border-2 border-ink bg-paper p-3">
          <span className="flex items-center border-beam bg-concrete">
            <span className="px-3 text-2xl font-extrabold">₦</span>
            <input inputMode="numeric" value={grouped(paid ?? String(suggested))} onChange={(e) => setPaid(e.target.value.replace(/\D/g, '').slice(0, 11))}
              aria-label={later ? t('They owe ₦') : t('Money received ₦')} className="h-16 w-full min-w-0 bg-transparent text-3xl font-extrabold tabular-nums outline-none pr-3" />
          </span>
          {row && suggested > 0 && paid !== null && Number(paid) !== suggested && (
            <button type="button" onClick={() => setPaid(null)} className="btn justify-self-start">{t('Use your price: {amount}', { amount: naira(suggested * 100) })}</button>
          )}
        </div>
      )}

      {edit === 'buyer' && sold && (
        <div className="grid gap-3 border-2 border-ink bg-paper p-3">
          <div className="grid grid-cols-2 gap-0" role="radiogroup" aria-label={t('Paid now or later')}>
            <button type="button" role="radio" aria-checked={!later} onClick={() => setLater(false)} className={`${big} ${!later ? 'bg-ink text-concrete' : 'hover:bg-concrete'}`}>{t('Paid now')}</button>
            <button type="button" role="radio" aria-checked={later} onClick={() => setLater(true)} className={`${big} -ml-0.5 ${later ? 'bg-signal border-signal text-white' : 'hover:bg-concrete'}`}>{t('Will pay later')}</button>
          </div>
          <input value={buyer} onChange={(e) => changeBuyer(e.target.value)} list="woriki-buyers" maxLength={120} placeholder={t('Buyer’s name')} aria-label={t('Buyer’s name')} className="field h-12" />
          <datalist id="woriki-buyers">{buyers.slice(0, 300).map((b) => <option key={b.phone} value={b.name}>{b.phone}</option>)}</datalist>
          {later && (
            <>
              <div className="flex gap-2">
                <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder={t('WhatsApp number (you can add it later)')} aria-label={t('Buyer’s WhatsApp number')} className="field h-12 min-w-0" />
                {picker && <button type="button" onClick={pickContact} className="btn h-12 shrink-0 flex items-center gap-2" aria-label={t('Pick from your contacts')}><BookUser className="w-5 h-5" aria-hidden /></button>}
              </div>
              {known && known.name === buyer && known.phone === phone && <p className="text-xs opacity-70">{t('Your buyer {name}, number from your records.', { name: known.name })}</p>}
              <div className="grid gap-1">
                <span className="muted">{t('Will pay by')}</span>
                <div className="flex flex-wrap gap-2">
                  {days.map((d) => (
                    <button key={d} type="button" onClick={() => setDue(d)} aria-pressed={due === d}
                      className={`h-11 px-3 border-2 border-ink label text-[10px] ${due === d ? 'bg-ink text-concrete' : 'hover:bg-concrete'}`}>
                      {d === addDays(today, 1) ? t('Tomorrow') : shortDay(d)}
                    </button>
                  ))}
                  <input type="date" value={due} min={today} onChange={(e) => setDue(e.target.value)} aria-label={t('Pay day')} className="field h-11 w-auto" />
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {row && kind && qty !== '' && (
        <p className="text-sm">
          {kind === 'sale' ? t('{from} on hand becomes {to}.', { from: row.stock_on_hand, to: row.stock_on_hand - Number(qty) })
            : kind === 'restock' ? t('{from} on hand becomes {to}.', { from: row.stock_on_hand, to: row.stock_on_hand + Number(qty) })
            : t('The count is set to {n} (was {was}).', { n: qty, was: row.stock_on_hand })}
          {sold && later && buyer.trim() && amount > 0 ? ` ${t('{name} owes you {amount}.', { name: buyer.trim(), amount: naira(amount * 100) })}` : ''}
        </p>
      )}
      {over && row && (
        <p role="alert" className="text-sm border-l-4 border-signal pl-3">
          {t('Woriki has only {n} counted for this item. Tap Save anyway to record the sale; count your stock when you can.', { n: Math.max(row.stock_on_hand, 0) })}
        </p>
      )}
      {err && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <button disabled={busy} className="h-14 bg-ink text-concrete font-bold uppercase hover:bg-signal disabled:opacity-60">{busy ? t('Saving…') : over ? t('Save anyway') : t('Save')}</button>
        <button type="button" onClick={onCancel} className="btn h-14">{t('Not right')}</button>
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
