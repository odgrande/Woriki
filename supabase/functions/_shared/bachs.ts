// Bachs (bachs.io) helpers shared by the edge functions. No dependencies, so
// the same file runs in Supabase Edge Functions (Deno) and in the Node tests.
//
// Docs: https://docs.bachs.io
//   - Money is a decimal string at the currency's precision ("36000.00").
//   - Webhooks carry X-Bachs-Signature-V2: t=<unix>,v1=<hex>[,v1=<hex>...]
//     where hex = HMAC-SHA256(secret, "<t>.<raw body>").

export const BACHS_SANDBOX_API = 'https://sandbox-api.bachs.io';
export const BACHS_LIVE_API = 'https://api.bachs.io';

/** 3600000 kobo -> "36000.00". Integer maths only. */
export function koboToDecimal(kobo: bigint | number): string {
  const k = BigInt(kobo);
  if (k < 0n) throw new Error('negative amount');
  const naira = k / 100n;
  const rest = k % 100n;
  return `${naira}.${rest.toString().padStart(2, '0')}`;
}

/** "75000.00" -> 7500000n kobo. Returns null for anything that is not a plain NGN amount. */
export function decimalToKobo(value: unknown): bigint | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!m) return null;
  return BigInt(m[1]) * 100n + BigInt((m[2] ?? '').padEnd(2, '0'));
}

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

export type HeaderBag = { get(name: string): string | null };

/**
 * True only when the delivery is signed by one of `secrets` and is no older
 * than `toleranceSeconds`. Prefers the V2 header (supports secret rotation)
 * and falls back to the V1 pair.
 */
