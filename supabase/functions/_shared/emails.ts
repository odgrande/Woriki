// Woriki email templates. Plain functions: data in, subject + HTML + text
// out. Everything a user typed (names, items, notes) is escaped.

type Item = { name: string; label: string; quantity: number; unit_price_kobo: number; bundle_id?: string | null };
type SoldBundle = { bundle_id: string | null; name: string; price_kobo: number; quantity: number };
export type EmailData = {
  status?: string; courier?: string | null; waybill?: string | null;
  /** Bank details added or a change waiting for Woriki. */ pay_note?: string; pending?: boolean;
  /** Snap waybill: the driver's number (the note is note below). */ driver_phone?: string | null; photo?: boolean;
  /** "I have paid" from the buyer: an order or a credit invoice. */ invoice_id?: string;
  /** A WhatsApp order the buyer pays to the store directly, and how long its pieces are held. */ direct?: boolean; hold_until?: string;
  store?: { name: string; slug: string } | null;
  customer?: { name: string; business: string | null; phone: string } | null;
  order?: { reference: string; tracking_token: string; subtotal_kobo: number; channel: string; items: Item[]; delivery_fee_kobo?: number; courier?: string | null; bundles?: SoldBundle[] } | null;
  business?: string; phone?: string; sells?: string | null; market?: string | null; city?: string | null; link?: string; org?: string; kind?: string; contact?: string; email?: string; number?: string; buyer?: string; total_kobo?: number; due_date?: string | null; stores?: string | null; name?: string; how?: string; website?: string | null;
  product?: string; label?: string; sku?: string; left?: number; at?: number;
  until?: string; listed?: number; unlisted?: number; locations?: number; day?: string; orders?: number; sales_kobo?: number; to_send?: number; low?: number; waiting?: number; domain?: string;
  joined?: string;
  device?: string; ip?: string | null; signed_in_at?: string; user_id?: string;
  reason?: string; missing?: string[]; days?: number;
  pending?: number; pending_finished?: number; oldest_waiting_hours?: number | null; new_stores?: number; paid_orders?: number; paid_kobo?: number; new_accounts?: number; on_hold?: number;
  open_reports?: number; new_reports?: number;
  store_name?: string; store_id?: string; delete_after?: string; by_woriki?: boolean; note?: string | null;
  reference?: string; amount_kobo?: number; bank?: string; last4?: string; account_name?: string; transfer_ref?: string | null; ready_at?: string; first?: boolean;
  payouts_waiting?: number; payouts_waiting_kobo?: number; banks_to_review?: number;
  preview?: string; order_ref?: string | null; store_slug?: string; buyer_name?: string | null;
  code?: string; purpose?: string; minutes?: number; approved?: boolean; match?: string; business_name?: string | null; business_number?: string | null;
  report?: { kind: string; reason: string; details: string; store: string | null; buyer: string | null; order: string | null };
  tester?: string; felt?: string; page?: string; doing?: string | null; message?: string | null;
  /** The automation pack: profit, money owed, stock running out, reminders and records. */
  profit_kobo?: number; covered_kobo?: number; owed_kobo?: number; overdue?: number; running_out?: number;
  tracking_token?: string; hold_expires_at?: string; slug?: string; pieces?: number; month?: string; merchant_id?: string; credit?: boolean;
};
export type Email = { subject: string; html: string; text: string };

/** Addresses that can never receive mail (test data): skipped, so they never bounce and hurt our sending name. */
export const undeliverable = (email: string) =>
  !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || /@(?:[^@]+\.)?(?:example\.(?:com|org|net)|[^@]*\.(?:test|invalid|example|localhost))$/i.test(email);

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
/** Rows of short promises with a ticked box, under the main button. */
const promises = (rows: [string, string][]) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 0">${rows.map(([h, b]) =>
  `<tr><td valign="top" style="padding:8px 14px 8px 0"><div style="width:26px;height:26px;border:2px solid #000;font:800 14px/26px Arial,sans-serif;text-align:center">✓</div></td>` +
  `<td style="padding:8px 0"><b style="display:block">${h}</b><span style="color:#5C5C5C">${b}</span></td></tr>`).join('')}</table>`;
const MISSING: Record<string, string> = { products: 'Add 3 products (photos or a pasted price list make them in one go)', whatsapp: 'Add your WhatsApp number', town: 'Say which town you send orders from', bank: 'Add where buyers pay you: your bank, account number and account name' };

export const naira = (kobo: number) => `₦${Math.round(kobo / 100).toLocaleString('en-NG')}`;
/** Exact, for invoices: kobo shown when there are any. */
export const nairaExact = (kobo: number) => `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: kobo % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const first = (name?: string | null) => (name ?? '').trim().split(/\s+/)[0] || 'there';

const STEP: Record<string, { title: string; line: string }> = {
  paid: { title: 'Payment received', line: 'Your payment is confirmed. The store is getting your order ready.' },
  packaged: { title: 'Your order is packed', line: 'Your order is packed and waiting to leave the store.' },
  dispatched: { title: 'Your order is on the way', line: 'Your order has left the store.' },
  arrived: { title: 'Ready at the park', line: 'Your order has arrived at the park or pickup point.' },
  delivered: { title: 'Delivered', line: 'Your order has been delivered. Thank you for buying.' },
  refund_due: { title: 'A refund is on the way', line: 'We could not fill your order as paid, so your money will be returned. You do not need to do anything.' },
};

/** Footer for emails to buyers (a store's customers): an invitation to sell, and the buyer policies. */
const BUYER_FOOTER = `<tr><td style="padding:14px 24px;border-top:2px solid #000;font:400 12px/1.5 Inter,Arial,sans-serif;color:#5C5C5C">Sell online too? <a href="https://woriki.app/?ref=email" style="color:#FF3300;font-weight:700">Get a free store like this on Woriki</a>: live stock, wholesale prices, tracked delivery.<br><a href="https://woriki.app/shipping" style="color:#5C5C5C">Shipping policy</a> · <a href="https://woriki.app/refunds" style="color:#5C5C5C">Refunds &amp; returns</a></td></tr>`;
/** Footer for emails to sellers and about an account: where to get help. */
const ACCOUNT_FOOTER = `<tr><td style="padding:14px 24px;border-top:2px solid #000;font:400 12px/1.5 Inter,Arial,sans-serif;color:#5C5C5C">Need help? Email <a href="mailto:support@woriki.app" style="color:#FF3300;font-weight:700">support@woriki.app</a> · <a href="https://woriki.app/docs" style="color:#5C5C5C">Guides</a> · <a href="https://woriki.app/status" style="color:#5C5C5C">Woriki status</a></td></tr>`;
/** Emails that go to sellers, founders or account holders, never to a store's buyers. */
const ACCOUNT_KINDS = new Set(['welcome_merchant', 'new_order', 'wholesale_request', 'staff_invite', 'early_access', 'low_stock', 'daily_summary',
  'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward', 'trial_started', 'trial_ending', 'trial_ended',
  'store_approved', 'store_declined', 'finish_store', 'admin_digest', 'admin_report', 'store_deleting', 'store_deleted', 'admin_deletion',
  'payout_requested', 'payout_sent', 'payout_declined', 'payout_bank_changed', 'payout_code', 'admin_payout_bank', 'payout_bank_reviewed',
  'store_message', 'tester_feedback', 'seller_invite', 'partner_application', 'seller_birthday', 'affiliate_application', 'affiliate_decision',
  'affiliate_paid', 'new_sign_in', 'authenticator_added', 'authenticator_removed', 'price_list_ready', 'monthly_records', 'push_test', 'health_alert']);

