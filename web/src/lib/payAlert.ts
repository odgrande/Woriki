// Paid straight into the store's own bank account, matched without reading statements.
//
// 1. Every order paid to the store directly gets a small tag of ₦1 to ₦99, worked out
//    from its WRK- number, so the amount to pay is (almost always) unique:
//    ₦150,000 becomes ₦150,014. Nothing is stored; the same number gives the same tag
//    everywhere (the seller's messages, the bank alert page).
// 2. The seller shares or pastes their bank alert (SMS or app notification). Woriki
//    reads the amount credited and who sent it.
// 3. Woriki lists the open orders and credit invoices that amount fits, best first.
//    The seller still confirms with one tap (and their authenticator): Woriki never
//    marks money as received on its own.

/** ₦1 to ₦99 (in kobo) for this order reference: the same reference always gives the same tag. */
export function payTag(reference: string): number {
  let h = 2166136261;
  for (let i = 0; i < reference.length; i++) { h ^= reference.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 99 + 1) * 100;
}

/** What the buyer pays: the amount due plus the order's tag. */
export const payExact = (dueKobo: number, reference: string) => dueKobo + payTag(reference);

// ---------------------------------------------------------------------------
// Bank alerts, as Nigerian banks and apps write them:
//   "Acct:012****789 Amt:NGN150,014.00 CR Desc:TRF FROM CHIDI OKAFOR Avail Bal:NGN..."
//   "Credit Alert! Amt: NGN 150,014.00 ... Bal: NGN 1,200,000.00"
//   "You have received ₦150,014.00 from CHIDI OKAFOR"
//   "Txn: Credit, Amount: N150,014.00, From: Chidi Okafor"
// ---------------------------------------------------------------------------

export type Alert = { amountKobo: number | null; credit: boolean | null; from: string | null };

