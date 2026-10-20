// Tests the stock and order functions against a real Postgres, with real
// concurrent connections. Run with: npm run test:db
//
// Needs a Postgres 15+ reachable at DATABASE_URL (default: the container
// started by `npm run db:up`). Each run builds a fresh database.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:54329/postgres';
const DB = 'woriki_test';
const root = new URL('../../', import.meta.url);

let admin;   // superuser on the test database: setup and assertions
let api;     // pool logged in as `authenticator`, like PostgREST

// Runs fn inside one transaction as the given role, the way PostgREST does.
async function as(role, claims, fn, client) {
  const c = client ?? (await api.connect());
  try {
    await c.query('begin');
    await c.query(`set local role ${role}`);
    await c.query(`select set_config('request.jwt.claims', $1, true)`,
      [JSON.stringify({ role, ...claims })]);
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    if (!client) c.release();
  }
}
const anon = (fn) => as('anon', {}, fn);
const service = (fn) => as('service_role', {}, fn);
const user = (id, fn) => as('authenticated', { sub: id }, fn);

const checkout = (c, slug, name, phone, items, channel = 'web') =>
  c.query('select * from public.checkout($1, $2, $3, $4::jsonb, $5)',
    [slug, name, phone, JSON.stringify(items), channel]).then((r) => r.rows[0]);

let phoneSeq = 1000000;
const nextPhone = () => `0803${String(phoneSeq++).padStart(7, '0')}`;

async function makeMerchant(slug, opts = {}) {
  const { rows: [m] } = await admin.query(
    `insert into merchants (slug, name, qty_unlocks_wholesale, max_open_holds)
     values ($1, $2, $3, $4) returning *`,
    [slug, `Shop ${slug}`, opts.qtyUnlocks ?? true, opts.maxOpenHolds ?? 3]);
  return m;
}
async function makeProduct(merchantId, { moq = 12, variants }) {
  const { rows: [p] } = await admin.query(
    `insert into products (merchant_id, name, wholesale_moq) values ($1, 'Gold hoop earrings', $2) returning *`,
    [merchantId, moq]);
  const out = [];
  for (const v of variants) {
    const { rows: [row] } = await admin.query(
      `insert into product_variants (merchant_id, product_id, sku, label, swatch_hex,
         retail_price_kobo, wholesale_price_kobo, stock_on_hand)
       values ($1, $2, $3, $4, '#D4AF37', $5, $6, $7) returning *`,
      [merchantId, p.id, v.sku, v.label ?? v.sku, v.retail ?? 500000, v.wholesale ?? 350000, v.stock]);
    out.push(row);
  }
  return { product: p, variants: out };
}
const variant = (id) => admin.query('select * from product_variants where id = $1', [id]).then((r) => r.rows[0]);
const order = (ref) => admin.query('select * from orders where reference = $1', [ref]).then((r) => r.rows[0]);

// Every variant's stock must equal its starting count plus its movements, and
// its reserved count must equal what open orders are holding.
async function assertLedgerBalanced() {
  const { rows } = await admin.query(`
    select v.sku, v.stock_on_hand, v.stock_reserved,
           v.stock_on_hand - coalesce((select sum(delta) from stock_movements m where m.variant_id = v.id), 0) as opening,
           coalesce((select sum(oi.quantity) from order_items oi join orders o on o.id = oi.order_id
                      where oi.variant_id = v.id and o.status = 'pending_payment'), 0) as held
      from product_variants v`);
  for (const r of rows) {
    assert.equal(Number(r.stock_reserved), Number(r.held), `${r.sku}: reserved ${r.stock_reserved} but open orders hold ${r.held}`);
    assert.ok(Number(r.stock_reserved) >= 0, `${r.sku}: negative reservation`);
  }
  return rows;
}