function layout(o: { kicker: string; title: string; lines: string[]; cta?: { label: string; url: string }; table?: string; demoFor?: string[] }): string {
  const demo = o.demoFor
    ? `<tr><td style="padding:10px 24px;background:#FF3300;color:#fff;font:700 11px/1.4 'Courier New',monospace;text-transform:uppercase">Demo mode · in real use this goes to: ${esc(o.demoFor.join(', ') || 'nobody (no email on file)')}</td></tr>`
    : '';
  return `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#E6E6E6;font-family:Inter,Arial,sans-serif;color:#1A1A1A">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#fff;border:2px solid #000">
${demo}
<tr><td style="padding:18px 24px;background:#000"><img src="https://woriki.app/woriki-icon-512.png" width="36" height="36" alt="Woriki" style="display:block;border:0"></td></tr>
<tr><td style="padding:26px 24px 8px">
<p style="margin:0 0 6px;font:700 11px/1.4 'Courier New',monospace;letter-spacing:.14em;text-transform:uppercase;color:#FF3300">${esc(o.kicker)}</p>
<h1 style="margin:0 0 16px;font:800 26px/1.08 Inter,Arial,sans-serif;text-transform:uppercase;letter-spacing:-.03em">${esc(o.title)}</h1>
${o.lines.map((l) => l.startsWith('<ul') ? `<div style="margin:0 0 14px;font:400 15px/1.55 Inter,Arial,sans-serif">${l}</div>` : `<p style="margin:0 0 14px;font:400 15px/1.55 Inter,Arial,sans-serif">${l}</p>`).join('')}
${o.table ?? ''}
${o.cta ? `<p style="margin:22px 0 26px"><a href="${esc(o.cta.url)}" style="display:inline-block;padding:14px 22px;background:#FF3300;color:#fff;text-decoration:none;font:700 13px/1 Inter,Arial,sans-serif;text-transform:uppercase;letter-spacing:.06em">${esc(o.cta.label)}</a></p>` : ''}
</td></tr>
${BUYER_FOOTER}
</table></body></html>`;
}

/** The order's lines, a delivery line when the buyer paid Woriki Delivery, and the total paid. */
function itemsTable(all: Item[], subtotal: number, deliveryFee = 0, courier?: string | null, bundles: SoldBundle[] = []): string {
  const total = subtotal + (deliveryFee > 0 ? deliveryFee : 0);
  // Bundles show as bundles ("1 × Starter set") with what is inside; their pieces are not listed again.
  const known = new Set(bundles.map((b) => b.bundle_id).filter(Boolean));
  const items = all.filter((i) => !i.bundle_id || !known.has(i.bundle_id));
  const cell = 'padding:6px 0;border-bottom:1px solid #ddd';
  const money = `${cell};text-align:right;font-family:'Courier New',monospace;vertical-align:top`;
  const bundleRows = bundles.map((b) => {
    const inside = all.filter((i) => i.bundle_id && i.bundle_id === b.bundle_id)
      .map((i) => `${esc(Math.round(i.quantity / Math.max(b.quantity, 1)))} × ${esc(i.name)}${i.label ? ` (${esc(i.label)})` : ''}`).join(', ');
    return `<tr><td style="${cell}">${esc(b.quantity)} × <b>${esc(b.name)}</b> <span style="color:#777">· bundle</span>${inside ? `<br><span style="color:#777;font-size:12px">${inside}</span>` : ''}</td><td style="${money}">${naira(b.quantity * b.price_kobo)}</td></tr>`;
  }).join('');
  const rows = items.map((i) => `<tr><td style="padding:6px 0;border-bottom:1px solid #ddd">${esc(i.quantity)} × ${esc(i.name)} <span style="color:#777">· ${esc(i.label)}</span></td><td style="padding:6px 0;border-bottom:1px solid #ddd;text-align:right;font-family:'Courier New',monospace">${naira(i.quantity * i.unit_price_kobo)}</td></tr>`).join('');
  // Older orders without the bundle copy: the pieces are listed, and the saving brings them to the total.
  const saving = bundles.length ? 0 : items.reduce((t, i) => t + i.quantity * i.unit_price_kobo, 0) - subtotal;
  const bundle = saving > 0 ? `<tr><td style="padding:6px 0;border-bottom:1px solid #ddd">Bundle saving</td><td style="padding:6px 0;border-bottom:1px solid #ddd;text-align:right;font-family:'Courier New',monospace">−${naira(saving)}</td></tr>` : '';
  const delivery = deliveryFee > 0 ? `<tr><td style="padding:6px 0;border-bottom:1px solid #ddd">Delivery${courier ? ` <span style="color:#777">· ${esc(courier)}</span>` : ''}</td><td style="padding:6px 0;border-bottom:1px solid #ddd;text-align:right;font-family:'Courier New',monospace">${naira(deliveryFee)}</td></tr>` : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 4px;font:400 14px/1.4 Inter,Arial,sans-serif">${bundleRows}${rows}${bundle}${delivery}<tr><td style="padding:8px 0;font-weight:800;text-transform:uppercase">Total</td><td style="padding:8px 0;text-align:right;font-weight:800;font-family:'Courier New',monospace">${naira(total)}</td></tr></table>`;
}

const toText = (html: string) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<br\s*\/?>/g, '\n').replace(/<\/(p|tr|h1)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, '\n\n').trim();

/** What Pro gives, for the trial emails. */
const PRO_LIST = `<ul style="margin:0;padding-left:18px">${[
  'Every store you own on Woriki Market, plus featured spots',
  'Your own web address (shop.yourname.com)',
  'An Instagram and Facebook shop that follows your stock',
  'No product limit, unlimited bundles and invoices, and every social account',
  'Low-stock alerts by email and on your phone',
  'Up to 5 shops and pickup points, and you plus 2 staff with the permissions you choose',
  'Bulk tools, ready-made ad images and QR cards, and no Woriki line',
].map((x) => `<li>${x}</li>`).join('')}</ul>`;
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'soon');

const DELETE_REASONS: Record<string, string> = {
  not_selling: 'Not selling any more', too_expensive: 'Too expensive', missing_features: 'Missing something they need',
  hard_to_use: 'Hard to use', switching: 'Moving to another platform', other: 'Something else',
  woriki: 'Closed by Woriki', account_closed: 'Owner’s account closed by Woriki',
};
const longDay = (iso?: string) => iso ? new Date(iso).toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' }) : 'in 30 days';

const REPORT_REASONS: Record<string, string> = {
  fake_payment: 'Fake payment proof', chargeback: 'Payment reversed', fake_order: 'Fake order',
  fraud: 'Scam', not_delivered: 'Paid, never delivered', counterfeit: 'Fake goods',
  no_pickup: 'Courier has not picked up', no_news: 'No courier news', delivered_not_shown: 'Delivered, not showing',
};

