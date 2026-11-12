// Reads a spoken stock line in Nigerian English or Pidgin ("sold three gold
// hoops for nine thousand", "e don sell two", "twenty turquoise don land",
// "e remain four", "the gold ones don finish") into what happened,
// how many, the money and the item. Nothing is saved from here: the seller
// always sees what was understood and confirms it.

export type VoiceMove = 'sale' | 'restock' | 'count';
export type VoiceLine = { kind: VoiceMove | null; qty: number | null; naira: number | null; words: string[] };
export type VoiceItem = { id: string; product: string; label: string };
/** Words this store's seller says for an item that are not in its name (learned on this phone): word → item ids. */
export type Learned = Record<string, string[]>;

const UNITS: Record<string, number> = {
  zero: 0, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, dozen: 12,
};
const SCALES: Record<string, number> = { hundred: 100, thousand: 1000, thou: 1000, k: 1000, grand: 1000, million: 1_000_000 };

// Nigerian English and Pidgin as sellers say it: "customer carry three", "goods don land", "e remain four", "we get twelve".
const SALE = ['sold', 'sell', 'sale', 'sales', 'selling', 'bought', 'buy', 'carry', 'carried', 'took', 'take', 'collect', 'collected'];
const RESTOCK = ['add', 'added', 'adding', 'arrived', 'arrive', 'received', 'receive', 'restock', 'restocked', 'came', 'come', 'got', 'supply', 'supplied', 'delivered', 'land', 'landed', 'enter', 'entered', 'bring', 'brought', 'reach', 'reached'];
const COUNT = ['counted', 'count', 'remaining', 'left', 'have', 'remain', 'remains', 'total', 'get', 'dey'];
const FINISH = ['finish', 'finished', 'exhausted'];
// Words that carry no meaning for the item.
const FILLER = new Set(['i', 'we', 'just', 'have', 'has', 'of', 'the', 'pieces', 'piece', 'pcs', 'pc', 'units', 'unit', 'pairs', 'pair', 'in', 'at', 'stall', 'shop', 'today', 'now', 'please', 'and', 'more', 'only', 'is', 'are', 'there', 'it', 'them', 'stock', 'naira', 'for', 'to', 'buyer', 'customer', 'someone', 'woriki', 'ok', 'okay', 'oh', 'new', 'came', 'ones', 'one',
  'don', 'done', 'am', 'dem', 'abeg', 'oga', 'madam', 'na', 'e', 'wey', 'o', 'sir', 'ma', 'goods', 'my', 'our', 'another', 'this', 'that', 'these', 'those', 'sha', 'sef', 'again', 'yesterday', 'morning', 'so', 'far', 'like', 'about', 'all', 'out', 'off', 'of', 'person', 'people', 'from', 'supplier', 'market']);

const norm = (s: string) => s.toLowerCase().replace(/₦/g, ' naira ').replace(/(\d),(\d)/g, '$1$2').replace(/[^a-z0-9\s-]/g, ' ').replace(/-/g, ' ').split(/\s+/).filter(Boolean);

/** Reads a run of number words or digits from position i: "two thousand five hundred", "2500", "5k", "a dozen". */
function readNumber(t: string[], i: number): { n: number; end: number } | null {
  let total = 0, cur = 0, end = i, any = false;
  if (t[i] === 'a' || t[i] === 'an') {
    const next = t[i + 1];
    if (!(next in SCALES) && next !== 'dozen') return { n: 1, end: i + 1 };
    cur = 1; any = true; end = i + 1; i++;
  }
  for (let j = i; j < t.length; j++) {
    const w = t[j];
    const m = /^(\d+)(k)?$/.exec(w);
    if (m) { if (any && cur % 100 !== 0 && cur >= 1) break; cur += Number(m[1]) * (m[2] ? 1000 : 1); any = true; end = j + 1; continue; }
    if (w === 'dozen') { cur = (cur || 1) * 12; any = true; end = j + 1; continue; }
    if (w in UNITS && w !== 'a' && w !== 'an') { if (any && cur % 10 !== 0) break; cur += UNITS[w]; any = true; end = j + 1; continue; }
    if (w in SCALES && any) {
      if (SCALES[w] === 100) cur *= 100; else { total += cur * SCALES[w]; cur = 0; }
      end = j + 1; continue;
    }
    if (w === 'and' && any && j + 1 < t.length && (t[j + 1] in UNITS || /^\d/.test(t[j + 1]))) continue;
    break;
  }
  return any ? { n: total + cur, end } : null;
}

