// Reads a spoken stock line ("sold three gold hoops for nine thousand",
// "twenty turquoise arrived", "counted 12 black bags") into what happened,
// how many, the money and the item. Nothing is saved from here: the seller
// always sees what was understood and confirms it.

export type VoiceMove = 'sale' | 'restock' | 'count';
export type VoiceLine = { kind: VoiceMove | null; qty: number | null; naira: number | null; words: string[] };
export type VoiceItem = { id: string; product: string; label: string };

const UNITS: Record<string, number> = {
  zero: 0, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, dozen: 12,
};
const SCALES: Record<string, number> = { hundred: 100, thousand: 1000, k: 1000, million: 1_000_000 };

const SALE = ['sold', 'sell', 'sale', 'sales', 'selling', 'bought'];
const RESTOCK = ['add', 'added', 'adding', 'arrived', 'arrive', 'received', 'receive', 'restock', 'restocked', 'came', 'got', 'supply', 'supplied', 'delivered'];
const COUNT = ['counted', 'count', 'remaining', 'left', 'have', 'remain', 'total'];
// Words that carry no meaning for the item.
const FILLER = new Set(['i', 'we', 'just', 'have', 'has', 'of', 'the', 'pieces', 'piece', 'pcs', 'pc', 'units', 'unit', 'pairs', 'pair', 'in', 'at', 'stall', 'shop', 'today', 'now', 'please', 'and', 'more', 'only', 'is', 'are', 'there', 'it', 'them', 'stock', 'naira', 'for', 'to', 'buyer', 'customer', 'someone', 'woriki', 'ok', 'okay', 'oh', 'new', 'came', 'ones', 'one']);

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
    if (SALE.includes(w)) { seen.add('sale'); continue; }
    if (RESTOCK.includes(w)) { seen.add('restock'); if (w === 'came' && t[i + 1] === 'in') i++; continue; }
    if (COUNT.includes(w)) { seen.add('count'); continue; }
    if (FILLER.has(w) || (w === 'a' || w === 'an')) continue;
    words.push(w);
  }
  // "I have sold three": selling wins over counting, and arriving over counting.
  const kind = seen.has('sale') ? 'sale' : seen.has('restock') ? 'restock' : seen.has('count') ? 'count' : null;
  return { kind, qty, naira, words };
}

// "hoops" finds "hoop", "glasses" finds "glass".
const stem = (w: string) => w.length > 4 && w.endsWith('es') && /(ss|sh|ch|x)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;

/** The items that best fit the spoken words, best first. An item must share at least one word. */
export function matchItems<T extends VoiceItem>(words: string[], items: T[], limit = 5): T[] {
  const said = words.map(stem);
  if (!said.length) return [];
  const scored = items.map((it) => {
    const name = norm(it.product).map(stem), label = norm(it.label).map(stem);
    let score = 0;
    for (const w of said) {
      if (label.includes(w)) score += 3;
      else if (name.includes(w)) score += 2;
      else if (w.length >= 4 && [...name, ...label].some((x) => x.startsWith(w) || w.startsWith(x) && x.length >= 4)) score += 1;
    }
    return { it, score };
  }).filter((s) => s.score > 0);
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.it);
}
