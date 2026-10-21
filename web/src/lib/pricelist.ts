// Reads a price list typed the way sellers send them on WhatsApp or keep in a
// notebook, one item per line, and turns it into products:
//
//   Twisted hoops - 4500
//   1. Bead necklace (red, blue, green) ₦6,000 wholesale 4,500 from 12
//   • Ankara fabric 3.5k x 40pcs
//
// Anything it cannot read is listed back to the seller, never guessed.
import { guessHex, type ImportedProduct } from './importers.ts';

const MARKER = /^\s*(?:[-*•▪●◦➤►✅✔👉🔥⭐]+|\d{1,3}\s*[.)]|[a-z]\))\s*/iu;
// 4500 · 4,500 · 4.500 · ₦4500 · N4500 · NGN 4500 · 4.5k · 4k
const AMOUNT = /(?:₦|ngn\s*|\bn(?=\s?\d))?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k\b)?/gi;

function amount(raw: string, k?: string): number | null {
  const n = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(k ? n * 1000 : n);
}

export type PriceListResult = { products: ImportedProduct[]; skipped: string[] };

export function parsePriceList(text: string): PriceListResult {
  const byName = new Map<string, ImportedProduct>();
  const skipped: string[] = [];
  for (const original of text.split(/\r?\n/)) {
    let line = original.replace(MARKER, '').replace(/\s+/g, ' ').trim();
    if (!line) continue;

    // Pull out the labelled numbers first, so they are not mistaken for prices.
    let wholesale: number | null = null, moq: number | null = null, stock: number | null = null;
    line = line.replace(/\b(?:wholesale|bulk|w\/s|ws)\s*(?:price)?\s*[:=-]?\s*(?:₦|ngn\s*|n(?=\d))?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k\b)?/i, (_, n, k) => { wholesale = amount(n, k); return ' '; });
    line = line.replace(/\b(?:from|min(?:imum)?|moq)\s*(?:of\s*)?(\d+)\s*(?:pcs|pieces|units|pc)?\b/i, (_, n) => { moq = Number(n); return ' '; });
    line = line.replace(/(?:\bx\s*(\d+)\s*(?:pcs|pieces|units|pc)?\b|\b(\d+)\s*(?:pcs|pieces|units|pc|in stock|left|available)\b|\b(?:qty|stock)\s*[:=-]?\s*(\d+)\b)/i, (_, a, b, c) => { stock = Number(a ?? b ?? c); return ' '; });

    // Colours: "(red, blue)" or "- red, blue, green" (a list of plain words).
    let colours: string[] = [];
    line = line.replace(/\(([^)]*)\)/, (m, inside: string) => {
      if (/\d/.test(inside) || !/[a-z]/i.test(inside)) return m;
      colours = inside.split(/\s*(?:,|\/|&|\band\b)\s*/i).map((c) => c.trim()).filter(Boolean);
      return ' ';
    });
    if (!colours.length) {
      const parts = line.split(/\s+[-–|:]\s+|\s*\|\s*/);
      const list = parts.find((p) => /,/.test(p) && !/\d/.test(p));
      if (list) { colours = list.split(/\s*(?:,|\/|&|\band\b)\s*/i).map((c) => c.trim()).filter(Boolean); line = line.replace(list, ' '); }
    }

    // What is left: a name and one or two prices.
    const prices: { at: number; n: number }[] = [];
    for (const m of line.matchAll(AMOUNT)) {
      const n = amount(m[1], m[2]);
      // Small bare numbers are sizes ("30mm", "size 8"), not naira.
      if (n !== null && (n >= 50 || /₦|ngn|n\d/i.test(m[0]) || m[2])) prices.push({ at: m.index ?? 0, n });
    }
    if (!prices.length) { skipped.push(original.trim()); continue; }
    const name = line.slice(0, prices[0].at).replace(/[\s:=\-–|,@]+$/g, '').replace(/^[\s:=\-–|,]+/, '').trim();
    if (name.length < 2) { skipped.push(original.trim()); continue; }

    const retail = prices[0].n;
    if (wholesale === null && prices[1] && prices[1].n < retail) wholesale = prices[1].n;
    const w = wholesale !== null && wholesale <= retail ? wholesale : retail;
    const labels = colours.length ? colours.map((c) => c[0].toUpperCase() + c.slice(1).toLowerCase()) : ['Standard'];

    const key = name.toLowerCase();
    const p = byName.get(key) ?? { name: name[0].toUpperCase() + name.slice(1), description: '', moq: String(moq ?? 12), variants: [] };
    for (const label of labels) {
      if (p.variants.some((v) => v.label.toLowerCase() === label.toLowerCase())) continue;
      p.variants.push({ label, swatch: guessHex(label), sku: '', retail: String(retail), wholesale: String(w), stock: String(stock ?? 0), image: null });
    }
    byName.set(key, p);
  }
  return { products: [...byName.values()], skipped };
}
