// Paid straight into the store's own bank account, matched without reading statements.
//
// 1. The buyer pays the agreed price, exactly: nothing is added to it (buyers and sellers
//    read an odd extra naira as a hidden charge).
// 2. The seller shares or pastes their bank alert (SMS or app notification), or types the
//    amount. Woriki reads the amount credited, who sent it, and any WRK- number or phone
//    number in the narration.
// 3. Woriki lists the open orders and credit invoices that amount fits: a WRK- number or a
//    phone number in the alert first, then the same amount (the sender's name first), then
//    the buyer's name with another amount. Two buyers owing the same amount both show, as big
//    buttons: the seller taps the one who paid.
// 4. The seller still confirms with one tap: Woriki never marks money as received on its own.

// ---------------------------------------------------------------------------
// Bank alerts, as Nigerian banks and apps write them:
//   "Acct:012****789 Amt:NGN150,000.00 CR Desc:TRF FROM CHIDI OKAFOR Avail Bal:NGN..."
//   "Credit Alert! Amt: NGN 150,000.00 ... Bal: NGN 1,200,000.00"
//   "You have received ₦150,000.00 from CHIDI OKAFOR"
//   "Txn: Credit, Amount: N150,000.00, From: Chidi Okafor"
// ---------------------------------------------------------------------------

export type Alert = { amountKobo: number | null; credit: boolean | null; from: string | null; ref: string | null; phone: string | null };

const MONEY = /(?:ngn|n|₦)\s*:?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)|((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*(?:ngn|naira)\b/gi;
// Amounts that are balances or fees, never the payment.
const NOT_PAYMENT = /(bal(ance)?|avail(able)?|ledger|fee|charge|vat|stamp|levy|limit)\s*[:.]?\s*$/i;

const toKobo = (s: string) => {
  const [n, d = ''] = s.replace(/,/g, '').split('.');
  return Number(n) * 100 + Number((d + '00').slice(0, 2));
};

/** The money credited, who sent it, and any order number or phone number in the narration. */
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
  // Typed by the trader from an app notification they cannot copy: "150000", "150,000", "₦150,000.00".
  if (amountKobo === null) {
    const bare = /^(?:ngn|n|₦)?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)$/i.exec(t);
    if (bare) return { amountKobo: toKobo(bare[1]) || null, credit: true, from: null, ref: null, phone: null };
  }
  const fromM = /\b(?:from|frm|sender|by)\s*[:.-]?\s*([A-Za-z][A-Za-z .'-]{2,60}?)(?=\s*(?:[,;|/]|\.(?:\s|$)|\bref\b|\bdesc\b|\bon\b|\bavail|\bbal\b|\bacct\b|\bdate\b|\bvia\b|\bto\b|\bnarration\b|\bwrk\b|\binv\b|\d|$))/i.exec(t);
  const descM = /\b(?:desc|narration|remark)\s*[:.-]?\s*(?:trf|transfer|nip|frm|from)?\s*(?:from\s*)?[:/-]?\s*([A-Za-z][A-Za-z .'-]{2,60}?)(?=\s*(?:[,;|/]|\bref\b|\bavail|\bbal\b|\bto\b|\bwrk\b|\binv\b|\d|$))/i.exec(t);
  const raw = (fromM?.[1] ?? descM?.[1] ?? '').trim();
  const from = raw && !/^(your|the|acct|account|bank|wallet|ngn)\b/i.test(raw) ? raw.replace(/\s+/g, ' ') : null;
  // Buyers often type the order or invoice number, or their phone, in the transfer narration.
  const refM = /\b(WRK|INV)[-\s]?([A-Z0-9]{4,})\b/i.exec(t);
  const ref = refM ? `${refM[1].toUpperCase()}-${refM[2].toUpperCase()}` : null;
  const phoneM = /(?<!\d)(?:\+?234|0)([789][01]\d{8})(?!\d)/.exec(t);
  const phone = phoneM ? `0${phoneM[1]}` : null;
  return { amountKobo, credit: debit && !/\b(credit|cr|credited|received)\b/.test(low) ? false : credit ? true : null, from, ref, phone };
}

// ---------------------------------------------------------------------------
// What a payment fits.
// ---------------------------------------------------------------------------

export type OpenOrder = { id: string; reference: string; dueKobo: number; buyer: string | null; phone?: string | null };
export type OpenInvoice = { id: string; number: string; dueKobo: number; buyer: string; phone?: string | null };
/** How it fits: its number or the buyer's phone in the alert, the same amount, the buyer's name with a bit more, or part of an invoice. */
export type How = 'ref' | 'phone' | 'exact' | 'name' | 'part';
export type Match =
  | { kind: 'order'; id: string; label: string; buyer: string | null; expectKobo: number; how: How }
  | { kind: 'invoice'; id: string; label: string; buyer: string; expectKobo: number; how: How };

const sameName = (a: string | null, b: string | null) => {
  if (!a || !b) return false;
  const x = a.toLowerCase().split(/[\s.,'-]+/).filter((w) => w.length >= 3);
  const y = new Set(b.toLowerCase().split(/[\s.,'-]+/).filter((w) => w.length >= 3));
  return x.some((w) => y.has(w));
};
/** The last 10 digits, so 0803…, 234803… and +234803… are the same number. */
const tenDigits = (p: string | null | undefined) => (p ?? '').replace(/\D/g, '').slice(-10);
const samePhone = (a: string | null | undefined, b: string | null | undefined) => tenDigits(a).length === 10 && tenDigits(a) === tenDigits(b);

/**
 * The orders and invoices a payment fits, best first. Nothing is added to the price, so:
 * its WRK- or INV- number in the narration; the buyer's phone in the narration; the same
 * amount (the sender's name first when two buyers owe the same); the buyer's name with a
 * bit more (delivery agreed in the chat); then part of an invoice from that buyer.
 */
export function matchPayment(amountKobo: number, orders: OpenOrder[], invoices: OpenInvoice[], from: string | null = null, ref: string | null = null, phone: string | null = null): Match[] {
  const out: (Match & { rank: number })[] = [];
  const fit = (label: string, buyer: string | null, due: number, own: string | null | undefined): { how: How; rank: number } | null => {
    const same = amountKobo === due;
    const named = sameName(from, buyer);
    if (ref && ref === label.toUpperCase()) return { how: 'ref', rank: same ? 0 : 0.5 };
    if (phone && samePhone(phone, own)) return { how: 'phone', rank: same ? 1 : 1.5 };
    if (same) return { how: 'exact', rank: named ? 2 : 2.5 };
    if (named && amountKobo > due && amountKobo - due <= 50_000_00) return { how: 'name', rank: 3 };
    return null;
  };
  for (const o of orders) {
    const f = fit(o.reference, o.buyer, o.dueKobo, o.phone);
    if (f) out.push({ kind: 'order', id: o.id, label: o.reference, buyer: o.buyer, expectKobo: o.dueKobo, ...f });
  }
  for (const i of invoices) {
    if (i.dueKobo <= 0) continue;
    const f = fit(i.number, i.buyer, i.dueKobo, i.phone)
      ?? (sameName(from, i.buyer) && amountKobo < i.dueKobo ? { how: 'part' as How, rank: 4 } : null);
    if (f) out.push({ kind: 'invoice', id: i.id, label: i.number, buyer: i.buyer, expectKobo: i.dueKobo, ...f });
  }
  return out.sort((a, b) => a.rank - b.rank).map(({ rank: _rank, ...m }) => m as Match);
}