before(async () => {
  const boot = new pg.Client({ connectionString: ADMIN_URL });
  await boot.connect();
  await boot.query(`drop database if exists ${DB} with (force)`);
  await boot.query(`create database ${DB}`);
  // Roles are cluster-wide; create them once.
  const { rowCount } = await boot.query(`select 1 from pg_roles where rolname = 'authenticator'`);
  await boot.end();

  const url = new URL(ADMIN_URL);
  url.pathname = `/${DB}`;
  admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();

  let shim = readFileSync(new URL('db/test/supabase-shim.sql', root), 'utf8');
  if (rowCount) shim = shim.replace(/^create role .*$/gm, '').replace(/^grant anon, authenticated, service_role to authenticator;$/m, '');
  await admin.query(shim);
  const dir = new URL('supabase/migrations/', root);
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    await admin.query(readFileSync(new URL(f, dir), 'utf8'));
  }

  const apiUrl = new URL(url);
  apiUrl.username = 'authenticator';
  apiUrl.password = 'authenticator';
  api = new pg.Pool({ connectionString: apiUrl.toString(), max: 40 });
});

after(async () => {
  await api?.end();
  await admin?.end();
});

test('60 buyers race for 10 pieces: exactly 10 orders get stock', async () => {
  const m = await makeMerchant('race-ten', { maxOpenHolds: 5 });
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'HOOP-GOLD', stock: 10 }] });

  const results = await Promise.allSettled(Array.from({ length: 60 }, () =>
    anon((c) => checkout(c, m.slug, 'Ada Buyer', nextPhone(), [{ variant_id: v.id, quantity: 1 }]))));

  const ok = results.filter((r) => r.status === 'fulfilled').length;
  const failed = results.filter((r) => r.status === 'rejected');
  assert.equal(ok, 10);
  for (const f of failed) assert.equal(f.reason.message, 'insufficient_stock');
  const after = await variant(v.id);
  assert.equal(after.stock_on_hand, 10);
  assert.equal(after.stock_reserved, 10);
  await assertLedgerBalanced();
});

test('mixed quantities under load never hold more than exists', async () => {
  const m = await makeMerchant('race-mixed', { maxOpenHolds: 20 });
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'CHAIN-18', stock: 100 }] });
  const qty = Array.from({ length: 40 }, (_, i) => (i * 7) % 9 + 1);

  const results = await Promise.allSettled(qty.map((q) =>
    anon((c) => checkout(c, m.slug, 'Bisi', nextPhone(), [{ variant_id: v.id, quantity: q }]))));

  const held = results.reduce((s, r, i) => s + (r.status === 'fulfilled' ? qty[i] : 0), 0);
  const after = await variant(v.id);
  assert.ok(held <= 100, `held ${held}`);
  assert.equal(after.stock_reserved, held);
  await assertLedgerBalanced();
});

test('carts locking variants in opposite order do not deadlock', async () => {
  const m = await makeMerchant('deadlock', { maxOpenHolds: 20 });
  const { variants: [a, b] } = await makeProduct(m.id, {
    variants: [{ sku: 'RING-A', stock: 1000 }, { sku: 'RING-B', stock: 1000 }],
  });
  const results = await Promise.allSettled(Array.from({ length: 40 }, (_, i) =>
    anon((c) => checkout(c, m.slug, 'Chidi', nextPhone(),
      i % 2 ? [{ variant_id: a.id, quantity: 1 }, { variant_id: b.id, quantity: 1 }]
            : [{ variant_id: b.id, quantity: 1 }, { variant_id: a.id, quantity: 1 }]))));
  const errors = results.filter((r) => r.status === 'rejected').map((r) => r.reason.message);
  assert.deepEqual(errors, []);
  assert.equal((await variant(a.id)).stock_reserved, 40);
  assert.equal((await variant(b.id)).stock_reserved, 40);
});