export function parseVoice(text: string): VoiceLine {
  const t = norm(text);
  let qty: number | null = null, naira: number | null = null;
  const seen = new Set<VoiceMove>();
  let finished = false;
  const words: string[] = [];
  for (let i = 0; i < t.length; i++) {
    const w = t[i];
    // "for 5000", "for five thousand naira", "at 3k", "5000 naira" and "naira 5000" are money.
    if ((w === 'for' || w === 'at') && i + 1 < t.length) {
      const r = readNumber(t, i + 1);
      if (r && (r.n >= 50 || t[r.end] === 'naira')) { naira = r.n; i = r.end - 1 + (t[r.end] === 'naira' ? 1 : 0); continue; }
    }
    if (w === 'naira' && i + 1 < t.length) { const r = readNumber(t, i + 1); if (r) { naira = r.n; i = r.end - 1; continue; } }
    if (qty === null || /^\d/.test(w) || w in UNITS) {
      const r: { n: number; end: number } | null = qty === null || !(w === 'a' || w === 'an') ? readNumber(t, i) : null;
      if (r) {
        if (t[r.end] === 'naira') { naira = r.n; i = r.end; continue; }
        if (qty === null) { qty = r.n; i = r.end - 1; continue; }
      }
    }
    // "sold out", "out of stock", "e don finish": none left.
    if (FINISH.includes(w) || (w === 'sold' && t[i + 1] === 'out') || (w === 'out' && t[i + 1] === 'of' && t[i + 2] === 'stock')) { finished = true; if (w !== 'finish' && w !== 'finished' && w !== 'exhausted') i += w === 'sold' ? 1 : 2; continue; }
    if (SALE.includes(w)) { seen.add('sale'); continue; }
    if (RESTOCK.includes(w)) { seen.add('restock'); if (w === 'came' && t[i + 1] === 'in') i++; continue; }
    if (COUNT.includes(w)) { seen.add('count'); continue; }
    if (FILLER.has(w) || (w === 'a' || w === 'an')) continue;
    words.push(w);
  }
  // "I have sold three": selling wins over counting, and arriving over counting.
  if (finished && qty === null) return { kind: 'count', qty: 0, naira, words };
  const kind = seen.has('sale') ? 'sale' : seen.has('restock') ? 'restock' : seen.has('count') ? 'count' : null;
  return { kind, qty, naira, words };
}

// "hoops" finds "hoop", "glasses" finds "glass".
const stem = (w: string) => w.length > 4 && w.endsWith('es') && /(ss|sh|ch|x)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;

