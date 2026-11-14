import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render, undeliverable } from './emails.ts';

const site = 'https://woriki.pages.dev';
const order = { reference: 'WRK-1A2B3C4D', tracking_token: 'tok123', subtotal_kobo: 900000, channel: 'web',
  items: [{ name: 'Twisted hoops', label: 'Rose gold', quantity: 2, unit_price_kobo: 450000 }] };

test('order update: right step, tracking link, waybill when dispatched', () => {
  const e = render('order_update', { status: 'dispatched', waybill: 'GIG-48213', courier: 'GIG', order, store: { name: 'Ada Beads', slug: 'ada' }, customer: { name: 'Bola Ade', business: null, phone: '+234' } }, site)!;
  assert.match(e.subject, /on the way · WRK-1A2B3C4D from Ada Beads/);
  assert.match(e.html, /https:\/\/woriki\.pages\.dev\/t\/tok123/);
  assert.match(e.html, /GIG-48213/);
  assert.match(e.text, /Hi Bola, Your order has left the store/);
});

test('new order for the store lists items and the total', () => {
  const e = render('new_order', { order, store: { name: 'Ada Beads', slug: 'ada' }, customer: { name: 'Bola', business: null, phone: '+2348030000000' } }, site)!;
  assert.match(e.subject, /New paid order WRK-1A2B3C4D · ₦9,000/);
  assert.match(e.html, /2 × Twisted hoops/);
});

test('user-typed text is escaped', () => {
  const e = render('wholesale_request', { store: { name: 'Ada', slug: 'ada' }, customer: { name: '<script>alert(1)</script>', business: '"><img src=x>', phone: '0803' } }, site)!;
  assert.ok(!e.html.includes('<script>'));
  assert.ok(!e.html.includes('<img src=x>'));
  assert.match(e.html, /&lt;script&gt;/);
});

test('demo mode banner names the real recipient and marks the subject', () => {
  const e = render('welcome_merchant', { store: { name: 'Ada', slug: 'ada' } }, site, ['owner@example.com'])!;
  assert.match(e.subject, /^\[Demo\] /);
  assert.match(e.html, /in real use this goes to: owner@example\.com/);
});

test('unknown kinds and steps without an email produce nothing', () => {
  assert.equal(render('nope', {}, site), null);
  assert.equal(render('order_update', { status: 'pending_payment', order }, site), null);
});

test('Pro alerts and domain requests', () => {
  const low = render('low_stock', { store: { name: 'Ada', slug: 'ada' }, product: 'Twisted hoops', label: 'Gold', sku: 'HOOP-GOLD', left: 2, at: 3 }, site)!;
  assert.match(low.subject, /Running low: Twisted hoops · Gold \(2 left\)/);
  const day = render('daily_summary', { store: { name: 'Ada', slug: 'ada' }, day: '2026-10-20', orders: 3, sales_kobo: 2700000, to_send: 1, low: 2, waiting: 0 }, site)!;
  assert.match(day.subject, /3 paid orders · ₦27,000/);
  const dom = render('domain_request', { store: { name: 'Ada', slug: 'ada' }, domain: 'shop.ada.ng' }, site)!;
  assert.match(dom.html, /shop\.ada\.ng/);
});

test('Pro reminders and the Woriki line in every email', () => {
  const e = render('pro_ending', { store: { name: 'Ada', slug: 'ada' }, until: '2026-11-21T00:00:00Z' }, site)!;
  assert.match(e.subject, /Pro ends soon/);
  assert.match(e.html, /\/app\/grow/);
  // A seller already has a store: their emails end with where to get help (buyers' emails keep the Woriki line).
  assert.match(e.html, /support@woriki.app/);
  assert.doesNotMatch(e.html, /Get a free store like this on Woriki/);
  assert.match(render('pro_ended', { store: { name: 'Ada', slug: 'ada' } }, site)!.subject, /back on Woriki Free/);
});

