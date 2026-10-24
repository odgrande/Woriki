// Woriki Delivery (plan 2): the money rules, kept free of network code so
// they can be tested on their own.

export type Markup = { flat_kobo: number; percent: number };
export const DEFAULT_MARKUP: Markup = { flat_kobo: 20000, percent: 0 };

/** Reads the 'delivery_markup' setting, falling back to ₦200 flat on anything odd. */
export function readMarkup(v: unknown): Markup {
  const m = (v ?? {}) as Partial<Markup>;
  const flat = Number(m.flat_kobo), pct = Number(m.percent);
  if (!Number.isFinite(flat) || !Number.isFinite(pct) || flat < 0 || flat > 500000 || pct < 0 || pct > 50) return DEFAULT_MARKUP;
  return { flat_kobo: Math.round(flat), percent: pct };
}

/**
 * What the buyer pays for delivery: the courier's price, plus Woriki's flat
 * amount and percentage, rounded up to the next ₦10 so prices look clean.
 * Never below the courier's price.
 */
export function buyerFee(costKobo: number, markup: Markup): number {
  const cost = Math.max(0, Math.round(costKobo));
  const raw = cost + markup.flat_kobo + Math.ceil((cost * markup.percent) / 100);
  return Math.max(cost, Math.ceil(raw / 1000) * 1000);
}

export type Offer = { courier_id: string; service_code: string; name: string; cost_kobo: number; fee_kobo?: number };

/**
 * After payment the saved quote may have expired. Prefer the courier the
 * buyer chose; otherwise the cheapest one whose price is still covered by
 * what the buyer paid, so Woriki never books at a loss.
 */
export function pickAfterPayment(offers: Offer[], chosenId: string | null | undefined, paidFeeKobo: number): Offer | null {
  const covered = offers.filter((o) => o.cost_kobo <= paidFeeKobo);
  return covered.find((o) => o.courier_id === chosenId) ?? [...covered].sort((a, b) => a.cost_kobo - b.cost_kobo)[0] ?? null;
}

/** The address the buyer typed, trimmed and limited, the same at quote and at checkout. */
export function cleanAddress(a: Record<string, unknown> | null | undefined) {
  const s = (k: string, max: number) => (typeof a?.[k] === 'string' ? (a[k] as string).trim().slice(0, max) : '');
  return { address: s('address', 200), city: s('city', 80), state: s('state', 40) };
}

/**
 * The address the way Shipbubble can find it: street, city or area, state,
 * country. "Abuja (FCT)" becomes "Abuja, FCT"; parts already typed in the
 * street line are not repeated.
 */
export function fullAddress(street: string, city?: string, state?: string): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of [street, city, (state ?? '').replace(/\s*\(FCT\)\s*/i, ', FCT')]) {
    for (const seg of (part ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
      if (!seen.has(seg.toLowerCase())) { seen.add(seg.toLowerCase()); out.push(seg); }
    }
  }
  if (!seen.has('nigeria')) out.push('Nigeria');
  return out.join(', ');
}

/**
 * The email Shipbubble gets for a shipment's seller and buyer. On Woriki
 * Delivery (Woriki's own account) it is always Woriki's shipping inbox, so
 * sellers and buyers hear only from Woriki (Woriki emails them every step)
 * and their emails never leave Woriki. Phone numbers still go: couriers call.
 * A store's own Shipbubble account keeps the buyer's email, as that store chose.
 */
export const WORIKI_SHIPPING_EMAIL = 'shipping@woriki.app';
export function shipbubbleEmail(viaWoriki: boolean, buyerEmail?: string | null): string {
  return viaWoriki ? WORIKI_SHIPPING_EMAIL : (buyerEmail?.trim() || WORIKI_SHIPPING_EMAIL);
}