// How many letters apart two words are (Levenshtein), stopping early past max.
function apart(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      low = Math.min(low, cur[j]);
    }
    if (low > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// The phone often mishears a letter or two ("neckless" for "necklace"); close words still count, for less.
function wordScore(w: string, name: string[], label: string[]): number {
  if (label.includes(w)) return 3;
  if (name.includes(w)) return 2;
  if (w.length < 4) return 0;
  const all = [...name, ...label];
  if (all.some((x) => x.length >= 4 && (x.startsWith(w) || w.startsWith(x)))) return 1;
  const max = w.length >= 7 ? 2 : 1;
  return all.some((x) => x.length >= 4 && apart(w, x, max) <= max) ? 1 : 0;
}

function scoreItems<T extends VoiceItem>(words: string[], items: T[], learned: Learned = {}): { it: T; score: number }[] {
  const said = words.map(stem);
  if (!said.length) return [];
  return items.map((it) => {
    const name = norm(it.product).map(stem), label = norm(it.label).map(stem);
    // A word this seller used for this item before counts like the item's own name.
    return { it, score: said.reduce((n, w) => n + Math.max(wordScore(w, name, label), learned[w]?.includes(it.id) ? 3 : 0), 0) };
  }).filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
}

/** After a save, remember the words the seller said for that item that are not in its name. */
export function learnWords(learned: Learned, words: string[], item: VoiceItem): Learned {
  const name = norm(item.product).map(stem), label = norm(item.label).map(stem);
  const next = { ...learned };
  for (const w of words.map(stem)) {
    if (w.length < 2 || /^\d+$/.test(w) || wordScore(w, name, label) > 0) continue;
    next[w] = [item.id, ...(next[w] ?? []).filter((id) => id !== item.id)].slice(0, 3);
  }
  const keys = Object.keys(next);
  for (const k of keys.slice(0, Math.max(keys.length - 500, 0))) delete next[k];
  return next;
}

/** The items that best fit the spoken words, best first. An item must share at least one word. */
export function matchItems<T extends VoiceItem>(words: string[], items: T[], limit = 5, learned: Learned = {}): T[] {
  return scoreItems(words, items, learned).slice(0, limit).map((s) => s.it);
}

/**
 * The phone gives a few guesses at what was said. Pick the one that best fits
 * this store: a product it names, then what happened and how many.
 */
export function pickReading<T extends VoiceItem>(guesses: string[], items: T[], learned: Learned = {}): string {
  let best = guesses[0] ?? '', bestScore = -1;
  guesses.forEach((g, i) => {
    const p = parseVoice(g);
    const top = scoreItems(p.words, items, learned)[0]?.score ?? 0;
    // Item words matter most; the phone's own first choice wins a tie.
    const score = top * 4 + (p.kind ? 2 : 0) + (p.qty !== null ? 2 : 0) - i * 0.5;
    if (score > bestScore) { best = g; bestScore = score; }
  });
  return best;
}

// ---------------------------------------------------------------------------
// A spoken sale with a buyer and a promise to pay: "Chidi carry 5 cartons lace,
// him go pay Friday", "sold 3 bags to Mama Ngozi on credit". Reads who, whether
// it is on credit and the day, and hands the rest ("carry 5 cartons lace") to
// parseVoice for the item, the number and the money.
// ---------------------------------------------------------------------------

export type SaleExtras = { buyer: string | null; credit: boolean; due: string | null; rest: string };

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
// Verbs that start a sale when a name comes before them: "Chidi carry", "Mama Ngozi buy".
const TOOK = ['carry', 'carried', 'buy', 'bought', 'took', 'take', 'collect', 'collected', 'pick', 'picked', 'sold', 'sell'];
// Never part of a buyer's name.
const NOT_NAME = new Set(['i', 'we', 'he', 'she', 'they', 'him', 'her', 'my', 'our', 'customer', 'buyer', 'person', 'somebody', 'someone', 'aboki', 'oga', 'the', 'one', 'e', 'so', 'today', 'just', 'don', 'and', 'ok', 'okay', 'please', 'abeg', 'have', 'has', 'na']);
// Words that end a name said after "to": "to Chidi for ninety thousand".
const NAME_END = new Set(['for', 'at', 'on', 'he', 'she', 'him', 'her', 'go', 'will', 'and', 'by', 'naira', 'credit', 'today', 'tomorrow', ...DAYS]);
// Words that only carry the promise to pay; dropped before the item is read.
const PROMISE = new Set(['go', 'will', 'gonna', 'pay', 'paying', 'balance', 'owe', 'owes', 'owed', 'owing', 'credit', 'later', 'him', 'her', 'he', 'she', 'e', 'me', 'us', 'by', 'next', 'week', 'weeks', 'month', 'end', 'never', 'not', 'yet', 'no', 'until', 'till', 'before', 'days', 'day', 'time', 'in', 'on', 'tomorrow', 'today', 'two', 'three', 'four', 'five', 'six', 'seven', 'ten', 'fourteen', ...DAYS]);

const plusDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The pay day said ("Friday", "tomorrow", "next week", "in 3 days", "month end"), counted from today's Lagos date. */
export function readDue(text: string, today: string): string | null {
  const t = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
  if (/\btomorrow\b/.test(t)) return plusDays(today, 1);
  if (/\b(month end|end of (the )?month)\b/.test(t)) {
    const d = new Date(`${today}T12:00:00Z`);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 12)).toISOString().slice(0, 10);
  }
  const inDays = /\b(\d{1,2}|two|three|four|five|six|seven|ten|fourteen)\s+days?\b/.exec(t);
  if (inDays) { const n = /^\d/.test(inDays[1]) ? Number(inDays[1]) : UNITS[inDays[1]]; if (n > 0 && n <= 90) return plusDays(today, n); }
  if (/\b(two|2)\s+weeks?\b/.test(t)) return plusDays(today, 14);
  if (/\bnext\s+month\b/.test(t)) return plusDays(today, 30);
  const day = DAYS.findIndex((d) => new RegExp(`\\b${d}\\b`).test(t));
  if (day >= 0) {
    const now = new Date(`${today}T12:00:00Z`).getUTCDay();
    // Today's own name means the same day next week ("Friday" said on a Friday).
    return plusDays(today, ((day - now + 7) % 7) || 7);
  }
  if (/\bnext\s+week\b|\b(one|1)\s+week\b/.test(t)) return plusDays(today, 7);
  if (/\btoday\b/.test(t)) return today;
  return null;
}