const MONEY = /(?:ngn|n|₦)\s*:?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)|((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*(?:ngn|naira)\b/gi;
// Amounts that are balances or fees, never the payment.
const NOT_PAYMENT = /(bal(ance)?|avail(able)?|ledger|fee|charge|vat|stamp|levy|limit)\s*[:.]?\s*$/i;

const toKobo = (s: string) => {
  const [n, d = ''] = s.replace(/,/g, '').split('.');
  return Number(n) * 100 + Number((d + '00').slice(0, 2));
};

/** The money credited and who sent it, from the alert's text. */
export function readAlert(text: string): Alert {
  const t = text.replace(/\s+/g, ' ').trim();
  const low = t.toLowerCase();
  const debit = /\b(debit|dr|debited|withdrawal|sent to|you sent|transfer to|pos purchase|atm)\b/.test(low);
  const credit = /\b(credit|cr|credited|received|deposit|inflow|incoming|transfer from|from)\b/.test(low);
  let amountKobo: number | null = null;
  let best = -1;
  for (const m of t.matchAll(MONEY)) {
    const before = t.slice(Math.max(0, m.index! - 24), m.index!);
    if (NOT_PAYMENT.test(before)) continue;
    const value = toKobo(m[1] ?? m[2]);
    if (!(value > 0)) continue;
    // Amounts written as "Amt", "Amount", or right after "received" are the payment; the first one wins otherwise.
    const score = /(amt|amount|received|credit(ed)?|deposit|cr)\s*[:.-]?\s*(of\s*)?$/i.test(before) ? 2 : 1;
    if (score > best) { best = score; amountKobo = value; }
  }
  // Typed by the trader from an app notification they cannot copy: "150014", "150,014", "₦150,014.00".
  if (amountKobo === null) {
    const bare = /^(?:ngn|n|₦)?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)$/i.exec(t);
    if (bare) return { amountKobo: toKobo(bare[1]) || null, credit: true, from: null };
  }
  const fromM = /\b(?:from|frm|sender|by)\s*[:.-]?\s*([A-Za-z][A-Za-z .'-]{2,60}?)(?=\s*(?:[,;|/]|\.(?:\s|$)|\bref\b|\bdesc\b|\bon\b|\bavail|\bbal\b|\bacct\b|\bdate\b|\bvia\b|\bto\b|\bnarration\b|\d|$))/i.exec(t);
  const descM = /\b(?:desc|narration|remark)\s*[:.-]?\s*(?:trf|transfer|nip|frm|from)?\s*(?:from\s*)?[:/-]?\s*([A-Za-z][A-Za-z .'-]{2,60}?)(?=\s*(?:[,;|/]|\bref\b|\bavail|\bbal\b|\bto\b|\d|$))/i.exec(t);
  const raw = (fromM?.[1] ?? descM?.[1] ?? '').trim();
  const from = raw && !/^(your|the|acct|account|bank|wallet|ngn)\b/i.test(raw) ? raw.replace(/\s+/g, ' ') : null;
  return { amountKobo, credit: debit && !/\b(credit|cr|credited|received)\b/.test(low) ? false : credit ? true : null, from };
}

// ---------------------------------------------------------------------------
// What an amount fits.
// ---------------------------------------------------------------------------

export type OpenOrder = { id: string; reference: string; dueKobo: number; buyer: string | null };
export type OpenInvoice = { id: string; number: string; dueKobo: number; buyer: string };
export type Match =
  | { kind: 'order'; id: string; label: string; buyer: string | null; expectKobo: number; how: 'exact' | 'tag' | 'plain' }
  | { kind: 'invoice'; id: string; label: string; buyer: string; expectKobo: number; how: 'exact' | 'part' };

const sameName = (a: string | null, b: string | null) => {
  if (!a || !b) return false;
  const x = a.toLowerCase().split(/[\s.,'-]+/).filter((w) => w.length >= 3);
  const y = new Set(b.toLowerCase().split(/[\s.,'-]+/).filter((w) => w.length >= 3));
  return x.some((w) => y.has(w));
};

/**
 * The orders and invoices an amount fits, best first:
 * the exact tagged amount; the same tag after a delivery fee was agreed in the chat
 * (the last two naira digits); the plain amount without the tag; an invoice's exact
 * balance; then part of an invoice from a buyer with the same name.
 */
export function matchPayment(amountKobo: number, orders: OpenOrder[], invoices: OpenInvoice[], from: string | null = null): Match[] {
  const out: (Match & { rank: number })[] = [];
  for (const o of orders) {
    const tag = payTag(o.reference);
    const exact = o.dueKobo + tag;
    const named = sameName(from, o.buyer) ? -0.5 : 0;
    if (amountKobo === exact) out.push({ kind: 'order', id: o.id, label: o.reference, buyer: o.buyer, expectKobo: exact, how: 'exact', rank: 0 + named });
    else if (amountKobo > exact && amountKobo % 10000 === tag && amountKobo - exact <= 50_000_00) out.push({ kind: 'order', id: o.id, label: o.reference, buyer: o.buyer, expectKobo: exact, how: 'tag', rank: 2 + named });
    else if (amountKobo === o.dueKobo) out.push({ kind: 'order', id: o.id, label: o.reference, buyer: o.buyer, expectKobo: exact, how: 'plain', rank: 3 + named });
  }
  for (const i of invoices) {
    if (i.dueKobo <= 0) continue;
    const named = sameName(from, i.buyer);
    if (amountKobo === i.dueKobo) out.push({ kind: 'invoice', id: i.id, label: i.number, buyer: i.buyer, expectKobo: i.dueKobo, how: 'exact', rank: named ? 0.5 : 1 });
    else if (named && amountKobo < i.dueKobo) out.push({ kind: 'invoice', id: i.id, label: i.number, buyer: i.buyer, expectKobo: i.dueKobo, how: 'part', rank: 4 });
  }
  return out.sort((a, b) => a.rank - b.rank).map(({ rank: _rank, ...m }) => m as Match);
}