export async function verifyBachsSignature(
  rawBody: string,
  headers: HeaderBag,
  secrets: string[],
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
): Promise<boolean> {
  let timestamp: number | null = null;
  let signatures: string[] = [];

  const v2 = headers.get('x-bachs-signature-v2');
  if (v2) {
    for (const part of v2.split(',')) {
      const i = part.indexOf('=');
      if (i < 0) continue;
      const k = part.slice(0, i).trim();
      const v = part.slice(i + 1).trim();
      if (k === 't') timestamp = Number(v);
      else if (k === 'v1') signatures.push(v.toLowerCase());
    }
  } else {
    const t = headers.get('x-bachs-timestamp');
    const s = headers.get('x-bachs-signature');
    if (t && s) { timestamp = Number(t); signatures = [s.trim().toLowerCase()]; }
  }

  if (timestamp === null || !Number.isInteger(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;

  for (const secret of secrets.filter(Boolean)) {
    const expected = await hmacHex(secret, `${timestamp}.${rawBody}`);
    if (signatures.some((s) => timingSafeEqual(expected, s))) return true;
  }
  return false;
}

export type PaymentInstruction = {
  eventId: string;
  orderReference: string;
  /** The provider's id for this payment; our idempotency key in confirm_payment. */
  paymentReference: string;
  /** Amount to settle the order against, in kobo. */
  amountKobo: bigint;
  note?: string;
};

type BachsEvent = {
  id?: unknown;
  type?: unknown;
  data?: Record<string, unknown>;
};

/**
 * Turns a verified Bachs event into what confirm_payment needs, or null when
 * the event is not a payment for one of our orders.
 */
export function paymentFromEvent(event: BachsEvent): PaymentInstruction | null {
  const type = event.type;
  if (type !== 'collection.succeeded' && type !== 'collection.underpaid') return null;
  const d = event.data ?? {};
  const eventId = typeof event.id === 'string' ? event.id : null;
  const reference = typeof d.reference === 'string' && d.reference ? d.reference
    : typeof (d.metadata as Record<string, unknown> | undefined)?.order_reference === 'string'
      ? String((d.metadata as Record<string, unknown>).order_reference) : null;
  if (!eventId || !reference) return null;
  if (d.currency !== 'NGN') {
    // We only open NGN checkouts. Anything else is recorded as a mismatch so
    // confirm_payment flags it for refund instead of filling the order.
    return { eventId, orderReference: reference, paymentReference: String(d.charge_id ?? d.checkout_id ?? eventId), amountKobo: -1n, note: `Paid in ${String(d.currency)}` };
  }

  // charge_id can be null for test webhooks; fall back so idempotency still holds.
  const paymentReference = String(d.charge_id ?? d.checkout_id ?? eventId);
  const status = String(d.status ?? '').toUpperCase();

  if (type === 'collection.succeeded' && status === 'OVERPAID') {
    // The order is filled at the price due; the extra is noted for refund.
    const due = decimalToKobo(d.expected_amount);
    if (due === null) return null;
    return { eventId, orderReference: reference, paymentReference, amountKobo: due, note: `Overpaid by ${String(d.overpaid_amount)} NGN; refund the difference` };
  }

  const amount = decimalToKobo(d.amount);
  if (amount === null) return null;
  // An underpayment carries the smaller amount; confirm_payment sees the
  // mismatch and flags the order for refund.
  return { eventId, orderReference: reference, paymentReference, amountKobo: amount };
}

/** Body for POST /v1/checkout-sessions. Charges exactly the order subtotal in NGN. */
export function checkoutSessionBody(input: {
  orderReference: string;
  subtotalKobo: bigint | number;
  merchantSlug: string;
  trackingToken: string;
  siteUrl: string;
  expiresInMinutes: number;
}) {
  const site = input.siteUrl.replace(/\/+$/, '');
  return {
    pricing: { currency: 'NGN', amount: koboToDecimal(input.subtotalKobo) },
    payment_method_types: ['NGN_CARD', 'NGN_BANK_TRANSFER'],
    reference: input.orderReference,
    metadata: { order_reference: input.orderReference, merchant: input.merchantSlug },
    success_url: `${site}/t/${input.trackingToken}`,
    cancel_url: `${site}/s/${input.merchantSlug}`,
    expires_in_minutes: Math.min(1440, Math.max(1, Math.floor(input.expiresInMinutes))),
  };
}

// ---------------------------------------------------------------------------
// Connect: each store gets its own Bachs account, so buyers pay the store
// directly (a direct charge) and Woriki's fee, if any, comes out of that.
// Docs: https://docs.bachs.io/connect/guides/create-an-account
// ---------------------------------------------------------------------------

/** Body for POST /v1/accounts: a Nigerian store that accepts cards and transfers and withdraws to its bank. */
export function connectAccountBody(input: { email: string; storeName: string; merchantId: string }) {
  return {
    contact_email: input.email,
    display_name: input.storeName.slice(0, 80),
    country: 'NG',
    entity_type: 'individual',
    metadata: { woriki_merchant_id: input.merchantId },
    configuration: {
      merchant: { capabilities: { ngn_card_collection: { requested: true }, bank_transfer: { requested: true } } },
      recipient: { capabilities: { payouts: { requested: true }, transfers: { requested: true } } },
    },
  };
}

export type CapabilityChange = { account: string; capability: string; status: string };

/** capability.updated -> what changed on which store account; null for anything else. */
export function capabilityFromEvent(event: { type?: unknown; account?: unknown; data?: Record<string, unknown> }): CapabilityChange | null {
  if (event.type !== 'capability.updated') return null;
  const d = event.data ?? {};
  const account = typeof d.account === 'string' ? d.account : typeof event.account === 'string' ? event.account : null;
  if (!account || typeof d.capability !== 'string' || typeof d.status !== 'string') return null;
  return { account, capability: d.capability, status: d.status };
}

/** Woriki's cut of a sale, in kobo, from basis points (100 = 1%). 0 during early access. */
export function platformFeeKobo(subtotalKobo: bigint, bps: number): bigint {
  if (!Number.isInteger(bps) || bps <= 0) return 0n;
  return (subtotalKobo * BigInt(Math.min(bps, 2000))) / 10000n;
}