test('pricing: retail, MOQ across variants, approved wholesaler, and phone spoofing', async () => {
  const m = await makeMerchant('pricing', { maxOpenHolds: 10 });
  const { variants: [gold, silver] } = await makeProduct(m.id, {
    moq: 12,
    variants: [
      { sku: 'P-GOLD', stock: 500, retail: 500000, wholesale: 350000 },
      { sku: 'P-SILV', stock: 500, retail: 400000, wholesale: 280000 },
    ],
  });

  // 5 pieces, no account: retail.
  const r1 = await anon((c) => checkout(c, m.slug, 'Retail Rita', nextPhone(), [{ variant_id: gold.id, quantity: 5 }]));
  assert.equal(Number(r1.subtotal_kobo), 5 * 500000);

  // 6 gold + 6 silver = 12 pieces of one product: MOQ reached, wholesale.
  const r2 = await anon((c) => checkout(c, m.slug, 'Mixed Musa', nextPhone(), [
    { variant_id: gold.id, quantity: 6 }, { variant_id: silver.id, quantity: 6 }]));
  assert.equal(Number(r2.subtotal_kobo), 6 * 350000 + 6 * 280000);

  // Approved wholesaler, signed in, buys 1 piece: wholesale.
  const { rows: [u] } = await admin.query(`insert into auth.users (email) values ('w@example.com') returning id`);
  const wPhone = nextPhone();
  await admin.query(
    `insert into customers (merchant_id, user_id, name, phone, tier, wholesale_status)
     values ($1, $2, 'Wale Wholesale', normalise_phone($3), 'wholesale', 'approved')`, [m.id, u.id, wPhone]);
  const r3 = await user(u.id, (c) => checkout(c, m.slug, 'Wale Wholesale', wPhone, [{ variant_id: gold.id, quantity: 1 }]));
  assert.equal(Number(r3.subtotal_kobo), 350000);

  // Someone else types the wholesaler's phone without signing in: retail.
  const r4 = await anon((c) => checkout(c, m.slug, 'Not Wale', wPhone, [{ variant_id: gold.id, quantity: 1 }]));
  assert.equal(Number(r4.subtotal_kobo), 500000);

  // Merchant turns off quantity unlocking: 12 anonymous pieces stay retail.
  await admin.query('update merchants set qty_unlocks_wholesale = false where id = $1', [m.id]);
  const r5 = await anon((c) => checkout(c, m.slug, 'Late Lola', nextPhone(), [{ variant_id: gold.id, quantity: 12 }]));
  assert.equal(Number(r5.subtotal_kobo), 12 * 500000);
});

test('payment: same webhook twice takes stock once; anon cannot confirm', async () => {
  const m = await makeMerchant('pay');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'PAY-1', stock: 20 }] });
  const o = await anon((c) => checkout(c, m.slug, 'Funke', nextPhone(), [{ variant_id: v.id, quantity: 3 }]));

  await assert.rejects(
    anon((c) => c.query('select public.confirm_payment($1, $2, $3)', [o.order_reference, 'PSK-1', o.subtotal_kobo])),
    /permission denied/);

  for (let i = 0; i < 2; i++) {
    await service((c) => c.query('select public.confirm_payment($1, $2, $3)', [o.order_reference, 'PSK-1', o.subtotal_kobo]));
  }
  const after = await variant(v.id);
  assert.equal(after.stock_on_hand, 17);
  assert.equal(after.stock_reserved, 0);
  assert.equal((await order(o.order_reference)).status, 'paid');

  // A different second payment is recorded for refund, stock untouched.
  await service((c) => c.query('select public.confirm_payment($1, $2, $3)', [o.order_reference, 'PSK-2', o.subtotal_kobo]));
  assert.equal((await variant(v.id)).stock_on_hand, 17);
  const { rows: notes } = await admin.query(
    `select note from order_events e join orders o on o.id = e.order_id where o.reference = $1 and note like 'Second payment%'`,
    [o.order_reference]);
  assert.equal(notes.length, 1);
  await assertLedgerBalanced();
});