/** "Chrome on Android" instead of a raw browser string ("Mozilla/5.0 (Linux; Android 10; K)…"), which looks like a scam. */
export function friendlyDevice(device?: string | null): string {
  const ua = (device ?? '').trim();
  if (!ua) return 'a browser';
  if (!/Mozilla\/|AppleWebKit|Gecko\/|\(/.test(ua)) return ua;   // already a name, e.g. from the website
  // Woriki keeps only the first 80 characters, so names may be cut short ("Chrom").
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrom|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'a browser';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

/** What each of Woriki's self-checks is called in the founders' emails. */
export const HEALTH_NAMES: Record<string, string> = {
  site: 'Website (woriki.app)', store: 'Store pages', api: 'Database', checkout: 'Checkout function', shipping: 'Courier booking function',
  webhook: 'Payment notices (Bachs webhook)', copier: 'Photo copier', bachs: 'Bachs (payments)', shipbubble: 'Shipbubble (couriers)',
  emails: 'Email queue', bookings: 'Courier bookings', photos: 'Photo copying', jobs: 'Scheduled jobs',
  tables: 'Server access to tables', journey_store: 'Robot: store page', journey_buy: 'Robot: order, bus park and payment',
  journey_track: 'Robot: order steps and tracking', journey_whatsapp: 'Robot: WhatsApp order paid directly', journey_setup: 'Robot: test store',
};
type HealthItem = { key: string; note?: string; since?: string };

export function render(kind: string, d: EmailData, site: string, demoFor?: string[]): Email | null {
  const store = d.store?.name ?? 'your store';
  const track = d.order ? `${site}/t/${d.order.tracking_token}` : site;
  let subject = '';
  let html = '';
  switch (kind) {
    case 'welcome_merchant':
      subject = `You're almost there! ${store} is set up`;
      html = layout({ kicker: 'Welcome to Woriki', title: "Let's open your store", demoFor, lines: [
        'Hey there,',
        `We're excited to have you! <b>${esc(store)}</b> has its own link: <b>${esc(`${site}/s/${d.store?.slug ?? ''}`)}</b>. Three quick steps and buyers can shop it:`,
        `<ol style="margin:0;padding-left:20px"><li>Add 3 products (photos or your WhatsApp price list make them in one go)</li><li>Add your WhatsApp number and the town you send from</li><li>Switch it to Live. Woriki checks every new store, usually within a day</li></ol>`,
        promises([['No password needed', 'Use this email to sign in anywhere, with a code.'], ['Free to start', 'No card. Go Pro only when you want more.'], ['Stop any time', 'Switch your store off with one tap.']]),
      ], cta: { label: 'Finish my store', url: `${site}/app` } });
      break;
    case 'store_approved':
      subject = `You're approved! ${store} can go live`;
      html = layout({ kicker: store, title: 'Approved', demoFor, lines: [
        `Good news: Woriki has approved <b>${esc(store)}</b>.`,
        'When your store is finished and switched to Live, buyers can shop it straight away and you can list it on Woriki Market.',
        `Share your link: <b>${esc(`${site}/s/${d.store?.slug ?? ''}`)}</b>`,
      ], cta: { label: 'Open my dashboard', url: `${site}/app` } });
      break;
    case 'store_declined':
      subject = `${store} is not approved yet`;
      html = layout({ kicker: store, title: 'Not approved yet', demoFor, lines: [
        `We looked at <b>${esc(store)}</b> and cannot approve it yet.`,
        `Reason: <b>${esc(d.reason ?? 'not given')}</b>`,
        'Fix it in your dashboard, then reply to this email or write to support@woriki.app and we will look again. Your store and products are all still there.',
      ], cta: { label: 'Open my dashboard', url: `${site}/app` } });
      break;
    case 'finish_store': {
      const left = (d.missing ?? []).map((k) => MISSING[k] ?? k);
      if (!left.length) return null;
      subject = left.length === 1 ? `One step left for ${store}` : `${left.length} steps left for ${store}`;
      html = layout({ kicker: store, title: 'Almost ready to sell', demoFor, lines: [
        `Buyers can shop <b>${esc(store)}</b> as soon as these are done:`,
        `<ul style="margin:0;padding-left:20px">${left.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`,
        'It takes a few minutes on your phone.',
      ], cta: { label: 'Finish my store', url: `${site}/app` } });
      break;
    }
    case 'affiliate_application': {
      if (!d.name) return null;
      subject = `Affiliate application: ${d.name}`;
      html = layout({ kicker: 'Woriki Control · Affiliates', title: `${d.name} wants to be an affiliate`, demoFor, lines: [
        `“${esc(d.how ?? '')}”`, ...(d.website ? [`Website: ${esc(d.website)}`] : []), 'Approve or decline in Affiliates.',
      ], cta: { label: 'Open Affiliates', url: `${site}/admin/affiliates` } });
      break;
    }
    case 'affiliate_decision': {
      if (!d.name || !d.status) return null;
      const ok = d.status === 'approved';
      subject = ok ? 'You are a Woriki affiliate' : d.status === 'paused' ? 'Your Woriki affiliate link is paused' : 'Your Woriki affiliate application';
      html = layout({ kicker: 'Woriki Affiliate', title: ok ? 'You are in.' : d.status === 'paused' ? 'Your link is paused' : 'Not this time', demoFor, lines: ok ? [
        `Hi ${esc(first(d.name))}, your affiliate link is ready: <b>woriki.app/a/${esc(d.code ?? '')}</b>.`,
        'Share it with sellers. Stores that open from it are yours, and you earn 20% of their Pro payments for their first 12 months, paid monthly once ₦10,000 is owed.',
      ] : [`Hi ${esc(first(d.name))}, ${d.note ? esc(d.note) : 'we could not approve your application this time.'}`], cta: { label: 'Open your affiliate page', url: `${site}/affiliate` } });
      break;
    }
    case 'affiliate_paid': {
      if (!d.amount_kobo) return null;
      subject = `Woriki paid you ${nairaExact(d.amount_kobo)}`;
      html = layout({ kicker: 'Woriki Affiliate', title: `${nairaExact(d.amount_kobo)} sent`, demoFor, lines: [
        `Hi ${esc(first(d.name))}, we sent your affiliate earnings to your bank account. Transfer reference: <b>${esc(d.reference ?? '')}</b>.`,
        'Thank you for bringing sellers to Woriki.',
      ], cta: { label: 'See your earnings', url: `${site}/affiliate` } });
      break;
    }
    case 'seller_birthday': {
      subject = 'Happy birthday from all of us at Woriki';
      html = layout({ kicker: 'Woriki · today', title: 'Happy birthday!', demoFor, lines: [
        `Today is your day${d.stores ? `, and ${esc(d.stores)} is lucky to have you` : ''}.`,
        'From everyone at Woriki: may this new year bring full shelves, good buyers, prompt payments and smooth deliveries.',
        'Take a moment for yourself today. Your store will keep counting, holding and tracking while you celebrate.',
      ], cta: { label: 'Open your store', url: `${site}/app` } });
      break;
    }
    case 'invoice_sent':
    case 'invoice_reminder': {
      if (!d.number || !d.link?.startsWith('https://')) return null;
      const due = d.due_date ? new Date(d.due_date + 'T12:00:00Z').toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' }) : null;
      const from = d.store_name ?? 'your supplier';
      const late = kind === 'invoice_reminder';
      subject = late ? `Reminder: invoice ${d.number} from ${from} is due`
        : d.credit ? `Goods on credit from ${from} · ${nairaExact(d.total_kobo ?? 0)} to pay` : `Invoice ${d.number} from ${from} · ${nairaExact(d.total_kobo ?? 0)}`;
      html = layout({ kicker: `${from} · invoice`, title: late ? `${nairaExact(d.total_kobo ?? 0)} still due` : `${nairaExact(d.total_kobo ?? 0)} to pay`, demoFor, lines: [
        `Hi ${esc(first(d.buyer))}, ${late ? `this is a reminder that invoice <b>${esc(d.number)}</b> from ${esc(from)}${due ? ` was due on ${esc(due)}` : ' is due'}.` : `${esc(from)} sent you invoice <b>${esc(d.number)}</b>${due ? `, due on ${esc(due)}` : ''}.`}`,
        'Open it to see the items and how to pay. You pay the store directly; Woriki does not take or hold this payment.',
        late ? 'Already paid? Send the receipt to the store and they will mark it paid.' : 'You can print it or save it as a PDF from the page.',
      ], cta: { label: 'Open the invoice', url: d.link } });
      break;
    }
    case 'partner_application': {
      if (!d.org) return null;
      const kinds: Record<string, string> = { market: 'Market association', logistics: 'Courier or logistics', finance: 'Bank or fintech', training: 'Trainer or consultant', agency: 'Agency or marketing', supplier: 'Supplier or manufacturer', other: 'Other' };
      subject = `Partner application: ${d.org}`;
      html = layout({ kicker: 'Woriki Control · Partners', title: `${d.org} wants to partner`, demoFor, lines: [
        `<b>${esc(d.org)}</b> · ${esc(kinds[d.kind ?? ''] ?? 'Partner')}${d.city ? ` · ${esc(d.city)}` : ''}`,
        `${esc(d.contact)} · ${esc(d.email)}`,
        `“${esc(d.message ?? '')}”`,
        'Reply by email, then keep its status in Partners.',
      ], cta: { label: 'Open Partners', url: `${site}/admin/partners` } });
      break;
    }
    case 'seller_invite': {
      if (!d.business || !d.link?.startsWith('https://')) return null;
      const where = [d.market, d.city].filter(Boolean).join(', ');
      subject = `${d.business}: your Woriki store is ready to open`;
      html = layout({ kicker: 'Woriki · your invite', title: 'Your store is ready to open', demoFor, lines: [
        `Woriki has set up your store details: <b>${esc(d.business)}</b>${where ? ` · ${esc(where)}` : ''}.`,
        'Open your link, confirm your email with the code we send, and your store opens with these details. You can change anything later.',
        'Free forever, no card. Your money goes straight to you, never through Woriki.',
        'This link works for 30 days. Did not expect this? You can ignore it.',
      ], cta: { label: 'Open my store', url: d.link } });
      break;
    }
    case 'tester_feedback': {
      const felt = ({ easy: 'Easy', okay: 'Okay', confusing: 'Confusing', broken: 'Something broke' } as Record<string, string>)[d.felt ?? ''] ?? 'Feedback';
      subject = `Tester feedback from ${d.tester ?? 'a tester'}: ${felt}`;
      html = layout({ kicker: 'Woriki Control · Testers', title: `${first(d.tester)} sent feedback`, demoFor, lines: [
        `<b>${esc(felt)}</b> · on <span style="font-family:monospace">${esc(d.page ?? '/')}</span>`,
        ...(d.doing ? [`Doing: ${esc(d.doing)}`] : []),
        ...(d.message ? [`“${esc(d.message)}”`] : []),
        'More may have come in since; this email goes out at most every half hour per tester. Screenshots are in Woriki Control.',
      ], cta: { label: 'Open Testers', url: `${site}/admin/testers` } });
      break;
    }
    case 'admin_report': {
      const r = d.report;
      if (!r) return null;
      const what = REPORT_REASONS[r.reason] ?? r.reason;
      const courier = r.kind === 'courier';
      subject = r.kind === 'buyer' ? `Fraud flag: ${what} (${r.store ?? 'a store'})` : courier ? `Courier check: ${what} (${r.order ?? r.store ?? 'an order'})` : `Report about ${r.store ?? 'a store'}: ${what}`;
      html = layout({ kicker: 'Woriki Control · Reports', title: r.kind === 'buyer' ? 'A store flagged a buyer' : courier ? 'A store asks Woriki to check a courier' : 'Someone reported a store', demoFor, lines: [
        `<b>${esc(what)}</b>${r.store ? ` · ${esc(r.store)}` : ''}${r.order ? ` · order ${esc(r.order)}` : ''}`,
        ...(r.buyer ? [`Buyer: ${esc(r.buyer)}`] : []),
        `“${esc(r.details.length > 600 ? r.details.slice(0, 600) + '…' : r.details)}”`,
        courier ? 'Check with the courier, then move the order on from Reports. The buyer’s tracking page and emails follow.'
          : 'Open Reports to start a review, act on it, or dismiss it. A store under a fraud review cannot win the Throne.',
      ], cta: { label: 'Open Reports', url: `${site}/admin/reports` } });
      break;
    }
    case 'store_deleting': {
      const name = d.store_name ?? 'Your store';
      const day = longDay(d.delete_after);
      subject = d.by_woriki ? `Woriki is closing ${name}` : `${name} will be deleted on ${day}`;
      html = layout({ kicker: name, title: d.by_woriki ? 'Your store is closing' : 'Your store is closing in 30 days', demoFor, lines: d.by_woriki ? [
        `Woriki is closing <b>${esc(name)}</b>. It is closed to buyers now and will be deleted on <b>${esc(day)}</b>.`,
        ...(d.note ? [`Reason: <b>${esc(d.note)}</b>`] : []),
        'If you think this is a mistake, reply to this email or write to support@woriki.app before that day.',
        'Until then you can still open your dashboard and export your orders.',
      ] : [
        `You asked to delete <b>${esc(name)}</b>. It is closed to buyers now and leaves Woriki Market.`,
        `On <b>${esc(day)}</b> we erase it: its link, products and photos, team, and your buyers’ details. We keep only what tax law requires: order and payment amounts and dates, with no names or numbers.`,
        'Changed your mind? Restore it in one tap from your dashboard before then. Want a copy of your orders? Export them from Orders first.',
      ], cta: d.by_woriki ? { label: 'Open my dashboard', url: `${site}/app` } : { label: 'Restore my store', url: `${site}/app/settings#delete` } });
      break;
    }
    case 'store_deleted': {
      const name = d.store_name ?? 'Your store';
      subject = `${name} has been deleted`;
      html = layout({ kicker: 'Woriki', title: 'Your store has been deleted', demoFor, lines: [
        `<b>${esc(name)}</b> and its link, products, photos, team and buyers’ details have been erased from Woriki.`,
        'Order and payment amounts and dates stay in our records, without anyone’s details, because tax law requires it.',
        'Thank you for selling with Woriki. You can open a new store any time.',
      ], cta: { label: 'Open a new store', url: `${site}/login?next=/app/start` } });
      break;
    }
    case 'admin_deletion': {
      const name = d.store_name ?? 'A store';
      const why = DELETE_REASONS[d.reason ?? ''] ?? d.reason ?? '';
      subject = d.reason === 'woriki' || d.reason === 'account_closed' ? `Closing: ${name} (by Woriki)` : `Store deleting: ${name}`;
      html = layout({ kicker: 'Woriki Control · Stores', title: 'A store is being deleted', demoFor, lines: [
        `<b>${esc(name)}</b> deletes on <b>${esc(longDay(d.delete_after))}</b>.`,
        `Why: <b>${esc(why)}</b>${d.note ? ` · “${esc(d.note)}”` : ''}`,
        'You can cancel it, or erase it now if the owner asks, from the store in Woriki Control.',
      ], cta: { label: 'Open the store', url: `${site}/admin/stores${d.store_id ? `?id=${encodeURIComponent(d.store_id)}` : ''}` } });
      break;
    }
    case 'buyer_message': {
      const name = d.store_name ?? 'A store';
      subject = `New message from ${name}${d.order_ref ? ` about ${d.order_ref}` : ''}`;
      html = layout({ kicker: name, title: 'You have a message', demoFor, lines: [
        `Hi ${esc(first(d.buyer_name))}, <b>${esc(name)}</b> wrote to you${d.order_ref ? ` about order <b>${esc(d.order_ref)}</b>` : ''}:`,
        `<span style="display:block;border-left:4px solid #000;padding:8px 12px;background:#F2F2F2">${esc(d.preview ?? '').replace(/\n/g, '<br>')}</span>`,
        'Read and answer in My orders, signed in with this email.',
        '<b>Stay safe:</b> pay only on the store’s Woriki checkout page. Never pay into a bank account someone sends you in a message. Something not right? Tap “Report” in the conversation.',
      ], cta: { label: 'Read and reply', url: `${site}/me#messages` } });
      break;
    }
    case 'store_message': {
      subject = `${d.buyer_name ?? 'A buyer'} replied to ${d.store_name ?? 'your store'}`;
      html = layout({ kicker: d.store_name ?? 'Your store', title: 'A buyer replied', demoFor, lines: [
        `<b>${esc(d.buyer_name ?? 'A buyer')}</b> wrote:`,
        `<span style="display:block;border-left:4px solid #000;padding:8px 12px;background:#F2F2F2">${esc(d.preview ?? '').replace(/\n/g, '<br>')}</span>`,
      ], cta: { label: 'Open messages', url: `${site}/app/messages` } });
      break;
    }
    case 'payout_code': {
      const withdraw = d.purpose === 'withdraw';
      subject = `${d.code ?? ''} is your Woriki code${withdraw ? ' to withdraw ' + naira(d.amount_kobo ?? 0) : ' to save a bank account'}`;
      html = layout({ kicker: d.store_name ?? 'Woriki', title: withdraw ? 'Confirm your withdrawal' : 'Confirm your bank account', demoFor, lines: [
        withdraw
          ? `Type this code in your dashboard to send <b>${naira(d.amount_kobo ?? 0)}</b> to <b>${esc(d.account_name ?? '')}</b> (${esc(d.bank ?? '')} ••••${esc(d.last4 ?? '')}).`
          : `Type this code in your dashboard to pay out to <b>${esc(d.account_name ?? '')}</b> (${esc(d.bank ?? '')} ••••${esc(d.last4 ?? '')}).`,
        `<span style="display:inline-block;padding:12px 18px;border:2px solid #000;font:800 30px/1 'Courier New',monospace;letter-spacing:.3em">${esc(d.code ?? '')}</span>`,
        `It works once, for ${esc(String(d.minutes ?? 10))} minutes. Woriki will never ask you for this code by phone, WhatsApp or email.`,
        '<b>Did not ask for this?</b> Someone may have your password. Do not share the code: change your password and reply to this email now.',
      ] });
      break;
    }
    case 'admin_payout_bank': {
      const name = d.store_name ?? 'A store';
      subject = `Bank account to check: ${name}`;
      html = layout({ kicker: 'Woriki Control · Payouts', title: d.first ? 'A store added its bank account' : 'A store changed its bank account', demoFor, lines: [
        `<b>${esc(name)}</b> wants to be paid into <b>${esc(d.account_name ?? '')}</b> at ${esc(d.bank ?? '')}. The bank gave that name.`,
        d.match === 'business'
          ? `It matches the registered business name <b>${esc(d.business_name ?? '')}</b>${d.business_number ? ` (${esc(d.business_number)})` : ''}. Check it on the CAC search before approving.`
          : d.match === 'owner'
          ? 'It is the owner’s own personal account: the name matches the name Bachs verified against their ID and BVN.'
          : `It matches the store's name${d.business_number ? `; CAC number ${esc(d.business_number)}` : ''}.`,
        'Approve it only if it is the business’s own account. No money can go to it until you do.',
      ], cta: { label: 'Open Payouts', url: `${site}/admin/payouts` } });
      break;
    }
    case 'payout_bank_reviewed': {
      const name = d.store_name ?? 'your store';
      subject = d.approved ? `Bank account approved for ${name}` : `Bank account not approved for ${name}`;
      html = layout({ kicker: name, title: d.approved ? 'Bank account approved' : 'Bank account not approved', demoFor, lines: d.approved ? [
        `Woriki checked <b>${esc(d.account_name ?? '')}</b> (${esc(d.bank ?? '')} ••••${esc(d.last4 ?? '')}). Withdrawals to it open on <b>${esc(when(d.ready_at))}</b>.`,
      ] : [
        `Woriki did not approve <b>${esc(d.account_name ?? '')}</b> (${esc(d.bank ?? '')} ••••${esc(d.last4 ?? '')}).`,
        ...(d.note ? [`Why: <b>${esc(d.note)}</b>`] : []),
        'Payouts go only to a business account in your store’s name or your registered business name. Add one, or reply to this email.',
      ], cta: { label: 'Open Verify & get paid', url: `${site}/app/payouts` } });
      break;
    }
    case 'payout_requested': {
      const name = d.store_name ?? 'A store';
      subject = `Withdrawal to send: ${naira(d.amount_kobo ?? 0)} for ${name}`;
      html = layout({ kicker: 'Woriki Control · Payouts', title: 'A store asked for its money', demoFor, lines: [
        `<b>${esc(name)}</b> asked for <b>${naira(d.amount_kobo ?? 0)}</b> (${esc(d.reference ?? '')}) to ${esc(d.bank ?? 'their bank')}, account name <b>${esc(d.account_name ?? '')}</b>.`,
        'Check the account name your bank app shows matches the store owner, send the transfer, then record its reference in Payouts. We promise sellers 2 working days.',
      ], cta: { label: 'Open Payouts', url: `${site}/admin/payouts` } });
      break;
    }
    case 'payout_sent': {
      subject = `${naira(d.amount_kobo ?? 0)} is on its way to your bank`;
      html = layout({ kicker: d.store_name ?? 'Your store', title: 'Money sent to your bank', demoFor, lines: [
        `Woriki sent <b>${naira(d.amount_kobo ?? 0)}</b> to ${esc(d.bank ?? 'your bank')} ••••${esc(d.last4 ?? '')}.`,
        `Transfer reference: <b>${esc(d.transfer_ref ?? '')}</b> · withdrawal ${esc(d.reference ?? '')}`,
        'Most transfers land within minutes. If it has not arrived by tomorrow, reply to this email with the reference.',
      ], cta: { label: 'See my payouts', url: `${site}/app/payouts` } });
      break;
    }
    case 'payout_declined': {
      subject = `Withdrawal ${d.reference ?? ''} was not sent`;
      html = layout({ kicker: d.store_name ?? 'Your store', title: 'Withdrawal not sent', demoFor, lines: [
        `Woriki did not send <b>${naira(d.amount_kobo ?? 0)}</b> (${esc(d.reference ?? '')}). The money is still in your balance.`,
        ...(d.note ? [`Why: <b>${esc(d.note)}</b>`] : []),
        'Fix that, then ask again from your dashboard. Questions? Reply to this email.',
      ], cta: { label: 'Open Verify & get paid', url: `${site}/app/payouts` } });
      break;
    }
    case 'payout_bank_changed': {
      const name = d.store_name ?? 'your store';
      subject = d.first ? `Bank account added to ${name}` : `The bank account on ${name} was changed`;
      html = layout({ kicker: name, title: d.first ? 'Bank account added' : 'Bank account changed', demoFor, lines: [
        `Withdrawals from <b>${esc(name)}</b> now go to <b>${esc(d.bank ?? '')} ••••${esc(d.last4 ?? '')}</b> (${esc(d.account_name ?? '')}).`,
        `The name above is the one the bank holds. Woriki checks it before any money goes there, and for your safety withdrawals to it open no earlier than <b>${esc(when(d.ready_at))}</b>.`,
        '<b>Was this not you?</b> Reply to this email or write to support@woriki.app now. We will hold the money and lock the store until it is sorted.',
      ], cta: { label: 'Check my bank details', url: `${site}/app/payouts` } });
      break;
    }
    case 'health_alert': {
      const x = d as unknown as { down?: HealthItem[]; up?: HealthItem[] };
      const down = x.down ?? [], up = x.up ?? [];
      const name = (k: string) => esc(HEALTH_NAMES[k] ?? k);
      const when = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('en-NG', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit' }) : '');
      subject = down.length ? `Woriki problem: ${down.map((i) => HEALTH_NAMES[i.key] ?? i.key).join(', ')}` : `Woriki fixed: ${up.map((i) => HEALTH_NAMES[i.key] ?? i.key).join(', ')}`;
      html = layout({ kicker: 'Woriki Control · System health', title: down.length ? 'Something needs attention' : 'Back to normal', demoFor, lines: [
        ...down.map((i) => `<b style="color:#cc0000">✗ ${name(i.key)}</b>: ${esc(i.note ?? 'failing')}${i.since ? ` (failing since ${when(i.since)} Lagos time)` : ''}`),
        ...up.map((i) => `<b>✓ ${name(i.key)}</b>: working again`),
        down.length ? 'Woriki checks again every 15 minutes and emails you when it is fixed.' : 'Everything listed is working again.',
      ], cta: { label: 'Open System health', url: `${site}/admin#health` } });
      break;
    }
    case 'admin_digest': {
      const n = (x?: number | null) => esc(String(x ?? 0));
      subject = `Woriki today: ${n(d.pending_finished)} store${d.pending_finished === 1 ? '' : 's'} to approve, ${n(d.paid_orders)} paid order${d.paid_orders === 1 ? '' : 's'}`;
      html = layout({ kicker: `Woriki Control · ${esc(d.day ?? '')}`, title: 'Your daily digest', demoFor, lines: [
        `<b>Waiting for approval:</b> ${n(d.pending)} (${n(d.pending_finished)} finished and ready to look at${d.oldest_waiting_hours ? `, the oldest for ${n(d.oldest_waiting_hours)} hours` : ''})`,
        `<b>Last 24 hours:</b> ${n(d.new_stores)} new stores · ${n(d.new_accounts)} new accounts · ${n(d.paid_orders)} paid orders (${naira(d.paid_kobo ?? 0)})`,
        `<b>On hold:</b> ${n(d.on_hold)} stores`,
        ...healthLine((d as unknown as { health?: { rounds?: number; good?: number; failing_now?: string[] } }).health, site),
        `<b>Reports:</b> ${n(d.open_reports)} waiting (${n(d.new_reports)} new) · <a href="${site}/admin/reports">open Reports</a>`,
        `<b>Withdrawals to send:</b> ${n(d.payouts_waiting)}${d.payouts_waiting ? ` (${naira(d.payouts_waiting_kobo ?? 0)})` : ''} · <b>bank accounts to check:</b> ${n(d.banks_to_review)} · <a href="${site}/admin/payouts">open Payouts</a>`,
      ], cta: { label: 'Open Approvals', url: `${site}/admin/approvals` } });
      break;
    }
    case 'new_sign_in': {
      const at = d.signed_in_at ? new Date(d.signed_in_at).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'just now';
      const device = friendlyDevice(d.device);
      subject = `New sign-in to your Woriki account: ${device}`;
      html = layout({ kicker: 'Woriki · your account', title: 'Was this you?', demoFor, lines: [
        `Someone signed in to your Woriki account on <b>${esc(device)}</b>, ${esc(at)} (Lagos time)${d.ip ? `, from ${esc(d.ip)}` : ''}.`,
        '<b>It was you?</b> Nothing to do.',
        '<b>It was not you?</b> Open Woriki, go to Settings → Sign-in security and tap <b>Sign out everywhere else</b>. Then set up your authenticator app there: after that, nobody can sign in with your email alone. Change your email password too.',
        'Withdrawals and bank changes always need your authenticator code, so your money cannot be moved with a code from your email.',
        '<b>Beware of fraudsters:</b> Woriki will never ask for your sign-in, authenticator or payout code, and never asks you to pay into any account.',
        '<b>Need help, or think someone is in your account?</b> Email <a href="mailto:support@woriki.app">support@woriki.app</a> from this address. We help you lock it down, for example with a call on your store’s WhatsApp number to check it is you.',
      ], cta: { label: 'Check my sign-ins', url: `${site}/app/settings#security` } });
      break;
    }
    case 'authenticator_added':
    case 'authenticator_removed': {
      const added = kind === 'authenticator_added';
      subject = added ? 'An authenticator app was added to your Woriki account' : 'The authenticator app was removed from your Woriki account';
      html = layout({ kicker: 'Woriki · your account', title: 'Was this you?', demoFor, lines: [
        added
          ? 'An authenticator app was just set up for your Woriki account. From now on, signing in and moving money need its 6-digit code.'
          : 'The authenticator app was just removed from your Woriki account.',
        '<b>It was you?</b> Nothing to do.',
        `<b>It was not you?</b> Someone may be in your email. Change your email password now, then email support@woriki.app from this address. ${added ? 'For your safety, your pay-to details, WhatsApp number and bank account cannot be changed for 72 hours after a new authenticator, so nothing can be redirected while we help you.' : ''}`,
        '<b>Beware of fraudsters:</b> Woriki will never ask for your sign-in, authenticator or payout code.',
      ], cta: { label: 'Check my account', url: `${site}/app/settings#security` } });
      break;
    }
    case 'new_order': {
      if (!d.order) return null;
      if (d.direct) {
        const until = d.hold_until ? new Date(d.hold_until).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null;
        subject = `New WhatsApp order ${d.order.reference} · ${naira(d.order.subtotal_kobo)} · confirm it`;
        html = layout({ kicker: `${store} · new order`, title: `${naira(d.order.subtotal_kobo)} waiting for you`, demoFor, lines: [
          `<b>${esc(d.customer?.name)}</b> (${esc(d.customer?.phone)}) sent order <b>${esc(d.order.reference)}</b> and is messaging you on WhatsApp. The pieces are held for them${until ? ` until <b>${esc(until)}</b>` : ''}.`,
          'Agree the delivery with them and tell them how to pay you. When the money is in your account, open the order and tap <b>Payment received</b>: the pieces come off your stock and the buyer’s tracking page moves on. Not able to take it? Tap Decline and the pieces go back on sale.',
          'The buyer pays you directly. Woriki never takes or holds this money.',
          '<b>Confirm the money is in your own bank app before you mark it sent.</b> A screenshot, an SMS the buyer forwards or an “I have paid” message is not proof.',
        ], table: itemsTable(d.order.items, d.order.subtotal_kobo, 0, null), cta: { label: 'Open orders', url: `${site}/app/orders` } });
        break;
      }
      subject = `New paid order ${d.order.reference} · ${naira(d.order.subtotal_kobo)}`;
      html = layout({ kicker: `${store} · new order`, title: `${naira(d.order.subtotal_kobo)} paid`, demoFor, lines: [
        `<b>${esc(d.customer?.name)}</b> (${esc(d.customer?.phone)}) paid for order <b>${esc(d.order.reference)}</b>${d.order.channel === 'whatsapp' ? ' from your WhatsApp link' : ''}. Pack it and mark it packaged so they can see it is moving.`,
      ], table: itemsTable(d.order.items, d.order.subtotal_kobo, d.order.delivery_fee_kobo, d.order.courier), cta: { label: 'Open orders', url: `${site}/app/orders` } });
      break;
    }
    case 'order_update': {
      const step = STEP[d.status ?? ''];
      if (!step || !d.order) return null;
      subject = `${step.title} · ${d.order.reference} from ${store}`;
      const lines = [`Hi ${esc(first(d.customer?.name))}, ${step.line}`];
      if (d.status === 'dispatched' && d.waybill) lines.push(`Waybill: <b>${esc(d.waybill)}</b>${d.courier ? ` · ${esc(d.courier)}` : ''}.`);
      else if (d.status === 'dispatched' && d.courier) lines.push(`Sent with <b>${esc(d.courier)}</b>.`);
      if (d.status === 'dispatched' && d.note) lines.push(esc(d.note));
      if (d.status === 'dispatched' && d.driver_phone) lines.push(`Driver’s number: <b>${esc(d.driver_phone)}</b>.`);
      if (d.status === 'dispatched' && d.photo) lines.push('The store took a photo of the waybill: it is on your tracking page.');
      // Every order is on the buyer's email, so it is on their account, guest or not.
      if (d.status === 'paid' && d.store?.slug) {
        lines.push(`This order is saved to your account at ${esc(store)}. To see it, follow it and order again in one tap, <a href="${site}/s/${esc(d.store.slug)}/account" style="color:#1A1A1A">sign in with this email</a>. No password needed.`);
      }
      html = layout({ kicker: `${store} · ${d.order.reference}`, title: step.title, demoFor, lines,
        table: d.status === 'paid' ? itemsTable(d.order.items, d.order.subtotal_kobo, d.order.delivery_fee_kobo, d.order.courier, d.order.bundles) : undefined,
        cta: { label: 'Track my order', url: track } });
      break;
    }
    case 'pay_details_added': {
      const pending = Boolean(d.pending);
      subject = pending ? `Bank details change for ${store}: waiting for Woriki to check` : `Bank details added to ${store}`;
      html = layout({ kicker: `${store} · security`, title: pending ? 'A change is waiting' : 'Bank details added', demoFor, lines: [
        pending ? `Someone signed in to your store asked to change where buyers pay you to <b>${esc(d.pay_note)}</b>. Buyers keep seeing your old details until Woriki checks the change.`
          : `Buyers will now pay to <b>${esc(d.pay_note)}</b>.`,
        '<b>Not you?</b> Email support@woriki.app now and change your password. Woriki never asks for your password or codes.',
      ], cta: { label: 'Open settings', url: `${site}/app/settings#pay-to` } });
      break;
    }
    case 'buyer_says_paid': {
      if (!d.reference) return null;
      const who = esc(d.buyer_name || 'Your buyer');
      const amount = naira(Number(d.amount_kobo ?? 0));
      subject = `${d.buyer_name || 'A buyer'} says they paid ${amount} · ${d.reference}`;
      html = layout({ kicker: `${store} · payment to check`, title: `${amount}: check your bank app`, demoFor, lines: [
        `${who} tapped <b>I have paid</b> for <b>${esc(d.reference)}</b>.`,
        'Open your own bank app and look for the money. Only when you see it, mark it received in Woriki: Payment received on the order, or Money received on the credit sale. Use the Bank alert page to find it in one tap.',
        'If the money is not there, do not send anything. Fraudsters send fake “I have paid” messages and screenshots.',
      ], cta: { label: d.invoice_id ? 'Open the credit sale' : 'Open orders', url: d.invoice_id ? `${site}/app/invoices/${d.invoice_id}` : `${site}/app/orders` } });
      break;
    }
    case 'goods_sent': {
      if (!d.number || !d.link?.startsWith('https://')) return null;
      const from = d.store_name ?? 'your supplier';
      subject = `Your goods from ${from} are on the way`;
      const lines = [`Hi ${esc(first(d.buyer))}, ${esc(from)} has sent your goods (${esc(d.number)})${d.courier ? ` with <b>${esc(d.courier)}</b>` : ''}.`];
      if (d.waybill) lines.push(`Waybill: <b>${esc(d.waybill)}</b>.`);
      if (d.note) lines.push(esc(d.note));
      if (d.driver_phone) lines.push(`Driver’s number: <b>${esc(d.driver_phone)}</b>.`);
      lines.push('A photo of the waybill and how to pay are on your invoice page.');
      html = layout({ kicker: `${from} · ${d.number}`, title: 'On the way', demoFor, lines, cta: { label: 'See the waybill photo', url: d.link } });
      break;
    }
    case 'wholesale_request':
      subject = `${d.customer?.business || d.customer?.name} wants wholesale prices`;
      html = layout({ kicker: `${store} · wholesaler request`, title: 'New wholesaler request', demoFor, lines: [
        `<b>${esc(d.customer?.business || d.customer?.name)}</b> (${esc(d.customer?.name)}, ${esc(d.customer?.phone)}) asked for wholesale prices at ${esc(store)}.`,
        'Approve them and they see wholesale prices on every order, even for a few pieces.',
      ], cta: { label: 'Review request', url: `${site}/app/wholesalers` } });
      break;
    case 'wholesale_approved':
      subject = `You now get wholesale prices at ${store}`;
      html = layout({ kicker: store, title: 'Wholesale prices unlocked', demoFor, lines: [
        `Hi ${esc(first(d.customer?.name))}, ${esc(store)} approved you as a wholesaler.`,
        'Sign in on the store and you see wholesale prices on every order, at any quantity.',
      ], cta: { label: `Shop ${store}`, url: `${site}/s/${d.store?.slug ?? ''}` } });
      break;
    case 'staff_invite':
      subject = `You are invited to help run ${store} on Woriki`;
      html = layout({ kicker: 'Team invite', title: `Join ${store}`, demoFor, lines: [
        `You have been invited to help run <b>${esc(store)}</b>: record stall sales, log WhatsApp orders and update deliveries.`,
        'Sign in to Woriki with this email address and you join the store straight away.',
      ], cta: { label: 'Sign in to Woriki', url: `${site}/login?next=/app` } });
      break;
    case 'early_access':
      subject = `Early access: ${d.business}`;
      html = layout({ kicker: 'Woriki · early access', title: d.business ?? 'New sign-up', demoFor, lines: [
        `Phone: <b>${esc(d.phone)}</b>`, `Sells: ${esc(d.sells || '—')}`, `Market: ${esc(d.market || '—')}`,
      ] });
      break;
    case 'low_stock':
      subject = `Running low: ${d.product ?? 'a product'}${d.label ? ` · ${d.label}` : ''} (${d.left ?? 0} left)`;
      html = layout({ kicker: `${store} · stock alert`, title: `${d.left ?? 0} left`, demoFor, lines: [
        `<b>${esc(d.product)}</b>${d.label ? ` · ${esc(d.label)}` : ''} (${esc(d.sku)}) is down to <b>${esc(d.left)}</b> across your website, WhatsApp and stall.`,
        `You asked to hear when anything reaches ${esc(d.at)} or fewer. Restock it before it shows as sold out.`,
      ], cta: { label: 'Open stock', url: `${site}/app/stock` } });
      break;
    case 'unpaid_reminder': {
      // A buyer held items and has not paid: one reminder while the hold lasts.
      if (!d.reference || !d.tracking_token) return null;
      const from = d.store_name ?? 'the store';
      const until = d.hold_expires_at ? new Date(d.hold_expires_at).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null;
      subject = `Your order from ${from} is waiting for you`;
      html = layout({ kicker: `${from} · order ${d.reference}`, title: 'Your items are still kept for you', demoFor, lines: [
        `Hi ${esc(first(d.buyer))}, your order <b>${esc(d.reference)}</b> (${naira(d.total_kobo ?? 0)}) at ${esc(from)} is not paid yet.`,
        until ? `The store keeps the items for you until <b>${esc(until)}</b> (Lagos time). After that they go back on sale.` : 'The store keeps the items for you for a little longer. After that they go back on sale.',
        'Open your order to pay, or to see how to pay the store. Only pay the store\'s own account shown there: Woriki never asks you to pay into any other account.',
      ], cta: { label: 'Open my order', url: `${site}/t/${d.tracking_token}` } });
      break;
    }
    case 'review_request': {
      if (!d.reference || !d.tracking_token) return null;
      const from = d.store_name ?? 'the store';
      subject = `How was your order from ${from}?`;
      html = layout({ kicker: `${from} · order ${d.reference}`, title: 'Tap a star', demoFor, lines: [
        `Hi ${esc(first(d.buyer))}, your order <b>${esc(d.reference)}</b> was delivered. How did it go?`,
        'Tap a star and add a few words if you like. It takes ten seconds and helps other buyers choose stores they can trust.',
        'Only buyers who really ordered can review, so every review on Woriki is from a real purchase.',
      ], cta: { label: 'Rate my order', url: `${site}/t/${d.tracking_token}#review` } });
      break;
    }
    case 'cart_reminder': {
      if (!d.slug) return null;
      const from = d.store_name ?? 'the store';
      const n = d.pieces ?? 0;
      subject = `You left ${n} item${n === 1 ? '' : 's'} at ${from}`;
      html = layout({ kicker: `${from} · your cart`, title: 'Your cart is saved', demoFor, lines: [
        `Your cart at <b>${esc(from)}</b> still has <b>${esc(n)} item${n === 1 ? '' : 's'}</b>, about ${naira(d.total_kobo ?? 0)}.`,
        'Stock moves fast, so finish your order before someone else buys them.',
        'This is the only reminder for this cart.',
      ], cta: { label: 'Back to my cart', url: `${site}/s/${encodeURIComponent(d.slug)}/checkout` } });
      break;
    }
    case 'price_list_ready':
      subject = `Today's price list for ${d.store_name ?? 'your store'} is ready`;
      html = layout({ kicker: `${d.store_name ?? 'Your store'} · ${d.day ?? 'today'}`, title: 'Your price list is ready', demoFor, lines: [
        'Everything in stock with your retail and wholesale prices, as a picture for WhatsApp Status and as a PDF.',
        'Open it, tap Share, and post it to your Status or groups. It always shows today\'s stock and prices.',
      ], cta: { label: 'Open my price list', url: `${site}/app/price-list` } });
      break;
    case 'monthly_records': {
      const label = d.month ? new Date(d.month + '-15T12:00:00Z').toLocaleDateString('en-NG', { month: 'long', year: 'numeric' }) : 'last month';
      subject = `${d.store_name ?? 'Your store'}: your records for ${label}`;
      html = layout({ kicker: `${d.store_name ?? 'Your store'} · records`, title: `${label} in one file`, demoFor, lines: [
        `Attached: every paid order, stall sale and invoice payment from ${esc(label)}, with cost and profit where you set a cost price.`,
        'Open it in Excel or Google Sheets. Keep it for your books and for tax.',
      ], cta: { label: 'Open my dashboard', url: `${site}/app` } });
      break;
    }
    case 'daily_summary':
      // A quiet day with nothing waiting: no email (every plan gets this one, so it must earn its place).
      if (!d.orders && !d.to_send && !d.waiting && !d.low && !d.overdue && !d.running_out) return null;
      subject = `Today at ${store}: ${d.orders ?? 0} paid order${d.orders === 1 ? '' : 's'} · ${naira(d.sales_kobo ?? 0)}`;
      html = layout({ kicker: `${store} · ${d.day ?? 'today'}`, title: `${naira(d.sales_kobo ?? 0)} today`, demoFor, lines: [
        `Paid orders today: <b>${esc(d.orders ?? 0)}</b>`,
        // Profit only counts what has a cost price; say so when part of the sales has none.
        ...((d.covered_kobo ?? 0) > 0 ? [`Profit today: <b>${naira(d.profit_kobo ?? 0)}</b>${(d.covered_kobo ?? 0) < (d.sales_kobo ?? 0) ? ` <span style="color:#5C5C5C">(on ${naira(d.covered_kobo ?? 0)} of sales with a cost price)</span>` : ''}`] : []),
        `Waiting to be packed or sent: <b>${esc(d.to_send ?? 0)}</b>`,
        ...((d.owed_kobo ?? 0) > 0 ? [`Buyers owe you: <b>${naira(d.owed_kobo ?? 0)}</b>${d.overdue ? ` · <b style="color:#FF3300">${esc(d.overdue)} late</b>` : ''} (<a href="${site}/app/invoices#owed" style="color:#1A1A1A">see who</a>)`] : []),
        ...((d.running_out ?? 0) > 0 ? [`Running out within a week: <b>${esc(d.running_out)}</b> item${d.running_out === 1 ? '' : 's'} (<a href="${site}/app/stock#running-out" style="color:#1A1A1A">reorder list</a>)`] : []),
        `Running low: <b>${esc(d.low ?? 0)}</b> item${d.low === 1 ? '' : 's'}`,
        `Wholesalers waiting for approval: <b>${esc(d.waiting ?? 0)}</b>`,
      ], cta: { label: 'Open my dashboard', url: `${site}/app` } });
      break;
    case 'domain_request':
      subject = `Connect domain ${d.domain} for ${store}`;
      html = layout({ kicker: 'Woriki · custom domain', title: d.domain ?? '', demoFor, lines: [
        `<b>${esc(store)}</b> (/s/${esc(d.store?.slug)}) wants to use <b>${esc(d.domain)}</b>.`,
        'Add it in Cloudflare Pages under the woriki project, Custom domains. When it shows Active, set domain_status to active for this store.',
      ] });
      break;
    case 'pro_ending':
      subject = 'Your Woriki Pro ends soon';
      html = layout({ kicker: store, title: 'Pro ends soon', demoFor, lines: [
        `Woriki Pro for <b>${esc(store)}</b> ends on <b>${esc(d.until ? new Date(d.until).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' }) : 'soon')}</b>.`,
        'Renew now to keep your own web address, the Instagram shop, alerts, your staff, bulk tools and every store on Market. Renewing early adds to your end date.',
      ], cta: { label: 'Renew Pro', url: `${site}/app/grow#upgrade` } });
      break;
    case 'pro_ended':
      subject = 'Your store is back on Woriki Free';
      html = layout({ kicker: store, title: 'Back on Free', demoFor, lines: [
        'Your Pro period ended, so your store is on Free. Your store, products and orders are all still here.',
        ...(d.unlisted ? [`${esc(d.unlisted)} of your stores came off Woriki Market: Free lists one. Open Market &amp; Pro and pick the store to list.`] : []),
        'Your staff can still look at the store but cannot change anything until you renew.',
        'Renew any time and every Pro feature comes back at once.',
      ], cta: { label: 'Renew Pro', url: `${site}/app/grow#upgrade` } });
      break;
    case 'trial_started':
      subject = 'Your 30-day Woriki Pro trial is on';
      html = layout({ kicker: store, title: 'Pro is on: try it all', demoFor, lines: [
        `Until <b>${esc(when(d.until))}</b>, <b>${esc(store)}</b> has every Pro feature. Try these:`,
        PRO_LIST,
        'Nothing to set up and no card needed. When the 30 days end, your store goes back to Free by itself.',
      ], cta: { label: 'Open Pro', url: `${site}/app/grow#upgrade` } });
      break;
    case 'trial_ending':
      subject = 'Your Pro trial ends tomorrow';
      html = layout({ kicker: store, title: 'Keep Pro?', demoFor, lines: [
        `Your Pro trial for <b>${esc(store)}</b> ends on <b>${esc(when(d.until))}</b>. If you do not continue:`,
        `<ul style="margin:0;padding-left:18px">${[
          (d.listed ?? 0) > 1 ? `Your ${esc(d.listed)} stores come off Woriki Market; on Free you pick one to list` : 'Only one of your stores can be on Woriki Market',
          d.domain ? `Your own address <b>${esc(d.domain)}</b> stops working` : 'No own web address',
          'The Instagram and Facebook shop and low-stock alerts stop (the 7pm sales email carries on)',
          (d.locations ?? 0) > 1 ? `Your ${esc(d.locations)} shops: Free shows one` : 'One shop location on Free',
          'Staff can still look but can no longer change anything; Free is you alone',
          'Bulk tools, ad images and QR cards lock, and the Woriki line comes back',
        ].map((x) => `<li>${x}</li>`).join('')}</ul>`,
        'Continue with Pro before then and nothing changes: ₦15,000 a month, or ₦12,000 a month paid yearly.',
      ], cta: { label: 'Keep Pro', url: `${site}/app/grow#upgrade` } });
      break;
    case 'trial_ended':
      subject = 'Your Pro trial has ended';
      html = layout({ kicker: store, title: 'Back on Free', demoFor, lines: [
        `The Pro trial for <b>${esc(store)}</b> has ended. Your store, products and orders are all still here, and courier booking stays free.`,
        ...(d.unlisted ? [`${esc(d.unlisted)} of your stores came off Woriki Market. Free lists one: open Market &amp; Pro and pick the store to list.`] : []),
        'Liked it? Go Pro and everything comes back at once:',
        PRO_LIST,
      ], cta: { label: 'Go Pro', url: `${site}/app/grow#upgrade` } });
      break;
    case 'referral_joined':
      subject = `${d.joined ?? 'A business'} opened a store with your link`;
      html = layout({ kicker: store, title: 'Someone joined with your link', demoFor, lines: [
        `<b>${esc(d.joined ?? 'A business')}</b> opened a Woriki store from your invite link. They get 20% off their first Pro payment.`,
        'When they pay for Pro, you get a free month of Pro. Share your link with more sellers you know.',
      ], cta: { label: 'See your invites', url: `${site}/app/grow#invite` } });
      break;
    case 'referral_reward':
      subject = 'You earned a free month of Woriki Pro';
      html = layout({ kicker: store, title: 'A free month of Pro', demoFor, lines: [
        `<b>${esc(d.joined ?? 'A store you invited')}</b> just went Pro. Thank you for sharing Woriki.`,
        'Your free month is waiting in your dashboard. Use it whenever you like within a year; it adds a month of Pro to your store.',
      ], cta: { label: 'Use my free month', url: `${site}/app/grow#invite` } });
      break;
    default:
      return null;
  }
  // Sellers and account holders get the help footer; a store's buyers keep the store footer.
  if (ACCOUNT_KINDS.has(kind)) html = html.replace(BUYER_FOOTER, ACCOUNT_FOOTER);
  return { subject: demoFor ? `[Demo] ${subject}` : subject, html, text: toText(html) };
}

/** The digest's line about Woriki's self-checks over the last 24 hours. */
function healthLine(h: { rounds?: number; good?: number; failing_now?: string[] } | undefined, site: string): string[] {
  if (!h || !h.rounds) return [`<b>System health:</b> no checks in the last 24 hours. <a href="${site}/admin#health">Open System health</a>`];
  const failing = (h.failing_now ?? []).map((k) => esc(HEALTH_NAMES[k] ?? k));
  return [`<b>System health (24 hours):</b> ${esc(String(h.good ?? 0))} of ${esc(String(h.rounds))} rounds all green${failing.length ? ` · <b style="color:#cc0000">failing now: ${failing.join(', ')}</b>` : ' · everything working now'} · <a href="${site}/status">status page</a>`];
}