const DAY_WORDS = 'later|tomorrow|today|next|by|on|in|before|monday|tuesday|wednesday|thursday|friday|saturday|sunday|month';
const isCredit = (t: string) =>
  new RegExp(`\\b(go|will|gonna|to)\\s+(pay|balance)\\b|\\bpay\\s+(me\\s+)?(${DAY_WORDS})\\b|\\bbalance\\s+(me|us)\\b|\\bowe[sd]?\\b|\\bowing\\b|\\bcredit\\b|\\b(never|not|no)\\s+pay\\b|\\byet\\s+to\\s+pay\\b|\\bnot\\s+paid\\b`).test(t);

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
const nameWord = (w: string) => /^[a-z][a-z'-]*$/i.test(w) && !NOT_NAME.has(w.toLowerCase()) && !(w.toLowerCase() in UNITS) && !(w.toLowerCase() in SCALES);

/** Who bought, whether they pay later, and when; `rest` is the sale itself, for parseVoice. */
export function readSale(text: string, today: string): SaleExtras {
  const raw = text.replace(/[,.!?;:]/g, ' ').split(/\s+/).filter(Boolean);
  const low = raw.map((w) => w.toLowerCase());
  const joined = low.join(' ');
  const credit = isCredit(joined);
  const due = readDue(joined, today);

  let buyer: string[] = [];
  let drop = new Set<number>();
  // "Chidi carry 5 cartons": the name comes before the first sale verb.
  const verb = low.findIndex((w) => TOOK.includes(w));
  if (verb > 0) {
    const before = raw.slice(0, verb).map((w, i) => ({ w, i })).filter(({ w }) => nameWord(w));
    // Everything before the verb is the "who" ("Aboki Chidi", "my customer Bisi"), never the item.
    if (before.length && before.length <= 3) { buyer = before.map(({ w }) => w); for (let i = 0; i < verb; i++) drop.add(i); }
  }
  // "sold 5 cartons to Chidi", "give Mama Ngozi 3 bags".
  if (!buyer.length) {
    const to = low.findIndex((w, i) => ['to', 'give', 'gave'].includes(w) && i + 1 < low.length && nameWord(raw[i + 1]) && !NAME_END.has(low[i + 1]) && !PROMISE.has(low[i + 1]));
    if (to >= 0) {
      const at: number[] = [];
      for (let j = to + 1; j < raw.length && at.length < 3 && nameWord(raw[j]) && !NAME_END.has(low[j]); j++) at.push(j);
      buyer = at.map((j) => raw[j]);
      drop = new Set([to, ...at]);
    }
  }

  // The promise to pay starts at its first word ("him go pay Friday", "on credit") and is left out of the sale.
  const keep = raw.map((_, i) => !drop.has(i));
  if (credit) {
    const start = low.findIndex((w, i) => i > verb && !drop.has(i) && PROMISE.has(w) && /\b(pay|balance|owe|owes|owed|owing|credit)\b/.test(low.slice(i, i + 5).join(' ')));
    if (start >= 0) for (let i = start; i < raw.length; i++) if (PROMISE.has(low[i]) || /^\d{1,2}$/.test(low[i]) && /^days?$/.test(low[i + 1] ?? '')) keep[i] = false;
  }
  const rest = raw.filter((_, i) => keep[i]).join(' ');
  return { buyer: buyer.length ? buyer.map(cap).join(' ') : null, credit, due, rest };
}

/** The store's buyer whose name best fits the name said: the whole name, then every word, then a close first name. */
export function matchBuyer<T extends { name: string }>(said: string, buyers: T[]): T | null {
  const s = said.toLowerCase().trim();
  if (!s) return null;
  const words = s.split(/\s+/);
  const parts = (b: T) => b.name.toLowerCase().trim().split(/\s+/);
  return buyers.find((b) => b.name.toLowerCase().trim() === s)
    ?? buyers.find((b) => words.every((w) => parts(b).includes(w)))
    ?? buyers.find((b) => parts(b).some((w) => w.length >= 4 && words.some((x) => x.length >= 4 && apart(w, x, 1) <= 1)))
    ?? null;
}