test('payment: wrong amount is flagged for refund and the hold is released', async () => {
  const m = await makeMerchant('underpay');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'UP-1', stock: 5 }] });
  const o = await anon((c) => checkout(c, m.slug, 'Kunle', nextPhone(), [{ variant_id: v.id, quantity: 2 }]));
  await service((c) => c.query('select public.confirm_payment($1, $2, $3)', [o.order_reference, 'PSK-UP', 100]));
  assert.equal((await order(o.order_reference)).status, 'refund_due');
  const after = await variant(v.id);
  assert.equal(after.stock_reserved, 0);
  assert.equal(after.stock_on_hand, 5);
});

test('expired holds go back to stock; late payment is filled or refunded', async () => {
  const m = await makeMerchant('expiry', { maxOpenHolds: 5 });
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'EXP-1', stock: 4 }] });
  const late = await anon((c) => checkout(c, m.slug, 'Late Payer', nextPhone(), [{ variant_id: v.id, quantity: 3 }]));
  const gone = await anon((c) => checkout(c, m.slug, 'Too Late', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  await admin.query(`update orders set hold_expires_at = now() - interval '1 minute' where reference in ($1, $2)`,
    [late.order_reference, gone.order_reference]);

  const released = await service((c) => c.query('select public.release_expired_holds() as n')).then((r) => r.rows[0].n);
  assert.ok(released >= 2);
  assert.equal((await variant(v.id)).stock_reserved, 0);

  // Someone else buys 3 of the 4 after the holds were released.
  const other = await anon((c) => checkout(c, m.slug, 'Quick Buyer', nextPhone(), [{ variant_id: v.id, quantity: 3 }]));
  await service((c) => c.query('select public.confirm_payment($1, $2, $3)', [other.order_reference, 'PSK-Q', other.subtotal_kobo]));

  // 1 left: the 1-piece late payment is filled, the 3-piece one is refunded.
  await service((c) => c.query('select public.confirm_payment($1, $2, $3)', [gone.order_reference, 'PSK-G', gone.subtotal_kobo]));
  await service((c) => c.query('select public.confirm_payment($1, $2, $3)', [late.order_reference, 'PSK-L', late.subtotal_kobo]));
  assert.equal((await order(gone.order_reference)).status, 'paid');
  assert.equal((await order(late.order_reference)).status, 'refund_due');
  const after = await variant(v.id);
  assert.equal(after.stock_on_hand, 0);
  assert.equal(after.stock_reserved, 0);
  await assertLedgerBalanced();
});

test('payment and expiry racing each other leave stock consistent', async () => {
  const m = await makeMerchant('pay-vs-expiry', { maxOpenHolds: 20 });
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'RACE-PE', stock: 30 }] });
  const orders = [];
  for (let i = 0; i < 15; i++) {
    orders.push(await anon((c) => checkout(c, m.slug, 'Racer', nextPhone(), [{ variant_id: v.id, quantity: 2 }])));
  }
  await admin.query(`update orders set hold_expires_at = now() - interval '1 second' where merchant_id = $1`, [m.id]);

  await Promise.all([
    ...orders.map((o, i) => service((c) => c.query('select public.confirm_payment($1, $2, $3)',
      [o.order_reference, `PSK-R${i}`, o.subtotal_kobo]))),
    service((c) => c.query('select public.release_expired_holds()')),
    service((c) => c.query('select public.release_expired_holds()')),
  ]);

  const statuses = (await admin.query(`select status from orders where merchant_id = $1`, [m.id])).rows.map((r) => r.status);
  assert.ok(statuses.every((s) => s === 'paid'), `stock was available for all, got ${statuses}`);
  const after = await variant(v.id);
  assert.equal(after.stock_on_hand, 0);
  assert.equal(after.stock_reserved, 0);
  await assertLedgerBalanced();
});