test('referral emails: the joined store name is escaped, links go to the invite page', () => {
  const j = render('referral_joined', { store: { name: 'Ada', slug: 'ada' }, joined: '<b>Tunde</b> Ventures' }, site)!;
  assert.match(j.html, /&lt;b&gt;Tunde&lt;\/b&gt; Ventures/);
  assert.match(j.html, /\/app\/grow#invite/);
  assert.match(render('referral_reward', { store: { name: 'Ada', slug: 'ada' }, joined: 'Tunde Ventures' }, site)!.subject, /free month of Woriki Pro/);
});

test('order emails show the delivery fee and the full amount paid', () => {
  const e = render('new_order', {
    store: { name: 'Ada', slug: 'ada' },
    order: { reference: 'WRK-1', tracking_token: 't', subtotal_kobo: 470000, channel: 'web', delivery_fee_kobo: 150000, courier: 'Bubble Express',
      items: [{ name: 'Hoops', label: 'Gold', quantity: 1, unit_price_kobo: 470000 }] },
  } as never, site);
  assert.ok(e && e.html.includes('Bubble Express') && e.html.includes('6,200'), 'delivery line and N6,200 total');
});

test('trial emails: what Pro gives, what goes back to Free, and the Market listings', () => {
  const started = render('trial_started', { store: { name: 'Ada', slug: 'ada' }, until: '2026-10-25T10:00:00Z' } as never, site);
  assert.ok(started && /30-day/.test(started.subject) && started.html.includes('Instagram'));
  const ending = render('trial_ending', { store: { name: 'Ada', slug: 'ada' }, until: '2026-10-25T10:00:00Z', listed: 3, domain: 'shop.ada.ng', locations: 2 } as never, site);
  assert.ok(ending && ending.html.includes('Your 3 stores come off Woriki Market') && ending.html.includes('shop.ada.ng') && ending.html.includes('Keep Pro'));
  const ended = render('trial_ended', { store: { name: 'Ada', slug: 'ada' }, unlisted: 3 } as never, site);
  assert.ok(ended && ended.html.includes('3 of your stores came off Woriki Market') && ended.html.includes('Go Pro'));
  const proEnding = render('pro_ending', { store: { name: 'Ada', slug: 'ada' }, until: '2026-10-25T10:00:00Z' } as never, site);
  assert.ok(proEnding && !proEnding.html.includes('courier booking'), 'courier booking is free now');
});

test('going-live emails: approved, declined with the reason, reminders name what is missing, one digest for admins', () => {
  const store = { name: 'Ada <Beads>', slug: 'ada' };
  const ok = render('store_approved', { store }, site)!;
  assert.match(ok.subject, /approved/i);
  assert.ok(ok.html.includes('Ada &lt;Beads&gt;') && !ok.html.includes('<Beads>'), 'store name escaped');
  const no = render('store_declined', { store, reason: 'Photos <b>missing</b>' }, site)!;
  assert.ok(no.html.includes('Photos &lt;b&gt;missing&lt;/b&gt;'), 'reason escaped');
  const nudge = render('finish_store', { store, missing: ['products', 'town'] }, site)!;
  assert.equal(nudge.subject, '2 steps left for Ada <Beads>');
  assert.match(nudge.html, /Add 3 products/);
  assert.equal(render('finish_store', { store, missing: [] }, site), null, 'nothing missing: no email');
  const digest = render('admin_digest', { day: '2026-10-25', pending: 9, pending_finished: 4, oldest_waiting_hours: 30, new_stores: 12, paid_orders: 1, paid_kobo: 450000, new_accounts: 20, on_hold: 0 }, site)!;
  assert.equal(digest.subject, 'Woriki today: 4 stores to approve, 1 paid order');
  assert.match(digest.html, /₦4,500/);
  assert.match(render('admin_digest', { day: 'x', open_reports: 3, new_reports: 1 }, site)!.html, /3 waiting \(1 new\)/);
  const flag = render('admin_report', { report: { kind: 'buyer', reason: 'fake_payment', details: 'Sent <script>x</script>', store: 'Ada', buyer: 'Tunde · 0803', order: 'WRK-1' } }, site)!;
  assert.equal(flag.subject, 'Fraud flag: Fake payment proof (Ada)');
  assert.ok(flag.html.includes('&lt;script&gt;') && !flag.html.includes('<script>x'), 'details escaped');
  assert.match(flag.html, /admin\/reports/);
  const check = render('admin_report', { report: { kind: 'courier', reason: 'no_news', details: 'Picked up, but no news for a long time.', store: 'Ada', order: 'WRK-2' } }, site)!;
  assert.equal(check.subject, 'Courier check: No courier news (WRK-2)');
  assert.match(check.html, /move the order on/);
  const wa = render('new_order', { direct: true, hold_until: '2026-10-30T09:00:00Z', order: { reference: 'WRK-9', tracking_token: 't', subtotal_kobo: 500000, channel: 'web', items: [] }, store: { name: 'Ada', slug: 'ada' }, customer: { name: 'Bola', business: null, phone: '0803' } }, site)!;
  assert.equal(wa.subject, 'New WhatsApp order WRK-9 · ₦5,000 · confirm it');
  assert.match(wa.html, /Payment received/);
  assert.match(wa.html, /never takes or holds/);
  assert.ok(render('affiliate_decision', { name: 'Ada Okafor', status: 'approved', code: 'AB12CD' }, site)!.html.includes('woriki.app/a/AB12CD'));
  assert.equal(render('affiliate_paid', { name: 'Ada', amount_kobo: 1250000, reference: 'TRF-1' }, site)!.subject, 'Woriki paid you ₦12,500');
  const bd = render('seller_birthday', { stores: 'Ada <Beads>' }, site)!;
  assert.equal(bd.subject, 'Happy birthday from all of us at Woriki');
  assert.ok(bd.html.includes('Ada &lt;Beads&gt;') && bd.html.includes('/app'));
  const iv = render('invoice_sent', { number: 'INV-0001', store_name: 'Ada Beads', buyer: 'Bola Retail', total_kobo: 3371250, due_date: '2026-11-05', link: 'https://woriki.app/i/abc' }, site)!;
  assert.equal(iv.subject, 'Invoice INV-0001 from Ada Beads · ₦33,712.50');
  assert.ok(iv.html.includes('https://woriki.app/i/abc') && iv.html.includes('5 November 2026'));
  assert.match(render('invoice_reminder', { number: 'INV-0001', store_name: 'Ada Beads', buyer: 'Bola', total_kobo: 100000, due_date: '2026-11-05', link: 'https://woriki.app/i/abc' }, site)!.subject, /^Reminder: invoice INV-0001/);
  assert.equal(render('invoice_sent', { number: 'INV-1', link: 'http://x' }, site), null);
  const pa = render('partner_application', { org: 'Balogun Traders <Assoc>', kind: 'market', contact: 'Ade', email: 'ade@example.com', message: 'We have 400 members who sell fabrics.' }, site)!;
  assert.equal(pa.subject, 'Partner application: Balogun Traders <Assoc>');
  assert.ok(pa.html.includes('&lt;Assoc&gt;') && pa.html.includes('/admin/partners'));
  const inv = render('seller_invite', { business: 'Funke Fabrics', market: 'Balogun', city: 'Lagos', link: 'https://woriki.app/join/abc' }, site)!;
  assert.equal(inv.subject, 'Funke Fabrics: your Woriki store is ready to open');
  assert.ok(inv.html.includes('https://woriki.app/join/abc'));
  assert.equal(render('seller_invite', { business: 'X', link: 'javascript:alert(1)' }, site), null);
  assert.equal(render('admin_report', {}, site), null);
  const going = render('store_deleting', { store_name: 'Ada <Beads>', delete_after: '2026-11-25T10:00:00Z' }, site)!;
  assert.equal(going.subject, 'Ada <Beads> will be deleted on Wednesday, 25 November 2026');
  assert.ok(going.html.includes('Ada &lt;Beads&gt;') && going.html.includes('/app/settings#delete'));
  const closing = render('store_deleting', { store_name: 'Ada', delete_after: '2026-11-25T10:00:00Z', by_woriki: true, note: 'Fake goods' }, site)!;
  assert.equal(closing.subject, 'Woriki is closing Ada');
  assert.ok(closing.html.includes('Fake goods') && !closing.html.includes('Restore my store'));
  assert.equal(render('store_deleted', { store_name: 'Ada' }, site)!.subject, 'Ada has been deleted');
  const told = render('admin_deletion', { store_name: 'Ada', store_id: 'abc', delete_after: '2026-11-25T10:00:00Z', reason: 'too_expensive', note: 'Pro costs too much' }, site)!;
  assert.equal(told.subject, 'Store deleting: Ada');
  assert.ok(told.html.includes('Too expensive') && told.html.includes('stores?id=abc'));
  const welcome = render('welcome_merchant', { store }, site)!;
  assert.match(welcome.subject, /almost there/);
  assert.ok(!/is live/.test(welcome.html), 'a new store is not live until approved');
});

test('a bundle order shows its saving so the lines add up to what was paid', () => {
  const e = render('order_update', { status: 'paid', store: { name: 'Ada', slug: 'ada' }, customer: { name: 'Bo', business: null, phone: '0803' },
    order: { reference: 'WRK-1', tracking_token: 't', subtotal_kobo: 1200000, channel: 'web', items: [
      { name: 'Necklace', label: 'Gold', quantity: 2, unit_price_kobo: 600000 }, { name: 'Bracelet', label: '', quantity: 1, unit_price_kobo: 300000 }] } }, site)!;
  assert.match(e.html, /Bundle saving/);
  assert.match(e.html, /−₦3,000/);
  assert.match(e.html, /₦12,000/);
});

test('bundles show as bundles in the email, with what is inside, and the pieces are not listed twice', () => {
  const e = render('order_update', { status: 'paid', store: { name: 'Ada', slug: 'ada' }, customer: { name: 'Bo', business: null, phone: '0803' },
    order: { reference: 'WRK-2', tracking_token: 't', subtotal_kobo: 1700000, channel: 'web',
      bundles: [{ bundle_id: 'b1', name: 'Starter set', price_kobo: 1200000, quantity: 1 }],
      items: [
        { name: 'Necklace', label: 'Gold', quantity: 2, unit_price_kobo: 600000, bundle_id: 'b1' },
        { name: 'Bracelet', label: '', quantity: 1, unit_price_kobo: 300000, bundle_id: 'b1' },
        { name: 'Earrings', label: 'Silver', quantity: 1, unit_price_kobo: 500000, bundle_id: null }] } }, site)!;
  assert.match(e.html, /1 × <b>Starter set<\/b>/);
  assert.match(e.html, /2 × Necklace \(Gold\), 1 × Bracelet/);
  assert.match(e.html, /₦12,000/);
  assert.match(e.html, /Earrings/);
  assert.ok(!/Bundle saving/.test(e.html), 'no saving line when the bundle is shown at its own price');
  assert.match(e.html, /₦17,000/);
});

test('the 7pm email skips quiet days', () => {
  assert.equal(render('daily_summary', { store: { name: 'Ada', slug: 'ada' }, day: '2026-10-25', orders: 0, sales_kobo: 0, to_send: 0, low: 0, waiting: 0 }, site), null);
  assert.ok(render('daily_summary', { store: { name: 'Ada', slug: 'ada' }, day: '2026-10-25', orders: 2, sales_kobo: 900000, to_send: 1, low: 0, waiting: 0 }, site));
});

test('payout emails: admins get the request, owners hear when it is sent, declined, or the bank changes', () => {
  const ask = render('payout_requested', { store_name: 'Ada <Beads>', reference: 'PAY-1', amount_kobo: 1000000, bank: 'GTBank', account_name: 'Ada Beads Ltd' }, site)!;
  assert.equal(ask.subject, 'Withdrawal to send: ₦10,000 for Ada <Beads>');
  assert.match(ask.html, /Ada &lt;Beads&gt;/);
  assert.match(ask.html, /\/admin\/payouts/);
  const sent = render('payout_sent', { store_name: 'Ada', reference: 'PAY-1', amount_kobo: 1000000, bank: 'GTBank', last4: '6789', transfer_ref: 'GTB-778899' }, site)!;
  assert.match(sent.subject, /₦10,000 is on its way/);
  assert.match(sent.html, /GTBank ••••6789/);
  assert.match(sent.html, /GTB-778899/);
  const no = render('payout_declined', { store_name: 'Ada', reference: 'PAY-2', amount_kobo: 450000, note: 'Name does not match' }, site)!;
  assert.match(no.html, /still in your balance/);
  assert.match(no.html, /Name does not match/);
  const changed = render('payout_bank_changed', { store_name: 'Ada', bank: 'Opay', last4: '1234', account_name: 'Ada', ready_at: '2026-10-28T10:00:00Z', first: false }, site)!;
  assert.equal(changed.subject, 'The bank account on Ada was changed');
  assert.match(changed.html, /Was this not you\?/);
  assert.equal(render('payout_bank_changed', { store_name: 'Ada', first: true }, site)!.subject, 'Bank account added to Ada');
  const digest = render('admin_digest', { day: '2026-10-26', payouts_waiting: 2, payouts_waiting_kobo: 1500000 }, site)!;
  assert.match(digest.html, /Withdrawals to send:<\/b> 2 \(₦15,000\)/);
});

test('tester feedback email for founders: how it felt, the page, escaped words', () => {
  const e = render('tester_feedback', { tester: 'Ada Obi', felt: 'confusing', page: '/app/products', doing: 'Adding a product', message: '<b>Where</b> is colour?' }, site)!;
  assert.match(e.subject, /Tester feedback from Ada Obi: Confusing/);
  assert.match(e.html, /\/app\/products/);
  assert.match(e.html, /&lt;b&gt;Where/);
  assert.match(e.html, /\/admin\/testers/);
});

test('test addresses are never sent to', () => {
  for (const e of ['kemi@example.com', 'a@shop.example.org', 'x@woriki.test', 'b@foo.invalid', 'no-at-sign', 'c@localhost']) assert.equal(undeliverable(e), true, e);
  for (const e of ['ada@gmail.com', 'boss@odgrande.com.ng', 'me@examples.com', 'sales@testing.ng']) assert.equal(undeliverable(e), false, e);
});

test('new sign-in: device, Lagos time, what to do, and the device name is escaped', () => {
  const e = render('new_sign_in', { device: 'Chrome on <Android>', ip: '102.89.x.x', signed_in_at: '2026-10-31T09:42:00Z' }, 'https://woriki.app')!;
  assert.match(e.subject, /New sign-in/);
  assert.match(e.html, /Chrome on &lt;Android&gt;/);
  assert.match(e.html, /10:42/);
  assert.match(e.html, /Sign out everywhere else/);
  assert.match(e.html, /app\/settings#security/);
  // Found by Woriki's own job: a raw browser string becomes a plain name.
  const raw = render('new_sign_in', { device: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrom' }, 'https://woriki.app')!;
  assert.match(raw.subject, /: Chrome on Android$/);
  assert.doesNotMatch(raw.html, /Mozilla/);
  const iphone = render('new_sign_in', { device: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gec' }, 'https://woriki.app')!;
  assert.match(iphone.subject, /: a browser on iPhone$/);
});

test('automation emails: unpaid reminder, review request, cart reminder, price list, monthly records, and the 7pm email with profit and money owed', () => {
  const site = 'https://woriki.app';
  const unpaid = render('unpaid_reminder', { reference: 'WRK-1A2B', tracking_token: 'tok', store_name: 'Mama Bisi Beads', total_kobo: 900000, buyer: 'Ada Obi', hold_expires_at: '2026-11-03T17:00:00Z' }, site)!;
  assert.match(unpaid.subject, /waiting for you/);
  assert.match(unpaid.html, /Hi Ada/);
  assert.match(unpaid.html, /https:\/\/woriki\.app\/t\/tok/);
  assert.match(unpaid.html, /never asks you to pay into any other account/);
  assert.equal(render('unpaid_reminder', { store_name: 'X' }, site), null, 'no order, no email');
  const review = render('review_request', { reference: 'WRK-1A2B', tracking_token: 'tok', store_name: 'Mama Bisi Beads', buyer: 'Ada' }, site)!;
  assert.match(review.html, /\/t\/tok#review/);
  const cart = render('cart_reminder', { slug: 'mama-bisi', store_name: 'Mama Bisi Beads', pieces: 2, total_kobo: 900000 }, site)!;
  assert.equal(cart.subject, 'You left 2 items at Mama Bisi Beads');
  assert.match(cart.html, /\/s\/mama-bisi\/checkout/);
  assert.match(render('price_list_ready', { store_name: 'Mama Bisi Beads', day: '2026-11-03' }, site)!.html, /\/app\/price-list/);
  assert.match(render('monthly_records', { store_name: 'Mama Bisi Beads', month: '2026-10' }, site)!.subject, /October 2026/);
  const daily = render('daily_summary', { day: '2026-11-03', orders: 3, sales_kobo: 2000000, profit_kobo: 600000, covered_kobo: 1500000, owed_kobo: 1800000, overdue: 1, running_out: 2, to_send: 1, low: 0, waiting: 0 }, site)!;
  assert.match(daily.html, /Profit today: <b>₦6,000<\/b>/);
  assert.match(daily.html, /on ₦15,000 of sales with a cost price/);
  assert.match(daily.html, /Buyers owe you: <b>₦18,000<\/b>/);
  assert.match(daily.html, /Running out within a week: <b>2<\/b> items/);
  // A day with only money owed still sends; profit stays out when nothing has a cost price.
  const quiet = render('daily_summary', { orders: 0, sales_kobo: 0, overdue: 1, owed_kobo: 500000 }, site)!;
  assert.doesNotMatch(quiet.html, /Profit today/);
  assert.match(render('invoice_sent', { number: 'INV-0007', link: 'https://woriki.app/i/abc', store_name: 'Mama Bisi Beads', total_kobo: 1800000, credit: true }, site)!.subject, /Goods on credit from Mama Bisi Beads/);
});

test('health alerts name what failed and since when; the digest says how the last 24 hours went', () => {
  const site = 'https://woriki.app';
  const down = render('health_alert', { down: [{ key: 'bachs', note: 'Answered 502', since: '2026-11-07T09:00:00Z' }], up: [] } as never, site)!;
  assert.equal(down.subject, 'Woriki problem: Bachs (payments)');
  assert.match(down.html, /Answered 502/);
  assert.match(down.html, /10:00/);
  const up = render('health_alert', { down: [], up: [{ key: 'emails', note: 'Queue moving' }] } as never, site)!;
  assert.equal(up.subject, 'Woriki fixed: Email queue');
  const digest = render('admin_digest', { day: '2026-11-07', health: { rounds: 96, good: 95, failing_now: ['shipbubble'] } } as never, site)!;
  assert.match(digest.html, /95 of 96 rounds all green/);
  assert.match(digest.html, /failing now: Shipbubble \(couriers\)/);
});

test('account emails end with where to get help; buyers keep the store footer', () => {
  const site = 'https://woriki.app';
  const alert = render('new_sign_in', { device: 'Chrome on Android', ip: '197.211.53.92' } as never, site)!;
  assert.match(alert.html, /Need help, or think someone is in your account\?/);
  assert.match(alert.html, /support@woriki\.app/);
  assert.doesNotMatch(alert.html, /Sell online too/);
  assert.doesNotMatch(alert.html, /Refunds &amp; returns/);
  const order = { reference: 'WRK-1A2B3C4D', tracking_token: 'tok', subtotal_kobo: 500000, channel: 'web', items: [] };
  const buyer = render('order_update', { order, status: 'dispatched', store: { name: 'Mama Bisi', slug: 'mama-bisi' } } as never, site)!;
  assert.match(buyer.html, /Sell online too/);
});

test('a buyer saying "I have paid" asks the store to check its bank app, never marks anything paid', async () => {
  const { pushMessage } = await import('./push.ts');
  const e = render('buyer_says_paid', { reference: 'WRK-AB12', amount_kobo: 15_000_000, buyer_name: 'Chidi', store: { name: 'Ada Beads', slug: 'ada' } }, 'https://woriki.app')!;
  assert.match(e.subject, /Chidi says they paid ₦150,000/);
  assert.match(e.html, /bank app/);
  const p = pushMessage('buyer_says_paid', { reference: 'WRK-AB12', amount_kobo: 15_000_000, buyer_name: 'Chidi' }, 'https://woriki.app')!;
  assert.equal(p.url, 'https://woriki.app/app/alert');
});

test('goods sent on credit: the buyer email has the driver and the note', () => {
  const e = render('goods_sent', { number: 'INV-0004', link: 'https://woriki.app/i/abc', store_name: 'Ada Beads', buyer: 'Bisi', courier: 'Bus park driver', driver_phone: '08031234567', note: 'White Sienna, plate ABC-123' }, 'https://woriki.app')!;
  assert.match(e.html, /08031234567/); assert.match(e.html, /White Sienna/);
  const d = render('order_update', { status: 'dispatched', courier: 'Own rider', note: 'Driver Musa', driver_phone: '0803', photo: true,
    order: { reference: 'WRK-1', tracking_token: 't', subtotal_kobo: 1, channel: 'web', items: [] }, customer: { name: 'Bisi', business: null, phone: '1' }, store: { name: 'Ada', slug: 'ada' } }, 'https://woriki.app')!;
  assert.match(d.html, /Driver Musa/); assert.match(d.html, /photo of the waybill/);
});

test('seller emails for WhatsApp orders carry the money check', () => {
  const e = render('new_order', { direct: true, order: { reference: 'WRK-1', tracking_token: 't', subtotal_kobo: 100, channel: 'whatsapp', items: [] }, customer: { name: 'Bisi', business: null, phone: '1' }, store: { name: 'Ada', slug: 'ada' } }, 'https://woriki.app')!;
  assert.match(e.html, /bank app before you mark it sent/);
});