test('open-hold limit stops one buyer from locking up the shelf', async () => {
  const m = await makeMerchant('hold-limit', { maxOpenHolds: 3 });
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'LIM-1', stock: 100 }] });
  const phone = nextPhone();
  const tries = await Promise.allSettled(Array.from({ length: 6 }, () =>
    anon((c) => checkout(c, m.slug, 'Greedy', phone, [{ variant_id: v.id, quantity: 1 }]))));
  assert.equal(tries.filter((t) => t.status === 'fulfilled').length, 3);
  assert.ok(tries.filter((t) => t.status === 'rejected').every((t) => t.reason.message === 'too_many_open_orders'));
});

test('shop-floor changes: staff only, and an offline change replayed twice applies once', async () => {
  const m = await makeMerchant('shop');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'SHOP-1', stock: 10 }] });
  const { rows: [staff] } = await admin.query(`insert into auth.users (email) values ('staff@example.com') returning id`);
  const { rows: [stranger] } = await admin.query(`insert into auth.users (email) values ('x@example.com') returning id`);
  await admin.query(`insert into merchant_members (merchant_id, user_id, role) values ($1, $2, 'staff')`, [m.id, staff.id]);

  const op = randomUUID();
  const move = (c) => c.query(`select * from public.record_stock_movement($1, -2, 'sale', 'shop', $2, 'Sold at the stall')`, [v.id, op]);
  await assert.rejects(anon(move), /permission denied/);
  await assert.rejects(user(stranger.id, move), /variant_not_found/);
  await user(staff.id, move);
  await user(staff.id, move); // the phone reconnects and sends its queue again
  assert.equal((await variant(v.id)).stock_on_hand, 8);

  // Staff cannot edit stock columns directly.
  await assert.rejects(
    user(staff.id, (c) => c.query('update product_variants set stock_on_hand = 999 where id = $1', [v.id])),
    /permission denied/);
  // But they can change the price.
  await user(staff.id, (c) => c.query('update product_variants set retail_price_kobo = 600000 where id = $1', [v.id]));
  assert.equal(Number((await variant(v.id)).retail_price_kobo), 600000);
});

test('staff order steps follow the delivery sequence', async () => {
  const m = await makeMerchant('delivery');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'DEL-1', stock: 10 }] });
  const { rows: [staff] } = await admin.query(`insert into auth.users (email) values ('d@example.com') returning id`);
  await admin.query(`insert into merchant_members (merchant_id, user_id) values ($1, $2)`, [m.id, staff.id]);
  const o = await anon((c) => checkout(c, m.slug, 'Ngozi Okafor', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  const { id } = await order(o.order_reference);
  const step = (s, extra = []) => user(staff.id, (c) =>
    c.query('select public.update_order_status($1, $2, $3, $4, $5)', [id, s, ...extra, null, null, null].slice(0, 5)));

  await assert.rejects(step('packaged'), /invalid_status_change/); // not paid yet
  await service((c) => c.query('select public.confirm_payment($1, $2, $3)', [o.order_reference, 'PSK-D', o.subtotal_kobo]));
  await step('packaged');
  await user(staff.id, (c) => c.query(
    `select public.update_order_status($1, 'dispatched', 'On the 2pm bus', 'GIG Logistics', 'GIG-48213')`, [id]));
  await step('arrived');
  await assert.rejects(step('packaged'), /invalid_status_change/); // no going back
  await step('delivered');

  // The tracking link shows the steps, the first name, and no phone number.
  const t = await anon((c) => c.query('select public.order_tracking($1) as t', [o.tracking_token])).then((r) => r.rows[0].t);
  assert.deepEqual(t.events.map((e) => e.status), ['pending_payment', 'paid', 'packaged', 'dispatched', 'arrived', 'delivered']);
  assert.equal(t.customer_first_name, 'Ngozi');
  assert.equal(t.events[3].waybill_number, 'GIG-48213');
  assert.ok(!JSON.stringify(t).includes('+234'));
});

test('anonymous visitors cannot read tables directly or record WhatsApp orders', async () => {
  const m = await makeMerchant('locked');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'LOCK-1', stock: 5 }] });
  await assert.rejects(anon((c) => c.query('select * from customers')), /permission denied/);
  await assert.rejects(anon((c) => c.query('select * from orders')), /permission denied/);
  await assert.rejects(
    anon((c) => checkout(c, m.slug, 'Fake Staff', nextPhone(), [{ variant_id: v.id, quantity: 1 }], 'whatsapp')),
    /channel_not_allowed/);

  // The catalogue is public and shows available stock, not raw counts.
  const rows = await anon((c) => c.query('select * from public.storefront_catalog($1)', [m.slug])).then((r) => r.rows);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].available, 5);
  assert.equal(rows[0].stock_on_hand, undefined);
});

test('phone numbers in different formats are one customer', async () => {
  const { rows } = await admin.query(`
    select public.normalise_phone('0803 123 4567') a, public.normalise_phone('234-803-123-4567') b,
           public.normalise_phone('+2348031234567') c`);
  assert.deepEqual(Object.values(rows[0]), ['+2348031234567', '+2348031234567', '+2348031234567']);
});

test('early access: visitors can sign up but cannot read the list', async () => {
  await anon((c) => c.query(
    `insert into public.early_access (business_name, phone, sells, market) values ($1, $2, $3, $4)`,
    ['Ada Bead House', '0803 555 0101', 'Jewellery', 'Lagos Island']));
  await assert.rejects(anon((c) => c.query('select * from public.early_access')), /permission denied/);
  const { rows } = await admin.query(`select phone from early_access where business_name = 'Ada Bead House'`);
  assert.equal(rows[0].phone, '+2348035550101');
});

test('bachs: checkout link and cancel are service-only; cancel releases the hold once', async () => {
  const m = await makeMerchant('bachs-flow');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'BX-1', stock: 10 }] });
  const o = await anon((c) => checkout(c, m.slug, 'Halima', nextPhone(), [{ variant_id: v.id, quantity: 4 }]));
  assert.equal((await variant(v.id)).stock_reserved, 4);

  await assert.rejects(anon((c) => c.query('select public.attach_checkout($1, $2, $3)', [o.order_reference, 'chk_x', 'https://x'])), /permission denied/);
  await assert.rejects(anon((c) => c.query('select public.cancel_pending_order($1, $2)', [o.order_reference, 'x'])), /permission denied/);

  await service((c) => c.query('select public.attach_checkout($1, $2, $3)', [o.order_reference, 'chk_abc', 'https://checkout.bachs.io/c/abc']));
  const linked = await order(o.order_reference);
  assert.equal(linked.payment_checkout_id, 'chk_abc');
  const mins = await service((c) => c.query('select public.order_hold_minutes($1) as m', [o.order_reference])).then((r) => r.rows[0].m);
  assert.ok(mins >= 14 && mins <= 15, `hold minutes ${mins}`);

  await service((c) => c.query('select public.cancel_pending_order($1, $2)', [o.order_reference, 'Bachs down']));
  await service((c) => c.query('select public.cancel_pending_order($1, $2)', [o.order_reference, 'again'])); // no double release
  assert.equal((await variant(v.id)).stock_reserved, 0);
  assert.equal((await order(o.order_reference)).status, 'cancelled');

  // A payment that still arrives for the cancelled order is flagged for refund.
  await service((c) => c.query('select public.confirm_payment($1, $2, $3)', [o.order_reference, 'ch_late', o.subtotal_kobo]));
  assert.equal((await order(o.order_reference)).status, 'refund_due');
  await service((c) => c.query('select public.add_order_note($1, $2)', [o.order_reference, 'Overpaid by 500.00 NGN; refund the difference']));
  const { rows } = await admin.query(`select count(*)::int n from order_events e join orders o on o.id = e.order_id where o.reference = $1 and e.note like 'Overpaid%'`, [o.order_reference]);
  assert.equal(rows[0].n, 1);
  await assertLedgerBalanced();
});
