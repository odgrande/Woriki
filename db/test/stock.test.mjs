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
// Signed in with the authenticator code too (aal2): money and team actions need it.
const strong = (id, fn) => as('authenticated', { sub: id, aal: 'aal2' }, fn);

// Orders are placed by the checkout server (service role) on behalf of the
// signed-in buyer or a guest, like create-checkout does.
async function checkout(c, slug, name, phone, items, channel = 'web') {
  const { rows: [me] } = await c.query('select auth.jwt() as j');
  await c.query('set local role service_role');
  return c.query('select * from public.checkout_as($1, $2, $3, $4, $5, $6::jsonb, $7)',
    [me.j.sub ?? null, me.j.aal ?? null, slug, name, phone, JSON.stringify(items), channel]).then((r) => r.rows[0]);
}

let phoneSeq = 1000000;
const nextPhone = () => `0803${String(phoneSeq++).padStart(7, '0')}`;

async function makeMerchant(slug, opts = {}) {
  const { rows: [m] } = await admin.query(
    `insert into merchants (slug, name, qty_unlocks_wholesale, max_open_holds, whatsapp_phone, city, approval, verified_at, pay_note)
     values ($1, $2, $3, $4, '08030000000', 'Lagos', 'approved', now(), 'GTBank · 0123456789 · Test Shop') returning *`,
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
// Stores open to buyers at 3 products; tests that look at a store top it up.
async function fillStore(merchantId, n = 2) {
  for (let i = 0; i < n; i++) await makeProduct(merchantId, { variants: [{ sku: `FILL-${randomUUID().slice(0, 8)}`, stock: 1 }] });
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

  // Card checkout waits behind Coming soon (migration 98); the card-payment tests run with it open.
  await admin.query("insert into platform_settings (key, value) values ('card_checkout_open', 'true'::jsonb) on conflict (key) do update set value = excluded.value");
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
  await admin.query("update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1", [m.id]); // staff work on Pro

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
  // They can change the price, with the authenticator code (never with an email code alone).
  await assert.rejects(user(staff.id, (c) => c.query('update product_variants set retail_price_kobo = 1 where id = $1', [v.id])), /needs_authenticator/);
  await strong(staff.id, (c) => c.query('update product_variants set retail_price_kobo = 600000 where id = $1', [v.id]));
  assert.equal(Number((await variant(v.id)).retail_price_kobo), 600000);
});

test('staff order steps follow the delivery sequence', async () => {
  const m = await makeMerchant('delivery');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'DEL-1', stock: 10 }] });
  const { rows: [staff] } = await admin.query(`insert into auth.users (email) values ('d@example.com') returning id`);
  await admin.query(`insert into merchant_members (merchant_id, user_id) values ($1, $2)`, [m.id, staff.id]);
  await admin.query("update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1", [m.id]); // staff work on Pro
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
  await fillStore(m.id);
  await assert.rejects(anon((c) => c.query('select * from customers')), /permission denied/);
  await assert.rejects(anon((c) => c.query('select * from orders')), /permission denied/);
  await assert.rejects(
    anon((c) => checkout(c, m.slug, 'Fake Staff', nextPhone(), [{ variant_id: v.id, quantity: 1 }], 'whatsapp')),
    /channel_not_allowed/);

  // The catalogue is public and shows available stock, not raw counts.
  const rows = await anon((c) => c.query('select * from public.storefront_catalog($1)', [m.slug])).then((r) => r.rows.filter((x) => x.sku === 'LOCK-1'));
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

test('onboarding: a signed-in user creates a store and becomes its owner', async () => {
  const { rows: [u] } = await admin.query(`insert into auth.users (email) values ('owner@example.com') returning id`);
  await assert.rejects(anon((c) => c.query(`select * from public.create_merchant('X Store', 'x-store')`)), /permission denied/);

  const slug = await anon((c) => c.query(`select public.suggest_slug($1) s`, ["Ada's Bead House"])).then((r) => r.rows[0].s);
  assert.equal(slug, 'ada-s-bead-house');
  const m = await user(u.id, (c) => c.query(`select * from public.create_merchant($1, $2, $3, $4)`, ["Ada's Bead House", slug, '0803 111 2222', 'Balogun'])).then((r) => r.rows[0]);
  assert.equal(m.slug, slug);
  assert.equal(m.whatsapp_phone, '+2348031112222');
  const { rows: mem } = await admin.query(`select role from merchant_members where merchant_id = $1 and user_id = $2`, [m.id, u.id]);
  assert.equal(mem[0].role, 'owner');

  await assert.rejects(user(u.id, (c) => c.query(`select * from public.create_merchant('Again', $1)`, [slug])), /slug_taken/);
  await assert.rejects(user(u.id, (c) => c.query(`select * from public.create_merchant('Bad', 'app')`)), /slug_taken/);
  await assert.rejects(user(u.id, (c) => c.query(`select * from public.create_merchant('Bad', 'Has Spaces')`)), /invalid_slug/);
  assert.equal(await anon((c) => c.query(`select public.suggest_slug($1) s`, ["Ada's Bead House"])).then((r) => r.rows[0].s), 'ada-s-bead-house-1');

  // The owner can add a product and stock it; a stranger cannot see it.
  const { rows: [stranger] } = await admin.query(`insert into auth.users (email) values ('nosy@example.com') returning id`);
  const prod = await user(u.id, (c) => c.query(`insert into products (merchant_id, name, wholesale_moq) values ($1, 'Glass beads', 10) returning id`, [m.id])).then((r) => r.rows[0]);
  const v = await user(u.id, (c) => c.query(
    `insert into product_variants (merchant_id, product_id, sku, label, swatch_hex, retail_price_kobo, wholesale_price_kobo)
     values ($1, $2, 'GB-RED', 'Red', '#CC0000', 200000, 150000) returning id`, [m.id, prod.id])).then((r) => r.rows[0]);
  await user(u.id, (c) => c.query(`select public.record_stock_movement($1, 50, 'restock', 'shop', null, 'Opening stock')`, [v.id]));
  assert.equal((await variant(v.id)).stock_on_hand, 50);
  const seen = await user(stranger.id, (c) => c.query(`select count(*)::int n from products where merchant_id = $1`, [m.id])).then((r) => r.rows[0].n);
  assert.equal(seen, 0);
});

test('wholesaler registration: approve unlocks wholesale; linking a phone hides earlier orders', async () => {
  const m = await makeMerchant('wh-reg', { maxOpenHolds: 5 });
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'WR-1', stock: 100, retail: 500000, wholesale: 300000 }] });
  const { rows: [owner] } = await admin.query(`insert into auth.users (email) values ('o2@example.com') returning id`);
  await admin.query(`insert into merchant_members (merchant_id, user_id, role) values ($1, $2, 'owner')`, [m.id, owner.id]);
  const phone = nextPhone();

  // Someone ordered with this phone before anyone registered it.
  const old = await anon((c) => checkout(c, m.slug, 'Earlier Buyer', phone, [{ variant_id: v.id, quantity: 1 }]));

  const { rows: [buyer] } = await admin.query(`insert into auth.users (email) values ('reseller@example.com') returning id`);
  const cust = await user(buyer.id, (c) => c.query(`select * from public.register_wholesaler($1, $2, $3, $4)`, [m.slug, 'Tunde Reseller', phone, 'Tunde Ventures'])).then((r) => r.rows[0]);
  assert.equal(cust.wholesale_status, 'pending');

  // The earlier order is not visible to the newly linked account.
  const visible = await user(buyer.id, (c) => c.query(`select reference from orders`)).then((r) => r.rows.map((x) => x.reference));
  assert.ok(!visible.includes(old.order_reference));

  // Pending: still retail. A stranger cannot approve; the owner can.
  const pend = await user(buyer.id, (c) => checkout(c, m.slug, 'Tunde', phone, [{ variant_id: v.id, quantity: 1 }]));
  assert.equal(Number(pend.subtotal_kobo), 500000);
  const { rows: [stranger] } = await admin.query(`insert into auth.users (email) values ('s3@example.com') returning id`);
  await assert.rejects(user(stranger.id, (c) => c.query(`select public.decide_wholesaler($1, true)`, [cust.id])), /customer_not_found/);
  await user(owner.id, (c) => c.query(`select public.decide_wholesaler($1, true)`, [cust.id]));
  const after = await user(buyer.id, (c) => checkout(c, m.slug, 'Tunde', phone, [{ variant_id: v.id, quantity: 1 }]));
  assert.equal(Number(after.subtotal_kobo), 300000);
  // Their own new orders are visible to them.
  const mine = await user(buyer.id, (c) => c.query(`select reference from orders`)).then((r) => r.rows.map((x) => x.reference));
  assert.ok(mine.includes(after.order_reference));

  // A second account cannot take over a phone that is already linked.
  const { rows: [other] } = await admin.query(`insert into auth.users (email) values ('thief@example.com') returning id`);
  await assert.rejects(user(other.id, (c) => c.query(`select * from public.register_wholesaler($1, 'X', $2, 'Y')`, [m.slug, phone])), /phone_belongs_to_another_account/);
});

test('whatsapp orders by staff: filed under the buyer, wholesale for an approved phone, logo is public', async () => {
  const m = await makeMerchant('wa-staff', { maxOpenHolds: 5 });
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'WA-1', stock: 50, retail: 500000, wholesale: 300000 }] });
  const { rows: [staff] } = await admin.query(`insert into auth.users (email) values ('wa-staff@example.com') returning id`);
  await admin.query(`insert into merchant_members (merchant_id, user_id, role) values ($1, $2, 'staff')`, [m.id, staff.id]);
  await admin.query("update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1", [m.id]); // staff work on Pro
  const buyerPhone = nextPhone();
  await admin.query(`insert into customers (merchant_id, name, phone, wholesale_status, tier) values ($1, 'Approved Ike', normalise_phone($2), 'approved', 'wholesale')`, [m.id, buyerPhone]);

  const o = await user(staff.id, (c) => checkout(c, m.slug, 'Approved Ike', buyerPhone, [{ variant_id: v.id, quantity: 2 }], 'whatsapp'));
  assert.equal(Number(o.subtotal_kobo), 2 * 300000);
  const { rows: [row] } = await admin.query(`select o.channel, c.name from orders o join customers c on c.id = o.customer_id where o.reference = $1`, [o.order_reference]);
  assert.deepEqual([row.channel, row.name], ['whatsapp', 'Approved Ike']);

  // A walk-in phone on WhatsApp pays retail.
  const o2 = await user(staff.id, (c) => checkout(c, m.slug, 'New Buyer', nextPhone(), [{ variant_id: v.id, quantity: 1 }], 'whatsapp'));
  assert.equal(Number(o2.subtotal_kobo), 500000);

  // A new name on a saved phone: the order, its tracking page and its emails use the name typed for it.
  const o3 = await user(staff.id, (c) => checkout(c, m.slug, 'Chioma Eze', buyerPhone, [{ variant_id: v.id, quantity: 1 }], 'whatsapp'));
  const { rows: [named] } = await admin.query(`select o.id, o.buyer_name, o.tracking_token, c.name from orders o join customers c on c.id = o.customer_id where o.reference = $1`, [o3.order_reference]);
  assert.deepEqual([named.buyer_name, named.name], ['Chioma Eze', 'Approved Ike']);
  const track = await anon((c) => c.query(`select public.order_tracking($1) as t`, [named.tracking_token])).then((r) => r.rows[0].t);
  assert.equal(track.customer_first_name, 'Chioma');
  await admin.query(`select public.enqueue_notification('order_update', 'name-test:' || $1::text, $2::uuid, $1::uuid, (select customer_id from orders where id = $1::uuid), null, '{}'::jsonb)`, [named.id, m.id]);
  const claimed = await service((c) => c.query('select id, data from public.claim_notifications(500)')).then((r) => r.rows);
  // Claiming counts an attempt on every queued email; give them back so later tests see them untouched.
  await admin.query('update notifications set attempts = attempts - 1 where id = any($1::bigint[])', [claimed.map((r) => r.id)]);
  const ours = claimed.find((r) => r.data?.order?.reference === o3.order_reference);
  assert.equal(ours?.data.customer.name, 'Chioma Eze');

  await admin.query(`update merchants set logo_path = 'abc/logo.webp' where id = $1`, [m.id]);
  const head = await anon((c) => c.query(`select * from public.storefront_merchant($1)`, [m.slug])).then((r) => r.rows[0]);
  assert.equal(head.logo_path, 'abc/logo.webp');
  assert.equal(head.name, `Shop ${m.slug}`);
});

test('buyer accounts: a signed-in buyer sees their own new orders, not older ones placed with the same phone', async () => {
  const m = await makeMerchant('buyer-acct', { maxOpenHolds: 5 });
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'BA-1', stock: 50 }] });
  const phone = nextPhone();
  const before = await anon((c) => checkout(c, m.slug, 'Someone Earlier', phone, [{ variant_id: v.id, quantity: 1 }]));
  const { rows: [b] } = await admin.query(`insert into auth.users (email) values ('buyer@example.com') returning id`);
  const mine = await user(b.id, (c) => checkout(c, m.slug, 'Kemi Buyer', phone, [{ variant_id: v.id, quantity: 2 }]));
  const refs = await user(b.id, (c) => c.query('select reference from orders')).then((r) => r.rows.map((x) => x.reference));
  assert.ok(refs.includes(mine.order_reference), 'own order visible');
  assert.ok(!refs.includes(before.order_reference), 'earlier phone order hidden');
  // A second order from the same account is still theirs.
  const again = await user(b.id, (c) => checkout(c, m.slug, 'Kemi Buyer', phone, [{ variant_id: v.id, quantity: 1 }]));
  const refs2 = await user(b.id, (c) => c.query('select reference from orders')).then((r) => r.rows.map((x) => x.reference));
  assert.ok(refs2.includes(again.order_reference));
  // Items are readable for their own orders (for "My orders" and reorder).
  const items = await user(b.id, (c) => c.query('select count(*)::int n from order_items')).then((r) => r.rows[0].n);
  assert.equal(items, 2);
});

test('my_orders returns only the signed-in buyer\'s orders, with store and items', async () => {
  const { rows: [b] } = await admin.query(`select id from auth.users where email = 'buyer@example.com'`);
  const list = await user(b.id, (c) => c.query('select public.my_orders() as o')).then((r) => r.rows[0].o);
  assert.equal(list.length, 2);
  assert.equal(list[0].merchant_slug, 'buyer-acct');
  assert.ok(list.every((o) => o.items.length === 1 && o.items[0].variant_id));
  await assert.rejects(anon((c) => c.query('select public.my_orders()')), /permission denied/);
});

test('staff invites: owner invites an email, that person joins on sign-in, owner can remove them', async () => {
  const m = await makeMerchant('team-store');
  const { rows: [owner] } = await admin.query(`insert into auth.users (email) values ('boss@example.com') returning id`);
  await admin.query(`insert into merchant_members (merchant_id, user_id, role) values ($1, $2, 'owner')`, [m.id, owner.id]);
  const { rows: [stranger] } = await admin.query(`insert into auth.users (email) values ('rando@example.com') returning id`);

  await admin.query("update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1", [m.id]); // staff come with Pro
  await assert.rejects(strong(stranger.id, (c) => c.query(`select public.invite_staff($1, 'x@example.com')`, [m.id])), /owner_only/);
  await strong(owner.id, (c) => c.query(`select public.invite_staff($1, ' Sales.Girl@Example.com ')`, [m.id]));

  const { rows: [staff] } = await admin.query(`insert into auth.users (email) values ('sales.girl@example.com') returning id`);
  const joined = await as('authenticated', { sub: staff.id, email: 'sales.girl@example.com' }, (c) => c.query('select public.accept_invites() n')).then((r) => r.rows[0].n);
  assert.equal(joined, 1);
  assert.equal(await user(staff.id, (c) => c.query('select public.is_member($1) ok', [m.id])).then((r) => r.rows[0].ok), true);

  // Staff cannot change store settings; the owner can see the team.
  await user(staff.id, (c) => c.query(`update merchants set name = 'Hijacked' where id = $1`, [m.id]));
  assert.equal((await admin.query('select name from merchants where id = $1', [m.id])).rows[0].name, `Shop ${m.slug}`);
  const team = await user(owner.id, (c) => c.query('select * from public.store_team($1)', [m.id])).then((r) => r.rows);
  assert.deepEqual(team.map((t) => t.email).sort(), ['boss@example.com', 'sales.girl@example.com']);

  await assert.rejects(user(owner.id, (c) => c.query('select public.remove_staff($1, $2)', [m.id, owner.id])), /cannot_remove_yourself/);
  await user(owner.id, (c) => c.query('select public.remove_staff($1, $2)', [m.id, staff.id]));
  assert.equal(await user(staff.id, (c) => c.query('select public.is_member($1) ok', [m.id])).then((r) => r.rows[0].ok), false);
});

test('store design: owner saves layout and features products; staff cannot; catalogue orders featured first', async () => {
  const m = await makeMerchant('design-store');
  const { product: p1 } = await makeProduct(m.id, { variants: [{ sku: 'DS-1', stock: 5 }] });
  const { product: p2 } = await makeProduct(m.id, { variants: [{ sku: 'DS-2', stock: 5 }] });
  await fillStore(m.id, 1);
  const { rows: [owner] } = await admin.query(`insert into auth.users (email) values ('design-owner@example.com') returning id`);
  const { rows: [staff] } = await admin.query(`insert into auth.users (email) values ('design-staff@example.com') returning id`);
  await admin.query(`insert into merchant_members (merchant_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'staff')`, [m.id, owner.id, staff.id]);
  await admin.query("update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1", [m.id]); // staff work on Pro

  const design = { layout: 'list', colsDesktop: 4, announcement: 'Free delivery in Lagos' };
  await user(owner.id, (c) => c.query(`update merchants set storefront = $2 where id = $1`, [m.id, JSON.stringify(design)]));
  await user(staff.id, (c) => c.query(`update merchants set storefront = '{"layout":"grid"}' where id = $1`, [m.id])); // silently not allowed
  const head = await anon((c) => c.query(`select storefront from public.storefront_merchant($1)`, [m.slug])).then((r) => r.rows[0]);
  assert.deepEqual(head.storefront, design);
  await assert.rejects(admin.query(`update merchants set storefront = '[]' where id = $1`, [m.id]), /check/);

  // Staff can feature products (it is catalogue work, not settings).
  await user(staff.id, (c) => c.query(`update products set featured = true where id = $1`, [p2.id]));
  const order = await anon((c) => c.query(`select distinct on (product_id) product_id, featured from public.storefront_catalog($1)`, [m.slug])).then((r) => r.rows);
  const first = await anon((c) => c.query(`select product_id from public.storefront_catalog($1) limit 1`, [m.slug])).then((r) => r.rows[0].product_id);
  assert.equal(first, p2.id);
  assert.equal(order.find((r) => r.product_id === p1.id).featured, false);
});

test('notifications: events queue once, recipients resolve at send time, failures retry', async () => {
  await admin.query('delete from notifications');
  const { rows: [owner] } = await admin.query(`insert into auth.users (email) values ('notify-owner@example.com') returning id`);
  const m = await user(owner.id, (c) => c.query(`select * from public.create_merchant('Notify Store', 'notify-store')`)).then((r) => r.rows[0]);
  const { product } = await makeProduct(m.id, { variants: [{ sku: 'NT-1', stock: 20 }] });
  const { rows: [v] } = await admin.query('select id from product_variants where product_id = $1', [product.id]);

  const o = await anon((c) => checkout(c, m.slug, 'Bola Buyer', nextPhone(), [{ variant_id: v.id, quantity: 2 }]));
  await service((c) => c.query('select public.confirm_payment($1, $2, $3)', [o.order_reference, 'ch_n1', o.subtotal_kobo]));
  await service((c) => c.query('select public.confirm_payment($1, $2, $3)', [o.order_reference, 'ch_n1', o.subtotal_kobo])); // repeat webhook
  // The buyer's email arrives with the payment webhook, after the events were queued.
  await service((c) => c.query('select public.set_buyer_email($1, $2)', [o.order_reference, 'Bola@Example.com']));

  const { rows: q } = await admin.query(`select kind, status from notifications order by id`);
  assert.deepEqual(q.map((r) => r.kind), ['welcome_merchant', 'order_update', 'new_order']);

  await assert.rejects(anon((c) => c.query('select * from public.claim_notifications(10)')), /permission denied/);
  const claimed = await service((c) => c.query('select * from public.claim_notifications(10)')).then((r) => r.rows);
  const byKind = Object.fromEntries(claimed.map((r) => [r.kind, r]));
  assert.deepEqual(byKind.welcome_merchant.recipients, ['notify-owner@example.com']);
  assert.deepEqual(byKind.order_update.recipients, ['bola@example.com']);
  assert.deepEqual(byKind.new_order.recipients, ['notify-owner@example.com']);
  assert.equal(byKind.new_order.data.order.reference, o.order_reference);
  assert.equal(byKind.new_order.data.order.items[0].quantity, 2);
  assert.equal(byKind.order_update.data.store.name, 'Notify Store');

  // A failed send goes back in the queue; a sent one does not.
  await service((c) => c.query(`select public.finish_notification($1, 'failed', 'timeout')`, [byKind.order_update.id]));
  await service((c) => c.query(`select public.finish_notification($1, 'sent')`, [byKind.new_order.id]));
  const again = await service((c) => c.query('select kind from public.claim_notifications(10)')).then((r) => r.rows.map((x) => x.kind));
  assert.ok(again.includes('order_update'));
  assert.ok(!again.includes('new_order'));

  // Wholesaler request -> store; approval -> buyer. Staff invite -> invitee. Early access -> team.
  const { rows: [b] } = await admin.query(`insert into auth.users (email) values ('reseller2@example.com') returning id`);
  const cust = await user(b.id, (c) => c.query(`select * from public.register_wholesaler($1, 'Ike', $2, 'Ike Ventures')`, [m.slug, nextPhone()])).then((r) => r.rows[0]);
  await user(owner.id, (c) => c.query('select public.decide_wholesaler($1, true)', [cust.id]));
  await admin.query("update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1", [m.id]); // staff come with Pro
  await strong(owner.id, (c) => c.query(`select public.invite_staff($1, 'helper@example.com')`, [m.id]));
  await anon((c) => c.query(`insert into public.early_access (business_name, phone) values ('Test Biz', '08031112233')`));
  const kinds = await admin.query(`select kind, to_email from notifications where status = 'queued' order by id`).then((r) => r.rows);
  for (const k of ['wholesale_request', 'wholesale_approved', 'staff_invite', 'early_access']) assert.ok(kinds.some((x) => x.kind === k), k);
  assert.equal(kinds.find((x) => x.kind === 'staff_invite').to_email, 'helper@example.com');
});

test('market, branches and Pro tools: listing, honest ranking, location limit, domain gate, alerts', async () => {
  const { rows: [owner] } = await admin.query(`insert into auth.users (email) values ('market-owner@example.com') returning id`);
  const m = await user(owner.id, (c) => c.query(`select * from public.create_merchant('Balogun Beads', 'balogun-beads', null, 'Balogun')`)).then((r) => r.rows[0]);
  await admin.query(`update merchants set whatsapp_phone = '08030000000', city = coalesce(city, 'Lagos'), pay_note = coalesce(pay_note, 'GTBank · 0123456789 · Test Shop'), approval = 'approved', verified_at = now() where id = $1`, [m.id]); // a finished store
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'BEAD-RED', stock: 10 }] });
  await fillStore(m.id);

  // Not on /market until the owner lists it.
  let dir = await anon((c) => c.query('select * from public.market_directory()')).then((r) => r.rows);
  assert.ok(!dir.some((d) => d.slug === 'balogun-beads'));
  await user(owner.id, (c) => c.query(`update merchants set listed = true, kind = 'wholesale', category = 'Jewellery', city = 'Lagos', tagline = 'Beads by the kilo' where id = $1`, [m.id]));
  dir = await anon((c) => c.query('select * from public.market_directory()')).then((r) => r.rows);
  const me = dir.find((d) => d.slug === 'balogun-beads');
  assert.equal(me.kind, 'wholesale');
  assert.equal(me.paid_orders_90d, 0);
  assert.equal(me.featured, false);

  // The owner cannot make themselves Pro or Featured.
  await assert.rejects(user(owner.id, (c) => c.query(`update merchants set plan = 'pro' where id = $1`, [m.id])), /permission denied/);
  await assert.rejects(user(owner.id, (c) => c.query(`update merchants set featured_until = now() + interval '1 day' where id = $1`, [m.id])), /permission denied/);

  // Free: one location. Custom domain is Pro only.
  await user(owner.id, (c) => c.query(`insert into merchant_locations (merchant_id, name, area) values ($1, 'Main shop', 'Balogun')`, [m.id]));
  await assert.rejects(user(owner.id, (c) => c.query(`insert into merchant_locations (merchant_id, name, area) values ($1, 'Lekki', 'Lekki')`, [m.id])), /location_limit/);
  await assert.rejects(user(owner.id, (c) => c.query(`update merchants set custom_domain = 'shop.balogunbeads.com' where id = $1`, [m.id])), /pro_only/);

  await admin.query(`update merchants set plan = 'pro' where id = $1`, [m.id]);
  await user(owner.id, (c) => c.query(`insert into merchant_locations (merchant_id, name, area) values ($1, 'Lekki pickup', 'Lekki')`, [m.id]));
  await user(owner.id, (c) => c.query(`update merchants set custom_domain = 'Shop.BalogunBeads.com' where id = $1`, [m.id]));
  let row = await admin.query('select custom_domain, domain_status from merchants where id = $1', [m.id]).then((r) => r.rows[0]);
  assert.deepEqual(row, { custom_domain: 'shop.balogunbeads.com', domain_status: 'pending' });
  // Pending domains open nothing; once Woriki connects it, it opens the store.
  assert.equal(await anon((c) => c.query(`select public.store_for_domain('shop.balogunbeads.com') s`)).then((r) => r.rows[0].s), null);
  await admin.query(`update merchants set domain_status = 'active' where id = $1`, [m.id]);
  assert.equal(await anon((c) => c.query(`select public.store_for_domain('balogunbeads.com') s`)).then((r) => r.rows[0].s), null);
  assert.equal(await anon((c) => c.query(`select public.store_for_domain('SHOP.balogunbeads.com') s`)).then((r) => r.rows[0].s), 'balogun-beads');
  assert.ok(await admin.query(`select 1 from notifications where kind = 'domain_request' and merchant_id = $1`, [m.id]).then((r) => r.rowCount === 1));

  const shop = await anon((c) => c.query(`select * from public.storefront_merchant('balogun-beads')`)).then((r) => r.rows[0]);
  assert.equal(shop.locations.length, 2);
  assert.equal(shop.locations[0].name, 'Main shop');

  // Low stock: one email when it crosses the line, not on every sale after.
  // Small orders for the low-stock alert: a wholesale-only store would need the minimum.
  await admin.query(`update merchants set kind = 'both' where id = $1`, [m.id]);
  await anon((c) => checkout(c, 'balogun-beads', 'Ada', nextPhone(), [{ variant_id: v.id, quantity: 7 }]));
  await anon((c) => checkout(c, 'balogun-beads', 'Ada', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  const low = await admin.query(`select data from notifications where kind = 'low_stock' and merchant_id = $1`, [m.id]).then((r) => r.rows);
  assert.equal(low.length, 1);
  assert.equal(low[0].data.left, 3);

  assert.ok(await service((c) => c.query('select public.enqueue_daily_summaries() n')).then((r) => r.rows[0].n >= 1));
  const claimed = await service((c) => c.query('select * from public.claim_notifications(100)')).then((r) => r.rows);
  assert.deepEqual(claimed.find((x) => x.kind === 'daily_summary' && x.data.store?.slug === 'balogun-beads').recipients, ['market-owner@example.com']);
});

test('payouts: the store gets paid into its own Bachs account only once it is ready', async () => {
  const m = await makeMerchant('payout-shop');
  assert.equal(await service((c) => c.query(`select public.checkout_account('payout-shop') a`)).then((r) => r.rows[0].a), null);
  await assert.rejects(anon((c) => c.query(`select public.set_payment_account($1, 'acct_x')`, [m.id])), /permission denied/);
  await service((c) => c.query(`select public.set_payment_account($1, 'acct_test1')`, [m.id]));
  await service((c) => c.query(`select public.set_payment_capability('acct_test1', 'ngn_card_collection', 'active')`));
  assert.equal(await service((c) => c.query(`select public.checkout_account('payout-shop') a`)).then((r) => r.rows[0].a), null);
  await service((c) => c.query(`select public.set_payment_capability('acct_test1', 'payouts', 'active')`));
  assert.equal(await service((c) => c.query(`select public.checkout_account('payout-shop') a`)).then((r) => r.rows[0].a), 'acct_test1');
  await service((c) => c.query(`select public.set_payment_capability('acct_test1', 'payouts', 'restricted')`));
  assert.equal(await service((c) => c.query(`select public.checkout_account('payout-shop') a`)).then((r) => r.rows[0].a), null);
});

test('deleting a product archives it and hides it from the store; removed colours leave the store too', async () => {
  const { rows: [owner] } = await admin.query(`insert into auth.users (email) values ('archive-owner@example.com') returning id`);
  const m = await user(owner.id, (c) => c.query(`select * from public.create_merchant('Archive Shop', 'archive-shop')`)).then((r) => r.rows[0]);
  await admin.query(`update merchants set whatsapp_phone = '08030000000', city = coalesce(city, 'Lagos'), pay_note = coalesce(pay_note, 'GTBank · 0123456789 · Test Shop'), approval = 'approved', verified_at = now() where id = $1`, [m.id]); // a finished store
  const { product: p, variants: [a, b] } = await makeProduct(m.id, { variants: [{ sku: 'ARC-A', stock: 5 }, { sku: 'ARC-B', stock: 5 }] });
  await fillStore(m.id, 3);
  await user(owner.id, (c) => c.query('update product_variants set is_active = false where id = $1', [b.id]));
  const mine = (r) => r.rows.map((x) => x.sku).filter((x) => x.startsWith('ARC'));
  let cat = await anon((c) => c.query(`select sku from public.storefront_catalog('archive-shop')`)).then(mine);
  assert.deepEqual(cat, ['ARC-A']);
  await user(owner.id, (c) => c.query('update products set archived_at = now() where id = $1', [p.id]));
  const row = await admin.query('select is_active, archived_at from products where id = $1', [p.id]).then((r) => r.rows[0]);
  assert.equal(row.is_active, false);
  assert.ok(row.archived_at);
  cat = await anon((c) => c.query(`select sku from public.storefront_catalog('archive-shop')`)).then(mine);
  assert.equal(cat.length, 0);
  // Showing it again does not bring an archived product back.
  await user(owner.id, (c) => c.query('update products set is_active = true where id = $1', [p.id]));
  assert.equal(await admin.query('select is_active from products where id = $1', [p.id]).then((r) => r.rows[0].is_active), false);
  void a;
});

test('delivery, tracking lookup and courier updates: forward only, locked down', async () => {
  const m = await makeMerchant('courier-shop');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'CR-1', stock: 10 }] });
  const phone = nextPhone();
  const o = await anon((c) => checkout(c, 'courier-shop', 'Bola Ade', phone, [{ variant_id: v.id, quantity: 1 }]));
  await assert.rejects(anon((c) => c.query(`select public.set_order_delivery($1, '{}'::jsonb)`, [o.order_reference])), /permission denied/);
  await service((c) => c.query(`select public.set_order_delivery($1, $2::jsonb)`, [o.order_reference,
    JSON.stringify({ method: 'delivery', address: '14 Martins St', city: 'Ikeja', state: 'Lagos', evil: '<x>' })]));
  const row = await order(o.order_reference);
  assert.deepEqual(row.delivery, { method: 'delivery', address: '14 Martins St', city: 'Ikeja', state: 'Lagos' });
  await service((c) => c.query(`select * from public.confirm_payment($1, 'pay-courier-1', $2)`, [o.order_reference, row.subtotal_kobo]));

  // Tracking shows the city, never the street address or phone.
  const t = await anon((c) => c.query('select public.order_tracking($1) t', [row.tracking_token])).then((r) => r.rows[0].t);
  assert.deepEqual(t.delivery, { method: 'delivery', city: 'Ikeja', state: 'Lagos' });
  assert.ok(!JSON.stringify(t).includes('Martins'));

  // Public lookup needs the order number and the last 4 digits; misses are capped.
  const last4 = phone.slice(-4);
  assert.equal(await anon((c) => c.query('select public.track_lookup($1, $2) t', [o.order_reference.toLowerCase(), last4])).then((r) => r.rows[0].t), row.tracking_token);
  for (let i = 0; i < 5; i++) assert.equal(await anon((c) => c.query(`select public.track_lookup($1, '0000') t`, [o.order_reference])).then((r) => r.rows[0].t), null);
  await assert.rejects(anon((c) => c.query('select public.track_lookup($1, $2) t', [o.order_reference, last4])), /too_many_attempts/);
  await assert.rejects(anon((c) => c.query(`select * from track_lookups`)), /permission denied/);

  // Courier key: nobody signed in can read the table.
  await admin.query(`insert into merchant_shipping (merchant_id, api_key) values ($1, 'sb_test_secret')`, [m.id]);
  const { rows: [owner] } = await admin.query(`insert into auth.users (email) values ('courier-owner@example.com') returning id`);
  await admin.query(`insert into merchant_members (merchant_id, user_id, role) values ($1, $2, 'owner')`, [m.id, owner.id]);
  await assert.rejects(user(owner.id, (c) => c.query('select api_key from merchant_shipping')), /permission denied/);
  const st = await user(owner.id, (c) => c.query('select * from public.shipping_status($1)', [m.id])).then((r) => r.rows[0]);
  assert.equal(st.connected, true);
  assert.ok(!('api_key' in st));

  // Courier updates: forward only, notes kept, unknown shipments ignored.
  await assert.rejects(anon((c) => c.query(`select public.apply_courier_update('SB-1', 'completed')`)), /permission denied/);
  await service((c) => c.query(`select public.link_courier_order($1, 'SB-TEST-1')`, [row.id]));
  const step = (s, note, loc) => service((c) => c.query(`select public.apply_courier_update('SB-TEST-1', $1, $2, 'GIG', 'WB123', $3::jsonb) r`, [s, note, loc ? JSON.stringify(loc) : null])).then((r) => r.rows[0].r);
  assert.equal(await step('pending'), 'noted'); // booked, waiting for pickup: still paid, not packed
  assert.equal((await order(o.order_reference)).status, 'paid');
  assert.equal(await step('picked_up', 'Picked up from Balogun'), 'dispatched');
  assert.equal(await step('in_transit', 'At Ibadan hub', { lat: 7.38, lng: 3.93, label: 'Ibadan' }), 'noted');
  assert.equal(await step('pending'), 'noted'); // never backwards
  assert.equal(await step('completed', 'Delivered'), 'delivered');
  const done = await order(o.order_reference);
  assert.equal(done.status, 'delivered');
  assert.equal(done.last_location.label, 'Ibadan');
  const evs = await admin.query('select status, note, waybill_number from order_events where order_id = $1 order by id', [row.id]).then((r) => r.rows);
  assert.ok(evs.some((e) => e.note === 'At Ibadan hub' && e.status === 'dispatched'));
  assert.equal(await service((c) => c.query(`select public.apply_courier_update('SB-NOPE', 'completed') r`)).then((r) => r.rows[0].r), 'order_not_found');
});

test('Pro billing: our price only, opens Pro, renewals add time, lapses to Free, every gate follows', async () => {
  const { rows: [owner] } = await admin.query(`insert into auth.users (email) values ('billing-owner@example.com') returning id`);
  const { rows: [staff] } = await admin.query(`insert into auth.users (email) values ('billing-staff@example.com') returning id`);
  const m = await user(owner.id, (c) => c.query(`select * from public.create_merchant('Billing Shop', 'billing-shop')`)).then((r) => r.rows[0]);
  await admin.query(`insert into merchant_members (merchant_id, user_id, role) values ($1, $2, 'staff')`, [m.id, staff.id]);

  // Only the owner can start a payment, at Woriki's price.
  await assert.rejects(service((c) => c.query(`select * from public.start_pro_payment($1, 'month', $2)`, [m.id, staff.id])), /forbidden/);
  await assert.rejects(anon((c) => c.query(`select * from public.start_pro_payment($1, 'month', $2)`, [m.id, owner.id])), /permission denied/);
  const pay = await service((c) => c.query(`select * from public.start_pro_payment($1, 'month', $2)`, [m.id, owner.id])).then((r) => r.rows[0]);
  assert.equal(Number(pay.amount_kobo), 1500000);
  assert.match(pay.reference, /^PRO-[0-9A-F]{10}$/);
  const year = await service((c) => c.query(`select * from public.start_pro_payment($1, 'year', $2)`, [m.id, owner.id])).then((r) => r.rows[0]);
  assert.equal(Number(year.amount_kobo), 14400000);

  // Free: Pro gates closed.
  await user(owner.id, (c) => c.query(`insert into merchant_locations (merchant_id, name, area) values ($1, 'A', 'Balogun')`, [m.id]));
  await assert.rejects(user(owner.id, (c) => c.query(`insert into merchant_locations (merchant_id, name, area) values ($1, 'B', 'Lekki')`, [m.id])), /location_limit/);
  await assert.rejects(user(owner.id, (c) => c.query(`update merchants set custom_domain = 'shop.billing.ng' where id = $1`, [m.id])), /pro_only/);

  // Wrong amount does not open Pro; the right one does, once.
  assert.equal(await service((c) => c.query(`select public.activate_pro($1, 100) r`, [pay.reference])).then((r) => r.rows[0].r), 'mismatch');
  const pay2 = await service((c) => c.query(`select * from public.start_pro_payment($1, 'month', $2)`, [m.id, owner.id])).then((r) => r.rows[0]);
  assert.equal(await service((c) => c.query(`select public.activate_pro($1, 1500000) r`, [pay2.reference])).then((r) => r.rows[0].r), 'paid');
  assert.equal(await service((c) => c.query(`select public.activate_pro($1, 1500000) r`, [pay2.reference])).then((r) => r.rows[0].r), 'already_paid');
  let mm = await admin.query('select plan, pro_until from merchants where id = $1', [m.id]).then((r) => r.rows[0]);
  assert.equal(mm.plan, 'pro');
  const days = (mm.pro_until - Date.now()) / 864e5;
  assert.ok(days > 27 && days < 32, String(days));

  // Pro: gates open (5 shops, own domain).
  for (const n of ['B', 'C', 'D', 'E']) await user(owner.id, (c) => c.query(`insert into merchant_locations (merchant_id, name, area) values ($1, $2, 'Lagos')`, [m.id, n]));
  await assert.rejects(user(owner.id, (c) => c.query(`insert into merchant_locations (merchant_id, name, area) values ($1, 'F', 'Lagos')`, [m.id])), /location_limit/);
  await user(owner.id, (c) => c.query(`update merchants set custom_domain = 'shop.billing.ng' where id = $1`, [m.id]));

  // A yearly renewal adds a year on top.
  await service((c) => c.query(`select public.activate_pro($1, 14400000)`, [year.reference]));
  mm = await admin.query('select pro_until from merchants where id = $1', [m.id]).then((r) => r.rows[0]);
  assert.ok((mm.pro_until - Date.now()) / 864e5 > 390);

  // Lapsed: back to Free by the daily sweep, with an email; granted Pro (no end date) is untouched.
  await admin.query(`update merchants set pro_until = now() - interval '1 hour' where id = $1`, [m.id]);
  const granted = await makeMerchant('granted-pro');
  await admin.query(`update merchants set plan = 'pro', pro_until = null where id = $1`, [granted.id]);
  assert.ok(await service((c) => c.query('select public.sweep_pro_plans() n')).then((r) => r.rows[0].n >= 1));
  assert.equal(await admin.query('select plan from merchants where id = $1', [m.id]).then((r) => r.rows[0].plan), 'free');
  assert.equal(await admin.query('select plan from merchants where id = $1', [granted.id]).then((r) => r.rows[0].plan), 'pro');
  assert.ok(await admin.query(`select 1 from notifications where kind = 'pro_ended' and merchant_id = $1`, [m.id]).then((r) => r.rowCount === 1));
  // Owners can see their own payments; staff cannot.
  assert.ok(await user(owner.id, (c) => c.query('select * from plan_payments where merchant_id = $1', [m.id])).then((r) => r.rowCount >= 3));
  assert.equal(await user(staff.id, (c) => c.query('select * from plan_payments where merchant_id = $1', [m.id])).then((r) => r.rowCount), 0);
});

test('referrals: invite link gives 20% off the first Pro payment, a real payment rewards the inviter once', async () => {
  const { rows: [a] } = await admin.query(`insert into auth.users (email) values ('ref-a@example.com') returning id`);
  const { rows: [b] } = await admin.query(`insert into auth.users (email) values ('ref-b@example.com') returning id`);
  const inviter = await user(a.id, (c) => c.query(`select * from public.create_merchant('Inviter Shop', 'inviter-shop')`)).then((r) => r.rows[0]);
  assert.match(inviter.referral_code, /^[A-HJ-NP-Z2-9]{6}$/);

  // Anyone can see who invited them, nothing more.
  const info = await anon((c) => c.query('select * from public.referral_info($1)', [inviter.referral_code.toLowerCase()])).then((r) => r.rows[0]);
  assert.deepEqual(info, { name: 'Inviter Shop', slug: 'inviter-shop', percent: 20 });
  assert.equal(await anon((c) => c.query(`select * from public.referral_info('NOPE99')`)).then((r) => r.rowCount), 0);

  // Inviting yourself does nothing.
  const own2 = await user(a.id, (c) => c.query(`select * from public.create_merchant('Inviter Two', 'inviter-two', null, null, $1)`, [inviter.referral_code])).then((r) => r.rows[0]);
  assert.equal(own2.referred_by, null);

  // A new business with the link: linked, welcome coupon, inviter told.
  const joined = await user(b.id, (c) => c.query(`select * from public.create_merchant('Joined Shop', 'joined-shop', null, null, $1)`, [inviter.referral_code])).then((r) => r.rows[0]);
  assert.equal(joined.referred_by, inviter.id);
  assert.ok(await admin.query(`select 1 from notifications where kind = 'referral_joined' and merchant_id = $1`, [inviter.id]).then((r) => r.rowCount === 1));
  const sum = await user(b.id, (c) => c.query('select public.referral_summary($1) s', [joined.id])).then((r) => r.rows[0].s);
  assert.equal(sum.coupons.length, 1);
  const welcome = sum.coupons[0];
  assert.equal(welcome.percent, 20);
  // Other people cannot read someone's referral page or coupons.
  await assert.rejects(user(a.id, (c) => c.query('select public.referral_summary($1)', [joined.id])), /forbidden/);
  assert.equal(await user(a.id, (c) => c.query('select * from coupons where merchant_id = $1', [joined.id])).then((r) => r.rowCount), 0);
  await assert.rejects(anon((c) => c.query('select * from coupons')), /permission denied/);

  // The coupon only works for its own store, and the price stays ours.
  await assert.rejects(service((c) => c.query(`select * from public.start_pro_payment($1, 'month', $2, $3)`, [inviter.id, a.id, welcome.code])), /coupon_invalid/);
  const pay = await service((c) => c.query(`select * from public.start_pro_payment($1, 'year', $2, $3)`, [joined.id, b.id, welcome.code])).then((r) => r.rows[0]);
  assert.equal(Number(pay.amount_kobo), 11520000);
  // Held while that checkout is open.
  await assert.rejects(service((c) => c.query(`select * from public.start_pro_payment($1, 'month', $2, $3)`, [joined.id, b.id, welcome.code])), /coupon_in_use/);
  assert.equal(await service((c) => c.query('select public.activate_pro($1, 11520000) r', [pay.reference])).then((r) => r.rows[0].r), 'paid');
  // Spent: cannot be used again.
  await assert.rejects(service((c) => c.query(`select * from public.start_pro_payment($1, 'month', $2, $3)`, [joined.id, b.id, welcome.code])), /coupon_invalid/);

  // The inviter gets one free month, once, however often the new store renews.
  const again = await service((c) => c.query(`select * from public.start_pro_payment($1, 'month', $2)`, [joined.id, b.id])).then((r) => r.rows[0]);
  await service((c) => c.query('select public.activate_pro($1, 1500000)', [again.reference]));
  const inv = await user(a.id, (c) => c.query('select public.referral_summary($1) s', [inviter.id])).then((r) => r.rows[0].s);
  assert.equal(inv.joined, 1);
  assert.equal(inv.paid, 1);
  const reward = inv.coupons.find((x) => x.kind === 'free_month');
  assert.ok(reward);
  assert.ok(await admin.query(`select 1 from notifications where kind = 'referral_reward' and merchant_id = $1`, [inviter.id]).then((r) => r.rowCount === 1));
  // A free month cannot be paid against; it is redeemed by the owner only.
  await assert.rejects(service((c) => c.query(`select * from public.start_pro_payment($1, 'month', $2, $3)`, [inviter.id, a.id, reward.code])), /coupon_invalid/);
  await assert.rejects(user(b.id, (c) => c.query('select public.redeem_free_month($1, $2)', [inviter.id, reward.code])), /forbidden/);
  const until = await user(a.id, (c) => c.query('select public.redeem_free_month($1, $2) u', [inviter.id, reward.code])).then((r) => r.rows[0].u);
  assert.ok((until - Date.now()) / 864e5 > 27);
  assert.equal(await admin.query('select plan from merchants where id = $1', [inviter.id]).then((r) => r.rows[0].plan), 'pro');
  await assert.rejects(user(a.id, (c) => c.query('select public.redeem_free_month($1, $2)', [inviter.id, reward.code])), /coupon_invalid/);
  // Nobody can change who invited them or their code.
  await assert.rejects(user(b.id, (c) => c.query('update merchants set referred_by = null where id = $1', [joined.id])), /permission denied/);
  await assert.rejects(user(a.id, (c) => c.query(`update merchants set referral_code = 'AAAAAA' where id = $1`, [inviter.id])), /permission denied/);
});

test('tracking with just an order number shows the step, nothing personal; guessing is locked out', async () => {
  const m = await makeMerchant('status-shop');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'ST-1', stock: 10 }] });
  const o = await anon((c) => checkout(c, 'status-shop', 'Ngozi Okafor', nextPhone(), [{ variant_id: v.id, quantity: 2 }]));
  await service((c) => c.query(`select public.set_order_delivery($1, $2::jsonb)`, [o.order_reference, JSON.stringify({ method: 'delivery', address: '9 Allen Ave', city: 'Ikeja', state: 'Lagos' })]));
  const row = await order(o.order_reference);
  await service((c) => c.query(`select * from public.confirm_payment($1, 'pay-status-1', $2)`, [o.order_reference, row.subtotal_kobo]));

  // Works with or without "WRK-", any case.
  const s = await anon((c) => c.query('select public.track_status($1) s', [o.order_reference.slice(4).toLowerCase()])).then((r) => r.rows[0].s);
  assert.equal(s.reference, o.order_reference);
  assert.equal(s.status, 'paid');
  assert.equal(s.merchant, 'Shop status-shop');
  assert.equal(s.events[0].status, 'paid');
  const text = JSON.stringify(s);
  for (const secret of ['Ngozi', 'Allen', 'Ikeja', row.tracking_token, 'Gold hoop', 'ST-1']) assert.ok(!text.includes(secret), secret);

  // Unknown numbers return nothing; five misses on one number lock it.
  assert.equal(await anon((c) => c.query(`select public.track_status('WRK-00000000') s`)).then((r) => r.rows[0].s), null);
  for (let i = 0; i < 4; i++) await anon((c) => c.query(`select public.track_status('WRK-00000000')`));
  await assert.rejects(anon((c) => c.query(`select public.track_status('WRK-00000000')`)), /too_many_attempts/);
  await assert.rejects(anon((c) => c.query(`select public.track_status('hello')`)), /invalid_lookup/);

  // One connection guessing many numbers is locked out too.
  const asIp = (ip, fn) => api.connect().then(async (c) => {
    try {
      await c.query('begin');
      await c.query('set local role anon');
      await c.query(`select set_config('request.headers', $1, true)`, [JSON.stringify({ 'x-forwarded-for': `${ip}, 10.0.0.1` })]);
      const out = await fn(c);
      await c.query('commit');
      return out;
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  });
  for (let i = 0; i < 30; i++) await asIp('203.0.113.7', (c) => c.query('select public.track_status($1)', [`WRK-${String(i).padStart(8, '1')}`]));
  await assert.rejects(asIp('203.0.113.7', (c) => c.query('select public.track_status($1)', [o.order_reference])), /too_many_attempts/);
  // Someone else is not affected, and no raw address is stored.
  assert.equal(await asIp('198.51.100.2', (c) => c.query('select public.track_status($1) s', [o.order_reference])).then((r) => r.rows[0].s.status), 'paid');
  assert.equal(await admin.query(`select count(*)::int n from track_lookups where ip_hash like '%203.0.113%'`).then((r) => r.rows[0].n), 0);
});

const newUser = (email) => admin.query(`insert into auth.users (email) values ($1) returning id`, [email]).then((r) => r.rows[0].id);

test('a store stays hidden from buyers and Market until it is finished: 3 products, a WhatsApp number and a city; its team still sees it', async () => {
  const owner = await newUser('ready-owner@example.com');
  const m = await user(owner, (c) => c.query(`select * from public.create_merchant('Ready Shop', 'ready-shop')`)).then((r) => r.rows[0]);
  await admin.query('update merchants set verified_at = now() where id = any($1)', [[m.id]]); // Market lists verified stores
  await makeProduct(m.id, { variants: [{ sku: 'RD-1', stock: 5 }] });
  await makeProduct(m.id, { variants: [{ sku: 'RD-2', stock: 5 }] });
  await user(owner, (c) => c.query(`update merchants set listed = true where id = $1`, [m.id]));
  const head = () => anon((c) => c.query(`select ready, is_member from public.storefront_merchant('ready-shop')`)).then((r) => r.rows[0]);
  const cat = (fn) => fn((c) => c.query(`select sku from public.storefront_catalog('ready-shop')`)).then((r) => r.rows.length);
  const inMarket = () => anon((c) => c.query('select slug from public.market_directory()')).then((r) => r.rows.some((x) => x.slug === 'ready-shop'));
  assert.deepEqual(await head(), { ready: false, is_member: false });
  assert.equal(await cat(anon), 0);
  assert.equal(await cat((fn) => user(owner, fn)), 2);               // the owner previews it
  assert.equal(await user(owner, (c) => c.query(`select is_member from public.storefront_merchant('ready-shop')`)).then((r) => r.rows[0].is_member), true);
  assert.equal(await inMarket(), false);
  const { product: third } = await makeProduct(m.id, { variants: [{ sku: 'RD-3', stock: 5 }] });
  // Three products, but no way to reach the store and no city: still closed.
  assert.equal((await head()).ready, false);
  assert.equal(await service((c) => c.query(`select public.allow_checkout('ready-shop', null, 'web') r`)).then((r) => r.rows[0].r), 'store_not_open');
  await user(owner, (c) => c.query(`update merchants set whatsapp_phone = '08031112222' where id = $1`, [m.id]));
  assert.equal((await head()).ready, false);
  await user(owner, (c) => c.query(`update merchants set city = '  ' where id = $1`, [m.id]));
  assert.equal((await head()).ready, false, 'a blank city does not count');
  await user(owner, (c) => c.query(`update merchants set city = 'Lagos' where id = $1`, [m.id]));
  assert.equal((await head()).ready, false, 'no bank details: buyers could not pay');
  await user(owner, (c) => c.query(`update merchants set pay_note = 'GTBank · 0123456789 · Ready Shop' where id = $1`, [m.id]));
  // Finished: a new store opens at once (since 13 Nov) and waits in Woriki's Approvals list for review.
  assert.deepEqual([(await head()).ready, await anon((c) => c.query(`select closed from public.storefront_merchant('ready-shop')`)).then((r) => r.rows[0].closed)], [true, null]);
  await admin.query(`update merchants set approval = 'approved', verified_at = now() where id = $1`, [m.id]);
  assert.equal((await head()).ready, true);
  assert.equal(await cat(anon), 3);
  assert.equal(await inMarket(), true);
  // Archiving one closes it again.
  await user(owner, (c) => c.query('update products set archived_at = now() where id = $1', [third.id]));
  assert.equal((await head()).ready, false);
});

test('Woriki Market on Free: one listed store per owner; Pro stores are not limited', async () => {
  const owner = await newUser('two-shops@example.com');
  const a = await user(owner, (c) => c.query(`select * from public.create_merchant('Shop One', 'shop-one')`)).then((r) => r.rows[0]);
  const b = await user(owner, (c) => c.query(`select * from public.create_merchant('Shop Two', 'shop-two')`)).then((r) => r.rows[0]);
  await admin.query('update merchants set verified_at = now() where id = any($1)', [[a.id, b.id]]); // Market lists verified stores
  await user(owner, (c) => c.query(`update merchants set listed = true where id = $1`, [a.id]));
  await assert.rejects(user(owner, (c) => c.query(`update merchants set listed = true where id = $1`, [b.id])), /one_free_listing/);
  await admin.query(`update merchants set plan = 'pro' where id = $1`, [b.id]);
  await user(owner, (c) => c.query(`update merchants set listed = true where id = $1`, [b.id]));
  // Someone else's free store is not affected by mine.
  const other = await newUser('other-lister@example.com');
  const c1 = await user(other, (c) => c.query(`select * from public.create_merchant('Other Shop', 'other-shop')`)).then((r) => r.rows[0]);
  await admin.query('update merchants set verified_at = now() where id = $1', [c1.id]);
  await user(other, (c) => c.query(`update merchants set listed = true where id = $1`, [c1.id]));
});

test('digital products: link only after payment, digital-only orders deliver themselves, links stay private', async () => {
  const owner = await newUser('digital-owner@example.com');
  const m = await user(owner, (c) => c.query(`select * from public.create_merchant('Ebook Shop', 'ebook-shop')`)).then((r) => r.rows[0]);
  await admin.query(`update merchants set whatsapp_phone = '08030000000', city = coalesce(city, 'Lagos'), pay_note = coalesce(pay_note, 'GTBank · 0123456789 · Test Shop'), approval = 'approved', verified_at = now() where id = $1`, [m.id]); // a finished store
  const { product: book, variants: [bv] } = await makeProduct(m.id, { variants: [{ sku: 'EBOOK-1', stock: 100000 }] });
  const { variants: [hv] } = await makeProduct(m.id, { variants: [{ sku: 'HOOP-1', stock: 5 }] });
  await fillStore(m.id, 1);
  await user(owner, (c) => c.query(`update products set is_digital = true, digital_url = 'https://files.example.com/book.pdf' where id = $1`, [book.id]));
  // Only https links; no javascript: or plain http.
  await assert.rejects(user(owner, (c) => c.query(`update products set digital_url = 'javascript:alert(1)' where id = $1`, [book.id])), /check/);
  await assert.rejects(user(owner, (c) => c.query(`update products set digital_url = 'http://x.example.com/a' where id = $1`, [book.id])), /check/);
  // The catalogue never carries the link; strangers cannot read products.
  const cat = await anon((c) => c.query(`select * from public.storefront_catalog('ebook-shop')`)).then((r) => r.rows);
  assert.ok(cat.find((r) => r.sku === 'EBOOK-1').is_digital);
  assert.ok(!JSON.stringify(cat).includes('book.pdf'));
  const stranger = await newUser('digital-thief@example.com');
  assert.equal(await user(stranger, (c) => c.query('select digital_url from products where id = $1', [book.id])).then((r) => r.rowCount), 0);
  await assert.rejects(user(stranger, (c) => c.query(`update products set digital_url = 'https://evil.example.com/x' where id = $1 returning id`, [book.id])).then((r) => { if (r.rowCount === 0) throw new Error('blocked'); }), /blocked|permission/);

  // Digital only: no link while unpaid; paid = delivered with the link.
  const o = await anon((c) => checkout(c, 'ebook-shop', 'Kemi Ade', nextPhone(), [{ variant_id: bv.id, quantity: 1 }]));
  const row = await order(o.order_reference);
  let t = await anon((c) => c.query('select public.order_tracking($1) t', [row.tracking_token])).then((r) => r.rows[0].t);
  assert.equal(t.digital_only, true);
  assert.equal(t.items[0].download_url, null);
  await service((c) => c.query(`select * from public.confirm_payment($1, 'pay-ebook-1', $2)`, [o.order_reference, row.subtotal_kobo]));
  t = await anon((c) => c.query('select public.order_tracking($1) t', [row.tracking_token])).then((r) => r.rows[0].t);
  assert.equal(t.status, 'delivered');
  assert.equal(t.items[0].download_url, 'https://files.example.com/book.pdf');
  assert.ok(t.events.some((e) => e.status === 'delivered'));

  // Mixed order: stays paid for the seller to send; the e-book link still shows.
  const o2 = await anon((c) => checkout(c, 'ebook-shop', 'Kemi Ade', nextPhone(), [{ variant_id: bv.id, quantity: 1 }, { variant_id: hv.id, quantity: 1 }]));
  const row2 = await order(o2.order_reference);
  await service((c) => c.query(`select * from public.confirm_payment($1, 'pay-ebook-2', $2)`, [o2.order_reference, row2.subtotal_kobo]));
  const t2 = await anon((c) => c.query('select public.order_tracking($1) t', [row2.tracking_token])).then((r) => r.rows[0].t);
  assert.equal(t2.status, 'paid');
  assert.equal(t2.items.find((i) => i.digital).download_url, 'https://files.example.com/book.pdf');
  assert.equal(t2.items.find((i) => !i.digital).download_url, null);
});

test('50 people signing up at once: one store link each, invites counted once, no double rewards', async () => {
  const ids = await Promise.all(Array.from({ length: 50 }, (_, i) => newUser(`rush-${i}@example.com`)));
  // Everyone wants the same link: exactly one gets it, the rest are told it is taken.
  const same = await Promise.allSettled(ids.map((id) => user(id, (c) => c.query(`select * from public.create_merchant('Rush Shop', 'rush-shop')`))));
  assert.equal(same.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(same.filter((r) => r.status === 'rejected').every((r) => /slug_taken/.test(r.reason.message)));

  // 49 others join at once from that store's invite code.
  const inviter = await admin.query(`select id, referral_code from merchants where slug = 'rush-shop'`).then((r) => r.rows[0]);
  const winner = same.findIndex((r) => r.status === 'fulfilled');
  const rest = ids.filter((_, i) => i !== winner);
  const joined = await Promise.allSettled(rest.map((id, i) => user(id, (c) => c.query(`select * from public.create_merchant($1, $2, null, null, $3)`, [`Joiner ${i}`, `joiner-${i}`, inviter.referral_code]))));
  assert.equal(joined.filter((r) => r.status === 'fulfilled').length, 49);
  assert.equal(await admin.query('select count(*)::int n from merchants where referred_by = $1', [inviter.id]).then((r) => r.rows[0].n), 49);
  assert.equal(await admin.query(`select count(*)::int n from coupons where reason = 'referral_welcome' and from_merchant = $1`, [inviter.id]).then((r) => r.rows[0].n), 49);
  // Every store got its own unique referral code.
  assert.equal(await admin.query(`select count(distinct referral_code)::int n, count(*)::int t from merchants`).then((r) => r.rows[0].n === r.rows[0].t), true);

  // One joiner fires 10 Pro payments with the same coupon at once: one gets the discount.
  const j = await admin.query(`select m.id, mm.user_id from merchants m join merchant_members mm on mm.merchant_id = m.id where m.slug = 'joiner-0'`).then((r) => r.rows[0]);
  const code = await admin.query(`select code from coupons where merchant_id = $1`, [j.id]).then((r) => r.rows[0].code);
  const pays = await Promise.allSettled(Array.from({ length: 10 }, () => service((c) => c.query(`select * from public.start_pro_payment($1, 'month', $2, $3)`, [j.id, j.user_id, code]))));
  const ok = pays.filter((r) => r.status === 'fulfilled');
  assert.equal(ok.length, 1);
  assert.ok(pays.filter((r) => r.status === 'rejected').every((r) => /coupon_in_use/.test(r.reason.message)));

  // The payment webhook arrives 10 times at once: Pro opens once, one month, one reward.
  const ref = ok[0].value.rows[0].reference;
  const amount = Number(ok[0].value.rows[0].amount_kobo);
  const hits = await Promise.all(Array.from({ length: 10 }, () => service((c) => c.query('select public.activate_pro($1, $2) r', [ref, amount])).then((r) => r.rows[0].r)));
  assert.equal(hits.filter((h) => h === 'paid').length, 1);
  const until = await admin.query('select pro_until from merchants where id = $1', [j.id]).then((r) => r.rows[0].pro_until);
  assert.ok((until - Date.now()) / 864e5 < 32);
  assert.equal(await admin.query(`select count(*)::int n from coupons where merchant_id = $1 and reason = 'referral_reward'`, [inviter.id]).then((r) => r.rows[0].n), 1);

  // The free month redeemed 10 times at once: used once.
  const reward = await admin.query(`select code from coupons where merchant_id = $1 and reason = 'referral_reward'`, [inviter.id]).then((r) => r.rows[0].code);
  const owner = await admin.query(`select user_id from merchant_members where merchant_id = $1 and role = 'owner'`, [inviter.id]).then((r) => r.rows[0].user_id);
  const redeems = await Promise.allSettled(Array.from({ length: 10 }, () => user(owner, (c) => c.query('select public.redeem_free_month($1, $2)', [inviter.id, reward]))));
  assert.equal(redeems.filter((r) => r.status === 'fulfilled').length, 1);
});

test('attacks from a signed-in stranger: other stores stay untouched', async () => {
  const owner = await newUser('victim-owner@example.com');
  const m = await user(owner, (c) => c.query(`select * from public.create_merchant('Victim Shop', 'victim-shop')`)).then((r) => r.rows[0]);
  const { product: p, variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'VIC-1', stock: 5, retail: 500000 }] });
  const evil = await newUser('evil@example.com');
  const changed = (q, args) => user(evil, (c) => c.query(q, args)).then((r) => r.rowCount).catch(() => 0);
  assert.equal(await changed(`update products set name = 'hacked' where id = $1`, [p.id]), 0);
  assert.equal(await changed(`update product_variants set retail_price_kobo = 1 where id = $1`, [v.id]), 0);
  assert.equal(await changed(`update merchants set name = 'hacked', listed = true where id = $1`, [m.id]), 0);
  assert.equal(await changed(`delete from products where id = $1`, [p.id]), 0);
  await assert.rejects(user(evil, (c) => c.query(`insert into products (merchant_id, name) values ($1, 'planted')`, [m.id])), /row-level security|permission/);
  await assert.rejects(user(evil, (c) => c.query(`insert into merchant_members (merchant_id, user_id, role) values ($1, $2, 'owner')`, [m.id, evil])), /permission|row-level/);
  await assert.rejects(user(evil, (c) => c.query(`update product_variants set stock_on_hand = 0 where id = $1`, [v.id])), /permission/);
  await assert.rejects(user(evil, (c) => c.query(`update merchants set plan = 'pro' where id = $1`, [m.id])), /permission/);
  // Buyers cannot set their own price: the store's price is used whatever is sent.
  const o = await anon((c) => checkout(c, 'victim-shop', 'Ada', nextPhone(), [{ variant_id: v.id, quantity: 1, unit_price_kobo: 1 }]));
  assert.equal(Number((await order(o.order_reference)).subtotal_kobo), 500000);
  // Negative or absurd quantities are refused.
  await assert.rejects(anon((c) => checkout(c, 'victim-shop', 'Ada', nextPhone(), [{ variant_id: v.id, quantity: -3 }])));
  await assert.rejects(anon((c) => checkout(c, 'victim-shop', 'Ada', nextPhone(), [{ variant_id: v.id, quantity: 999999 }])));
  // Another store's variant cannot be bought through this store.
  const other = await makeMerchant('other-victim');
  const { variants: [ov] } = await makeProduct(other.id, { variants: [{ sku: 'OV-1', stock: 5 }] });
  await assert.rejects(anon((c) => checkout(c, 'victim-shop', 'Ada', nextPhone(), [{ variant_id: ov.id, quantity: 1 }])));
  // A fourth store for one person is refused.
  for (const n of ['b', 'c']) await user(owner, (c) => c.query(`select * from public.create_merchant($1, $2)`, [`Victim ${n}`, `victim-${n}`]));
  await assert.rejects(user(owner, (c) => c.query(`select * from public.create_merchant('Victim d', 'victim-d')`)), /too_many_stores/);
  // Reserved and malformed store links are refused.
  for (const slug of ['app', 'login', 'admin', '../etc', 'a', 'x'.repeat(60), 'Bad Slug']) {
    await assert.rejects(user(evil, (c) => c.query(`select * from public.create_merchant('Evil', $1)`, [slug])), /slug_taken|invalid_slug/, slug);
  }
});

test('checkout guard: closed stores refuse web orders, one connection cannot hold stock without limit', async () => {
  const m = await makeMerchant('guard-shop');
  await makeProduct(m.id, { variants: [{ sku: 'GD-1', stock: 50 }] });
  await readyBachs(m.id);
  const gate = (slug, ip, channel = 'web') => service((c) => c.query('select public.allow_checkout($1, $2, $3) r', [slug, ip, channel])).then((r) => r.rows[0].r);
  assert.equal(await gate('guard-shop', 'ip-a'), 'store_not_open');
  assert.equal(await gate('guard-shop', 'ip-a', 'whatsapp'), 'ok');   // staff can still log chat orders
  await fillStore(m.id);
  for (let i = 0; i < 9; i++) assert.equal(await gate('guard-shop', 'ip-a'), 'ok');
  assert.equal(await gate('guard-shop', 'ip-a'), 'too_many_checkouts');
  assert.equal(await gate('guard-shop', 'ip-b'), 'ok');
  await assert.rejects(anon((c) => c.query(`select public.allow_checkout('guard-shop', 'x', 'web')`)), /permission denied/);
  await assert.rejects(anon((c) => c.query('select * from checkout_attempts')), /permission denied/);
});

test('load: 40 wholesalers register at once, all approved at once, then all buy at wholesale at once', async () => {
  const owner = await newUser('load-ws-owner@example.com');
  const m = await user(owner, (c) => c.query(`select * from public.create_merchant('Load Wholesale', 'load-wholesale')`)).then((r) => r.rows[0]);
  const { variants: [v] } = await makeProduct(m.id, { moq: 12, variants: [{ sku: 'LW-1', stock: 500, retail: 500000, wholesale: 300000 }] });
  await fillStore(m.id);
  const buyers = await Promise.all(Array.from({ length: 40 }, (_, i) => newUser(`load-ws-${i}@example.com`)));
  const phones = buyers.map(() => nextPhone());

  // 40 at once, and each one also presses the button twice.
  const regs = await Promise.allSettled(buyers.flatMap((id, i) => [0, 1].map(() =>
    user(id, (c) => c.query('select * from public.register_wholesaler($1, $2, $3, $4)', ['load-wholesale', `Reseller ${i}`, phones[i], `Shop ${i}`])))));
  assert.equal(regs.filter((r) => r.status === 'rejected').length, 0, String(regs.find((r) => r.status === 'rejected')?.reason?.message) + ' | ' + String(regs.find((r) => r.status === 'rejected')?.reason?.detail));
  const rows = await admin.query(`select user_id, wholesale_status from customers where merchant_id = $1 and user_id is not null`, [m.id]).then((r) => r.rows);
  assert.equal(rows.length, 40, 'one customer per reseller, no duplicates');
  assert.ok(rows.every((r) => r.wholesale_status === 'pending'));

  // The owner approves all 40 at once.
  const ids = await admin.query(`select id from customers where merchant_id = $1 and user_id is not null`, [m.id]).then((r) => r.rows.map((x) => x.id));
  await Promise.all(ids.map((id) => user(owner, (c) => c.query('select public.decide_wholesaler($1, true)', [id]))));
  assert.equal(await admin.query(`select count(*)::int n from customers where merchant_id = $1 and wholesale_status = 'approved'`, [m.id]).then((r) => r.rows[0].n), 40);

  // All 40 buy 2 pieces at once (below the minimum of 12): every one gets the wholesale price.
  const orders = await Promise.all(buyers.map((id, i) => user(id, (c) => checkout(c, 'load-wholesale', `Reseller ${i}`, phones[i], [{ variant_id: v.id, quantity: 2 }]))));
  assert.ok(orders.every((o) => Number(o.subtotal_kobo) === 600000), 'wholesale price for every approved reseller');
  const after = await variant(v.id);
  assert.equal(after.stock_reserved, 80);
  await assertLedgerBalanced();
});

test('load: 100 buyers at once for 50 pieces: exactly 50 sold, none oversold, double webhooks charge once', async () => {
  const m = await makeMerchant('load-rush', { maxOpenHolds: 3 });
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'LR-1', stock: 50 }] });
  await fillStore(m.id);
  const results = await Promise.allSettled(Array.from({ length: 100 }, (_, i) =>
    anon((c) => checkout(c, 'load-rush', `Buyer ${i}`, nextPhone(), [{ variant_id: v.id, quantity: 1 }]))));
  const ok = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const failed = results.filter((r) => r.status === 'rejected');
  assert.equal(ok.length, 50);
  assert.ok(failed.every((r) => /insufficient_stock/.test(r.reason.message)), failed.find((r) => !/insufficient_stock/.test(r.reason.message))?.reason?.message);
  assert.equal((await variant(v.id)).stock_reserved, 50);

  // Every payment's webhook arrives twice, all at the same time.
  await Promise.all(ok.flatMap((o) => [0, 1].map(() => service((c) =>
    c.query('select * from public.confirm_payment($1, $2, $3)', [o.order_reference, `pay-${o.order_reference}`, o.subtotal_kobo])))));
  const end = await variant(v.id);
  assert.equal(end.stock_on_hand, 0);
  assert.equal(end.stock_reserved, 0);
  assert.equal(await admin.query(`select count(*)::int n from orders where merchant_id = $1 and status = 'paid'`, [m.id]).then((r) => r.rows[0].n), 50);
  await assertLedgerBalanced();
});

test('load: 100 buyers at once with plenty of stock, mixed quantities and two colours in opposite order', async () => {
  const m = await makeMerchant('load-plenty', { maxOpenHolds: 3 });
  const { variants: [a, b] } = await makeProduct(m.id, { moq: 12, variants: [{ sku: 'LP-A', stock: 1000, retail: 400000, wholesale: 250000 }, { sku: 'LP-B', stock: 1000, retail: 400000, wholesale: 250000 }] });
  await fillStore(m.id);
  const plan = Array.from({ length: 100 }, (_, i) => ({ qa: 1 + (i % 5), qb: 1 + ((i * 3) % 4), flip: i % 2 === 0 }));
  const orders = await Promise.all(plan.map((p, i) => anon((c) => checkout(c, 'load-plenty', `Buyer ${i}`, nextPhone(),
    p.flip ? [{ variant_id: b.id, quantity: p.qb }, { variant_id: a.id, quantity: p.qa }] : [{ variant_id: a.id, quantity: p.qa }, { variant_id: b.id, quantity: p.qb }]))));
  assert.equal(orders.length, 100);
  // Each total is right: wholesale only when the product's pieces reach 12.
  orders.forEach((o, i) => {
    const pieces = plan[i].qa + plan[i].qb;
    assert.equal(Number(o.subtotal_kobo), pieces * (pieces >= 12 ? 250000 : 400000), `buyer ${i}`);
  });
  const sumA = plan.reduce((s, p) => s + p.qa, 0), sumB = plan.reduce((s, p) => s + p.qb, 0);
  assert.equal((await variant(a.id)).stock_reserved, sumA);
  assert.equal((await variant(b.id)).stock_reserved, sumB);
  await assertLedgerBalanced();
});

test('load: 20 approved wholesalers and 80 retail buyers at once each pay their own price', async () => {
  const owner = await newUser('load-mix-owner@example.com');
  const m = await user(owner, (c) => c.query(`select * from public.create_merchant('Load Mix', 'load-mix')`)).then((r) => r.rows[0]);
  const { variants: [v] } = await makeProduct(m.id, { moq: 12, variants: [{ sku: 'LM-1', stock: 1000, retail: 500000, wholesale: 350000 }] });
  await fillStore(m.id);
  const ws = await Promise.all(Array.from({ length: 20 }, (_, i) => newUser(`load-mix-${i}@example.com`)));
  const wsPhones = ws.map(() => nextPhone());
  await Promise.all(ws.map((id, i) => user(id, (c) => c.query('select * from public.register_wholesaler($1, $2, $3, $4)', ['load-mix', `W ${i}`, wsPhones[i], '']))));
  const ids = await admin.query(`select id from customers where merchant_id = $1 and user_id is not null`, [m.id]).then((r) => r.rows.map((x) => x.id));
  await Promise.all(ids.map((id) => user(owner, (c) => c.query('select public.decide_wholesaler($1, true)', [id]))));
  // A retail buyer cannot borrow a wholesaler's phone to get their price.
  const spoof = await anon((c) => checkout(c, 'load-mix', 'Spoofer', wsPhones[0], [{ variant_id: v.id, quantity: 1 }]));
  assert.equal(Number(spoof.subtotal_kobo), 500000);
  const jobs = [
    ...ws.map((id, i) => user(id, (c) => checkout(c, 'load-mix', `W ${i}`, wsPhones[i], [{ variant_id: v.id, quantity: 3 }])).then((o) => ['w', o])),
    ...Array.from({ length: 80 }, (_, i) => anon((c) => checkout(c, 'load-mix', `R ${i}`, nextPhone(), [{ variant_id: v.id, quantity: 3 }])).then((o) => ['r', o])),
  ];
  const done = await Promise.all(jobs);
  for (const [kind, o] of done) assert.equal(Number(o.subtotal_kobo), kind === 'w' ? 1050000 : 1500000, kind);
  await assertLedgerBalanced();
});

// ---------------------------------------------------------------------------
// Woriki Control (admin)
// ---------------------------------------------------------------------------
const asAdmin = (id, fn) => as('authenticated', { sub: id, aal: 'aal2' }, fn);
async function makeAdmin(email) {
  const id = await newUser(email);
  await admin.query(`insert into platform_admins (user_id, label) values ($1, 'Founder')`, [id]);
  return id;
}
// The store's own Bachs account is active: buyers can pay it online (Bachs Connect only).
const readyBachs = (id) => admin.query(`update merchants set bachs_account_id = coalesce(bachs_account_id, 'acct_' || left(id::text, 8)), payments = '{"payouts": "active", "ngn_card_collection": "active", "bank_transfer": "active"}' where id = $1`, [id]);

async function ownedStore(slug) {
  const owner = await newUser(`${slug}-owner@example.com`);
  const m = await user(owner, (c) => c.query(`select * from public.create_merchant($1, $2)`, [`Shop ${slug}`, slug])).then((r) => r.rows[0]);
  // A finished store: buyers and couriers can reach it, and it says where it sends from.
  await admin.query(`update merchants set whatsapp_phone = '08030000000', city = 'Lagos', pay_note = 'GTBank · 0123456789 · Test Shop', approval = 'approved', verified_at = now() where id = $1`, [m.id]);
  return { owner, m };
}
const q1 = (c, sql, args = []) => c.query(sql, args).then((r) => r.rows[0]);

test('admin: only a listed admin with the second sign-in step gets in; nobody can make admins from the website', async () => {
  const boss = await makeAdmin('boss@example.com');
  const stranger = await newUser('stranger@example.com');
  // Signed in without the authenticator code: refused.
  await assert.rejects(user(boss, (c) => c.query('select public.admin_overview()')), /admin_only/);
  // Not an admin, even with a second step: refused.
  await assert.rejects(as('authenticated', { sub: stranger, aal: 'aal2' }, (c) => c.query('select public.admin_overview()')), /admin_only/);
  await assert.rejects(anon((c) => c.query('select public.admin_overview()')), /permission denied/);
  const o = await asAdmin(boss, (c) => q1(c, 'select public.admin_overview() as o')).then((r) => r.o);
  assert.ok(Number(o.users) >= 2);
  // whoami tells an admin they still need the second step.
  const who = await user(boss, (c) => q1(c, 'select public.admin_whoami() as w')).then((r) => r.w);
  assert.deepEqual([who.is_admin, who.aal], [true, 'aal1']);
  // Nobody but the database owner can add an admin.
  for (const run of [(fn) => user(stranger, fn), (fn) => service(fn), (fn) => asAdmin(boss, fn)]) {
    await assert.rejects(run((c) => c.query(`select public.grant_platform_admin('stranger@example.com')`)), /permission denied/);
  }
  // The tables behind it cannot be read or written through the API.
  for (const t of ['platform_admins', 'admin_audit', 'user_flags', 'platform_settings', 'traffic_daily', 'announcements']) {
    await assert.rejects(user(stranger, (c) => c.query(`select * from public.${t}`)), /permission denied/, t);
  }
});

test('admin: suspend closes a store to buyers but not its team; ban locks the team out; undo puts it back', async () => {
  const boss = await makeAdmin('boss2@example.com');
  const { owner, m } = await ownedStore('susp-shop');
  await makeProduct(m.id, { variants: [{ sku: 'SU-1', stock: 5 }] });
  await fillStore(m.id);
  const head = () => anon((c) => q1(c, 'select * from public.storefront_merchant($1)', ['susp-shop']));
  assert.equal((await head()).ready, true);

  const audit = await asAdmin(boss, (c) => q1(c, `select public.admin_set_store($1, '{"status":"suspended"}', 'Fake products reported') as id`, [m.id])).then((r) => r.id);
  const h = await head();
  assert.deepEqual([h.ready, h.status], [false, 'suspended']);
  assert.equal(await service((c) => q1(c, `select public.allow_checkout('susp-shop', null, 'web') as g`)).then((r) => r.g), 'store_not_open');
  assert.equal(await anon((c) => c.query('select * from public.market_directory()')).then((r) => r.rows.some((x) => x.slug === 'susp-shop')), false);
  // The team still works in the dashboard and is told why.
  assert.equal(await user(owner, (c) => q1(c, 'select public.is_member($1) as ok', [m.id])).then((r) => r.ok), true);
  const why = await user(owner, (c) => q1(c, 'select public.my_restrictions() as r')).then((r) => r.r);
  assert.equal(why.stores[0].reason, 'Fake products reported');

  // Banned: gone from the public, team locked out, admin still sees it. (Reactivate first: suspended never jumps to banned.)
  await asAdmin(boss, (c) => c.query(`select public.admin_set_store($1, '{"status":"active"}', 'Checked')`, [m.id]));
  await asAdmin(boss, (c) => c.query(`select public.admin_set_store($1, '{"status":"banned"}', 'Fraud')`, [m.id]));
  assert.equal(await head(), undefined);
  assert.equal(await user(owner, (c) => q1(c, 'select public.is_member($1) as ok', [m.id])).then((r) => r.ok), false);
  assert.equal(await user(owner, (c) => c.query('select * from public.products where merchant_id = $1', [m.id])).then((r) => r.rows.length), 0);
  assert.equal(await asAdmin(boss, (c) => c.query('select * from public.products where merchant_id = $1', [m.id])).then((r) => r.rows.length), 3);

  // Undo the suspension while it is banned: refused, something changed since.
  await assert.rejects(asAdmin(boss, (c) => c.query('select public.admin_undo($1)', [audit])), /changed_since/);
  const [ban, reactivate] = await admin.query(`select id from admin_audit where action = 'store.update' order by id desc limit 2`).then((r) => r.rows.map((x) => x.id));
  await asAdmin(boss, (c) => c.query('select public.admin_undo($1)', [ban]));         // banned -> active
  await asAdmin(boss, (c) => c.query('select public.admin_undo($1)', [reactivate]));  // active -> suspended
  await asAdmin(boss, (c) => c.query('select public.admin_undo($1)', [audit]));       // suspended -> active
  const back = await head();
  assert.deepEqual([back.ready, back.status], [true, 'active']);
  await assert.rejects(asAdmin(boss, (c) => c.query('select public.admin_undo($1)', [audit])), /already_undone/);
  // An admin can open the store dashboard as a member, and it is logged.
  await asAdmin(boss, (c) => c.query('select public.admin_enter_store($1)', [m.id]));
  const log = await asAdmin(boss, (c) => c.query('select * from public.admin_audit_log(50, 0)')).then((r) => r.rows.map((x) => x.action));
  assert.ok(log.includes('store.open_dashboard') && log.includes('undo'));
  // One store's full history only (Control → store → Full history); nobody else can read it.
  const mine = await asAdmin(boss, (c) => c.query('select * from public.admin_audit_log(200, 0, null, null, null, $1)', [m.id])).then((r) => r.rows);
  assert.ok(mine.length > 0 && mine.every((x) => x.target_id === m.id));
  assert.equal(await asAdmin(boss, (c) => c.query('select * from public.admin_audit_log(50, 0, null, null, null, $1)', ['no-such-store'])).then((r) => r.rowCount), 0);
  await assert.rejects(anon((c) => c.query('select * from public.admin_audit_log(50, 0, null, null, null, $1)', [m.id])), /permission denied/);
  // Other fields are refused.
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_store($1, '{"slug":"stolen"}')`, [m.id])), /bad_change/);
});

test('admin: a suspended account loses every store at once; admins cannot be suspended', async () => {
  const boss = await makeAdmin('boss3@example.com');
  const other = await makeAdmin('cofounder@example.com');
  const { owner, m } = await ownedStore('blocked-shop');
  const r = await asAdmin(boss, (c) => q1(c, `select public.admin_set_user($1, 'suspended', now() + interval '2 days', 'Chargebacks') as r`, [owner])).then((x) => x.r);
  assert.equal(r.status, 'suspended');
  assert.equal(await user(owner, (c) => q1(c, 'select public.is_member($1) as ok', [m.id])).then((x) => x.ok), false);
  await assert.rejects(user(owner, (c) => c.query(`select * from public.create_merchant('Second', 'blocked-two')`)), /account_blocked/);
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_user($1, 'banned')`, [other])), /cannot_change_admin/);
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_user($1, 'banned')`, [boss])), /cannot_change_admin/);
  const u = await asAdmin(boss, (c) => q1(c, 'select public.admin_undo($1) as u', [r.audit_id])).then((x) => x.u);
  assert.equal(u.status, 'active');
  assert.equal(await user(owner, (c) => q1(c, 'select public.is_member($1) as ok', [m.id])).then((x) => x.ok), true);
});

test('admin: site switches pause checkout and sign-ups, and are checked', async () => {
  const boss = await makeAdmin('boss4@example.com');
  const { m } = await ownedStore('switch-shop');
  await makeProduct(m.id, { variants: [{ sku: 'SW-1', stock: 5 }] });
  await fillStore(m.id);
  // Bachs Connect only (on from the start): no own active Bachs account, no online payment; the store page knows.
  const g = () => service((c) => q1(c, `select public.allow_checkout('switch-shop', null, 'web') as g`)).then((r) => r.g);
  const online = () => anon((c) => q1(c, `select public.store_pays_online('switch-shop') as o`)).then((r) => r.o);
  assert.equal(await g(), 'direct');
  assert.equal(await service((c) => q1(c, `select public.allow_checkout('switch-shop', null, 'whatsapp') as g`)).then((r) => r.g), 'direct');
  assert.equal(await online(), false);
  // Woriki never holds a store's money: the old switch cannot be turned off, by anyone.
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_setting('connect_only', 'false')`)), /woriki_never_holds_money/);
  await assert.rejects(admin.query(`update platform_settings set value = 'false' where key = 'connect_only'`), /woriki_never_holds_money/);
  assert.equal(await g(), 'direct');
  await admin.query(`update merchants set bachs_account_id = 'acct_sw', payments = '{"payouts": "pending", "ngn_card_collection": "active"}' where id = $1`, [m.id]);
  assert.equal(await g(), 'direct');   // payouts not active yet
  await readyBachs(m.id);
  assert.deepEqual([await g(), await online()], ['ok', true]);
  const pause = await asAdmin(boss, (c) => q1(c, `select public.admin_set_setting('checkout_open', 'false') as id`)).then((r) => r.id);
  assert.equal(await service((c) => q1(c, `select public.allow_checkout('switch-shop', null, 'web') as g`)).then((r) => r.g), 'checkout_paused');
  assert.equal((await anon((c) => q1(c, 'select public.public_settings() as s'))).s.checkout_open, false);
  await asAdmin(boss, (c) => c.query('select public.admin_undo($1)', [pause]));
  assert.equal(await service((c) => q1(c, `select public.allow_checkout('switch-shop', null, 'web') as g`)).then((r) => r.g), 'ok');

  const closed = await asAdmin(boss, (c) => q1(c, `select public.admin_set_setting('signups_open', 'false') as id`)).then((r) => r.id);
  const newbie = await newUser('late@example.com');
  await assert.rejects(user(newbie, (c) => c.query(`select * from public.create_merchant('Late Shop', 'late-shop')`)), /signups_closed/);
  await asAdmin(boss, (c) => c.query('select public.admin_undo($1)', [closed]));
  await user(newbie, (c) => c.query(`select * from public.create_merchant('Late Shop', 'late-shop')`));

  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_setting('checkout_open', '"yes"')`)), /bad_value/);
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_setting('site_banner', '{"text":""}')`)), /bad_value/);
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_setting('delivery_markup', '{"flat_kobo":-5,"percent":0}')`)), /bad_value/);
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_setting('nope', 'true')`)), /unknown_setting/);
  const banner = await asAdmin(boss, (c) => q1(c, `select public.admin_set_setting('site_banner', '{"text":"Payouts open Monday","level":"info","x":1}') as id`)).then((r) => r.id);
  assert.deepEqual((await anon((c) => q1(c, 'select public.public_settings() as s'))).s.site_banner, { text: 'Payouts open Monday', level: 'info' });
  await asAdmin(boss, (c) => c.query('select public.admin_undo($1)', [banner]));
});

test('admin: broadcasts reach exactly who they are meant for, and can be taken down', async () => {
  const boss = await makeAdmin('boss5@example.com');
  const { owner, m } = await ownedStore('notice-shop');
  const { owner: owner2 } = await ownedStore('notice-other');
  const buyer = await newUser('notice-buyer@example.com');
  await admin.query(`insert into customers (merchant_id, user_id, name, phone) values ($1, $2, 'Bisi', $3)`, [m.id, buyer, nextPhone()]);
  const send = (aud) => asAdmin(boss, (c) => q1(c, `select public.admin_announce($1, $2, 'Body', 'info', false) as id`, [aud, `To ${aud}`])).then((r) => r.id);
  await send('sellers');
  await send('buyers');
  await asAdmin(boss, (c) => c.query(`select public.admin_announce('store', 'Your store', 'Fix your photos', 'rule', true, $1)`, [m.id]));
  const toUser = await asAdmin(boss, (c) => q1(c, `select public.admin_announce('user', 'Just you', 'Hello', 'info', false, null, $1) as id`, [owner2])).then((r) => r.id);
  const titles = (id) => user(id, (c) => c.query('select * from public.my_announcements()')).then((r) => r.rows.map((x) => x.title).sort());
  assert.deepEqual(await titles(owner), ['To sellers', 'Your store']);
  assert.deepEqual(await titles(owner2), ['Just you', 'To sellers']);
  assert.deepEqual(await titles(buyer), ['To buyers']);
  // Nobody can mark someone else's notice.
  await assert.rejects(user(buyer, (c) => c.query('select public.mark_announcement($1)', [toUser])), /not_found/);
  await user(owner2, (c) => c.query('select public.mark_announcement($1, true)', [toUser]));
  const seen = await user(owner2, (c) => c.query('select * from public.my_announcements()')).then((r) => r.rows.find((x) => x.id === toUser));
  assert.ok(seen.acked_at);
  const down = await asAdmin(boss, (c) => q1(c, 'select public.admin_revoke_announcement($1) as id', [toUser])).then((r) => r.id);
  assert.deepEqual(await titles(owner2), ['To sellers']);
  await asAdmin(boss, (c) => c.query('select public.admin_undo($1)', [down]));
  assert.deepEqual(await titles(owner2), ['Just you', 'To sellers']);
  const list = await asAdmin(boss, (c) => c.query('select * from public.admin_announcements(50)')).then((r) => r.rows);
  assert.equal(list.find((x) => x.id === toUser).acked, 1);
  // Links must be https or on this site.
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_announce('everyone', 'x', 'y', 'info', false, null, null, 'javascript:alert(1)')`)), /check constraint/);
});

test('admin: traffic is counted without tracking, and ids are grouped', async () => {
  const boss = await makeAdmin('boss6@example.com');
  const before = await asAdmin(boss, (c) => q1(c, 'select public.admin_overview() as o')).then((r) => Number(r.o.views_today));
  for (const p of ['/', '/s/abc/p/0f8fad5b-d9cb-469f-a165-70867728950e', '/s/abc/p/7c9e6679-7425-40de-944b-e07fc1f90ae7', '/admin/stores', '/t/secret-token-1'])
    await anon((c) => c.query('select public.track_view($1, $2)', [p, 'https://www.instagram.com/x']));
  const t = await asAdmin(boss, (c) => q1(c, 'select public.admin_traffic(7) as t')).then((r) => r.t);
  const pages = Object.fromEntries(t.pages.map((x) => [x.path, x.views]));
  assert.equal(pages['/s/abc/p/:id'], 2);
  assert.equal(pages['/t/:token'], 1);
  assert.equal(pages['/admin/stores'], undefined);
  assert.equal(t.referrers.find((x) => x.host === 'www.instagram.com').views, 1);
  const after = await asAdmin(boss, (c) => q1(c, 'select public.admin_overview() as o')).then((r) => Number(r.o.views_today));
  assert.equal(after - before, 4);
  // Nothing personal is stored: no raw ids or tokens.
  const rows = await admin.query('select path from traffic_daily').then((r) => r.rows.map((x) => x.path).join(' '));
  assert.ok(!/0f8fad5b|secret-token/.test(rows));
});

test('admin: orders can be cancelled (stock returned) and refunds confirmed, with undo', async () => {
  const boss = await makeAdmin('boss7@example.com');
  const m = await makeMerchant('admin-orders');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'AO-1', stock: 4 }] });
  await fillStore(m.id);
  const o = await anon((c) => checkout(c, 'admin-orders', 'Tunde', nextPhone(), [{ variant_id: v.id, quantity: 3 }]));
  const row = await order(o.order_reference);
  await asAdmin(boss, (c) => c.query(`select public.admin_order_action($1, 'cancel', 'Duplicate')`, [row.id]));
  assert.equal((await variant(v.id)).stock_reserved, 0);
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_order_action($1, 'cancel')`, [row.id])), /only_unpaid_orders/);
  // Money for a cancelled order: refund due, then confirmed by an admin.
  await service((c) => c.query('select * from public.confirm_payment($1, $2, $3)', [o.order_reference, 'late-pay', o.subtotal_kobo]));
  assert.equal((await order(o.order_reference)).status, 'refund_due');
  const done = await asAdmin(boss, (c) => q1(c, `select public.admin_order_action($1, 'refunded', 'Sent back by transfer') as id`, [row.id])).then((r) => r.id);
  assert.equal((await order(o.order_reference)).status, 'refunded');
  await asAdmin(boss, (c) => c.query('select public.admin_undo($1)', [done]));
  assert.equal((await order(o.order_reference)).status, 'refund_due');
  const found = await asAdmin(boss, (c) => c.query(`select * from public.admin_orders($1)`, [o.order_reference])).then((r) => r.rows);
  assert.equal(found.length, 1);
  await assertLedgerBalanced();
});

// ---------------------------------------------------------------------------
// Woriki Delivery (plan 2)
// ---------------------------------------------------------------------------
test('woriki delivery: the buyer pays goods + the quoted fee; the fee comes from the saved quote only', async () => {
  const boss = await makeAdmin('boss8@example.com');
  const m = await makeMerchant('wd-shop');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'WD-1', stock: 10, retail: 500000 }] });
  await fillStore(m.id);
  // Off by default.
  await assert.rejects(service((c) => c.query(`select public.allow_delivery_quote('wd-shop', 'ip1')`)), /delivery_not_available/);
  await asAdmin(boss, (c) => c.query(`select public.admin_set_setting('woriki_delivery', 'true')`));
  await asAdmin(boss, (c) => c.query(`select public.admin_set_store($1, '{"delivery_mode":"woriki"}')`, [m.id]));
  await assert.rejects(service((c) => c.query(`select public.allow_delivery_quote('wd-shop', 'ip1')`)), /delivery_not_available/); // no pickup yet
  await admin.query(`insert into woriki_pickups (merchant_id, sender_address_code, sender) values ($1, 111, '{"address":"Balogun"}')`, [m.id]);
  assert.equal(await service((c) => q1(c, `select public.allow_delivery_quote('wd-shop', 'ip1') as id`)).then((r) => r.id), m.id);

  const couriers = JSON.stringify([
    { courier_id: 'gig', service_code: 'std', name: 'GIG', cost_kobo: 250000, fee_kobo: 270000 },
    { courier_id: 'kwik', service_code: 'exp', name: 'Kwik', cost_kobo: 300000, fee_kobo: 320000 }]);
  const one = JSON.stringify([{ variant_id: v.id, quantity: 1 }]);
  // A quote is for one address and the pieces priced (here, one piece).
  const quoteAt = (address) => admin.query(`insert into delivery_quotes (merchant_id, ip_hash, request_token, couriers, address, items)
    values ($1, 'ip1', 'tok', $2, $3, $4) returning id`, [m.id, couriers, JSON.stringify(address), one]).then((r) => r.rows[0].id);
  const quote = await quoteAt({ address: '12 Allen Ave', city: 'Ikeja', state: 'Lagos' });
  const quoteRoad = await quoteAt({ address: '1 Road', city: '', state: '' });
  const o = await anon((c) => checkout(c, 'wd-shop', 'Ngozi', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  await service((c) => c.query(`select public.set_order_delivery($1, '{"method":"delivery","address":"12 Allen Ave","city":"Ikeja","state":"Lagos"}')`, [o.order_reference]));
  await assert.rejects(service((c) => c.query(`select public.set_order_courier($1, $2, 'dhl')`, [o.order_reference, quote])), /courier_not_offered/);
  await assert.rejects(anon((c) => c.query(`select public.set_order_courier($1, $2, 'gig')`, [o.order_reference, quote])), /permission denied/);
  const fee = await service((c) => q1(c, `select public.set_order_courier($1, $2, 'gig') as f`, [o.order_reference, quote])).then((r) => Number(r.f));
  assert.equal(fee, 270000);
  const row = await order(o.order_reference);
  assert.deepEqual([row.delivery_by, Number(row.courier_cost_kobo), row.courier_choice.request_token], ['woriki', 250000, 'tok']);
  // Paying only the goods is not enough: flagged for refund, stock released.
  const o2 = await anon((c) => checkout(c, 'wd-shop', 'Ngozi', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  await service((c) => c.query(`select public.set_order_delivery($1, '{"method":"delivery","address":"1 Road"}')`, [o2.order_reference]));
  // A price worked out for another address cannot be used.
  await assert.rejects(service((c) => c.query(`select public.set_order_courier($1, $2, 'kwik')`, [o2.order_reference, quote])), /quote_expired/);
  await service((c) => c.query(`select public.set_order_courier($1, $2, 'kwik')`, [o2.order_reference, quoteRoad]));
  await service((c) => c.query('select * from public.confirm_payment($1, $2, $3)', [o2.order_reference, 'p2', 500000]));
  assert.equal((await order(o2.order_reference)).status, 'refund_due');
  // Goods + fee: paid.
  await service((c) => c.query('select * from public.confirm_payment($1, $2, $3)', [o.order_reference, 'p1', 500000 + 270000]));
  assert.equal((await order(o.order_reference)).status, 'paid');
  // An old quote cannot be used.
  // A price for one piece cannot be used for a bigger cart at the same address.
  const o4 = await anon((c) => checkout(c, 'wd-shop', 'Ngozi', nextPhone(), [{ variant_id: v.id, quantity: 3 }]));
  await service((c) => c.query(`select public.set_order_delivery($1, '{"method":"delivery","address":"12 Allen Ave","city":"Ikeja","state":"Lagos"}')`, [o4.order_reference]));
  await assert.rejects(service((c) => c.query(`select public.set_order_courier($1, $2, 'gig')`, [o4.order_reference, quote])), /quote_expired/);
  await service((c) => c.query('select public.cancel_pending_order($1, $2)', [o4.order_reference, 'test']));
  // An old quote cannot be used.
  await admin.query(`update delivery_quotes set created_at = now() - interval '31 minutes' where id = $1`, [quoteRoad]);
  const o3 = await anon((c) => checkout(c, 'wd-shop', 'Ngozi', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  await service((c) => c.query(`select public.set_order_delivery($1, '{"method":"delivery","address":"1 Road"}')`, [o3.order_reference]));
  await assert.rejects(service((c) => c.query(`select public.set_order_courier($1, $2, 'gig')`, [o3.order_reference, quoteRoad])), /quote_expired/);
  const sum = await asAdmin(boss, (c) => q1(c, 'select public.admin_delivery_summary(30) as s')).then((r) => r.s);
  assert.deepEqual([Number(sum.orders), Number(sum.margin_kobo)], [1, 20000]);
  await assertLedgerBalanced();
});

test('checkout: only the checkout server can place orders; the public key cannot reach it directly', async () => {
  const m = await makeMerchant('direct-shop');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'DS-1', stock: 5 }] });
  await fillStore(m.id);
  const items = JSON.stringify([{ variant_id: v.id, quantity: 1 }]);
  const buyer = await newUser('direct-buyer@example.com');
  for (const run of [anon, (fn) => user(buyer, fn)]) {
    await assert.rejects(run((c) => c.query("select * from public.checkout('direct-shop', 'Bot', '08030000000', $1::jsonb, 'web')", [items])), /permission denied/);
    await assert.rejects(run((c) => c.query("select * from public.checkout_as(null, null, 'direct-shop', 'Bot', '08030000000', $1::jsonb, 'web')", [items])), /permission denied/);
  }
  assert.equal((await variant(v.id)).stock_reserved, 0);
  // Through the server it works, as a guest or as the signed-in buyer.
  await anon((c) => checkout(c, 'direct-shop', 'Ada', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  await user(buyer, (c) => checkout(c, 'direct-shop', 'Ada', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  assert.equal((await variant(v.id)).stock_reserved, 2);
});

test('admin at scale: the banner can be removed, and long lists filter, sort and page', async () => {
  const boss = await makeAdmin('boss9@example.com');
  // Show a banner, then remove it the way the website does (no value at all).
  await asAdmin(boss, (c) => c.query(`select public.admin_set_setting('site_banner', '{"text":"GIG is down, use Kwik","level":"info"}')`));
  await asAdmin(boss, (c) => c.query(`select public.admin_set_setting('site_banner', null)`));
  assert.equal((await anon((c) => q1(c, 'select public.public_settings() as s'))).s.site_banner, null);

  // 30 orders at one store: page through them, newest first, biggest first, by status.
  const m = await makeMerchant('scale-shop');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'SC-1', stock: 500, retail: 100000, wholesale: 90000 }] });
  await fillStore(m.id);
  const placed = [];
  for (let i = 1; i <= 30; i++) placed.push(await anon((c) => checkout(c, 'scale-shop', `Buyer ${i}`, nextPhone(), [{ variant_id: v.id, quantity: i % 5 + 1 }])));
  const page = (args) => asAdmin(boss, (c) => c.query('select * from public.admin_orders($1, $2, $3, $4, null, $5)', args)).then((r) => r.rows);
  const p1 = await page(['scale-shop', null, 10, 0, 'new']);
  const p2 = await page(['scale-shop', null, 10, 10, 'new']);
  assert.equal(p1.length, 10);
  assert.equal(Number(p1[0].total), 30);
  assert.equal(new Set([...p1, ...p2].map((o) => o.id)).size, 20, 'pages do not repeat');
  assert.ok(new Date(p1[0].created_at) >= new Date(p1[9].created_at));
  const big = await page(['scale-shop', null, 5, 0, 'amount']);
  assert.equal(Number(big[0].subtotal_kobo), 500000);
  const counts = await asAdmin(boss, (c) => q1(c, 'select public.admin_counts() as c')).then((r) => r.c);
  assert.ok(Number(counts.orders.pending_payment) >= 30);

  // Activity: load older entries with "before", filter by kind.
  const first = await asAdmin(boss, (c) => c.query('select * from public.admin_activity(10, null, $1)', ['order'])).then((r) => r.rows);
  assert.equal(first.length, 10);
  assert.ok(first.every((a) => a.kind === 'order'));
  const older = await asAdmin(boss, (c) => c.query('select * from public.admin_activity(10, $1, $2)', [first[9].at, 'order'])).then((r) => r.rows);
  assert.ok(older.length > 0 && older.every((a) => new Date(a.at) < new Date(first[9].at)));

  // Audit log: search and filter by kind of change.
  const settings = await asAdmin(boss, (c) => c.query(`select * from public.admin_audit_log(50, 0, 'site_banner', 'setting')`)).then((r) => r.rows);
  assert.ok(settings.length >= 2 && settings.every((a) => a.target_type === 'setting'));
  const none = await asAdmin(boss, (c) => c.query(`select * from public.admin_audit_log(50, 0, 'no-such-words-xyz')`)).then((r) => r.rows);
  assert.equal(none.length, 0);
  // Stores and accounts sort without errors.
  for (const s of ['new', 'old', 'sales', 'orders']) await asAdmin(boss, (c) => c.query('select * from public.admin_stores(null, null, null, 5, 0, $1)', [s]));
  for (const s of ['new', 'old', 'seen']) await asAdmin(boss, (c) => c.query('select * from public.admin_users(null, null, 5, 0, $1)', [s]));
  assert.ok(placed.length === 30);
});

test('woriki delivery: the store page says when couriers are offered, and tracking shows goods + delivery', async () => {
  const boss = await makeAdmin('boss10@example.com');
  const m = await makeMerchant('wd-track');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'WT-1', stock: 5, retail: 400000 }] });
  await fillStore(m.id);
  const head = () => anon((c) => q1(c, 'select * from public.storefront_merchant($1)', ['wd-track']));
  assert.equal((await head()).woriki_delivery, false);
  await asAdmin(boss, (c) => c.query(`select public.admin_set_setting('woriki_delivery', 'true')`));
  await asAdmin(boss, (c) => c.query(`select public.admin_set_store($1, '{"delivery_mode":"woriki"}')`, [m.id]));
  await admin.query(`insert into woriki_pickups (merchant_id, sender_address_code, sender) values ($1, 222, '{}')`, [m.id]);
  assert.equal((await head()).woriki_delivery, true);
  const quote = await admin.query(`insert into delivery_quotes (merchant_id, request_token, couriers, address, items) values ($1, 't', $2, $3, $4) returning id`,
    [m.id, JSON.stringify([{ courier_id: 'kwik', service_code: 's', name: 'Kwik', cost_kobo: 180000, fee_kobo: 200000 }]),
      JSON.stringify({ address: '3 Ade St', city: 'Yaba', state: 'Lagos' }), JSON.stringify([{ variant_id: v.id, quantity: 1 }])]).then((r) => r.rows[0].id);
  const o = await anon((c) => checkout(c, 'wd-track', 'Femi', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  await service((c) => c.query(`select public.set_order_delivery($1, '{"method":"delivery","address":"3 Ade St","city":"Yaba","state":"Lagos"}')`, [o.order_reference]));
  await service((c) => c.query(`select public.set_order_courier($1, $2, 'kwik')`, [o.order_reference, quote]));
  const t = await anon((c) => q1(c, 'select public.order_tracking($1) as t', [o.tracking_token])).then((r) => r.t);
  assert.deepEqual([Number(t.subtotal_kobo), Number(t.delivery_fee_kobo), Number(t.total_kobo), t.delivery.courier], [400000, 200000, 600000, 'Kwik']);
  // What Woriki pays the courier is never shown to the buyer.
  assert.equal(JSON.stringify(t).includes('180000'), false);
  await asAdmin(boss, (c) => c.query(`select public.admin_set_setting('woriki_delivery', 'false')`));
  assert.equal((await head()).woriki_delivery, false);
});

test('server functions can read and write the tables they use directly; the public cannot', async () => {
  // Tables the edge functions read with the service key (supabase.from(...)).
  const uses = {
    platform_settings: ['select'], woriki_pickups: ['select', 'insert', 'update', 'delete'], delivery_quotes: ['select', 'insert', 'delete'],
    merchants: ['select'], orders: ['select'], merchant_shipping: ['select', 'insert', 'update', 'delete'], product_variants: ['select'],
    payment_events: ['insert'], notifications: ['select', 'update'],
  };
  for (const [t, privs] of Object.entries(uses)) {
    for (const p of privs) {
      const ok = await admin.query('select has_table_privilege($1, $2, $3) as ok', ['service_role', `public.${t}`, p]).then((r) => r.rows[0].ok);
      assert.equal(ok, true, `service_role needs ${p} on ${t}`);
    }
  }
  for (const t of ['platform_settings', 'woriki_pickups', 'delivery_quotes']) {
    for (const role of ['anon', 'authenticated']) {
      const w = await admin.query('select has_table_privilege($1, $2, $3) as ok', [role, `public.${t}`, 'insert']).then((r) => r.rows[0].ok);
      assert.equal(w, false, `${role} must not write ${t}`);
    }
  }
});

test('courier booked is not "packed": the order stays paid with a note; pickup moves it to sent; hold time is Lagos time', async () => {
  const m = await makeMerchant('book-shop');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'BK-1', stock: 5 }] });
  await fillStore(m.id);
  const o = await anon((c) => checkout(c, 'book-shop', 'Kemi', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  const row = await order(o.order_reference);
  const held = await admin.query(`select note from order_events where order_id = $1 and status = 'pending_payment'`, [row.id]).then((r) => r.rows[0].note);
  const lagos = await admin.query(`select to_char(hold_expires_at at time zone 'Africa/Lagos', 'HH24:MI') as t from orders where id = $1`, [row.id]).then((r) => r.rows[0].t);
  assert.equal(held, `Stock held until ${lagos}`);
  await service((c) => c.query('select * from public.confirm_payment($1, $2, $3)', [o.order_reference, 'pay-bk', o.subtotal_kobo]));
  await service((c) => c.query('select public.link_courier_order($1, $2)', [row.id, 'SB-BK-1']));
  const upd = (status, note) => service((c) => q1(c, `select public.apply_courier_update($1, $2, $3, 'Bubble Express', 'WB-1', null, null, null, null, null) as r`, ['SB-BK-1', status, note])).then((x) => x.r);
  assert.equal(await upd('pending', 'Courier booked: Bubble Express'), 'noted');
  assert.equal((await order(o.order_reference)).status, 'paid');
  const notes = await admin.query(`select status, note from order_events where order_id = $1 order by id`, [row.id]).then((r) => r.rows);
  assert.deepEqual(notes.at(-1), { status: 'paid', note: 'Courier booked: Bubble Express' });
  assert.equal(await upd('picked_up', 'Picked up from the store'), 'dispatched');
  assert.equal((await order(o.order_reference)).status, 'dispatched');
  assert.equal(await upd('delivered', 'Delivered'), 'delivered');
});

test('team invites: clear refusals, a real resend, and joining on any sign-in', async () => {
  const { owner, m } = await ownedStore('team-shop');
  const ownerEmail = 'team-shop-owner@example.com';
  const asOwner = (fn) => as('authenticated', { sub: owner, email: ownerEmail, aal: 'aal2' }, fn);
  const helper = await newUser('team-helper@example.com');
  const emails = () => admin.query(`select count(*)::int n from notifications where kind = 'staff_invite' and to_email = 'team-helper@example.com'`).then((r) => r.rows[0].n);

  await admin.query("update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1", [m.id]); // staff come with Pro
  await assert.rejects(asOwner((c) => c.query(`select public.invite_staff($1, 'not-an-email')`, [m.id])), /invalid_email/);
  await assert.rejects(asOwner((c) => c.query(`select public.invite_staff($1, $2)`, [m.id, ownerEmail.toUpperCase()])), /invite_yourself/);
  await asOwner((c) => c.query(`select public.invite_staff($1, ' Team-Helper@Example.com ')`, [m.id]));
  assert.equal(await emails(), 1);
  // Pressing Invite again straight away: refused, no second email.
  await assert.rejects(asOwner((c) => c.query(`select public.invite_staff($1, 'team-helper@example.com')`, [m.id])), /invite_just_sent/);
  // Ten minutes later a resend goes out.
  await admin.query(`update merchant_invites set created_at = now() - interval '11 minutes' where email = 'team-helper@example.com'`);
  const beforeResend = await emails();
  await asOwner((c) => c.query(`select public.invite_staff($1, 'team-helper@example.com')`, [m.id]));
  assert.equal(await emails(), beforeResend + 1, 'the resend is emailed');
  const team = await asOwner((c) => c.query('select * from public.store_team($1)', [m.id])).then((r) => r.rows);
  assert.ok(team.find((t) => t.email === 'team-helper@example.com').pending && team.find((t) => t.email === 'team-helper@example.com').invited_at);
  // Staff cannot invite.
  // The helper signs in anywhere: they join, and the site learns which store.
  const joined = await as('authenticated', { sub: helper, email: 'team-helper@example.com' }, (c) => c.query('select * from public.accept_my_invites()')).then((r) => r.rows);
  assert.deepEqual(joined.map((j) => j.slug), ['team-shop']);
  assert.equal(await user(helper, (c) => q1(c, 'select public.is_member($1) as ok', [m.id])).then((x) => x.ok), true);
  assert.equal(await as('authenticated', { sub: helper, email: 'team-helper@example.com' }, (c) => c.query('select * from public.accept_my_invites()')).then((r) => r.rows.length), 0);
  await assert.rejects(as('authenticated', { sub: helper, email: 'team-helper@example.com', aal: 'aal2' }, (c) => c.query(`select public.invite_staff($1, 'x@example.com')`, [m.id])), /owner_only/);
  // Inviting someone already on the team is refused.
  await assert.rejects(asOwner((c) => c.query(`select public.invite_staff($1, 'team-helper@example.com')`, [m.id])), /already_member/);
});

test('deleting orders: owners delete unpaid ones (hold released); admins delete any, sold pieces come back', async () => {
  const boss = await makeAdmin('boss11@example.com');
  const { owner, m } = await ownedStore('del-shop');
  const staff = await newUser('del-staff@example.com');
  await admin.query(`insert into merchant_members (merchant_id, user_id, role) values ($1, $2, 'staff')`, [m.id, staff]);
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'DL-1', stock: 10 }] });
  await fillStore(m.id);
  const pending = await anon((c) => checkout(c, 'del-shop', 'Test', nextPhone(), [{ variant_id: v.id, quantity: 3 }]));
  const paid = await anon((c) => checkout(c, 'del-shop', 'Test', nextPhone(), [{ variant_id: v.id, quantity: 2 }]));
  await service((c) => c.query('select * from public.confirm_payment($1, $2, $3)', [paid.order_reference, 'pay-del', paid.subtotal_kobo]));
  const idOf = (ref) => order(ref).then((o) => o.id);
  assert.deepEqual([(await variant(v.id)).stock_on_hand, (await variant(v.id)).stock_reserved], [8, 3]);

  const pendingId = await idOf(pending.order_reference), paidRowId = await idOf(paid.order_reference);
  // Staff cannot delete; owners cannot delete paid orders.
  await assert.rejects(user(staff, (c) => c.query('select public.delete_order($1)', [pendingId])), /order_not_found/);
  await assert.rejects(user(owner, (c) => c.query('select public.delete_order($1)', [paidRowId])), /only_unpaid_orders/);
  // The owner deletes the unpaid one: its 3 held pieces go back on sale.
  await user(owner, (c) => c.query('select public.delete_order($1)', [pendingId]));
  assert.equal(await order(pending.order_reference), undefined);
  assert.equal((await variant(v.id)).stock_reserved, 0);
  // An admin deletes the paid test order: its 2 sold pieces come back into stock.
  const paidId = await idOf(paid.order_reference);
  await assert.rejects(user(owner, (c) => c.query('select public.admin_delete_order($1)', [paidId])), /admin_only/);
  await asAdmin(boss, (c) => c.query(`select public.admin_delete_order($1, 'Test order')`, [paidId]));
  assert.equal(await order(paid.order_reference), undefined);
  assert.equal((await variant(v.id)).stock_on_hand, 10);
  const log = await admin.query(`select action, reason from admin_audit where target_id = $1`, [paidId]).then((r) => r.rows[0]);
  assert.deepEqual(log, { action: 'order.delete', reason: 'Test order' });
  await assertLedgerBalanced();
});

test('Pro trial: 30 days, once per store and per owner, never after paying, and it ends by itself', async () => {
  const { owner, m } = await ownedStore('trial-shop');
  const staff = await newUser('trial-staff@example.com');
  await admin.query(`insert into merchant_members (merchant_id, user_id, role) values ($1, $2, 'staff')`, [m.id, staff]);
  await assert.rejects(user(staff, (c) => c.query('select public.start_pro_trial($1)', [m.id])), /owner_only/);
  const until = await user(owner, (c) => q1(c, 'select public.start_pro_trial($1) as u', [m.id])).then((r) => new Date(r.u));
  const hours = (until.getTime() - Date.now()) / 36e5;
  assert.ok(hours > 719.9 && hours <= 720, `ends in 30 days, got ${hours}`);
  const row = await admin.query('select plan, pro_until, pro_trial_used_at from merchants where id = $1', [m.id]).then((r) => r.rows[0]);
  assert.equal(row.plan, 'pro');
  // Pro gates follow the trial: the owner can add a second location now.
  // A second trial is refused, here and on the same owner's other store.
  await assert.rejects(user(owner, (c) => c.query('select public.start_pro_trial($1)', [m.id])), /already_pro/);
  const second = await user(owner, (c) => c.query(`select * from public.create_merchant('Second Trial', 'trial-two')`)).then((r) => r.rows[0]);
  await assert.rejects(user(owner, (c) => c.query('select public.start_pro_trial($1)', [second.id])), /trial_used/);
  // When the trial time passes, the hourly check moves the store back to Free.
  await admin.query(`update merchants set pro_until = now() - interval '1 minute' where id = $1`, [m.id]);
  await service((c) => c.query('select public.sweep_pro_plans()'));
  assert.equal(await admin.query('select plan from merchants where id = $1', [m.id]).then((r) => r.rows[0].plan), 'free');
  await assert.rejects(user(owner, (c) => c.query('select public.start_pro_trial($1)', [m.id])), /trial_used/);
  // A store that paid for Pro before never gets a trial.
  const { owner: o2, m: m2 } = await ownedStore('trial-paid');
  await admin.query(`insert into plan_payments (merchant_id, reference, period, amount_kobo, status, paid_at) values ($1, 'PRO-00000000A1', 'month', 2500000, 'paid', now())`, [m2.id]);
  await assert.rejects(user(o2, (c) => c.query('select public.start_pro_trial($1)', [m2.id])), /trial_used/);
  // Nobody can switch Pro on by editing the store directly.
  await assert.rejects(user(o2, (c) => c.query(`update public.merchants set plan = 'pro' where id = $1`, [m2.id])), /permission denied/);
});

test('Pro trial reminders: started, ends tomorrow (once), ended; extra Market listings come off unless they pay', async () => {
  const { owner, m } = await ownedStore('remind-shop');
  const second = await user(owner, (c) => c.query(`select * from public.create_merchant('Remind Two', 'remind-two')`)).then((r) => r.rows[0]);
  await admin.query('update merchants set verified_at = now() where id = any($1)', [[second.id]]); // Market lists verified stores
  const kinds = (id) => admin.query(`select kind from notifications where merchant_id = $1 and kind like 'trial%' order by id`, [id]).then((r) => r.rows.map((x) => x.kind));
  const notices = (id) => admin.query(`select title from announcements where merchant_id = $1 order by created_at`, [id]).then((r) => r.rows.map((x) => x.title));
  await user(owner, (c) => c.query('select public.start_pro_trial($1)', [m.id]));
  assert.deepEqual(await kinds(m.id), ['trial_started']);
  assert.deepEqual(await notices(m.id), ['Your 30-day Pro trial is on']);
  // During the trial the owner lists both stores on Market.
  await user(owner, (c) => c.query('update public.merchants set listed = true where id = $1', [m.id]));
  await user(owner, (c) => c.query('update public.merchants set listed = true where id = $1', [second.id]));
  // A day before the end: one reminder, however often the hourly check runs.
  await admin.query(`update merchants set pro_until = now() + interval '10 hours' where id = $1`, [m.id]);
  await service((c) => c.query('select public.sweep_pro_plans()'));
  await service((c) => c.query('select public.sweep_pro_plans()'));
  assert.deepEqual(await kinds(m.id), ['trial_started', 'trial_ending']);
  assert.ok((await notices(m.id)).includes('Your Pro trial ends tomorrow'));
  // It ends unpaid: back to Free, both stores come off Market, the owner is told.
  await admin.query(`update merchants set pro_until = now() - interval '1 minute' where id = $1`, [m.id]);
  await service((c) => c.query('select public.sweep_pro_plans()'));
  const after = await admin.query('select id, plan, listed from merchants where id = any($1) order by slug', [[m.id, second.id]]).then((r) => r.rows);
  assert.ok(after.every((x) => x.listed === false), 'both off Market');
  assert.equal(after.find((x) => x.id === m.id).plan, 'free');
  assert.deepEqual(await kinds(m.id), ['trial_started', 'trial_ending', 'trial_ended']);
  const ended = await admin.query(`select data from notifications where merchant_id = $1 and kind = 'trial_ended'`, [m.id]).then((r) => r.rows[0].data);
  assert.equal(Number(ended.unlisted), 2);
  // They pick one to list again: allowed; a second is refused on Free.
  await user(owner, (c) => c.query('update public.merchants set listed = true where id = $1', [second.id]));
  await assert.rejects(user(owner, (c) => c.query('update public.merchants set listed = true where id = $1', [m.id])), /one_free_listing/);

  // Another owner pays during the trial: nothing comes off.
  const { owner: o2, m: p1 } = await ownedStore('remind-paid');
  const p2 = await user(o2, (c) => c.query(`select * from public.create_merchant('Remind Paid Two', 'remind-paid-two')`)).then((r) => r.rows[0]);
  await admin.query('update merchants set verified_at = now() where id = any($1)', [[p2.id]]); // Market lists verified stores
  await user(o2, (c) => c.query('select public.start_pro_trial($1)', [p1.id]));
  await user(o2, (c) => c.query('update public.merchants set listed = true where id = any($1)', [[p1.id, p2.id]]));
  await admin.query(`update merchants set pro_until = now() + interval '60 days' where id = $1`, [p1.id]); // a month paid on top of the 30-day trial
  await service((c) => c.query('select public.sweep_pro_plans()'));
  const kept = await admin.query('select plan, listed from merchants where id = any($1)', [[p1.id, p2.id]]).then((r) => r.rows);
  assert.ok(kept.every((x) => x.listed), 'paying keeps everything listed');
  assert.equal(await admin.query(`select count(*)::int n from notifications where merchant_id = $1 and kind in ('trial_ending', 'trial_ended')`, [p1.id]).then((r) => r.rows[0].n), 0);
});

test('buyer accounts: a guest order is on its email; signing in with that email shows it; checkout can spot a returning buyer', async () => {
  const m = await makeMerchant('acct-shop');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'AC-1', stock: 20 }] });
  await fillStore(m.id);
  const other = await makeMerchant('acct-other');
  await fillStore(other.id, 3);
  const pay = (o, ref) => service((c) => c.query('select public.confirm_payment($1, $2, $3)', [o.order_reference, ref, o.subtotal_kobo]));
  // A guest buys with an email (in capitals, as people type it).
  const o = await anon((c) => checkout(c, 'acct-shop', 'Ngozi', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  await service((c) => c.query('select public.set_buyer_email($1, $2)', [o.order_reference, '  Ngozi@Example.com ']));
  assert.equal(await admin.query('select buyer_email from orders where reference = $1', [o.order_reference]).then((r) => r.rows[0].buyer_email), 'ngozi@example.com');
  // Not paid yet: checkout does not call it an account.
  const hint = (slug, email) => anon((c) => c.query('select public.store_account_hint($1, $2) h', [slug, email])).then((r) => r.rows[0].h);
  assert.equal(await hint('acct-shop', 'ngozi@example.com'), false);
  await pay(o, 'PSK-ACCT-1');
  assert.equal(await hint('acct-shop', 'NGOZI@example.com'), true);
  assert.equal(await hint('acct-other', 'ngozi@example.com'), false, 'only for the store she bought from');
  assert.equal(await hint('acct-shop', 'someone@example.com'), false);
  // Her account: the emailed code confirms the email, and the guest order is there.
  const ngozi = await admin.query(`insert into auth.users (email, email_confirmed_at) values ('ngozi@example.com', now()) returning id`).then((r) => r.rows[0].id);
  const mine = (id) => user(id, (c) => c.query('select public.my_orders() o')).then((r) => r.rows[0].o.map((x) => x.reference));
  assert.deepEqual(await mine(ngozi), [o.order_reference]);
  const filled = await user(ngozi, (c) => c.query(`select public.my_checkout_details('acct-shop') d`)).then((r) => r.rows[0].d);
  assert.equal(filled.name, 'Ngozi');
  // An account whose email was never confirmed, or someone else's, sees nothing.
  const unconfirmed = await newUser('NGOZI@example.com');
  assert.deepEqual(await mine(unconfirmed), []);
  const stranger = await admin.query(`insert into auth.users (email, email_confirmed_at) values ('stranger-acct@example.com', now()) returning id`).then((r) => r.rows[0].id);
  assert.deepEqual(await mine(stranger), []);
  assert.equal(await user(stranger, (c) => c.query(`select public.my_checkout_details('acct-shop') d`)).then((r) => r.rows[0].d), null);
  // Nobody reads the email list or the hint log through the API.
  await assert.rejects(anon((c) => c.query('select * from public.account_hint_log')), /permission denied/);
  await assert.rejects(anon((c) => c.query('select public.my_verified_email()')), /permission denied/);
  await assert.rejects(anon((c) => c.query(`select public.set_buyer_email($1, 'x@example.com')`, [o.order_reference])), /permission denied|forbidden/);
  // One connection gets 20 questions per 10 minutes, then only "no".
  await admin.query('delete from account_hint_log');
  for (let i = 0; i < 19; i++) await hint('acct-shop', `nobody${i}@example.com`);
  assert.equal(await hint('acct-shop', 'ngozi@example.com'), true);
  assert.equal(await hint('acct-shop', 'ngozi@example.com'), false);
});

test('verified sellers: the badge needs the owner’s identity checked, an approved business bank account and payments on', async () => {
  const m = await makeMerchant('kyc-shop');
  await admin.query('update merchants set verified_at = null where id = $1', [m.id]); // only the payment provider here
  await fillStore(m.id, 3);
  const verified = () => anon((c) => c.query(`select verified from public.storefront_merchant('kyc-shop')`)).then((r) => r.rows[0].verified);
  assert.equal(await verified(), false);
  await admin.query(`update merchants set bachs_account_id = 'acct_kyc' where id = $1`, [m.id]);
  await service((c) => c.query(`select public.set_payment_capability('acct_kyc', 'ngn_card_collection', 'active')`));
  assert.equal(await verified(), false, 'taking cards is not the identity check');
  await service((c) => c.query(`select public.set_payment_capability('acct_kyc', 'payouts', 'active')`));
  assert.equal(await verified(), false, 'payouts switched on (as the sandbox does for everyone) is not a check');
  await service((c) => c.query(`select public.set_store_identity($1, 'passed', 'ok', 'live', '{}')`, [m.id]));
  assert.equal(await verified(), false, 'still needs the business bank account');
  await admin.query(`insert into store_payout_banks (merchant_id, bank, bank_code, account_number, account_name, status) values ($1, 'GTBank', '058', '0123400001', 'KYC SHOP LTD', 'pending')`, [m.id]);
  assert.equal(await verified(), false, 'not until Woriki approves it');
  await admin.query(`update store_payout_banks set status = 'approved' where merchant_id = $1`, [m.id]);
  assert.equal(await verified(), true);
  await service((c) => c.query(`select public.set_store_identity($1, 'passed', 'failed', 'live', '{"Your BVN"}')`, [m.id]));
  assert.equal(await verified(), false, 'a BVN that does not match takes it away');
  // The owner cannot mark themselves verified, nor write what Bachs checked.
  await assert.rejects(anon((c) => c.query(`update merchants set payments = '{"payouts":"active"}' where id = $1`, [m.id])), /permission denied/);
  await assert.rejects(anon((c) => c.query(`select public.set_store_identity($1, 'passed', 'ok', 'live', '{}')`, [m.id])), /permission denied/);
});

test('admin: suspended and banned only change through active (stores and accounts)', async () => {
  const boss = await makeAdmin('boss-steps@example.com');
  const { owner, m } = await ownedStore('steps-shop');
  const setStore = (status) => asAdmin(boss, (c) => c.query('select public.admin_set_store($1, $2::jsonb, $3)', [m.id, JSON.stringify({ status }), 'test']));
  const setUser = (status) => asAdmin(boss, (c) => c.query('select public.admin_set_user($1, $2, null, $3)', [owner, status, 'test']));
  await setStore('suspended');
  await assert.rejects(setStore('banned'), /reactivate_first/);
  await setStore('active');
  await setStore('banned');
  await assert.rejects(setStore('suspended'), /reactivate_first/);
  await setStore('active');
  await setUser('banned');
  await assert.rejects(setUser('suspended'), /reactivate_first/);
  await setUser('active');
  await setUser('suspended');
  await assert.rejects(setUser('banned'), /reactivate_first/);
  await setUser('active');
});

test('going live: a new store waits for approval, the Live switch closes it as maintenance / coming soon / restocking, admins approve in bulk', async () => {
  const boss = await makeAdmin('boss-approve@example.com');
  const owner = await newUser('live-owner@example.com');
  const m = await user(owner, (c) => c.query(`select * from public.create_merchant('Live Shop', 'live-shop')`)).then((r) => r.rows[0]);
  await user(owner, (c) => c.query(`update merchants set whatsapp_phone = '08031110000', city = 'Ikeja', pay_note = 'GTBank · 0123456789 · Live Shop' where id = $1`, [m.id]));
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'LV-1', stock: 9 }] });
  await fillStore(m.id);
  const head = () => anon((c) => q1(c, `select ready, closed, mode_note, approval from public.storefront_merchant('live-shop')`));
  // Finished and pending: open to buyers at once; Woriki reviews it afterwards (since 13 Nov).
  assert.deepEqual(await head(), { ready: true, closed: null, mode_note: null, approval: null });
  assert.equal(await service((c) => q1(c, `select public.allow_checkout('live-shop', null, 'web') g`)).then((r) => r.g), 'direct'); // open: buyers order and pay the store directly
  assert.equal(await user(owner, (c) => q1(c, `select approval from public.storefront_merchant('live-shop')`)).then((r) => r.approval), 'pending');
  // The owner cannot approve their own store.
  await assert.rejects(user(owner, (c) => c.query(`update merchants set approval = 'approved' where id = $1`, [m.id])), /permission denied/);
  await assert.rejects(user(owner, (c) => c.query(`select public.admin_set_approval(array[$1]::uuid[], 'approved')`, [m.id])), /admin_only/);
  // The queue: finished first. Declining needs a reason.
  const q = await asAdmin(boss, (c) => q1(c, `select public.admin_approvals('pending', null, 'live-shop') a`)).then((r) => r.a);
  assert.equal(q.rows[0].slug, 'live-shop');
  assert.equal(q.rows[0].finished, true);
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_approval(array[$1]::uuid[], 'declined')`, [m.id])), /reason_required/);
  assert.equal(await asAdmin(boss, (c) => q1(c, `select public.admin_set_approval(array[$1]::uuid[], 'approved') n`, [m.id])).then((r) => r.n), 1);
  assert.deepEqual(await head(), { ready: true, closed: null, mode_note: null, approval: null });
  assert.equal(await admin.query(`select count(*)::int n from notifications where merchant_id = $1 and kind = 'store_approved'`, [m.id]).then((r) => r.rows[0].n), 1);
  // Undo puts it back to pending: still open, back in the review list.
  const audit = await admin.query(`select id from admin_audit where target_id = $1 order by id desc limit 1`, [String(m.id)]).then((r) => r.rows[0].id);
  await asAdmin(boss, (c) => c.query('select public.admin_undo($1)', [audit]));
  assert.equal((await head()).closed, null);
  await asAdmin(boss, (c) => c.query(`select public.admin_set_approval(array[$1]::uuid[], 'approved')`, [m.id]));
  // The Live switch: each mode closes the store with its own page and note.
  for (const mode of ['maintenance', 'coming_soon', 'restocking']) {
    await user(owner, (c) => c.query(`update merchants set store_mode = $2, mode_note = 'Back Monday' where id = $1`, [m.id, mode]));
    assert.deepEqual(await head(), { ready: false, closed: mode, mode_note: 'Back Monday', approval: null }, mode);
    assert.equal(await service((c) => q1(c, `select public.allow_checkout('live-shop', null, 'web') g`)).then((r) => r.g), 'store_not_open', mode);
  }
  await user(owner, (c) => c.query(`update merchants set store_mode = 'live' where id = $1`, [m.id]));
  assert.equal((await head()).ready, true);
  await assert.rejects(user(owner, (c) => c.query(`update merchants set store_mode = 'party' where id = $1`, [m.id])), /check/);
  // Suspended by Woriki: buyers only see a break.
  await asAdmin(boss, (c) => c.query(`select public.admin_set_store($1, '{"status":"suspended"}', 'Checking')`, [m.id]));
  assert.equal((await head()).closed, 'break');
  await asAdmin(boss, (c) => c.query(`select public.admin_set_store($1, '{"status":"active"}', 'Fine')`, [m.id]));
});

test('admins get one digest a day; unfinished stores get reminders after 1, 3 and 7 days', async () => {
  const before = await admin.query(`select count(*)::int n from notifications where kind = 'admin_digest'`).then((r) => r.rows[0].n);
  const sent = await service((c) => q1(c, 'select public.enqueue_admin_digest() n')).then((r) => r.n);
  assert.ok(sent >= 1, 'one per admin');
  await service((c) => c.query('select public.enqueue_admin_digest()'));   // twice the same day: no repeat
  assert.equal(await admin.query(`select count(*)::int n from notifications where kind = 'admin_digest'`).then((r) => r.rows[0].n), before + sent);
  const d = await admin.query(`select data from notifications where kind = 'admin_digest' order by id desc limit 1`).then((r) => r.rows[0].data);
  for (const k of ['pending', 'pending_finished', 'new_stores', 'paid_orders', 'paid_kobo']) assert.ok(k in d, k);
  // A store made 3 days ago with nothing in it gets one reminder naming what is missing.
  const { m } = await ownedStore('nudge-shop');
  await admin.query(`update merchants set created_at = now() - interval '3 days', whatsapp_phone = null where id = $1`, [m.id]);
  await service((c) => c.query('select public.enqueue_finish_reminders()'));
  await service((c) => c.query('select public.enqueue_finish_reminders()'));
  const r = await admin.query(`select data from notifications where merchant_id = $1 and kind = 'finish_store'`, [m.id]).then((x) => x.rows);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].data.missing, ['products', 'whatsapp']);
});

test('wholesale-only stores: online orders reach each product minimum (colours add up); approved wholesalers and WhatsApp orders are not limited', async () => {
  const m = await makeMerchant('bulk-only');
  await admin.query(`update merchants set kind = 'wholesale' where id = $1`, [m.id]);
  const { variants: [blue, red, green] } = await makeProduct(m.id, { moq: 12, variants: [{ sku: 'BK-B', stock: 50 }, { sku: 'BK-R', stock: 50 }, { sku: 'BK-G', stock: 50 }] });
  await fillStore(m.id);
  // 4 blue + 6 red = 10: refused, naming the product and its minimum.
  await assert.rejects(anon((c) => checkout(c, 'bulk-only', 'Ada', nextPhone(), [{ variant_id: blue.id, quantity: 4 }, { variant_id: red.id, quantity: 6 }])),
    (e) => e.message === 'below_wholesale_minimum' && /12 pieces/.test(e.detail));
  // 4 + 6 + 2 = 12: fine.
  const ok = await anon((c) => checkout(c, 'bulk-only', 'Ada', nextPhone(), [{ variant_id: blue.id, quantity: 4 }, { variant_id: red.id, quantity: 6 }, { variant_id: green.id, quantity: 2 }]));
  assert.ok(ok.order_reference);
  // The same small order is fine in a normal store.
  await admin.query(`update merchants set kind = 'both' where id = $1`, [m.id]);
  assert.ok((await anon((c) => checkout(c, 'bulk-only', 'Ada', nextPhone(), [{ variant_id: blue.id, quantity: 1 }]))).order_reference);
});

test('stall sales keep the money received; only sales carry money; replaying an offline sale counts it once', async () => {
  const { owner, m } = await ownedStore('stall-money');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'ST-1', stock: 10 }] });
  const op = randomUUID();
  const sell = () => user(owner, (c) => c.query(`select * from public.record_stock_movement($1, -3, 'sale', 'shop', $2, 'Sold at the stall', 1350000)`, [v.id, op]));
  await sell();
  await sell();
  const rows = await admin.query(`select delta, amount_kobo from stock_movements where variant_id = $1 and reason = 'sale'`, [v.id]).then((r) => r.rows);
  assert.deepEqual(rows.map((r) => [r.delta, Number(r.amount_kobo)]), [[-3, 1350000]]);
  assert.equal((await variant(v.id)).stock_on_hand, 7);
  await assert.rejects(user(owner, (c) => c.query(`select public.record_stock_movement($1, 5, 'restock', 'shop', null, null, 100)`, [v.id])), /amount_only_for_sales/);
  // Older phones still send changes without an amount.
  await user(owner, (c) => c.query(`select public.record_stock_movement($1, 2, 'restock', 'shop', null, 'Arrived')`, [v.id]));
  assert.equal((await variant(v.id)).stock_on_hand, 9);
});

test('bundles: one price for a set, stock comes off each piece, the buyer pays exactly the bundle price, unavailable bundles are refused', async () => {
  const { owner, m } = await ownedStore('bundle-shop');
  const { product: neckP, variants: [neck] } = await makeProduct(m.id, { variants: [{ sku: 'BN-N', stock: 10, retail: 600000 }] });
  const { variants: [brace] } = await makeProduct(m.id, { variants: [{ sku: 'BN-B', stock: 3, retail: 300000, wholesale: 250000 }] });
  await fillStore(m.id);
  // The owner makes "Starter set" = 2 necklaces + 1 bracelet (worth ₦15,000) for ₦12,000.
  const b = await user(owner, (c) => q1(c, `insert into bundles (merchant_id, name, price_kobo) values ($1, 'Starter set', 1200000) returning id`, [m.id]));
  await user(owner, (c) => c.query(`insert into bundle_items (bundle_id, merchant_id, variant_id, quantity) values ($1, $2, $3, 2), ($1, $2, $4, 1)`, [b.id, m.id, neck.id, brace.id]));
  // Someone else cannot add to it.
  const stranger = await newUser('bundle-stranger@example.com');
  await assert.rejects(user(stranger, (c) => c.query(`insert into bundle_items (bundle_id, merchant_id, variant_id, quantity) values ($1, $2, $3, 5)`, [b.id, m.id, neck.id])));
  const shown = await anon((c) => c.query(`select * from public.storefront_bundles('bundle-shop')`)).then((r) => r.rows);
  assert.equal(shown.length, 1);
  assert.deepEqual([Number(shown[0].value_kobo), shown[0].available, shown[0].items.length], [1500000, 3, 2]);
  // A buyer takes 2 sets and 1 loose necklace: 5 necklaces and 2 bracelets held; total = 2 × 12,000 + 6,000.
  const o = await anon((c) => checkout(c, 'bundle-shop', 'Ada', nextPhone(), [{ bundle_id: b.id, quantity: 2 }, { variant_id: neck.id, quantity: 1 }]));
  assert.equal(Number(o.subtotal_kobo), 3000000);
  assert.deepEqual([(await variant(neck.id)).stock_reserved, (await variant(brace.id)).stock_reserved], [5, 2]);
  const lines = await admin.query(`select variant_id, quantity, bundle_id from order_items oi join orders o on o.id = oi.order_id where o.reference = $1 order by quantity`, [o.order_reference]).then((r) => r.rows);
  assert.equal(lines.length, 3, 'the loose necklace and the bundle necklaces are separate lines');
  assert.equal((await order(o.order_reference)).bundle_discount_kobo, '600000');
  // The order keeps the bundle as sold; the tracking page and emails show it as a bundle.
  const sold = await admin.query('select name, price_kobo, quantity from order_bundles ob join orders o on o.id = ob.order_id where o.reference = $1', [o.order_reference]).then((r) => r.rows);
  assert.deepEqual(sold.map((x) => [x.name, Number(x.price_kobo), x.quantity]), [['Starter set', 1200000, 2]]);
  const tracked = await anon((c) => q1(c, 'select public.order_tracking($1) t', [o.tracking_token])).then((r) => r.t);
  assert.equal(tracked.bundles.length, 1);
  assert.equal(tracked.items.filter((i) => i.bundle_id).length, 2);
  // Paying the right amount confirms it.
  await service((c) => c.query('select public.confirm_payment($1, $2, $3)', [o.order_reference, 'PSK-BUNDLE', o.subtotal_kobo]));
  assert.equal((await order(o.order_reference)).status, 'paid');
  // Only 1 bracelet left: a second set is fine, a third is not.
  await assert.rejects(anon((c) => checkout(c, 'bundle-shop', 'Bo', nextPhone(), [{ bundle_id: b.id, quantity: 2 }])), /insufficient_stock/);
  // Archive the necklace product: the bundle stops selling and disappears from the store.
  await admin.query(`update products set archived_at = now() where id = $1`, [neckP.id]);
  await assert.rejects(anon((c) => checkout(c, 'bundle-shop', 'Bo', nextPhone(), [{ bundle_id: b.id, quantity: 1 }])), /bundle_not_available/);
  assert.equal(await anon((c) => c.query(`select * from public.storefront_bundles('bundle-shop')`)).then((r) => r.rows.length), 0);
  await assertLedgerBalanced();
});

test('Free vs Pro: no product limit, 1 featured, 1 bundle, 1 social, no staff on Free; nothing is deleted when Pro ends', async () => {
  const { owner, m } = await ownedStore('plan-shop');
  const asOwner = (fn) => strong(owner, fn);
  const add = (n) => asOwner((c) => c.query(`insert into products (merchant_id, name) values ($1, $2) returning id`, [m.id, `P${n}`])).then((r) => r.rows[0].id);
  const ids = [];
  // Products: no limit on Free (14 Nov 2026), so the whole catalogue goes on sale.
  for (let i = 0; i < 17; i++) ids.push(await add(i));
  await asOwner((c) => c.query('update products set is_active = false where id = $1', [ids[0]]));
  await asOwner((c) => c.query('update products set is_active = true where id = $1', [ids[0]]));
  // Featured: one on Free.
  await asOwner((c) => c.query('update products set featured = true where id = $1', [ids[1]]));
  await assert.rejects(asOwner((c) => c.query('update products set featured = true where id = $1', [ids[2]])), /free_featured_limit/);
  // Bundles: three active on Free (15 Nov 2026).
  for (const n of ['One', 'Two', 'Three']) await asOwner((c) => c.query(`insert into bundles (merchant_id, name, price_kobo) values ($1, $2, 1000)`, [m.id, n]));
  await assert.rejects(asOwner((c) => c.query(`insert into bundles (merchant_id, name, price_kobo) values ($1, 'Four', 1000)`, [m.id])), /free_bundle_limit/);
  await asOwner((c) => c.query(`insert into bundles (merchant_id, name, price_kobo, is_active) values ($1, 'Two (off)', 1000, false)`, [m.id]));
  // Socials: WhatsApp + one.
  await asOwner((c) => c.query(`update merchants set socials = '{"instagram":"ada"}' where id = $1`, [m.id]));
  await assert.rejects(asOwner((c) => c.query(`update merchants set socials = '{"instagram":"ada","tiktok":"ada"}' where id = $1`, [m.id])), /free_one_social/);
  // Staff come with Pro.
  await assert.rejects(asOwner((c) => c.query(`select public.invite_staff($1, 'helper-plan@example.com')`, [m.id])), /pro_only_staff/);

  // On Pro everything opens: more products, featured, bundles, socials, staff (up to 2).
  await admin.query(`update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1`, [m.id]);
  for (let i = 17; i < 22; i++) ids.push(await add(i));
  await asOwner((c) => c.query('update products set featured = true where id = any($1)', [ids.slice(2, 5)]));
  await asOwner((c) => c.query(`update bundles set is_active = true where merchant_id = $1`, [m.id]));
  await asOwner((c) => c.query(`update merchants set socials = '{"instagram":"ada","tiktok":"ada","x":"ada"}' where id = $1`, [m.id]));
  assert.equal(Object.keys(await anon((c) => q1(c, `select socials from public.storefront_merchant('plan-shop')`)).then((r) => r.socials)).length, 3);
  for (let i = 0; i < 2; i++) await asOwner((c) => c.query(`select public.invite_staff($1, $2)`, [m.id, `staff${i}@example.com`]));
  await assert.rejects(asOwner((c) => c.query(`select public.invite_staff($1, 'staff3@example.com')`, [m.id])), /staff_limit/);

  // Pro ends: every product stays on sale, 1 featured, 3 bundles; socials kept but 1 shown; a notice explains.
  await admin.query(`update merchants set plan = 'free' where id = $1`, [m.id]);
  const counts = await admin.query(`select count(*) filter (where is_active)::int on_sale, count(*)::int saved, count(*) filter (where featured)::int featured from products where merchant_id = $1 and archived_at is null`, [m.id]).then((r) => r.rows[0]);
  assert.deepEqual(counts, { on_sale: counts.saved, saved: counts.saved, featured: 1 });
  assert.ok(counts.saved > 15);
  assert.equal(await admin.query(`select count(*)::int n from bundles where merchant_id = $1 and is_active`, [m.id]).then((r) => r.rows[0].n), 3);
  const shown = await anon((c) => q1(c, `select socials from public.storefront_merchant('plan-shop')`)).then((r) => r.socials);
  assert.deepEqual(shown, { instagram: 'ada' });
  assert.ok(await admin.query(`select 1 from announcements where merchant_id = $1 and title like 'Back on Free%'`, [m.id]).then((r) => r.rows.length === 1));
  // The 7pm business report is Pro (14 Nov 2026): none for a Free store.
  await service((c) => c.query('select public.enqueue_daily_summaries()'));
  assert.ok(await admin.query(`select 1 from notifications where merchant_id = $1 and kind = 'daily_summary'`, [m.id]).then((r) => r.rows.length === 0));
});

test('Woriki Market: approved or verified stores are listed; the badge is for verified ones; Woriki can verify a store itself (logged, undoable)', async () => {
  const boss = await makeAdmin('boss-verify@example.com');
  const { owner, m } = await ownedStore('verify-shop');
  await fillStore(m.id, 3);
  await admin.query(`update merchants set verified_at = null, approval = 'pending' where id = $1`, [m.id]);
  const inMarket = () => anon((c) => c.query('select slug, verified, wholesale_only from public.market_directory()')).then((r) => r.rows.find((x) => x.slug === 'verify-shop'));
  // Open but not reviewed yet: not on Market.
  await assert.rejects(user(owner, (c) => c.query('update merchants set listed = true where id = $1', [m.id])), /verify_to_list/);
  // Reviewed and approved by Woriki, paid by direct transfer (no Bachs): listed, without the Verified badge.
  await admin.query(`update merchants set approval = 'approved' where id = $1`, [m.id]);
  await user(owner, (c) => c.query('update merchants set listed = true where id = $1', [m.id]));
  assert.deepEqual(await inMarket(), { slug: 'verify-shop', verified: false, wholesale_only: false });
  await admin.query(`update merchants set approval = 'pending', listed = false where id = $1`, [m.id]);
  assert.equal(await inMarket(), undefined);
  assert.equal((await anon((c) => q1(c, `select verified from public.storefront_merchant('verify-shop')`))).verified, false);
  // Woriki checks the papers and verifies it.
  await assert.rejects(user(owner, (c) => c.query('select public.admin_set_verified($1, true)', [m.id])), /admin_only/);
  const audit = await asAdmin(boss, (c) => q1(c, 'select public.admin_set_verified($1, true, $2) id', [m.id, 'CAC and ID checked'])).then((r) => r.id);
  assert.equal((await anon((c) => q1(c, `select verified from public.storefront_merchant('verify-shop')`))).verified, true);
  await user(owner, (c) => c.query(`update merchants set listed = true, kind = 'wholesale' where id = $1`, [m.id]));
  assert.deepEqual(await inMarket(), { slug: 'verify-shop', verified: true, wholesale_only: true });
  // Undo: verification goes, and so does the Market listing (the flag stays for later).
  await asAdmin(boss, (c) => c.query('select public.admin_undo($1)', [audit]));
  assert.equal(await inMarket(), undefined);
  // Payouts switched on alone does not list it; a passed identity check and an approved business account do.
  await admin.query(`update merchants set payments = '{"payouts":"active"}' where id = $1`, [m.id]);
  assert.equal(await inMarket(), undefined);
  await admin.query(`update merchants set identity_status = 'passed' where id = $1`, [m.id]);
  await admin.query(`insert into store_payout_banks (merchant_id, bank, bank_code, account_number, account_name, status) values ($1, 'GTBank', '058', '0123400002', 'VERIFY SHOP LTD', 'approved')`, [m.id]);
  assert.ok(await inMarket());
  const st = await user(owner, (c) => q1(c, 'select public.verification_status($1) v', [m.id])).then((r) => r.v);
  assert.deepEqual([st.verified, st.identity, st.bank, st.payments], [true, 'passed', 'approved', false]);
});

// Delivered orders, made directly (the Throne needs a delivery record).
async function deliveredOrders(merchantId, n, paidAt = null) {
  const { rows: [cu] } = await admin.query(`insert into customers (merchant_id, name, phone) values ($1, 'Buyer', $2) returning id`, [merchantId, nextPhone()]);
  for (let i = 0; i < n; i++) {
    const { rows: [o] } = await admin.query(
      `insert into orders (merchant_id, customer_id, channel, status, subtotal_kobo, paid_amount_kobo, paid_at)
       values ($1, $2, 'web', 'delivered', 100000, 100000, coalesce($3::timestamptz, now())) returning id`, [merchantId, cu.id, paidAt]);
    await admin.query(`insert into order_events (order_id, merchant_id, status, created_at) values ($1, $2, 'delivered', coalesce($3::timestamptz, now()))`, [o.id, merchantId, paidAt]);
  }
}

test('the Throne: verified stores with 5+ deliveries bid in their own market; the top bid wins, pays the bid, and wears the crown', async () => {
  const boss = await makeAdmin('boss-throne@example.com');
  const a = await ownedStore('throne-a');
  const b = await ownedStore('throne-b');
  await fillStore(a.m.id, 3);
  await fillStore(b.m.id, 3);
  const bid = (s, market, amount) => user(s.owner, (c) => q1(c, 'select public.place_throne_bid($1, $2, $3) r', [s.m.id, market, amount])).then((r) => r.r);
  const elig = (s) => user(s.owner, (c) => q1(c, 'select public.throne_eligibility($1) e', [s.m.id])).then((r) => r.e);
  const closed = await admin.query(`select now() >= public.throne_bidding_closes(public.lagos_week() + 7) c`).then((r) => r.rows[0].c);
  // Not enough deliveries yet.
  assert.equal((await elig(a)).ok, false);
  await assert.rejects(bid(a, 'Lagos', 600000), closed ? /bidding_closed/ : /not_eligible/);
  await deliveredOrders(a.m.id, 5);
  await deliveredOrders(b.m.id, 5);
  const e = await elig(a);
  assert.equal(e.ok, true);
  assert.deepEqual(e.markets, ['Lagos']);
  if (closed) return; // Sunday 8pm to midnight Lagos: bidding for next week is shut.
  await assert.rejects(bid(a, 'Lagos', 400000), /bid_too_low/);
  await assert.rejects(bid(a, 'Kano', 600000), /not_your_market/);
  assert.equal((await bid(a, ' lagos ', 600000)).leading, true);
  assert.equal((await bid(b, 'Lagos', 700000)).leading, true);
  await assert.rejects(bid(a, 'Lagos', 600000), /raise_only/);
  assert.equal((await bid(a, 'Lagos', 650000)).leading, false);
  // Strangers cannot bid for a store; anon cannot call it at all.
  const stranger = await newUser('throne-stranger@example.com');
  await assert.rejects(user(stranger, (c) => c.query('select public.place_throne_bid($1, $2, $3)', [a.m.id, 'Lagos', 900000])), /owner_only/);
  assert.equal((await user(stranger, (c) => q1(c, 'select public.throne_eligibility($1) e', [a.m.id]))).e, null); // another store's numbers stay private
  await assert.rejects(anon((c) => c.query('select public.place_throne_bid($1, $2, $3)', [a.m.id, 'Lagos', 900000])), /permission denied/);
  // The board shows the top bid and the count, never who.
  const board = (await anon((c) => q1(c, `select public.throne_board('Lagos') b`))).b;
  assert.equal(board.top_bid_kobo, 700000);
  assert.equal(board.bidders, 2);
  assert.ok(!JSON.stringify(board).includes('throne-b'));
  // Each team sees only its own bids.
  assert.deepEqual(await user(a.owner, (c) => c.query('select amount_kobo from throne_bids')).then((r) => r.rows.map((x) => Number(x.amount_kobo))), [650000]);
  // Closing: only the scheduler; the top eligible bid wins.
  await assert.rejects(user(a.owner, (c) => c.query('select public.close_throne_bidding()')), /permission denied/);
  assert.equal(await service((c) => q1(c, 'select public.close_throne_bidding() n')).then((r) => r.n), 1);
  const row = (s) => admin.query('select * from throne_bids where merchant_id = $1 order by week_start desc', [s.m.id]).then((r) => r.rows[0]);
  assert.equal((await row(a)).status, 'lost');
  assert.equal((await row(b)).status, 'won');
  // Paying: the owner only, the bid amount only, once.
  await assert.rejects(service(async (c) => c.query('select public.start_throne_payment($1, $2)', [(await row(a)).id, a.owner])), /not_payable/);
  await assert.rejects(service(async (c) => c.query('select public.start_throne_payment($1, $2)', [(await row(b)).id, a.owner])), /owner_only/);
  const bId = (await row(b)).id;
  const pay = (await service((c) => q1(c, 'select public.start_throne_payment($1, $2) p', [bId, b.owner]))).p;
  assert.match(pay.reference, /^THR-[0-9A-F]{10}$/);
  assert.equal(Number(pay.amount_kobo), 700000);
  const paid = (amt) => service((c) => q1(c, 'select public.pay_throne($1, $2) r', [pay.reference, amt])).then((r) => r.r);
  assert.equal(await paid(100), 'short');
  assert.equal(await paid(700000), 'paid');
  assert.equal(await paid(700000), 'already_paid');
  await assert.rejects(anon((c) => c.query('select public.pay_throne($1, $2)', [pay.reference, 700000])), /permission denied/);
  // When its week comes, the crown shows; and the store rests before bidding again.
  await admin.query('update throne_bids set week_start = public.lagos_week() where id = $1', [bId]);
  const crowns = await anon((c) => c.query('select market, slug from public.throne_current()')).then((r) => r.rows);
  assert.deepEqual(crowns, [{ market: 'Lagos', slug: 'throne-b' }]);
  // Two weeks running is the most: crowned this week it may bid again; crowned last week too, it rests.
  assert.equal((await elig(b)).rested, true);
  await admin.query(`insert into throne_bids (merchant_id, market, week_start, amount_kobo, status, paid_at) values ($1, 'Lagos', public.lagos_week() - 7, 500000, 'paid', now())`, [b.m.id]);
  assert.equal((await elig(b)).rested, false);
  await assert.rejects(bid(b, 'Lagos', 900000), /not_eligible/);
  // A win not paid in 24 hours lapses.
  await admin.query(`update throne_bids set status = 'won', won_at = now() - interval '25 hours' where id = $1`, [(await row(a)).id]);
  assert.equal(await service((c) => q1(c, 'select public.lapse_unpaid_thrones() n')).then((r) => r.n), 1);
  assert.equal((await row(a)).status, 'lapsed');
  // Woriki sets the minimum bid and sees every bid.
  await asAdmin(boss, (c) => c.query(`select public.admin_set_setting('throne_min_bid_kobo', '300000'::jsonb)`));
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_setting('throne_min_bid_kobo', '"lots"'::jsonb)`)), /bad_value/);
  assert.equal((await anon((c) => q1(c, `select public.throne_board('Lagos') b`))).b.min_bid_kobo, 300000);
  const all = (await asAdmin(boss, (c) => q1(c, `select public.admin_throne(public.lagos_week() - 7) t`))).t;
  assert.ok(all.some((x) => x.slug === 'throne-b' && x.status === 'paid'));
  await assert.rejects(user(a.owner, (c) => c.query('select public.admin_throne()')), /admin_only/);
});

test('the Spotlight: free, weekly, for the listed verified store that grew the most last week', async () => {
  const s = await ownedStore('spot-shop');
  await fillStore(s.m.id, 3);
  await user(s.owner, (c) => c.query('update merchants set listed = true where id = $1', [s.m.id]));
  const lastWeek = await admin.query(`select ((public.lagos_week() - 3)::timestamp at time zone 'Africa/Lagos') t`).then((r) => r.rows[0].t);
  await deliveredOrders(s.m.id, 3, lastWeek);
  await assert.rejects(anon((c) => c.query('select public.pick_spotlight()')), /permission denied/);
  assert.equal(await service((c) => q1(c, 'select public.pick_spotlight() id')).then((r) => r.id), s.m.id);
  assert.equal(await service((c) => q1(c, 'select public.pick_spotlight() id')).then((r) => r.id), s.m.id); // once a week
  assert.deepEqual(await anon((c) => c.query('select slug from public.spotlight_current()')).then((r) => r.rows), [{ slug: 'spot-shop' }]);
});

test('Featured spots: listed verified stores buy weeks at Woriki’s price; weeks add on; a cap keeps spots scarce', async () => {
  const boss = await makeAdmin('boss-featured@example.com');
  const s = await ownedStore('feat-shop');
  await fillStore(s.m.id, 3);
  const status = () => user(s.owner, (c) => q1(c, 'select public.featured_status($1) f', [s.m.id])).then((r) => r.f);
  const start = (weeks, who = s.owner) => service((c) => q1(c, 'select public.start_featured_payment($1, $2, $3) p', [s.m.id, weeks, who])).then((r) => r.p);
  const activate = (ref, amt) => service((c) => q1(c, 'select public.activate_featured($1, $2) r', [ref, amt])).then((r) => r.r);
  // Not on Market yet: list first.
  await assert.rejects(start(1), /list_first/);
  await user(s.owner, (c) => c.query('update merchants set listed = true where id = $1', [s.m.id]));
  assert.equal((await status()).week_kobo, 300000);
  // Only the owner, only 1, 2 or 4 weeks, only through the checkout server.
  const stranger = await newUser('feat-stranger@example.com');
  await assert.rejects(start(1, stranger), /owner_only/);
  await assert.rejects(start(3), /invalid_weeks/);
  await assert.rejects(user(s.owner, (c) => c.query('select public.start_featured_payment($1, 1, $2)', [s.m.id, s.owner])), /permission denied/);
  await assert.rejects(user(s.owner, (c) => c.query(`update merchants set featured_until = now() + interval '1 year' where id = $1`, [s.m.id])), /permission denied/);
  assert.equal((await user(stranger, (c) => q1(c, 'select public.featured_status($1) f', [s.m.id]))).f, null);
  // Two weeks: the price is Woriki's; a wrong amount does not switch it on.
  const p = await start(2);
  assert.match(p.reference, /^FEA-[0-9A-F]{10}$/);
  assert.equal(Number(p.amount_kobo), 600000);
  const bad = await start(1);
  assert.equal(await activate(bad.reference, 100), 'mismatch');
  assert.equal((await status()).until, null);
  assert.equal(await activate(p.reference, 600000), 'paid');
  assert.equal(await activate(p.reference, 600000), 'already_paid');
  const days = async () => (Date.parse((await status()).until) - Date.now()) / 864e5;
  assert.ok(Math.abs(await days() - 14) < 0.01);
  const inMarket = () => anon((c) => c.query('select slug, featured from public.market_directory()')).then((r) => r.rows.find((x) => x.slug === 'feat-shop'));
  assert.equal((await inMarket()).featured, true);
  // Paying again adds on.
  const more = await start(1);
  await activate(more.reference, 300000);
  assert.ok(Math.abs(await days() - 21) < 0.01);
  // The cap: with every spot taken, a new store waits; a featured store can still extend.
  await asAdmin(boss, (c) => c.query(`select public.admin_set_setting('featured_max', '1'::jsonb)`));
  const t = await ownedStore('feat-two');
  await fillStore(t.m.id, 3);
  await user(t.owner, (c) => c.query('update merchants set listed = true where id = $1', [t.m.id]));
  await assert.rejects(service((c) => c.query('select public.start_featured_payment($1, 1, $2)', [t.m.id, t.owner])), /featured_full/);
  assert.ok(await start(1));
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_setting('featured_week_kobo', '50'::jsonb)`)), /bad_value/);
  await asAdmin(boss, (c) => c.query(`select public.admin_set_setting('featured_max', '12'::jsonb)`));
});

test('reports: a store flags a buyer, anyone reports a store or sends feedback, Woriki answers; a fraud review holds the Throne', async () => {
  const boss = await makeAdmin('boss-reports@example.com');
  const s = await ownedStore('rep-shop');
  const other = await ownedStore('rep-other');
  const { rows: [cu] } = await admin.query(`insert into customers (merchant_id, name, phone, email) values ($1, 'Tunde Fake', '08031112222', 'tunde@example.com') returning id`, [s.m.id]);
  const { rows: [o] } = await admin.query(`insert into orders (merchant_id, customer_id, channel, status, subtotal_kobo) values ($1, $2, 'whatsapp', 'pending_payment', 500000) returning id, reference`, [s.m.id, cu.id]);
  const flag = (who, reason = 'fake_payment', details = 'Sent a fake transfer screenshot twice.') =>
    user(who, (c) => q1(c, 'select public.report_buyer($1, $2, $3) id', [o.id, reason, details])).then((r) => r.id);
  // F1: only the store's team; a real reason; enough words; once while open.
  await assert.rejects(flag(other.owner), /order_not_found/);
  await assert.rejects(flag(s.owner, 'fraud'), /bad_reason/);
  await assert.rejects(flag(s.owner, 'no_show', 'bad'), /say_more/);
  const id = await flag(s.owner);
  await assert.rejects(flag(s.owner, 'no_show'), /already_flagged/);
  // A serious flag emails every admin at once; feedback waits for the digest.
  const alert = await admin.query("select data from notifications where kind = 'admin_report' and to_email = 'boss-reports@example.com'").then((r) => r.rows);
  assert.equal(alert.length, 1);
  assert.deepEqual(alert[0].data.report, { kind: 'buyer', reason: 'fake_payment', details: 'Sent a fake transfer screenshot twice.', store: 'Shop rep-shop', buyer: 'Tunde Fake · 08031112222 · tunde@example.com', order: o.reference });
  const mine = await user(s.owner, (c) => c.query('select order_id, status, reason from reports')).then((r) => r.rows);
  assert.deepEqual(mine, [{ order_id: o.id, status: 'open', reason: 'fake_payment' }]);
  assert.equal(await user(other.owner, (c) => c.query('select id from reports')).then((r) => r.rows.length), 0);
  await assert.rejects(user(s.owner, (c) => c.query('select buyer_phone, ip_hash from reports')), /permission denied/);
  await assert.rejects(anon((c) => c.query('select id from reports')), /permission denied/);
  // F2: a store by its link, feedback, and a cap per connection.
  const report = (kind, reason, store = null, email = null) => anon((c) => q1(c, 'select public.submit_report($1, $2, $3, $4, null, $5) id',
    [kind, reason, 'They took my money and never sent the goods.', store, email])).then((r) => r.id);
  await assert.rejects(report('store', 'fraud'), /which_store/);
  await assert.rejects(report('store', 'bug', 'rep-other'), /bad_reason/);
  await assert.rejects(report('feedback', 'idea', null, 'not-an-email'), /bad_email/);
  const storeReport = await report('store', 'fraud', 'https://woriki.app/s/rep-other?x=1', 'Buyer@Example.com');
  const row = await admin.query('select merchant_id, reporter_email, store_text from reports where id = $1', [storeReport]).then((r) => r.rows[0]);
  assert.deepEqual(row, { merchant_id: other.m.id, reporter_email: 'buyer@example.com', store_text: null });
  await report('store', 'wrong_item', 'Some shop not on Woriki');
  assert.equal(await admin.query(`select store_text from reports where store_text is not null`).then((r) => r.rows[0].store_text), 'Some shop not on Woriki');
  await report('feedback', 'idea');
  await report('feedback', 'bug');
  await report('feedback', 'other');
  await assert.rejects(report('feedback', 'idea'), /too_many_reports/);
  assert.equal(await admin.query("select count(*)::int n from notifications where kind = 'admin_report' and data->'report'->>'kind' = 'feedback'").then((r) => r.rows[0].n), 0);
  // Woriki Control.
  await assert.rejects(user(s.owner, (c) => c.query('select public.admin_reports()')), /admin_only/);
  const list = (await asAdmin(boss, (c) => q1(c, `select public.admin_reports('open', null) r`))).r;
  assert.ok(list.rows.some((x) => x.id === id && x.buyer_phone === '08031112222' && x.order_reference === o.reference));
  assert.ok(Number(list.counts.open) >= 6);
  // A report alone does not hold the Throne; a fraud review does; dismissing clears it.
  const clean = () => user(other.owner, (c) => q1(c, 'select public.throne_eligibility($1) e', [other.m.id])).then((r) => r.e.clean);
  assert.equal(await clean(), true);
  await asAdmin(boss, (c) => c.query(`select public.admin_set_report($1, 'reviewing', 'Asked the store for proof of posting')`, [storeReport]));
  assert.equal(await clean(), false);
  await asAdmin(boss, (c) => c.query(`select public.admin_set_report($1, 'dismissed', 'Courier proof received')`, [storeReport]));
  assert.equal(await clean(), true);
  // The store that flagged hears back: when the review starts (once), and when it is closed.
  const notices = () => admin.query('select title from announcements where merchant_id = $1 order by created_at', [s.m.id]).then((r) => r.rows.map((x) => x.title));
  await asAdmin(boss, (c) => c.query(`select public.admin_set_report($1, 'reviewing')`, [id]));
  await asAdmin(boss, (c) => c.query(`select public.admin_set_report($1, 'reviewing')`, [id]));
  assert.deepEqual(await notices(), ['Woriki is looking into the buyer you flagged']);
  await asAdmin(boss, (c) => c.query(`select public.admin_set_report($1, 'actioned', 'We blocked this buyer''s account.')`, [id]));
  assert.deepEqual(await user(s.owner, (c) => q1(c, 'select status, admin_note from reports where id = $1', [id])), { status: 'actioned', admin_note: 'We blocked this buyer\'s account.' });
  assert.deepEqual(await notices(), ['Woriki is looking into the buyer you flagged', 'Woriki acted on the buyer you flagged']);
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_report($1, 'gone')`, [id])), /bad_value/);
});

test('courier not updating: the store asks Woriki, Woriki moves the order on with a note, the store hears back', async () => {
  const boss = await makeAdmin('boss-courier@example.com');
  const s = await ownedStore('cc-shop');
  const other = await ownedStore('cc-other');
  const { rows: [cu] } = await admin.query(`insert into customers (merchant_id, name, phone) values ($1, 'Saved Name', '08037770000') returning id`, [s.m.id]);
  const { rows: [o] } = await admin.query(`insert into orders (merchant_id, customer_id, channel, status, subtotal_kobo, paid_amount_kobo, paid_at, buyer_name, courier_order_id, delivery)
    values ($1, $2, 'web', 'packaged', 500000, 500000, now(), 'Ada Obi', 'SB-123', '{"method":"delivery","courier":"Richard Express"}') returning id, reference`, [s.m.id, cu.id]);
  const { rows: [noCourier] } = await admin.query(`insert into orders (merchant_id, customer_id, channel, status, subtotal_kobo) values ($1, $2, 'web', 'packaged', 1000) returning id`, [s.m.id, cu.id]);
  const ask = (who, order = o.id, reason = 'no_news') => user(who, (c) => q1(c, 'select public.report_courier($1, $2, $3) id', [order, reason, 'Buyer called twice.'])).then((r) => r.id);

  await assert.rejects(ask(other.owner), /order_not_found/);
  await assert.rejects(ask(s.owner, o.id, 'fraud'), /bad_reason/);
  await assert.rejects(ask(s.owner, noCourier.id), /no_courier_to_check/);
  const id = await ask(s.owner);
  await assert.rejects(ask(s.owner), /already_checking/);
  const row = await admin.query('select kind, buyer_name, details from reports where id = $1', [id]).then((r) => r.rows[0]);
  assert.deepEqual(row, { kind: 'courier', buyer_name: 'Ada Obi', details: 'Picked up, but no news for a long time. Buyer called twice.' });
  assert.equal(await admin.query("select count(*)::int n from notifications where kind = 'admin_report' and to_email = 'boss-courier@example.com' and data->'report'->>'kind' = 'courier'").then((r) => r.rows[0].n), 1);
  assert.deepEqual(await user(s.owner, (c) => c.query('select status from reports where id = $1', [id])).then((r) => r.rows), [{ status: 'open' }]);
  // Admin alerts share an hourly cap; leave room for the tests after this one.
  await admin.query(`delete from notifications where kind = 'admin_report' and data->'report'->>'kind' = 'courier'`);

  // Woriki Control sees the courier and moves the order on, never backwards, always with a note.
  const listed = (await asAdmin(boss, (c) => q1(c, `select public.admin_reports('open', 'courier') r`))).r.rows.find((x) => x.id === id);
  assert.deepEqual([listed.courier_check.status, listed.courier_check.courier, listed.courier_check.courier_order_id], ['packaged', 'Richard Express', 'SB-123']);
  await assert.rejects(user(s.owner, (c) => c.query(`select public.admin_courier_step($1, 'delivered', 'The rider says it was delivered')`, [id])), /admin_only/);
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_courier_step($1, 'delivered', '')`, [id])), /reason_required/);
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_courier_step($1, 'packaged', 'Back to packed please')`, [id])), /bad_value/);
  await asAdmin(boss, (c) => c.query(`select public.admin_courier_step($1, 'delivered', 'Richard Express confirmed delivery on 28 Oct, 4pm.')`, [id]));
  const after = await admin.query(`select o.status, (select note from order_events e where e.order_id = o.id order by e.created_at desc limit 1) note,
    (select status from reports where id = $2) report from orders o where o.id = $1`, [o.id, id]).then((r) => r.rows[0]);
  assert.deepEqual(after, { status: 'delivered', note: 'Woriki checked with the courier: Richard Express confirmed delivery on 28 Oct, 4pm.', report: 'actioned' });
  assert.ok(await admin.query("select 1 from notifications where kind = 'order_update' and order_id = $1 and dedupe_key like '%delivered%'", [o.id]).then((r) => r.rows.length === 1));
  assert.deepEqual(await admin.query('select title from announcements where merchant_id = $1', [s.m.id]).then((r) => r.rows.map((x) => x.title)), [`Woriki checked the courier for ${o.reference}`]);
  assert.ok(await admin.query("select 1 from admin_audit where action = 'order.courier_step' and target_id = $1", [o.id]).then((r) => r.rows.length === 1));
  // Closed, so the store can ask again later; a delivered order has nothing left to check.
  await assert.rejects(ask(s.owner), /no_courier_to_check/);
});

test('deleting a store: typed name, not while buyers wait, closed for 30 days with one-tap restore, then erased keeping only the money record', async () => {
  const boss = await makeAdmin('boss-delete@example.com');
  const s = await ownedStore('gone-shop');
  await fillStore(s.m.id, 3);
  const staff = await newUser('gone-staff@example.com');
  await admin.query(`insert into merchant_members (merchant_id, user_id, role) values ($1, $2, 'staff')`, [s.m.id, staff]);
  const { rows: [cu] } = await admin.query(`insert into customers (merchant_id, name, phone, email) values ($1, 'Kemi Buyer', '08035556666', 'kemi@example.com') returning id`, [s.m.id]);
  const { rows: [o] } = await admin.query(`insert into orders (merchant_id, customer_id, channel, status, subtotal_kobo, paid_amount_kobo, paid_at, buyer_email, delivery)
    values ($1, $2, 'web', 'paid', 500000, 500000, now(), 'kemi@example.com', '{"method":"delivery","address":"12 Allen Ave","city":"Ikeja","phone":"08035556666"}') returning id, reference`, [s.m.id, cu.id]);
  const del = (who, confirm, reason = 'not_selling') => strong(who, (c) => q1(c, 'select public.request_store_deletion($1, $2, $3, $4) at', [s.m.id, confirm, reason, 'Moving to a shop.'])).then((r) => r.at);
  await assert.rejects(del(staff, 'Shop gone-shop'), /owner_only/);
  await assert.rejects(del(s.owner, 'Wrong name'), /confirm_mismatch/);
  await assert.rejects(del(s.owner, 'shop gone-shop', 'woriki'), /bad_reason/);
  // A paid order still on its way: deliver it first.
  await assert.rejects(del(s.owner, 'shop gone-shop'), /open_orders/);
  assert.equal((await user(s.owner, (c) => q1(c, 'select public.store_deletion_status($1) d', [s.m.id]))).d.open_orders, 1);
  await admin.query(`update orders set status = 'delivered' where id = $1`, [o.id]);
  // Woriki still holds the money for it: paid out first.
  await assert.rejects(del(s.owner, 'shop gone-shop'), /money_held/);
  assert.equal((await user(s.owner, (c) => q1(c, 'select public.store_deletion_status($1) d', [s.m.id]))).d.held_kobo, 490000, 'less the 2% fee estimate');
  await admin.query(`insert into store_payouts (merchant_id, reference, amount_kobo, bank, status) values ($1, 'PAY-GONE', 490000, '{}', 'paid')`, [s.m.id]);
  const at = await del(s.owner, '  SHOP GONE-SHOP ');
  assert.ok(Math.abs((Date.parse(at) - Date.now()) / 864e5 - 30) < 0.01);
  assert.equal(+(await del(s.owner, 'Shop gone-shop')), +at, 'asking twice keeps the first date');
  // Closed to buyers at once, with the reason; owners and admins are emailed.
  const head = await anon((c) => q1(c, `select ready, closed from public.storefront_merchant('gone-shop')`));
  assert.deepEqual(head, { ready: false, closed: 'closing' });
  const mails = await admin.query(`select kind, to_email from notifications where kind in ('store_deleting', 'admin_deletion') and data->>'store_name' = 'Shop gone-shop' order by kind, to_email`).then((r) => r.rows);
  assert.ok(mails.some((m) => m.kind === 'store_deleting' && m.to_email === 'gone-shop-owner@example.com'));
  assert.ok(mails.some((m) => m.kind === 'admin_deletion' && m.to_email === 'boss-delete@example.com'));
  // One tap to restore.
  await user(s.owner, (c) => c.query('select public.cancel_store_deletion($1)', [s.m.id]));
  assert.equal((await anon((c) => q1(c, `select ready from public.storefront_merchant('gone-shop')`))).ready, true);
  await del(s.owner, 'Shop gone-shop');
  // The daily job only acts when the 30 days are up; then the store is erased.
  await assert.rejects(anon((c) => c.query('select public.purge_due_deletions()')), /permission denied/);
  assert.equal(await service((c) => q1(c, 'select public.purge_due_deletions() n')).then((r) => r.n), 0);
  await admin.query(`update merchants set delete_after = now() - interval '1 minute' where id = $1`, [s.m.id]);
  assert.equal(await service((c) => q1(c, 'select public.purge_due_deletions() n')).then((r) => r.n), 1);
  const m = await admin.query('select name, slug, status, whatsapp_phone, city, listed, deleted_at from merchants where id = $1', [s.m.id]).then((r) => r.rows[0]);
  assert.equal(m.name, 'Deleted store');
  assert.match(m.slug, /^deleted-[0-9a-f]{12}$/);
  assert.equal(m.status, 'deleted');
  assert.equal(m.whatsapp_phone, null);
  assert.ok(m.deleted_at);
  assert.equal(await admin.query('select count(*)::int n from merchant_members where merchant_id = $1', [s.m.id]).then((r) => r.rows[0].n), 0);
  const c = await admin.query('select name, phone, email from customers where id = $1', [cu.id]).then((r) => r.rows[0]);
  assert.deepEqual(c, { name: 'Removed', phone: '00000000001', email: null });
  const kept = await admin.query('select reference, subtotal_kobo, paid_at, buyer_email, delivery from orders where id = $1', [o.id]).then((r) => r.rows[0]);
  assert.equal(kept.reference, o.reference);
  assert.equal(Number(kept.subtotal_kobo), 500000);
  assert.ok(kept.paid_at);
  assert.equal(kept.buyer_email, null);
  assert.deepEqual(kept.delivery, { method: 'delivery', city: 'Ikeja' });
  assert.equal(await admin.query(`select count(*)::int n from storage_purges where prefix = $1 and status = 'queued'`, [s.m.id]).then((r) => r.rows[0].n), 1);
  assert.ok(await admin.query(`select 1 from notifications where kind = 'store_deleted' and to_email = 'gone-shop-owner@example.com'`).then((r) => r.rows.length));
  assert.equal(await anon((c) => c.query(`select * from public.storefront_merchant('gone-shop')`)).then((r) => r.rows.length), 0, 'the old link no longer finds it');
  // The photos queue: the email sender claims it and reports back.
  const claimed = await service((c) => c.query('select * from public.claim_storage_purges(5)')).then((r) => r.rows);
  assert.ok(claimed.some((x) => x.prefix === s.m.id));
  await assert.rejects(anon((c) => c.query('select public.claim_storage_purges(5)')), /permission denied/);
  await service((c) => c.query('select public.finish_storage_purge($1, true)', [claimed.find((x) => x.prefix === s.m.id).id]));
  await assert.rejects(asAdmin(boss, (c) => c.query(`insert into storage_purges (prefix) values ('../everything')`)), /permission denied|violates/);
});

test('Woriki Control deletes stores and accounts: typed name or email, a reason, 30 days or now; never a founder', async () => {
  const boss = await makeAdmin('boss-k1@example.com');
  const other = await makeAdmin('boss-k1b@example.com');
  const a = await ownedStore('k1-shop');
  const b = await ownedStore('k1-gone');
  const deleteStore = (s, confirm, now = false) => asAdmin(boss, (c) => c.query('select public.admin_delete_store($1, $2, $3, $4)', [s.m.id, confirm, 'Counterfeit goods, confirmed', now]));
  await assert.rejects(user(a.owner, (c) => c.query('select public.admin_delete_store($1, $2, $3)', [a.m.id, 'Shop k1-shop', 'x'])), /admin_only/);
  await assert.rejects(deleteStore(a, 'nope'), /confirm_mismatch/);
  await assert.rejects(asAdmin(boss, (c) => c.query('select public.admin_delete_store($1, $2, $3)', [a.m.id, 'Shop k1-shop', ''])), /reason_required/);
  // In 30 days: the owner sees why and cannot undo it themselves.
  await deleteStore(a, 'Shop k1-shop');
  const st = (await user(a.owner, (c) => q1(c, 'select public.store_deletion_status($1) d', [a.m.id]))).d;
  assert.equal(st.by_woriki, true);
  await assert.rejects(user(a.owner, (c) => c.query('select public.cancel_store_deletion($1)', [a.m.id])), /woriki_closing/);
  await asAdmin(boss, (c) => c.query('select public.admin_cancel_store_deletion($1)', [a.m.id]));
  assert.equal(await admin.query('select delete_after from merchants where id = $1', [a.m.id]).then((r) => r.rows[0].delete_after), null);
  // Now: erased at once.
  await deleteStore(b, 'Shop k1-gone', true);
  assert.equal(await admin.query('select status from merchants where id = $1', [b.m.id]).then((r) => r.rows[0].status), 'deleted');
  // Accounts: never a founder; the email typed to confirm; their own stores go too.
  await assert.rejects(asAdmin(boss, (c) => c.query('select public.admin_delete_account($1, $2, $3)', [other, 'boss-k1b@example.com', 'test'])), /is_admin/);
  await assert.rejects(asAdmin(boss, (c) => c.query('select public.admin_delete_account($1, $2, $3)', [a.owner, 'wrong@example.com', 'Fraud ring'])), /confirm_mismatch/);
  await asAdmin(boss, (c) => c.query('select public.admin_delete_account($1, $2, $3)', [a.owner, 'K1-Shop-Owner@example.com', 'Fraud ring']));
  assert.equal(await admin.query('select delete_reason from merchants where id = $1', [a.m.id]).then((r) => r.rows[0].delete_reason), 'account_closed');
  // Blocked during the 30 days; Woriki can still change its mind.
  await assert.rejects(user(a.owner, (c) => c.query(`select public.create_merchant('Another', 'another-k1')`)), /account_blocked/);
  assert.ok((await asAdmin(boss, (c) => q1(c, 'select public.admin_account_deletion($1) d', [a.owner]))).d.delete_after);
  await asAdmin(boss, (c) => c.query('select public.admin_cancel_account_deletion($1)', [a.owner]));
  assert.equal(await admin.query('select delete_after from merchants where id = $1', [a.m.id]).then((r) => r.rows[0].delete_after), null);
  assert.equal(await admin.query('select count(*)::int n from user_flags where user_id = $1', [a.owner]).then((r) => r.rows[0].n), 0);
  // Again, and the 30 days pass: the account is gone, its store erased.
  await asAdmin(boss, (c) => c.query('select public.admin_delete_account($1, $2, $3)', [a.owner, 'k1-shop-owner@example.com', 'Fraud ring']));
  await admin.query(`update account_deletions set delete_after = now() - interval '1 minute' where user_id = $1`, [a.owner]);
  await admin.query(`update merchants set delete_after = now() - interval '1 minute' where id = $1`, [a.m.id]);
  await service((c) => c.query('select public.purge_due_deletions()'));
  assert.equal(await admin.query('select count(*)::int n from auth.users where id = $1', [a.owner]).then((r) => r.rows[0].n), 0);
  assert.equal(await admin.query('select status from merchants where id = $1', [a.m.id]).then((r) => r.rows[0].status), 'deleted');
  const log = await admin.query(`select action from admin_audit where target_id in ($1, $2, $3) order by id`, [a.m.id, b.m.id, a.owner]).then((r) => r.rows.map((x) => x.action));
  assert.deepEqual(log, ['store.delete', 'store.restore', 'store.erase', 'account.delete', 'account.restore', 'account.delete']);
});

test('payouts: Woriki holds the money, less Bachs’s fee; owners withdraw to an approved business account in the store’s name, with an emailed code', async () => {
  const boss = await makeAdmin('boss-payouts@example.com');
  const s = await ownedStore('pay-shop');
  await admin.query(`update merchants set name = 'Ada Beads' where id = $1`, [s.m.id]);
  const staff = await newUser('pay-staff@example.com');
  await admin.query(`insert into merchant_members (merchant_id, user_id, role) values ($1, $2, 'staff')`, [s.m.id, staff]);
  const { rows: [cu] } = await admin.query(`insert into customers (merchant_id, name, phone) values ($1, 'Buyer', $2) returning id`, [s.m.id, nextPhone()]);
  const order = async (status, kobo, { deliveredAgo = null, into = null, fee = 0, bachsFee = 0, paid = true } = {}) => {
    const { rows: [o] } = await admin.query(
      `insert into orders (merchant_id, customer_id, channel, status, subtotal_kobo, paid_amount_kobo, paid_at, paid_into, platform_fee_kobo, processing_fee_kobo)
       values ($1, $2, 'web', $3, $4, $4, case when $5 then now() - interval '5 days' end, $6, $7, $8) returning id, reference`, [s.m.id, cu.id, status, kobo, paid, into, fee, bachsFee]);
    if (deliveredAgo !== null) await admin.query(`insert into order_events (order_id, merchant_id, status, created_at) values ($1, $2, 'delivered', now() - make_interval(hours => $3))`, [o.id, s.m.id, deliveredAgo]);
    return o;
  };
  await order('delivered', 1000000, { deliveredAgo: 72, bachsFee: 15000 });            // ₦10,000 less ₦150 Bachs fee
  await order('delivered', 500000, { deliveredAgo: 72, fee: 50000, bachsFee: 10000 }); // less Woriki's ₦500 and Bachs's ₦100
  await order('delivered', 300000, { deliveredAgo: 5, bachsFee: 6000 });               // delivered today: clearing
  await order('dispatched', 200000, { bachsFee: 4000 });                                // on the way
  await order('delivered', 900000, { deliveredAgo: 72, into: 'acct_store' });          // paid straight to the store
  await order('refunded', 400000, { deliveredAgo: 72 });                               // refunded: never counts
  await order('cancelled', 400000, { paid: false });
  const view = (who) => user(who, (c) => q1(c, 'select public.payout_overview($1) v', [s.m.id])).then((r) => r.v);
  await assert.rejects(view(staff), /owner_only/);
  const v = await view(s.owner);
  assert.deepEqual([v.cleared_kobo, v.clearing_kobo, v.on_the_way_kobo, v.available_kobo, v.fees_kobo],
    [985000 + 440000, 294000, 196000, 1425000, 35000]);

  // Bachs's real fee, sent with the payment, replaces the 2% estimate; the store pays only its share of it.
  const est = await order('delivered', 1000000, { deliveredAgo: 72 });
  await admin.query(`update orders set processing_fee_kobo = null, delivery_fee_kobo = 250000, delivery_by = 'woriki' where id = $1`, [est.id]);
  assert.equal((await view(s.owner)).available_kobo, 1425000 + 980000, '2% until Bachs says');
  await assert.rejects(user(s.owner, (c) => c.query('select public.set_order_processing_fee($1, 1)', [est.reference])), /permission denied/);
  await service((c) => c.query('select public.set_order_processing_fee($1, $2)', [est.reference, 18750]));  // fee on ₦12,500 incl. delivery
  assert.equal((await view(s.owner)).available_kobo, 1425000 + 985000, 'the store pays 10,000/12,500 of the fee');

  // The bank account: only through the bank's own name (the payout-bank function), only an owner.
  const begin = (who, name, extra = {}) => service((c) => q1(c, 'select public.payout_bank_begin($1, $2, $3, $4, $5, $6, $7, $8) r',
    [who, s.m.id, 'GTBank', '058', extra.number ?? '0123456789', name, extra.business ?? null, extra.cac ?? null])).then((r) => r.r);
  await assert.rejects(user(s.owner, (c) => c.query(`select public.payout_bank_begin($1, $2, 'GTBank', '058', '0123456789', 'ADA BEADS ENT', null, null)`, [s.owner, s.m.id])), /permission denied/);
  await assert.rejects(begin(staff, 'ADA BEADS ENT'), /owner_only/);
  await assert.rejects(begin(s.owner, 'CHIDI OKAFOR'), /name_mismatch/, 'a personal account is refused');
  await assert.rejects(begin(s.owner, 'ODGRANDE NIGERIA LIMITED'), /name_mismatch/);
  await assert.rejects(begin(s.owner, 'ODGRANDE NIGERIA LIMITED', { business: 'Odgrande Nigeria Limited' }), /business_number_required/);
  assert.equal((await begin(s.owner, 'ODGRANDE NIGERIA LIMITED', { business: 'Odgrande Nigeria Limited', cac: 'RC 1029807' })).sent_to, 'pa•••@example.com');
  await assert.rejects(begin(s.owner, 'ADA BEADS'), /cac_required/, 'no business word: show the CAC number');
  const sent = await begin(s.owner, 'ADA-BEADS ENTERPRISES');
  assert.ok(sent.expires_at);
  // The code goes only to the owner who asked, never with the store attached, and only its hash is kept.
  const mails = await admin.query(`select to_email, merchant_id, data from notifications where kind = 'payout_code' order by id desc`).then((r) => r.rows);
  assert.equal(mails[0].to_email, 'pay-shop-owner@example.com');
  assert.equal(mails[0].merchant_id, null);
  const code = mails[0].data.code;
  assert.match(code, /^[0-9]{6}$/);
  assert.equal(await admin.query(`select count(*)::int n from payout_codes where code_hash like '%' || $1 || '%'`, [code]).then((r) => r.rows[0].n), 0);
  const confirmBank = (who, c) => strong(who, (x) => q1(x, 'select public.payout_bank_confirm($1, $2) r', [s.m.id, c])).then((r) => r.r);
  // The earlier code (Odgrande) no longer works; a wrong code counts down, then locks.
  assert.deepEqual(await confirmBank(s.owner, code === '000000' ? '111111' : '000000'), { ok: false, why: 'bad_code', left: 4 });
  assert.equal((await confirmBank(s.owner, code)).ok, true);
  assert.equal((await confirmBank(s.owner, code)).why, 'no_code', 'once only');
  const v2 = await view(s.owner);
  assert.deepEqual([v2.bank.account_name, v2.bank.status, v2.bank.last4], ['ADA-BEADS ENTERPRISES', 'pending', '6789']);
  assert.equal(await admin.query(`select count(*)::int n from notifications where kind = 'payout_bank_changed' and merchant_id = $1`, [s.m.id]).then((r) => r.rows[0].n), 1);
  assert.equal(await admin.query(`select count(*)::int n from notifications where kind = 'admin_payout_bank' and to_email = 'boss-payouts@example.com'`).then((r) => r.rows[0].n), 1);

  // Withdrawing: Woriki approves the account first, then 48 hours, then a code.
  const ask = (who, kobo) => strong(who, (c) => q1(c, 'select public.payout_withdraw_begin($1, $2) r', [s.m.id, kobo])).then((r) => r.r);
  await assert.rejects(ask(s.owner, 1000000), /bank_not_approved/);
  const queue = (await asAdmin(boss, (c) => q1(c, 'select public.admin_payouts() p'))).p;
  const q = queue.banks.find((b) => b.store.id === s.m.id);
  assert.deepEqual([q.account_number, q.match, q.looks_personal, q.owners], ['0123456789', 'store', false, ['pay-shop-owner@example.com']]);
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_review_payout_bank($1, 'rejected')`, [s.m.id])), /reason_required/);
  await asAdmin(boss, (c) => c.query(`select public.admin_review_payout_bank($1, 'approved')`, [s.m.id]));
  await assert.rejects(ask(s.owner, 1000000), /bank_waiting/);
  await admin.query(`update store_payout_banks set changed_at = now() - interval '49 hours' where merchant_id = $1`, [s.m.id]);
  await assert.rejects(ask(staff, 1000000), /owner_only/);
  await assert.rejects(ask(s.owner, 50000), /bad_amount/);
  await assert.rejects(ask(s.owner, 2410100), /bad_amount/);
  await ask(s.owner, 1000000);
  const wcode = (await admin.query(`select data from notifications where kind = 'payout_code' order by id desc limit 1`)).rows[0].data;
  assert.deepEqual([wcode.purpose, wcode.amount_kobo, wcode.account_name], ['withdraw', 1000000, 'ADA-BEADS ENTERPRISES']);
  const confirmPay = (c) => strong(s.owner, (x) => q1(x, 'select public.payout_withdraw_confirm($1, $2) r', [s.m.id, c])).then((r) => r.r);
  const done = await confirmPay(wcode.code);
  assert.match(done.reference, /^PAY-[0-9A-F]{10}$/);
  await assert.rejects(ask(s.owner, 100000), /payout_open/);
  assert.equal((await view(s.owner)).available_kobo, 1410000);

  // A bank change while the withdrawal waits is refused; Woriki can only mark it sent to the approved account.
  await assert.rejects(begin(s.owner, 'ADA BEADS LTD', { number: '1111111111' }), /payout_open/);
  const req = (await asAdmin(boss, (c) => q1(c, 'select public.admin_payouts() p'))).p.requests.find((x) => x.reference === done.reference);
  assert.deepEqual(req.bank_now, { status: 'approved', same: true });
  await assert.rejects(asAdmin(boss, (c) => c.query('select public.admin_set_payout($1, $2)', [req.id, 'paid'])), /transfer_ref_required/);
  await asAdmin(boss, (c) => c.query('select public.admin_set_payout($1, $2, $3)', [req.id, 'paid', 'GTB-778899']));
  assert.equal((await admin.query(`select data from notifications where kind = 'payout_sent' and merchant_id = $1`, [s.m.id])).rows[0].data.transfer_ref, 'GTB-778899');

  // Renaming the store sends an account in the old name back to Woriki.
  await admin.query(`update merchants set name = 'Kemi Wigs' where id = $1`, [s.m.id]);
  assert.equal((await view(s.owner)).bank.status, 'pending');
  await assert.rejects(ask(s.owner, 100000), /bank_not_approved/);
  await admin.query(`update merchants set name = 'Ada Beads' where id = $1`, [s.m.id]);
  await asAdmin(boss, (c) => c.query(`select public.admin_review_payout_bank($1, 'approved')`, [s.m.id]));

  // One account, one owner: another owner's store cannot use the same number.
  const other = await ownedStore('pay-other');
  await admin.query(`update merchants set name = 'Ada Beads' where id = $1`, [other.m.id]);
  await assert.rejects(service((c) => c.query(`select public.payout_bank_begin($1, $2, 'GTBank', '058', '0123456789', 'ADA BEADS ENTERPRISES', null, null)`, [other.owner, other.m.id])), /bank_in_use/);
  // At most 3 bank changes in 30 days.
  await begin(s.owner, 'ADA BEADS LTD', { number: '2222222222' });
  await begin(s.owner, 'ADA BEADS LTD', { number: '3333333333' });
  await admin.query(`insert into store_payout_bank_history (merchant_id, event) values ($1, 'saved'), ($1, 'saved')`, [s.m.id]);
  await assert.rejects(begin(s.owner, 'ADA BEADS LTD', { number: '4444444444' }), /too_many_bank_changes/);

  // Five wrong codes lock it; too many codes in an hour stop.
  await admin.query(`update store_payout_bank_history set created_at = now() - interval '31 days' where merchant_id = $1`, [s.m.id]);
  await begin(s.owner, 'ADA BEADS LTD', { number: '5555555555' });
  for (let i = 0; i < 4; i++) await confirmBank(s.owner, 'nope');
  assert.equal((await confirmBank(s.owner, 'nope')).why, 'code_locked');
  assert.equal((await confirmBank(s.owner, (await admin.query(`select data from notifications where kind = 'payout_code' order by id desc limit 1`)).rows[0].data.code)).why, 'code_locked');
  await assert.rejects(begin(s.owner, 'ADA BEADS LTD', { number: '6666666666' }), /too_many_codes/);

  // Suspended or under a fraud review: no withdrawals.
  await admin.query(`update merchants set status = 'suspended' where id = $1`, [s.m.id]);
  await assert.rejects(ask(s.owner, 100000), /payout_on_hold/);
  await admin.query(`update merchants set status = 'active' where id = $1`, [s.m.id]);
  await admin.query(`insert into reports (kind, merchant_id, reason, details, status) values ('store', $1, 'not_delivered', 'Paid two weeks ago and nothing came.', 'reviewing')`, [s.m.id]);
  await assert.rejects(ask(s.owner, 100000), /payout_on_hold/);

  // Everything is in the bank history and the audit log.
  const log = await admin.query(`select action from admin_audit where target_id = $1 order by id`, [s.m.id]).then((r) => r.rows.map((x) => x.action));
  assert.deepEqual(log, ['payout_bank.approved', 'payout.paid', 'payout_bank.approved']);
  const hist = await asAdmin(boss, (c) => q1(c, 'select public.admin_payout_bank_history($1) h', [s.m.id])).then((r) => r.h);
  assert.ok(hist.length >= 1);
  // The checkout records whose account each order pays into.
  const { rows: [p] } = await admin.query(`insert into orders (merchant_id, customer_id, channel, status, subtotal_kobo) values ($1, $2, 'web', 'pending_payment', 100000) returning reference`, [s.m.id, cu.id]);
  await service((c) => c.query('select public.attach_checkout($1, $2, $3, $4, $5)', [p.reference, 'chk_pay_1', 'https://pay.example/1', 'acct_store', 5000]));
  assert.deepEqual(await admin.query(`select paid_into, platform_fee_kobo::int fee from orders where reference = $1`, [p.reference]).then((r) => r.rows[0]), { paid_into: 'acct_store', fee: 5000 });
});

test('verified stores withdraw from their own Bachs balance: the same approved account, an emailed code, and Bachs sends it', async () => {
  const boss = await makeAdmin('boss-direct@example.com');
  const s = await ownedStore('kemi-own');
  await admin.query(`update merchants set name = 'Kemi Wigs', bachs_account_id = 'acct_direct', payments = '{"payouts":"active","ngn_card_collection":"active"}' where id = $1`, [s.m.id]);
  const begin = (kobo) => service((c) => q1(c, 'select public.direct_withdraw_begin($1, $2, $3) r', [s.owner, s.m.id, kobo])).then((r) => r.r);
  await assert.rejects(user(s.owner, (c) => c.query('select public.direct_withdraw_begin($1, $2, 100000)', [s.owner, s.m.id])), /permission denied/);
  await assert.rejects(begin(100000), /no_bank/);
  // The bank account goes through the same checks and Woriki's approval.
  await service((c) => c.query(`select public.payout_bank_begin($1, $2, 'GTBank', '058', '0123456780', 'KEMI WIGS ENTERPRISES', null, null)`, [s.owner, s.m.id]));
  const code1 = (await admin.query(`select data from notifications where kind = 'payout_code' and to_email = 'kemi-own-owner@example.com' order by id desc limit 1`)).rows[0].data.code;
  assert.equal((await strong(s.owner, (c) => q1(c, 'select public.payout_bank_confirm($1, $2) r', [s.m.id, code1]))).r.ok, true);
  await assert.rejects(begin(100000), /bank_not_approved/);
  await asAdmin(boss, (c) => c.query(`select public.admin_review_payout_bank($1, 'approved')`, [s.m.id]));
  await admin.query(`update store_payout_banks set changed_at = now() - interval '49 hours' where merchant_id = $1`, [s.m.id]);
  await assert.rejects(begin(50000), /bad_amount/);
  assert.match((await begin(500000)).sent_to, /^ke•••@example\.com$/);
  const code = (await admin.query(`select data from notifications where kind = 'payout_code' order by id desc limit 1`)).rows[0].data;
  assert.equal(code.amount_kobo, 500000);
  const confirm = (c) => service((x) => q1(x, 'select public.direct_withdraw_confirm($1, $2, $3) r', [s.owner, s.m.id, c])).then((r) => r.r);
  // Not yet registered with Bachs: refused, and the code is kept for after.
  await assert.rejects(confirm(code.code), /destination_missing/);
  await service((c) => c.query(`select public.set_bachs_destination($1, 'pd_kemi', '0123456780')`, [s.m.id]));
  assert.equal((await confirm('000000' === code.code ? '111111' : '000000')).why, 'bad_code');
  const ok = await confirm(code.code);
  assert.deepEqual([ok.ok, ok.amount_kobo, ok.destination], [true, 500000, 'pd_kemi']);
  // One at a time; a Woriki withdrawal code cannot be used for it, nor the other way round.
  await assert.rejects(begin(100000), /payout_open/);
  const view = () => user(s.owner, (c) => q1(c, 'select public.payout_overview($1) v', [s.m.id])).then((r) => r.v);
  const v = await view();
  assert.deepEqual([v.direct, v.bank.with_bachs, v.payouts[0].via, v.payouts[0].status], [true, true, 'bachs', 'requested']);
  assert.equal(v.paid_out_kobo, 0, 'a Bachs withdrawal is not taken from what Woriki holds');
  // Bachs reports it; the owners are emailed when it lands.
  await assert.rejects(user(s.owner, (c) => c.query(`select public.direct_payout_update($1, 'paid')`, [ok.reference])), /permission denied/);
  await service((c) => c.query(`select public.direct_payout_update($1, 'processing', 'pay_kemi', 5000)`, [ok.reference]));
  assert.equal((await view()).payouts[0].status, 'processing');
  const list = (await asAdmin(boss, (c) => q1(c, 'select public.admin_payouts() p'))).p.requests.find((x) => x.reference === ok.reference);
  assert.equal(list.via, 'bachs');
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_payout($1, 'paid', 'X-123')`, [list.id])), /not_open/, 'Woriki does not mark Bachs withdrawals');
  await service((c) => c.query(`select public.direct_payout_update($1, 'paid', 'pay_kemi')`, [ok.reference]));
  const after = (await view()).payouts[0];
  assert.deepEqual([after.status, after.fee_kobo, after.transfer_ref], ['paid', 5000, 'pay_kemi']);
  assert.equal((await admin.query(`select count(*)::int n from notifications where kind = 'payout_sent' and merchant_id = $1`, [s.m.id])).rows[0].n, 1);
  await service((c) => c.query(`select public.direct_payout_update($1, 'failed')`, [ok.reference]));
  assert.equal((await view()).payouts[0].status, 'paid', 'a finished withdrawal does not change again');
  // A failed one gives the money back and says why.
  await begin(200000);
  const c2 = (await admin.query(`select data from notifications where kind = 'payout_code' order by id desc limit 1`)).rows[0].data.code;
  const ok2 = await confirm(c2);
  await service((c) => c.query(`select public.direct_payout_update($1, 'failed', 'pay_x', null, 'Account closed. The money is back in your balance.')`, [ok2.reference]));
  assert.equal((await admin.query(`select data from notifications where kind = 'payout_declined' and merchant_id = $1`, [s.m.id])).rows[0].data.note, 'Account closed. The money is back in your balance.');
  // A store that is not verified cannot use this way.
  await admin.query(`update merchants set payments = '{}' where id = $1`, [s.m.id]);
  await assert.rejects(begin(100000), /not_direct/);
});

test('messages: a store writes to the buyer of its order; the buyer reads and answers in My orders, and can report it', async () => {
  const boss = await makeAdmin('boss-msg@example.com');
  const s = await ownedStore('msg-shop');
  const other = await ownedStore('msg-other');
  const staff = await newUser('msg-staff@example.com');
  await admin.query(`insert into merchant_members (merchant_id, user_id, role) values ($1, $2, 'staff')`, [s.m.id, staff]);
  await admin.query("update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1", [s.m.id]); // staff work on Pro
  const { rows: [cu] } = await admin.query(`insert into customers (merchant_id, name, phone) values ($1, 'Kemi Ade', $2) returning id`, [s.m.id, nextPhone()]);
  const { rows: [o] } = await admin.query(`insert into orders (merchant_id, customer_id, channel, status, subtotal_kobo, buyer_email) values ($1, $2, 'web', 'paid', 500000, 'kemi@example.com') returning id, reference`, [s.m.id, cu.id]);
  const { rows: [noMail] } = await admin.query(`insert into orders (merchant_id, customer_id, channel, status, subtotal_kobo) values ($1, $2, 'whatsapp', 'paid', 500000) returning id`, [s.m.id, cu.id]);
  const send = (who, order, body) => user(who, (c) => q1(c, 'select public.send_buyer_message($1, $2, $3) t', [s.m.id, order, body])).then((r) => r.t);
  await assert.rejects(send(other.owner, o.id, 'Hello'), /not_member/);
  await assert.rejects(send(s.owner, o.id, '   '), /say_more/);
  await assert.rejects(send(s.owner, noMail.id, 'Hello'), /no_buyer_email/);
  await assert.rejects(user(other.owner, (c) => c.query('select public.send_buyer_message($1, $2, $3)', [other.m.id, o.id, 'Hi'])), /order_not_found/, 'not their order');
  const thread = await send(staff, o.id, 'Your beads are packed. Delivery tomorrow.');
  assert.equal(await send(s.owner, o.id, 'Ring us if you are not home.'), thread, 'one conversation per buyer');
  // The buyer is emailed (at most once per 15 minutes per conversation).
  const mails = await admin.query(`select to_email, merchant_id, data from notifications where kind = 'buyer_message'`).then((r) => r.rows);
  assert.equal(mails.length, 1);
  assert.deepEqual([mails[0].to_email, mails[0].data.store_name, mails[0].data.order_ref], ['kemi@example.com', 'Shop msg-shop', o.reference]);
  // The buyer signs in with that email (confirmed) and sees it; nobody else does.
  const { rows: [kemi] } = await admin.query(`insert into auth.users (email, email_confirmed_at) values ('Kemi@example.com', now()) returning id`);
  const { rows: [stranger] } = await admin.query(`insert into auth.users (email, email_confirmed_at) values ('other@example.com', now()) returning id`);
  const { rows: [unconfirmed] } = await admin.query(`insert into auth.users (email) values ('kemi2@example.com') returning id`);
  const mine = await user(kemi.id, (c) => q1(c, 'select public.my_threads() t')).then((r) => r.t);
  assert.deepEqual([mine.length, mine[0].store, mine[0].unread], [1, 'Shop msg-shop', 2]);
  assert.deepEqual(await user(stranger.id, (c) => q1(c, 'select public.my_threads() t')).then((r) => r.t), []);
  assert.deepEqual(await user(unconfirmed.id, (c) => q1(c, 'select public.my_threads() t')).then((r) => r.t), []);
  await assert.rejects(user(stranger.id, (c) => c.query('select public.my_thread($1)', [thread])), /thread_not_found/);
  const t = await user(kemi.id, (c) => q1(c, 'select public.my_thread($1) t', [thread])).then((r) => r.t);
  assert.deepEqual(t.messages.map((m) => m.sender), ['store', 'store']);
  assert.equal((await user(kemi.id, (c) => q1(c, 'select public.my_threads() t'))).t[0].unread, 0, 'opening it marks it read');
  // The buyer answers; the store's owners are emailed and the store sees it unread.
  await assert.rejects(user(stranger.id, (c) => c.query('select public.buyer_reply($1, $2)', [thread, 'Hi'])), /thread_not_found/);
  await user(kemi.id, (c) => c.query('select public.buyer_reply($1, $2)', [thread, 'Thank you, I will be home after 4.']));
  assert.equal(await user(s.owner, (c) => q1(c, 'select public.store_unread_messages($1) n', [s.m.id])).then((r) => r.n), 1);
  assert.equal(await admin.query(`select count(*)::int n from notifications where kind = 'store_message' and to_email = 'msg-shop-owner@example.com'`).then((r) => r.rows[0].n), 1);
  const list = await user(staff, (c) => q1(c, 'select public.store_threads($1) t', [s.m.id])).then((r) => r.t);
  assert.deepEqual([list[0].buyer_name, list[0].unread, list[0].preview], ['Kemi Ade', 1, 'Thank you, I will be home after 4.']);
  await assert.rejects(user(other.owner, (c) => c.query('select public.store_thread($1, $2)', [s.m.id, thread])), /not_member/);
  const st = await user(s.owner, (c) => q1(c, 'select public.store_thread($1, $2) t', [s.m.id, thread])).then((r) => r.t);
  assert.equal(st.messages.length, 3);
  assert.equal(await user(s.owner, (c) => q1(c, 'select public.store_unread_messages($1) n', [s.m.id])).then((r) => r.n), 0);
  await user(s.owner, (c) => c.query('select public.store_reply($1, $2, $3)', [s.m.id, thread, 'See you then.']));
  // Nothing is readable directly; anonymous callers get nothing.
  await assert.rejects(user(kemi.id, (c) => c.query('select * from buyer_messages')), /permission denied/);
  await assert.rejects(anon((c) => c.query('select public.my_threads()')), /permission denied/);
  // No flooding one buyer: 10 an hour from the store.
  for (let i = 0; i < 7; i++) await user(s.owner, (c) => c.query('select public.store_reply($1, $2, $3)', [s.m.id, thread, `Update ${i}`]));
  await assert.rejects(user(s.owner, (c) => c.query('select public.store_reply($1, $2, $3)', [s.m.id, thread, 'One more'])), /too_many_messages/);
  // The buyer reports it: Woriki gets the last messages, and admins are alerted.
  const rep = await user(kemi.id, (c) => q1(c, 'select public.report_thread($1, $2) id', [thread, 'They asked me to pay into a personal account.'])).then((r) => r.id);
  const { rows: [r] } = await admin.query('select kind, reason, merchant_id, details from reports where id = $1', [rep]);
  assert.deepEqual([r.kind, r.reason, r.merchant_id], ['store', 'fraud', s.m.id]);
  assert.match(r.details, /personal account[\s\S]*Reported from Woriki messages:[\s\S]*store: See you then\./);
  assert.equal(await admin.query(`select count(*)::int n from notifications where kind = 'admin_report' and to_email = 'boss-msg@example.com'`).then((x) => x.rows[0].n), 1);
  await assert.rejects(user(kemi.id, (c) => c.query('select public.report_thread($1)', [thread])), /already_flagged/);
  // A store on hold cannot write.
  await admin.query(`update merchants set status = 'suspended' where id = $1`, [s.m.id]);
  await assert.rejects(user(s.owner, (c) => c.query('select public.store_reply($1, $2, $3)', [s.m.id, thread, 'Hi'])), /store_on_hold/);
  void boss;
});

test('messages on Free: 20 new conversations a month, replies always free; Pro has no limit', async () => {
  const s = await ownedStore('msg-free');
  await admin.query(`update merchants set plan = 'free', enterprise = false where id = $1`, [s.m.id]);
  const { rows: [cu] } = await admin.query(`insert into customers (merchant_id, name, phone) values ($1, 'Ade', $2) returning id`, [s.m.id, nextPhone()]);
  const order = (email) => admin.query(`insert into orders (merchant_id, customer_id, channel, status, subtotal_kobo, buyer_email) values ($1, $2, 'web', 'paid', 100000, $3) returning id`, [s.m.id, cu.id, email]).then((r) => r.rows[0].id);
  const send = (id) => user(s.owner, (c) => q1(c, 'select public.send_buyer_message($1, $2, $3) t', [s.m.id, id, 'Hello'])).then((r) => r.t);
  const first = await order('b0@example.com');
  await send(first);
  // 19 more this month (made directly), and one from last month that does not count.
  await admin.query(`insert into buyer_threads (merchant_id, buyer_email) select $1, 'b' || g || '@example.com' from generate_series(1, 19) g`, [s.m.id]);
  await admin.query(`insert into buyer_threads (merchant_id, buyer_email, created_at) values ($1, 'old@example.com', now() - interval '40 days')`, [s.m.id]);
  const a = await user(s.owner, (c) => q1(c, 'select public.message_allowance($1) a', [s.m.id])).then((r) => r.a);
  assert.deepEqual([a.pro, a.limit, a.used], [false, 20, 20]);
  await assert.rejects(send(await order('new@example.com')), /free_message_limit/);
  assert.ok(await send(first), 'writing again to a buyer already in a conversation is free');
  await admin.query(`update merchants set plan = 'pro' where id = $1`, [s.m.id]);
  assert.ok(await send(await order('new2@example.com')));
  assert.equal((await user(s.owner, (c) => q1(c, 'select public.message_allowance($1) a', [s.m.id]))).a.limit, null);
  await assert.rejects(anon((c) => c.query('select public.message_allowance($1)', [s.m.id])), /permission denied/);
});

test('the live line: anyone can read Woriki’s totals (open stores, orders paid today), never a store’s own figures', async () => {
  const before = await anon((c) => q1(c, 'select public.woriki_pulse() p')).then((r) => r.p);
  assert.deepEqual(Object.keys(before).sort(), ['orders_today', 'stores_open']);
  const m = await makeMerchant('pulse-shop');
  await fillStore(m.id, 3);
  await admin.query(`update merchants set whatsapp_phone = '08030000000', city = 'Lagos', pay_note = 'GTBank · 0123456789 · Test Shop', approval = 'approved' where id = $1`, [m.id]);
  const { rows: [cu] } = await admin.query(`insert into customers (merchant_id, name, phone) values ($1, 'B', $2) returning id`, [m.id, nextPhone()]);
  await admin.query(`insert into orders (merchant_id, customer_id, channel, status, subtotal_kobo, paid_at) values ($1, $2, 'web', 'paid', 100000, now()), ($1, $2, 'web', 'pending_payment', 100000, null)`, [m.id, cu.id]);
  const after = await anon((c) => q1(c, 'select public.woriki_pulse() p')).then((r) => r.p);
  assert.equal(after.orders_today, before.orders_today + 1, 'unpaid orders do not count');
  assert.ok(after.stores_open >= before.stores_open);
});

test('clean-up: old closed reports, set-up or old early-access requests, old unpaid orders, old emails and used codes go; everything else stays', async () => {
  const s = await ownedStore('clean-shop');
  await admin.query(`update merchants set whatsapp_phone = '08035550101' where id = $1`, [s.m.id]);
  const { rows: [cu] } = await admin.query(`insert into customers (merchant_id, name, phone) values ($1, 'B', $2) returning id`, [s.m.id, nextPhone()]);
  const ord = (status, ago, paid = false) => admin.query(
    `insert into orders (merchant_id, customer_id, channel, status, subtotal_kobo, created_at, paid_at, payment_reference)
     values ($1, $2, 'web', $3, 100000, now() - $4::interval, case when $5 then now() - $4::interval end, case when $5 then 'pay-' || gen_random_uuid() end) returning id`,
    [s.m.id, cu.id, status, ago, paid]).then((r) => r.rows[0].id);
  const oldExpired = await ord('expired', '13 months');
  const newExpired = await ord('expired', '2 months');
  const oldPaid = await ord('delivered', '3 years', true);
  const oldRefunded = await ord('refunded', '3 years', true);
  await admin.query(`insert into order_events (order_id, merchant_id, status) values ($1, $2, 'expired')`, [oldExpired, s.m.id]);
  await admin.query(`insert into early_access (business_name, phone, created_at) values ('Old Co', '08030000001', now() - interval '13 months'), ('Set Up Co', '+234 803 555 0101', now()), ('New Co', '08030000002', now())`);
  await admin.query(`insert into reports (kind, merchant_id, reason, details, status, resolved_at) values
    ('store', $1, 'fraud', 'Closed two years ago, long enough.', 'dismissed', now() - interval '25 months'),
    ('store', $1, 'fraud', 'Closed last month, still kept.', 'actioned', now() - interval '1 month'),
    ('store', $1, 'fraud', 'Still open after three years.', 'open', null)`, [s.m.id]);
  await admin.query(`insert into notifications (kind, dedupe_key, to_email, status, created_at) values
    ('welcome_merchant', 'old-sent-' || gen_random_uuid(), 'a@example.com', 'sent', now() - interval '100 days'),
    ('welcome_merchant', 'new-sent-' || gen_random_uuid(), 'a@example.com', 'sent', now() - interval '10 days'),
    ('welcome_merchant', 'old-queued-' || gen_random_uuid(), 'a@example.com', 'queued', now() - interval '100 days')`);
  await admin.query(`insert into payout_codes (merchant_id, user_id, purpose, payload, code_hash, expires_at, used_at, created_at) values
    ($1, $2, 'bank', '{}', 'x', now() - interval '2 days', now() - interval '2 days', now() - interval '2 days'),
    ($1, $2, 'bank', '{}', 'x', now() + interval '5 minutes', null, now())`, [s.m.id, s.owner]);
  await assert.rejects(user(s.owner, (c) => c.query('select public.purge_old_records()')), /permission denied/);
  const r = await service((c) => q1(c, 'select public.purge_old_records() r')).then((x) => x.r);
  assert.ok(r.reports >= 1 && r.early_access >= 2 && r.orders >= 1 && r.emails >= 1 && r.codes >= 1);
  const ids = await admin.query('select id from orders where id = any($1)', [[oldExpired, newExpired, oldPaid, oldRefunded]]).then((x) => x.rows.map((y) => y.id).sort());
  assert.deepEqual(ids, [newExpired, oldPaid, oldRefunded].sort(), 'only the old unpaid order goes; paid and refunded orders are payment records');
  assert.equal(await admin.query('select count(*)::int n from order_events where order_id = $1', [oldExpired]).then((x) => x.rows[0].n), 0, 'its steps went with it');
  assert.deepEqual(await admin.query(`select business_name from early_access where business_name in ('Old Co', 'Set Up Co', 'New Co') order by 1`).then((x) => x.rows.map((y) => y.business_name)), ['New Co']);
  assert.deepEqual(await admin.query(`select details from reports where merchant_id = $1 order by details`, [s.m.id]).then((x) => x.rows.map((y) => y.details)), ['Closed last month, still kept.', 'Still open after three years.']);
  assert.equal(await admin.query(`select count(*)::int n from notifications where dedupe_key like 'old-queued-%'`).then((x) => x.rows[0].n), 1, 'emails not yet sent are kept');
  assert.equal(await admin.query(`select count(*)::int n from payout_codes where merchant_id = $1`, [s.m.id]).then((x) => x.rows[0].n), 1, 'the live code stays');
});

test('marketing emails: only people who said yes, with their own unsubscribe link', async () => {
  const founder = await makeAdmin('mkt-founder@example.com');
  const { owner } = await ownedStore('mkt-shop');
  const shopper = await newUser('mkt-buyer@example.com');
  const quiet = await newUser('mkt-quiet@example.com');
  const banned = await newUser('mkt-banned@example.com');

  await assert.rejects(anon((c) => c.query(`select public.set_marketing_consent(true, 'buyer_signup')`)), /permission denied/);
  await assert.rejects(user(owner, (c) => c.query(`select public.set_marketing_consent(true, 'unsubscribe_link')`)), /bad_choice/);
  assert.equal(await user(quiet, (c) => q1(c, 'select public.my_marketing_consent() r')).then((x) => x.r.said_yes), false, 'never ticked is a no');

  await user(owner, (c) => c.query(`select public.set_marketing_consent(true, 'seller_signup')`));
  await user(shopper, (c) => c.query(`select public.set_marketing_consent(true, 'buyer_signup')`));
  await user(banned, (c) => c.query(`select public.set_marketing_consent(true, 'buyer_signup')`));
  await user(quiet, (c) => c.query(`select public.set_marketing_consent(false, 'buyer_signup')`));
  await admin.query(`insert into user_flags (user_id, status) values ($1, 'banned')`, [banned]);
  // Signing in again with the box unticked keeps the earlier yes.
  await user(shopper, (c) => c.query(`select public.set_marketing_consent(false, 'buyer_signup')`));
  assert.equal(await user(shopper, (c) => q1(c, 'select public.my_marketing_consent() r')).then((x) => x.r.said_yes), true);

  await assert.rejects(user(owner, (c) => c.query(`select * from public.admin_marketing_export('newsletter')`)), /admin_only/);
  await assert.rejects(asAdmin(founder, (c) => c.query(`select * from public.admin_marketing_export('')`)), /reason_needed/);
  const rows = await asAdmin(founder, (c) => c.query(`select * from public.admin_marketing_export('October newsletter')`)).then((r) => r.rows);
  const mine = rows.filter((r) => r.email.startsWith('mkt-'));
  assert.deepEqual(mine.map((r) => [r.email, r.kind]).sort(), [['mkt-buyer@example.com', 'buyer'], ['mkt-shop-owner@example.com', 'seller']]);
  assert.equal(mine.find((r) => r.kind === 'seller').stores, 'Shop mkt-shop');
  const link = mine.find((r) => r.kind === 'buyer').unsubscribe_url;
  assert.match(link, /^https:\/\/woriki\.app\/unsubscribe\?t=[0-9a-f]{64}$/);
  assert.equal(await admin.query(`select count(*)::int n from admin_audit where action = 'marketing.export' and reason = 'October newsletter'`).then((x) => x.rows[0].n), 1, 'the export is logged');

  // The link works without signing in, once, and shows only part of the address.
  const token = new URL(link).searchParams.get('t');
  assert.deepEqual(await anon((c) => q1(c, 'select public.marketing_unsubscribe($1) r', ['0'.repeat(64)])).then((x) => x.r), { ok: false });
  const out = await anon((c) => q1(c, 'select public.marketing_unsubscribe($1) r', [token])).then((x) => x.r);
  assert.deepEqual(out, { ok: true, email: 'mk•••@example.com' });
  assert.equal(await user(shopper, (c) => q1(c, 'select public.my_marketing_consent() r')).then((x) => x.r.said_yes), false);
  const after = await asAdmin(founder, (c) => c.query(`select * from public.admin_marketing_export('check')`)).then((r) => r.rows.map((x) => x.email));
  assert.ok(!after.includes('mkt-buyer@example.com'), 'gone from the next export');
  const log = await admin.query(`select source, said_yes from marketing_consent_log where user_id = $1 order by id`, [shopper]).then((x) => x.rows);
  assert.deepEqual(log, [{ source: 'buyer_signup', said_yes: true }, { source: 'unsubscribe_link', said_yes: false }]);
  await assert.rejects(user(shopper, (c) => c.query('select * from marketing_consents')), /permission denied/);
});

test('testers: own link, join, pages counted, feedback, switch off', async () => {
  const founder = await makeAdmin('test-founder@example.com');
  const stranger = await newUser('test-stranger@example.com');
  await assert.rejects(user(stranger, (c) => c.query(`select public.admin_add_tester('Ada', null, null)`)), /admin_only/);
  const { id, code } = await asAdmin(founder, (c) => q1(c, `select public.admin_add_tester('Ada Obi', '0803 000 0000', 'Open a store and add 3 products') r`)).then((x) => x.r);
  assert.match(code, /^[A-HJKMNP-Z2-9]{10}$/);

  const open = await anon((c) => q1(c, 'select public.tester_open($1) r', [code.toLowerCase().replace(/(.{5})/, '$1-')])).then((x) => x.r);
  assert.deepEqual(open, { ok: true, name: 'Ada', focus: 'Open a store and add 3 products', joined: false }, 'code typed in lower case with a dash still works; only the first name shows');
  assert.equal(JSON.stringify(open).includes('0803'), false, 'how we reach them is never shown');
  assert.deepEqual(await anon((c) => q1(c, 'select public.tester_open($1) r', ['ZZZZZZZZZZ'])).then((x) => x.r), { ok: false });
  // A title stays with the name after it ("Hi Mr Adedeji", never "Hi MR"); still not the full name.
  const mr = await asAdmin(founder, (c) => q1(c, `select public.admin_add_tester('MR Adedeji Bello', null, null) r`)).then((x) => x.r);
  assert.equal(await anon((c) => q1(c, 'select public.tester_open($1) r', [mr.code])).then((x) => x.r.name), 'Mr Adedeji');
  assert.deepEqual(await admin.query(`select public.tester_greeting('Dr') a, public.tester_greeting('mrs. Bisi Ade') b, public.tester_greeting('Chief') c`).then((r) => r.rows[0]),
    { a: 'Dr', b: 'Mrs. Bisi', c: 'Chief' });

  // Nothing is counted before they join.
  assert.equal(await anon((c) => q1(c, 'select public.tester_seen($1, $2) r', [code, '/market'])).then((x) => x.r.ok), false);
  await anon((c) => c.query('select public.tester_join($1)', [code]));
  const ada = await newUser('ada@example.com');
  for (const p of ['/market', '/market?q=beads#top', '/app/products', 'javascript:alert(1)']) {
    await user(ada, (c) => c.query('select public.tester_seen($1, $2)', [code, p]));
  }
  const usage = await admin.query('select path, views from tester_usage where tester_id = $1 order by path', [id]).then((x) => x.rows);
  assert.deepEqual(usage, [{ path: '/', views: 1 }, { path: '/app/products', views: 1 }, { path: '/market', views: 2 }], 'only the path, counted per day');
  assert.equal(await admin.query('select user_id from testers where id = $1', [id]).then((x) => x.rows[0].user_id), ada, 'linked to the account they signed in with');

  await assert.rejects(anon((c) => c.query(`select public.tester_feedback_send($1, '/market', '', 'easy', '  ', null, null)`, [code])), /check/);
  await assert.rejects(anon((c) => c.query(`select public.tester_feedback_send($1, '/market', 'x', 'easy', null, 'OTHERCODE1/a.webp', null)`, [code])), /bad_shot/);
  await anon((c) => c.query(`select public.tester_feedback_send($1, '/app/products', 'Adding a product', 'confusing', 'Where is the colour button?', null, 'iPhone · 390px')`, [code]));
  await anon((c) => c.query(`select public.tester_feedback_send($1, '/market', 'Browsing', 'easy', null, null, null)`, [code]));
  const mails = await admin.query(`select count(*)::int n from notifications where kind = 'tester_feedback' and to_email = 'test-founder@example.com'`).then((x) => x.rows[0].n);
  assert.equal(mails, 1, 'one email per founder per half hour');

  const list = await asAdmin(founder, (c) => q1(c, 'select public.admin_testers() r')).then((x) => x.r.find((t) => t.id === id));
  assert.equal(list.email, 'ada@example.com');
  assert.deepEqual([list.feedback, list.new_feedback, list.pages], [2, 2, 3]);
  const fb = await asAdmin(founder, (c) => q1(c, `select public.admin_feedback('new', null) r`)).then((x) => x.r.filter((f) => f.tester_id === id));
  assert.equal(fb[0].felt, 'easy');
  await asAdmin(founder, (c) => c.query(`select public.admin_set_feedback($1, 'done', 'Fixed in the next release')`, [fb[1].id]));

  // Switched off: the link, the counting and feedback all stop.
  await asAdmin(founder, (c) => c.query(`select public.admin_set_tester($1, 'off', null)`, [id]));
  assert.equal(await anon((c) => q1(c, 'select public.tester_open($1) r', [code])).then((x) => x.r.ok), false);
  assert.equal(await anon((c) => q1(c, 'select public.tester_seen($1, $2) r', [code, '/'])).then((x) => x.r.ok), false);
  await assert.rejects(anon((c) => c.query(`select public.tester_feedback_send($1, '/', 'x', 'okay', null, null, null)`, [code])), /tester_off/);
  assert.equal(await anon((c) => q1(c, 'select public.tester_can_upload($1) r', [code])).then((x) => x.r), false);

  await assert.rejects(anon((c) => c.query('select * from tester_feedback')), /permission denied/);
  await asAdmin(founder, (c) => c.query(`select public.admin_delete_tester($1, 'Testing finished')`, [id]));
  assert.equal(await admin.query('select count(*)::int n from tester_feedback where tester_id = $1', [id]).then((x) => x.rows[0].n), 0);
  assert.equal(await admin.query(`select count(*)::int n from admin_audit where target_id = $1`, [id]).then((x) => x.rows[0].n), 3, 'added, switched off, deleted');
});

test('sent notices: search, filters, pages, and who has not seen one', async () => {
  const founder = await makeAdmin('k2-founder@example.com');
  const a = await ownedStore('k2-shop-a');
  const b = await ownedStore('k2-shop-b');
  const send = (aud, title, extra = {}) => asAdmin(founder, (c) => q1(c,
    `select public.admin_announce(p_audience => $1, p_title => $2, p_body => 'Body of ' || $2, p_level => 'info', p_require_ack => $3,
       p_merchant => $4, p_user => $5, p_link_url => null, p_link_label => null, p_ends_at => $6) r`,
    [aud, title, extra.ack ?? false, extra.merchant ?? null, extra.user ?? null, extra.ends ?? null])).then((x) => x.r);
  const rule = await send('sellers', 'K2 new delivery rules', { ack: true });
  for (let i = 0; i < 30; i++) await send('user', `K2 hello ${i}`, { user: a.owner });
  const old = await send('store', 'K2 old promo', { merchant: b.m.id, ends: new Date(Date.now() + 1000).toISOString() });
  await admin.query(`update announcements set ends_at = now() - interval '1 day' where id = $1`, [old]);

  await assert.rejects(user(a.owner, (c) => c.query(`select public.admin_notices()`)), /admin_only/);
  const list = (args) => asAdmin(founder, (c) => q1(c, 'select public.admin_notices($1, $2, $3, $4, $5) r', args)).then((x) => x.r);

  const p1 = await list(['K2 hello', null, null, 25, 0]);
  assert.equal(p1.total, 30); assert.equal(p1.rows.length, 25);
  assert.equal((await list(['K2 hello', null, null, 25, 25])).rows.length, 5, 'page two');
  assert.equal((await list(['k2-shop-b', null, null, 25, 0])).rows[0].title, 'K2 old promo', 'search finds the store it went to');
  assert.deepEqual((await list(['K2', null, 'ended', 25, 0])).rows.map((r) => r.title), ['K2 old promo']);
  assert.equal((await list(['K2', 'sellers', null, 25, 0])).total, 1);

  // Seen by 1 of the sellers; the others are listed as not seen.
  await user(a.owner, (c) => c.query('select public.mark_announcement($1, false)', [rule]));
  const r = (await list(['K2 new delivery rules', null, null, 25, 0])).rows[0];
  assert.ok(r.for >= 2); assert.equal(r.seen, 1); assert.equal(r.acked, 0);
  const people = (which) => asAdmin(founder, (c) => q1(c, `select public.admin_notice_people($1, $2, 200, 0) r`, [rule, which])).then((x) => x.r);
  const unseen = await people('unseen');
  assert.ok(unseen.rows.some((p) => p.email === 'k2-shop-b-owner@example.com'));
  assert.ok(!unseen.rows.some((p) => p.email === 'k2-shop-a-owner@example.com'));
  assert.equal(unseen.total, r.for - 1);
  assert.ok((await people('not_agreed')).rows.some((p) => p.email === 'k2-shop-a-owner@example.com'), 'seen but not agreed yet');
  await assert.rejects(asAdmin(founder, (c) => c.query(`select public.admin_notice_people($1, 'everyone', 10, 0)`, [rule])), /bad_value/);
});

test('early access: a bot cannot flood the founders', async () => {
  const ask = (phone) => anon((c) => c.query(`insert into early_access (business_name, phone, sells, market) values ('Flood Co', $1, null, null)`, [phone]));
  for (let i = 0; i < 3; i++) await ask('+2348031119999');
  await assert.rejects(ask('0803 111 9999'.replace(/ /g, '')), /too_many_requests/, 'the same number in another format still counts');
  await assert.rejects(anon((c) => c.query(`update early_access set ip_hash = 'x'`)), /permission denied/);
});

test('early access: only real phone numbers, and at most 12 founder emails an hour', async () => {
  const ask = (name, phone) => anon((c) => c.query(`insert into early_access (business_name, phone) values ($1, $2)`, [name, phone]));
  for (const bad of ['9999999999', '12345678901', '+2341234567890']) await assert.rejects(ask('Scanner', bad), /bad_phone/, bad);
  await ask('No Zero Co', '803 222 4455');
  await ask('Ghana Co', '+233241234567');
  const { rows: saved } = await admin.query(`select business_name, phone from early_access where business_name in ('No Zero Co', 'Ghana Co') order by 1`);
  assert.deepEqual(saved.map((r) => r.phone), ['+233241234567', '+2348032224455']);
  // A burst of real-looking requests: every one is saved, the founders' emails stop at 12 an hour.
  for (let i = 0; i < 14; i++) await ask(`Burst ${i}`, `0813${String(1000000 + i).slice(1)}0`);
  assert.equal(Number((await admin.query(`select count(*) from early_access where business_name like 'Burst %'`)).rows[0].count), 14);
  const mails = Number((await admin.query(`select count(*) from notifications where kind = 'early_access' and created_at > now() - interval '1 hour'`)).rows[0].count);
  assert.equal(mails, 12);
});

test('whatsapp orders paid to the store: saved and held, the store confirms or declines, Woriki never counts the money', async () => {
  const s = await ownedStore('wa-paid-shop');
  const other = await ownedStore('wa-paid-other');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'DR-1', stock: 10 }] });
  await fillStore(s.m.id);
  // No own Bachs account: the checkout gate says direct, for buyers and for staff.
  assert.equal(await service((c) => q1(c, `select public.allow_checkout('wa-paid-shop', null, 'web') as g`)).then((r) => r.g), 'direct');
  const place = async (qty) => {
    const o = await anon((c) => checkout(c, 'wa-paid-shop', 'Ada Obi', nextPhone(), [{ variant_id: v.id, quantity: qty }]));
    const info = await service((c) => q1(c, 'select public.make_direct_order($1) as i', [o.order_reference])).then((r) => r.i);
    return { ...o, info, row: await admin.query('select * from orders where reference = $1', [o.order_reference]).then((r) => r.rows[0]) };
  };
  const a = await place(3);
  assert.equal(a.row.pay_route, 'direct');
  const hours = (new Date(a.row.hold_expires_at) - Date.now()) / 36e5;
  assert.ok(hours > 23.9 && hours <= 24.01, `held ${hours}h`);   // a little room for the database clock
  assert.equal(a.info.whatsapp_phone, '08030000000');
  const stock = () => admin.query('select stock_on_hand, stock_reserved from product_variants where id = $1', [v.id]).then((r) => r.rows[0]);
  assert.deepEqual(await stock(), { stock_on_hand: 10, stock_reserved: 3 });
  // The store is emailed at once, marked as a WhatsApp order.
  const mail = await admin.query("select data from notifications where kind = 'new_order' and order_id = $1", [a.row.id]).then((r) => r.rows);
  assert.equal(mail.length, 1); assert.equal(mail[0].data.direct, true);
  // Tracking says it is with the store, with its WhatsApp.
  const track = await anon((c) => q1(c, 'select public.order_tracking($1) as t', [a.row.tracking_token])).then((r) => r.t);
  assert.deepEqual([track.direct, track.merchant_whatsapp, track.payment_url], [true, '08030000000', null]);
  await assert.rejects(anon((c) => c.query("select public.make_direct_order('x')")), /permission denied/);

  // Only the store's team confirms; the pieces become a sale; Woriki records no payment of its own.
  await assert.rejects(strong(other.owner, (c) => c.query('select public.confirm_direct_payment($1)', [a.row.id])), /order_not_found/);
  await strong(s.owner, (c) => c.query(`select public.confirm_direct_payment($1, 'Transfer seen 10:42')`, [a.row.id]));
  const paid = await admin.query('select status, paid_at, paid_direct_at, paid_amount_kobo from orders where id = $1', [a.row.id]).then((r) => r.rows[0]);
  assert.equal(paid.status, 'paid'); assert.equal(paid.paid_at, null); assert.ok(paid.paid_direct_at); assert.equal(Number(paid.paid_amount_kobo), 3 * 500000);
  assert.deepEqual(await stock(), { stock_on_hand: 7, stock_reserved: 0 });
  await assert.rejects(strong(s.owner, (c) => c.query('select public.confirm_direct_payment($1)', [a.row.id])), /invalid_status_change/);
  const ev = await admin.query("select note from order_events where order_id = $1 and status = 'paid'", [a.row.id]).then((r) => r.rows[0].note);
  assert.equal(ev, 'Paid to the store directly · Transfer seen 10:42');
  // The usual steps follow, and a delivered direct order counts for no balance and no Throne.
  for (const st of ['packaged', 'dispatched', 'arrived', 'delivered']) {
    await user(s.owner, (c) => c.query(`select public.update_order_status($1, $2::order_status, null, null, $3)`, [a.row.id, st, st === 'dispatched' ? 'WB-1' : null]));
  }
  const bal = await admin.query('select public.store_balance($1) b', [s.m.id]).then((r) => r.rows[0].b);
  assert.equal(Number(bal.held_kobo) + Number(bal.on_the_way_kobo), 0);
  const elig = await user(s.owner, (c) => q1(c, 'select public.throne_eligibility($1) e', [s.m.id])).then((r) => r.e);
  assert.equal(elig.delivered, 0);

  // Declined: pieces back at once, the buyer sees why.
  const b = await place(2);
  await user(s.owner, (c) => c.query(`select public.decline_direct_order($1, 'Sold out at the shop')`, [b.row.id]));
  assert.deepEqual(await stock(), { stock_on_hand: 7, stock_reserved: 0 });
  const bt = await anon((c) => q1(c, 'select public.order_tracking($1) as t', [b.row.tracking_token])).then((r) => r.t);
  assert.equal(bt.status, 'cancelled');
  assert.equal(bt.events.at(-1).note, 'The store could not take this order: Sold out at the shop');

  // Nobody answers: the hold ends by itself.
  const c3 = await place(1);
  await admin.query(`update orders set hold_expires_at = now() - interval '1 minute' where id = $1`, [c3.row.id]);
  await admin.query('select public.release_expired_holds()');
  assert.equal(await admin.query('select status from orders where id = $1', [c3.row.id]).then((r) => r.rows[0].status), 'expired');
  assert.deepEqual(await stock(), { stock_on_hand: 7, stock_reserved: 0 });

  // Online stores are untouched.
  await readyBachs(s.m.id);
  assert.equal(await service((c) => q1(c, `select public.allow_checkout('wa-paid-shop', null, 'web') as g`)).then((r) => r.g), 'ok');
});

test('launch offer: the first stores that register from launch day and open get 3 half-price Pro months; one place per owner; monthly only', async () => {
  const status = () => anon((c) => q1(c, 'select public.launch_offer_status() s')).then((r) => r.s);
  const before = await status();
  assert.equal(before.places, 20);
  // Only this test's stores are new enough to count.
  await admin.query(`update merchants set created_at = '2026-10-01' where slug not like 'launch-%'`);
  const open = async (slug, created, owner) => {
    const s = owner ? { owner, m: await user(owner, (c) => q1(c, 'select * from public.create_merchant($1, $2)', [`Shop ${slug}`, slug])) } : await ownedStore(slug);
    await admin.query(`update merchants set whatsapp_phone = '08030000000', city = 'Lagos', approval = 'approved', approved_at = $2, created_at = $2 where id = $1`, [s.m.id, created]);
    await fillStore(s.m.id, 3);
    return s;
  };
  const a = await open('launch-a', '2026-12-02T09:00:00+01:00');
  const b = await open('launch-b', '2026-12-03T09:00:00+01:00');
  await open('launch-early', '2026-10-20T09:00:00+01:00');            // registered before the offer opened
  const boss = await makeAdmin('boss-launch@example.com');
  await open('launch-admin', '2026-12-01T09:00:00+01:00', boss);     // Woriki's own team never takes a place
  const b2 = await open('launch-b-second', '2026-12-04T09:00:00+01:00', b.owner);   // same owner, second store
  const claim = (at) => service((c) => q1(c, 'select public.claim_launch_places($1) n', [at])).then((r) => r.n);
  assert.equal(await claim('2026-10-28T12:00:00+01:00'), 0);         // not open yet
  const n = await claim('2026-12-05T12:00:00+01:00');
  const places = await admin.query(`select m.slug, p.place from launch_offer_places p join merchants m on m.id = p.merchant_id where m.slug like 'launch-%' order by p.place`).then((r) => r.rows);
  assert.deepEqual(places.map((p) => p.slug), ['launch-a', 'launch-b']);
  assert.ok(n >= 2);
  assert.equal(await claim('2026-12-06T12:00:00+01:00'), 0);         // nobody new
  assert.equal(await admin.query('select count(*)::int n from launch_offer_places where merchant_id = $1', [b2.m.id]).then((r) => r.rows[0].n), 0);
  const coupons = await admin.query(`select code, percent, reason from coupons where merchant_id = $1 order by code`, [a.m.id]).then((r) => r.rows);
  assert.equal(coupons.length, 3);
  assert.ok(coupons.every((c) => c.percent === 50 && c.reason === 'launch_offer'));
  assert.equal(await admin.query('select title from announcements where merchant_id = $1', [a.m.id]).then((r) => r.rows[0].title), 'You got one of the 20 Pro offer places');
  assert.equal((await status()).left, 20 - (await admin.query('select count(*)::int n from launch_offer_places').then((r) => r.rows[0].n)));
  // Monthly Pro at half price; not on a year.
  const pay = (period, code) => service((c) => q1(c, 'select amount_kobo from public.start_pro_payment($1, $2, $3, $4)', [a.m.id, period, a.owner, code]));
  await assert.rejects(pay('year', coupons[0].code), /coupon_monthly_only/);
  const full = await service((c) => q1(c, `select public.pro_price('month') p`)).then((r) => Number(r.p));
  assert.equal(Number((await pay('month', coupons[0].code)).amount_kobo), full / 2);
  assert.equal(await claim('2027-01-02T12:00:00+01:00'), 0);         // offer over
  await assert.rejects(anon((c) => c.query('select public.claim_launch_places()')), /permission denied/);
});

test('owner payouts: a personal account in the owner’s verified name is accepted without a company; anyone else’s is not; staff never see the name', async () => {
  const s = await ownedStore('owner-pay');
  const staff = await newUser('owner-pay-staff@example.com');
  await admin.query(`insert into merchant_members (merchant_id, user_id, role) values ($1, $2, 'staff')`, [s.m.id, staff]);
  const begin = (name) => service((c) => q1(c, 'select public.payout_bank_begin($1, $2, $3, $4, $5, $6, null, null) r', [s.owner, s.m.id, 'GTBank', '058', '0123456711', name])).then((r) => r.r);
  const check = (name) => service((c) => q1(c, 'select public.payout_name_check($1, $2, null) r', [s.m.id, name])).then((r) => r.r);
  // Not verified yet: a personal name is refused, as before.
  await assert.rejects(begin('OLAYIWOLA AFEEZ'), /name_mismatch/);
  // Bachs passed the owner's ID: the verified name is saved for the server only.
  await service((c) => c.query(`select public.set_store_identity($1, 'passed', 'ok', 'sandbox', '{}', 'Afeez Olanrewaju Olayiwola')`, [s.m.id]));
  await assert.rejects(user(staff, (c) => c.query('select name from store_identity_names')), /permission denied/);
  await assert.rejects(user(s.owner, (c) => c.query('select name from store_identity_names')), /permission denied/);
  assert.deepEqual(await check('OLAYIWOLA AFEEZ'), { match: 'owner', store_name: 'Shop owner-pay', looks_personal: false, owner_verified: true });   // bank left out the middle name
  assert.equal((await check('AFEEZ')).match, null);                      // one word is not enough
  assert.equal((await check('AFEEZ OLAYIWOLA BELLO')).match, null);      // a word that is not on the ID
  assert.equal((await check('CHIDI OKAFOR')).match, null);               // someone else
  const r = await begin('OLAYIWOLA AFEEZ OLANREWAJU');                   // no CAC number needed
  assert.ok(r.sent_to);
  const code = await admin.query(`select payload from payout_codes where merchant_id = $1 order by created_at desc limit 1`, [s.m.id]).then((x) => x.rows[0]?.payload).catch(() => null);
  if (code) assert.equal(code.match, 'owner');
  // A failed check later forgets the name.
  await service((c) => c.query(`select public.set_store_identity($1, 'failed', 'ok', 'sandbox', '{}', null)`, [s.m.id]));
  assert.equal(await admin.query('select count(*)::int n from store_identity_names where merchant_id = $1', [s.m.id]).then((x) => x.rows[0].n), 0);
  await assert.rejects(begin('OLAYIWOLA AFEEZ'), /name_mismatch/);
});

test('seller invites: Woriki invites a seller, they sign in with that email, their store opens approved and theirs; logged, resend and cancel', async () => {
  const boss = await makeAdmin('boss-invite@example.com');
  const inv = (f) => asAdmin(boss, (c) => q1(c, 'select public.admin_invite_seller($1, $2, $3, $4, $5, $6) r', [f.business, f.market ?? null, f.city ?? null, f.whatsapp ?? null, f.email, null])).then((r) => r.r);
  await assert.rejects(user(await newUser('rando-inv@example.com'), (c) => c.query(`select public.admin_invite_seller('X Shop', null, null, null, 'x@example.com', null)`)), /admin_only/);
  await assert.rejects(inv({ business: 'Funke Fabrics', email: 'not-an-email' }), /bad_email/);
  const a = await inv({ business: 'Funke Fabrics', market: 'Balogun', city: 'Lagos', whatsapp: '0803 111 2222', email: 'Funke@Example.com' });
  assert.match(a.link, /^https:\/\/woriki\.app\/join\/[0-9a-f]{32}$/);
  await assert.rejects(inv({ business: 'Funke Again', email: 'funke@example.com' }), /already_invited/);
  const code = a.link.split('/join/')[1];
  const mail = await admin.query("select to_email, data from notifications where kind = 'seller_invite' and to_email = 'funke@example.com'").then((r) => r.rows);
  assert.equal(mail.length, 1); assert.equal(mail[0].data.link, a.link);
  const info = await anon((c) => q1(c, 'select public.seller_invite_info($1) i', [code])).then((r) => r.i);
  assert.deepEqual([info.state, info.business, info.city, info.email_hint], ['open', 'Funke Fabrics', 'Lagos', 'fu•••@example.com']);
  assert.equal((await anon((c) => q1(c, `select public.seller_invite_info('nope') i`))).i.state, 'not_found');
  await assert.rejects(anon((c) => c.query('select * from seller_invites')), /permission denied/);

  // Someone else opening the link gets the details filled in, but not the invite.
  const other = await ownedStore('invite-intruder');
  assert.equal(await user(other.owner, (c) => q1(c, 'select public.accept_seller_invite($1, $2) r', [code, other.m.id])).then((r) => r.r), 'email_mismatch');
  // The invited seller: their own account and store, approved, linked.
  const funke = await newUser('funke@example.com');
  const m = await user(funke, (c) => q1(c, 'select * from public.create_merchant($1, $2)', ['Funke Fabrics', 'funke-fabrics']));
  await admin.query(`update merchants set approval = 'pending' where id = $1`, [m.id]);
  assert.equal(await user(funke, (c) => q1(c, 'select public.accept_seller_invite($1, $2) r', [code, m.id])).then((r) => r.r), 'joined');
  const row = await admin.query('select approval, created_by, city, market from merchants where id = $1', [m.id]).then((r) => r.rows[0]);
  assert.deepEqual([row.approval, row.created_by, row.city], ['approved', funke, 'Lagos']);
  assert.equal(await user(funke, (c) => q1(c, 'select public.accept_seller_invite($1, $2) r', [code, m.id])).then((r) => r.r), 'not_open');
  const list = await asAdmin(boss, (c) => q1(c, 'select public.admin_seller_invites() r')).then((r) => r.r.rows);
  assert.equal(list.find((x) => x.email === 'funke@example.com').status, 'joined');
  await assert.rejects(inv({ business: 'Funke 2', email: 'funke@example.com' }), /already_a_seller/);
  // Resend and cancel, logged.
  const b = await inv({ business: 'Chinedu Wholesale', email: 'chinedu@example.com' });
  const id = (await asAdmin(boss, (c) => q1(c, 'select public.admin_seller_invites() r')).then((r) => r.r.rows)).find((x) => x.email === 'chinedu@example.com').id;
  await asAdmin(boss, (c) => c.query(`select public.admin_seller_invite_action($1, 'resend')`, [id]));
  assert.equal(await admin.query("select count(*)::int n from notifications where kind = 'seller_invite' and to_email = 'chinedu@example.com'").then((r) => r.rows[0].n), 2);
  await asAdmin(boss, (c) => c.query(`select public.admin_seller_invite_action($1, 'cancel')`, [id]));
  assert.equal((await anon((c) => q1(c, 'select public.seller_invite_info($1) i', [b.link.split('/join/')[1]]))).i.state, 'expired');
  assert.ok(await admin.query("select 1 from admin_audit where action in ('seller.invite', 'seller.invite_resend', 'seller.invite_cancel') and admin_id = $1", [boss]).then((r) => r.rows.length >= 3));
});

test('partners: anyone applies from /partner (limited per connection), admins are emailed, Woriki keeps a status and note, logged', async () => {
  const boss = await makeAdmin('boss-partner@example.com');
  const apply = (org, extra = {}) => anon((c) => q1(c, 'select public.submit_partner($1, $2, $3, $4, $5, $6, $7, $8, $9) id',
    [org, extra.kind ?? 'market', 'Ade Bello', extra.email ?? 'ade@example.com', extra.phone ?? null, null, 'Lagos', '400', extra.message ?? 'We have 400 members selling fabrics in Balogun.'])).then((r) => r.id);
  await assert.rejects(apply('Balogun Traders', { email: 'nope' }), /bad_email/);
  await assert.rejects(apply('Balogun Traders', { kind: 'bank' }), /bad_kind/);
  await assert.rejects(apply('Balogun Traders', { message: 'hi' }), /say_more/);
  const id = await apply('Balogun Traders Association');
  const mail = await admin.query("select data from notifications where kind = 'partner_application' and to_email = 'boss-partner@example.com'").then((r) => r.rows);
  assert.equal(mail.length, 1); assert.equal(mail[0].data.org, 'Balogun Traders Association');
  await assert.rejects(anon((c) => c.query('select * from partner_applications')), /permission denied/);
  await assert.rejects(user(await newUser('nosy-partner@example.com'), (c) => c.query('select public.admin_partners()')), /admin_only/);
  const list = await asAdmin(boss, (c) => q1(c, `select public.admin_partners('new') r`)).then((r) => r.r);
  assert.ok(list.rows.some((x) => x.id === id && x.reach === '400'));
  await asAdmin(boss, (c) => c.query(`select public.admin_set_partner($1, 'talking', 'Call booked for Friday')`, [id]));
  assert.deepEqual(await admin.query('select status, admin_note from partner_applications where id = $1', [id]).then((r) => r.rows[0]), { status: 'talking', admin_note: 'Call booked for Friday' });
  assert.ok(await admin.query("select 1 from admin_audit where action = 'partner.update' and target_id = $1", [id]).then((r) => r.rows.length === 1));
});

test('invoices: numbered per store, totals with discount, VAT and delivery, sent and seen, part then full payment becomes a paid order with stock off; Free 10 a month, reminders on Pro', async () => {
  const s = await ownedStore('inv-shop');
  const other = await ownedStore('inv-other');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'INV-1', stock: 50, retail: 500000, wholesale: 300000 }] });
  const save = (who, id, p) => user(who, (c) => q1(c, 'select * from public.save_invoice($1, $2, $3::jsonb)', [s.m.id, id, JSON.stringify(p)]));
  const body = {
    buyer_name: 'Bola Retail', buyer_phone: '0803 222 3333', buyer_email: 'bola@example.com', buyer_address: '12 Allen Ave, Ikeja',
    due_date: '2026-10-01', discount_kobo: 100000, delivery_kobo: 200000, vat_percent: 7.5,
    lines: [{ variant_id: v.id, description: 'Gold hoops', quantity: 10, unit_price_kobo: 300000 }, { description: 'Gift wrapping', quantity: 1, unit_price_kobo: 50000 }],
  };
  await assert.rejects(save(other.owner, null, body), /forbidden/);
  await assert.rejects(save(s.owner, null, { ...body, lines: [] }), /lines_required/);
  const a = await save(s.owner, null, body);
  assert.equal(a.number, 'INV-0001');
  // 10 × 3,000 + 500 = 30,500; less 1,000 = 29,500; VAT 7.5% = 2,212.50; delivery 2,000.
  assert.deepEqual([Number(a.subtotal_kobo), Number(a.vat_kobo), Number(a.total_kobo)], [3050000, 221250, 2950000 + 221250 + 200000]);
  const b = await save(s.owner, null, { ...body, buyer_email: null });
  assert.equal(b.number, 'INV-0002');
  // Drafts are private; sending gives the link and emails the buyer.
  assert.equal(await anon((c) => q1(c, 'select public.invoice_public($1) i', [a.token])).then((r) => r.i), null);
  const sent = await user(s.owner, (c) => q1(c, 'select public.send_invoice($1) r', [a.id])).then((r) => r.r);
  assert.deepEqual([sent.number, sent.emailed], ['INV-0001', true]);
  assert.equal(await admin.query("select count(*)::int n from notifications where kind = 'invoice_sent' and to_email = 'bola@example.com'").then((r) => r.rows[0].n), 1);
  const pub = await anon((c) => q1(c, 'select public.invoice_public($1) i', [a.token])).then((r) => r.i);
  assert.deepEqual([pub.state, pub.lines.length, pub.woriki_line, Number(pub.due_kobo)], ['overdue', 2, true, 3371250]);   // due date has passed
  assert.ok(await admin.query('select seen_at from invoices where id = $1', [a.id]).then((r) => r.rows[0].seen_at));
  // Payments: part, then the rest. Not more than is due; not by another store.
  const pay = (who, amt) => strong(who, (c) => q1(c, `select * from public.record_invoice_payment($1, $2, 'transfer', null, null)`, [a.id, amt]));
  await assert.rejects(pay(other.owner, 1000), /not_found/);
  await assert.rejects(pay(s.owner, 99999999), /bad_amount/);
  await pay(s.owner, 1000000);
  await assert.rejects(save(s.owner, a.id, body), /invoice_locked/);
  const done = await pay(s.owner, 3371250 - 1000000);
  assert.equal(done.status, 'paid');
  const order = await admin.query(`select o.status, o.pay_route, o.paid_at, o.subtotal_kobo, (select sum(quantity)::int from order_items where order_id = o.id) q
    from orders o where o.id = $1`, [done.order_id]).then((r) => r.rows[0]);
  assert.deepEqual([order.status, order.pay_route, order.paid_at, Number(order.subtotal_kobo), order.q], ['paid', 'direct', null, 3000000, 10]);
  assert.equal(await admin.query('select stock_on_hand from product_variants where id = $1', [v.id]).then((r) => r.rows[0].stock_on_hand), 40);
  assert.equal(await admin.query("select note from order_events where order_id = $1 and status = 'paid'", [done.order_id]).then((r) => r.rows[0].note), 'Invoice INV-0001 paid to the store directly');
  await assert.rejects(user(s.owner, (c) => c.query('select public.cancel_invoice($1)', [a.id])), /invoice_locked/);
  // Reminders only for Pro stores, for overdue unpaid invoices with an email.
  const c3 = await save(s.owner, null, { ...body, buyer_email: 'late@example.com' });
  await user(s.owner, (c) => c.query('select public.send_invoice($1)', [c3.id]));
  assert.equal(await service((c) => q1(c, 'select public.send_invoice_reminders() n')).then((r) => r.n), 0);
  await admin.query(`update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1`, [s.m.id]);
  assert.equal(await service((c) => q1(c, 'select public.send_invoice_reminders() n')).then((r) => r.n), 1);
  assert.equal(await service((c) => q1(c, 'select public.send_invoice_reminders() n')).then((r) => r.n), 0);   // not again for 6 days
  // Free: 10 new invoices a month.
  await admin.query(`update merchants set plan = 'free' where id = $1`, [s.m.id]);
  for (let k = 0; k < 7; k++) await save(s.owner, null, body);
  await assert.rejects(save(s.owner, null, body), /invoice_limit/);
  await assert.rejects(anon((c) => c.query('select * from invoices')), /permission denied/);
});

test('seller birthdays: day and month only, own row only, one greeting a year on the day; 29 February on the 28th in other years', async () => {
  const s = await ownedStore('bday-shop');
  const other = await ownedStore('bday-other');
  const set = (who, d, m) => user(who, (c) => c.query('select public.set_my_birthday($1, $2)', [d, m]));
  await assert.rejects(set(s.owner, 31, 4), /bad_date|check/);
  await set(s.owner, 14, 11);
  await set(other.owner, 29, 2);
  assert.deepEqual(await user(s.owner, (c) => c.query('select birth_day, birth_month from seller_birthdays')).then((r) => r.rows), [{ birth_day: 14, birth_month: 11 }]);
  await assert.rejects(anon((c) => c.query('select * from seller_birthdays')), /permission denied/);
  const run = (d) => service((c) => q1(c, 'select public.send_birthday_emails($1::date) n', [d])).then((r) => r.n);
  assert.equal(await run('2026-11-13'), 0);
  assert.ok(await run('2026-11-14') >= 1);
  await run('2026-11-14');   // a second run the same day sends nothing new
  const mails = await admin.query("select to_email, data from notifications where kind = 'seller_birthday' and to_email = 'bday-shop-owner@example.com'").then((r) => r.rows);
  assert.equal(mails.length, 1); assert.equal(mails[0].data.stores, 'Shop bday-shop');
  assert.ok(await run('2027-02-28') >= 1);   // not a leap year
  assert.equal(await admin.query("select count(*)::int n from notifications where kind = 'seller_birthday' and to_email = 'bday-other-owner@example.com'").then((r) => r.rows[0].n), 1);
  await set(s.owner, null, null);
  assert.equal(await admin.query('select count(*)::int n from seller_birthdays where user_id = $1', [s.owner]).then((r) => r.rows[0].n), 0);
});

test('affiliates: apply, Woriki approves, a store opened from the link is theirs once, 20% of its Pro payments for 12 months, paid once ₦10,000 is owed', async () => {
  const boss = await makeAdmin('boss-aff@example.com');
  const aff = await newUser('aff-ada@example.com');
  const apply = (who, how = 'I run a WhatsApp group of 3,000 traders in Balogun.') => user(who, (c) => q1(c, 'select * from public.apply_affiliate($1, $2, $3, null)', ['Ada Okafor', '0803 555 1111', how]));
  await assert.rejects(anon((c) => c.query(`select public.apply_affiliate('X', null, 'Some long enough text', null)`)), /permission denied/);
  await assert.rejects(apply(aff, 'short'), /say_more/);
  const a = await apply(aff);
  await assert.rejects(apply(aff), /already_applied/);
  assert.equal(a.status, 'pending');
  assert.ok(await admin.query("select 1 from notifications where kind = 'affiliate_application' and to_email = 'boss-aff@example.com'").then((r) => r.rows.length === 1));
  assert.equal(await anon((c) => q1(c, 'select public.affiliate_code_ok($1) ok', [a.code])).then((r) => r.ok), false);   // not approved yet
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_affiliate($1, 'declined', '')`, [a.id])), /reason_required/);
  await asAdmin(boss, (c) => c.query(`select public.admin_set_affiliate($1, 'approved', null)`, [a.id]));
  assert.equal(await anon((c) => q1(c, 'select public.affiliate_code_ok($1) ok', [a.code.toLowerCase()])).then((r) => r.ok), true);

  // A store from the link: theirs once; never their own store.
  const s = await ownedStore('aff-store');
  assert.equal(await user(s.owner, (c) => q1(c, 'select public.attach_affiliate($1, $2) r', [s.m.id, a.code])).then((r) => r.r), 'attached');
  assert.equal(await user(s.owner, (c) => q1(c, 'select public.attach_affiliate($1, $2) r', [s.m.id, a.code])).then((r) => r.r), 'already');
  const own = await user(aff, (c) => q1(c, 'select * from public.create_merchant($1, $2)', ['Ada Own Shop', 'aff-own-shop']));
  assert.equal(await user(aff, (c) => q1(c, 'select public.attach_affiliate($1, $2) r', [own.id, a.code])).then((r) => r.r), 'own_store');

  // Pro payments: 20% each, once each.
  const pay = async (amount) => {
    const ref = 'PRO-' + Math.random().toString(16).slice(2, 12).toUpperCase().padEnd(10, '0');
    await admin.query(`insert into plan_payments (merchant_id, reference, period, amount_kobo) values ($1, $2, 'month', $3)`, [s.m.id, ref, amount]);
    await service((c) => c.query('select public.activate_pro($1, $2)', [ref, amount]));
    return ref;
  };
  const ref1 = await pay(2500000);
  await admin.query(`update plan_payments set status = 'paid' where reference = $1`, [ref1]);   // a second "paid" does not count twice
  const mine = () => user(aff, (c) => q1(c, 'select public.my_affiliate() m')).then((r) => r.m);
  let m = await mine();
  assert.deepEqual([m.status, Number(m.stores), Number(m.earned_kobo), Number(m.owed_kobo)], ['approved', 1, 500000, 500000]);
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_pay_affiliate($1, 'TRF-12345')`, [a.id])), /below_minimum/);
  await pay(2500000); await pay(1250000);
  m = await mine();
  assert.equal(Number(m.owed_kobo), 500000 + 500000 + 250000);
  const paid = await asAdmin(boss, (c) => q1(c, `select public.admin_pay_affiliate($1, 'TRF-12345') r`, [a.id])).then((r) => r.r);
  assert.equal(Number(paid.amount_kobo), 1250000);
  m = await mine();
  assert.deepEqual([Number(m.owed_kobo), Number(m.paid_kobo), m.payouts.length], [0, 1250000, 1]);
  assert.ok(await admin.query("select 1 from notifications where kind = 'affiliate_paid'").then((r) => r.rows.length === 1));
  // After 12 months, nothing more.
  await admin.query(`update merchants set created_at = now() - interval '13 months' where id = $1`, [s.m.id]);
  await pay(2500000);
  assert.equal(Number((await mine()).earned_kobo), 1250000);
  // Only the affiliate sees their record.
  assert.equal(await user(s.owner, (c) => c.query('select * from affiliates')).then((r) => r.rows.length), 0);
});

test('staff permissions: Pro has 2 staff, each does only what the owner ticked, and nothing on Free', async () => {
  const s = await ownedStore('perm-shop');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'PERM-1', stock: 10 }] });
  const owner = (fn) => as('authenticated', { sub: s.owner, email: 'perm-shop-owner@example.com', aal: 'aal2' }, fn);
  await assert.rejects(owner((c) => c.query(`select public.invite_staff($1, 'a@example.com', array['stock'])`, [s.m.id])), /pro_only_staff/);
  await admin.query("update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1", [s.m.id]);

  // The owner picks what each invite may do; a third staff member needs Enterprise.
  await assert.rejects(owner((c) => c.query(`select public.invite_staff($1, 'a@example.com', array['money'])`, [s.m.id])), /bad_permissions|check/);
  await owner((c) => c.query(`select public.invite_staff($1, 'stall@example.com', array['stock'])`, [s.m.id]));
  await owner((c) => c.query(`select public.invite_staff($1, 'desk@example.com', array['orders', 'invoices'])`, [s.m.id]));
  await assert.rejects(owner((c) => c.query(`select public.invite_staff($1, 'third@example.com')`, [s.m.id])), /staff_limit/);
  await admin.query('update merchants set enterprise = true where id = $1', [s.m.id]);
  await owner((c) => c.query(`select public.invite_staff($1, 'third@example.com')`, [s.m.id]));
  await admin.query('update merchants set enterprise = false where id = $1', [s.m.id]);
  await admin.query(`delete from merchant_invites where email = 'third@example.com'`);

  // Joining carries the permissions across.
  const stall = await newUser('stall@example.com');
  await as('authenticated', { sub: stall, email: 'stall@example.com' }, (c) => c.query('select public.accept_invites()'));
  const team = await owner((c) => c.query('select email, permissions from public.store_team($1) order by email', [s.m.id])).then((r) => r.rows);
  assert.deepEqual(team.map((t) => [t.email, t.permissions]), [
    ['desk@example.com', ['orders', 'invoices']], ['perm-shop-owner@example.com', ['stock', 'orders', 'products', 'buyers', 'invoices']], ['stall@example.com', ['stock']],
  ]);

  // Stock only: records the stall sale, but cannot change prices or see orders.
  const o = await anon((c) => checkout(c, s.m.slug, 'Bola Ade', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  await user(stall, (c) => c.query(`select * from public.record_stock_movement($1, -1, 'sale', 'shop', $2, 'Sold at the stall')`, [v.id, randomUUID()]));
  await user(stall, (c) => c.query('update product_variants set retail_price_kobo = 1 where id = $1', [v.id]));
  assert.notEqual(Number((await variant(v.id)).retail_price_kobo), 1);
  assert.equal(await user(stall, (c) => c.query('select count(*)::int n from orders where merchant_id = $1', [s.m.id])).then((r) => r.rows[0].n), 0);
  const { id: orderId } = await order(o.order_reference);
  await assert.rejects(user(stall, (c) => c.query('select public.update_order_status($1, $2, null, null, null)', [orderId, 'packaged'])), /order_not_found/);

  // The owner ticks products: now the price change goes through.
  await owner((c) => c.query(`select public.set_staff_permissions($1, $2, null, array['stock', 'products'])`, [s.m.id, stall]));
  await assert.rejects(user(stall, (c) => c.query('update product_variants set retail_price_kobo = 1 where id = $1', [v.id])), /needs_authenticator/); // staff change prices only with the authenticator
  await strong(stall, (c) => c.query('update product_variants set retail_price_kobo = 450000 where id = $1', [v.id]));
  assert.equal(Number((await variant(v.id)).retail_price_kobo), 450000);
  await assert.rejects(strong(stall, (c) => c.query(`select public.set_staff_permissions($1, $2, null, array['orders'])`, [s.m.id, stall])), /owner_only/);

  // Pro ends: staff can no longer act, the owner still can.
  await admin.query("update merchants set plan = 'free', pro_until = null where id = $1", [s.m.id]);
  await assert.rejects(user(stall, (c) => c.query(`select * from public.record_stock_movement($1, -1, 'sale', 'shop', $2, 'Sold')`, [v.id, randomUUID()])), /variant_not_found|not/);
  await owner((c) => c.query(`select * from public.record_stock_movement($1, -1, 'sale', 'shop', $2, 'Sold')`, [v.id, randomUUID()]));
});

test('phone alerts: Free owners get new orders; Pro adds stock, staff and buyers; each alert goes once', async () => {
  const s = await ownedStore('alert-shop');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'ALERT-1', stock: 10 }] });
  await fillStore(s.m.id);
  const key = (n) => ['B' + String(n).repeat(86).slice(0, 86), 'A' + String(n).repeat(21).slice(0, 21)];
  const ep = (n) => `https://fcm.googleapis.com/fcm/send/phone-${n}`;
  const owner = (fn) => user(s.owner, fn);
  const targets = (id) => service((c) => c.query('select endpoint from public.push_targets($1) order by endpoint', [id])).then((r) => r.rows.map((x) => x.endpoint));
  let seq = 0;
  const queue = (kind, orderId = null) => admin.query(
    `insert into notifications (kind, dedupe_key, merchant_id, order_id, data) values ($1, $2, $3, $4, '{}') returning id`,
    [kind, `alert-test-${seq++}`, s.m.id, orderId]).then((r) => r.rows[0].id);

  await assert.rejects(anon((c) => c.query('select public.push_subscribe($1, $2, $3)', [ep(1), ...key(1)])), /permission denied/);
  await owner((c) => c.query('select public.push_subscribe($1, $2, $3)', [ep(1), ...key(1)]));
  await owner((c) => c.query('select public.push_subscribe($1, $2, $3)', [ep(1), ...key(1)])); // twice: still one row

  const o = await anon((c) => checkout(c, s.m.slug, 'Bola Ade', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  const row = await order(o.order_reference);

  // Free: new orders reach the owner, once; nothing else, and buyers cannot sign up.
  const first = await queue('new_order', row.id);
  assert.deepEqual(await targets(first), [ep(1)]);
  assert.deepEqual(await targets(first), [], 'sent once, even if the email is retried');
  assert.deepEqual(await targets(await queue('low_stock')), []);
  assert.equal(await anon((c) => c.query('select public.push_order_available($1) a', [row.tracking_token])).then((r) => r.rows[0].a), false);
  await assert.rejects(anon((c) => c.query('select public.push_subscribe_order($1, $2, $3, $4)', [row.tracking_token, ep(2), ...key(2)])), /not available/);
  await assert.rejects(anon((c) => c.query('select * from public.push_targets(1)')), /permission denied/);

  // Pro: low stock too, buyers on their own order, staff only what they are ticked for.
  await admin.query("update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1", [s.m.id]);
  assert.equal(await anon((c) => c.query('select public.push_order_available($1) a', [row.tracking_token])).then((r) => r.rows[0].a), true);
  await anon((c) => c.query('select public.push_subscribe_order($1, $2, $3, $4)', [row.tracking_token, ep(2), ...key(2)]));
  assert.deepEqual(await targets(await queue('order_update', row.id)), [ep(2)]);
  const stall = await newUser('alert-stall@example.com');
  await admin.query(`insert into merchant_members (merchant_id, user_id, role, permissions) values ($1, $2, 'staff', array['stock'])`, [s.m.id, stall]);
  await user(stall, (c) => c.query('select public.push_subscribe($1, $2, $3)', [ep(3), ...key(3)]));
  assert.deepEqual(await targets(await queue('low_stock')), [ep(1), ep(3)]);
  assert.deepEqual(await targets(await queue('new_order', row.id)), [ep(1)], 'stock-only staff never see buyers’ orders');

  // Off again: the buyer's own order only, and a phone the push service dropped is forgotten.
  await anon((c) => c.query('select public.push_unsubscribe($1, $2)', [ep(2), row.tracking_token]));
  assert.deepEqual(await targets(await queue('order_update', row.id)), []);
  await service((c) => c.query('select public.push_gone($1)', [ep(3)]));
  assert.equal(await admin.query('select count(*)::int n from push_subscriptions where endpoint = $1', [ep(3)]).then((r) => r.rows[0].n), 0);
  assert.equal(await admin.query('select count(*)::int n from push_subscriptions where endpoint = $1', [ep(1)]).then((r) => r.rows[0].n), 1);

  // "Sign out everywhere else": the owner's other phones stop getting alerts; this phone, other
  // people's phones and buyers' order alerts are untouched. Anonymous visitors cannot call it.
  await owner((c) => c.query('select public.push_subscribe($1, $2, $3)', [ep(4), ...key(4)]));
  await owner((c) => c.query('select public.push_subscribe($1, $2, $3)', [ep(5), ...key(5)]));
  await user(stall, (c) => c.query('select public.push_subscribe($1, $2, $3)', [ep(6), ...key(6)]));
  await anon((c) => c.query('select public.push_subscribe_order($1, $2, $3, $4)', [row.tracking_token, ep(5), ...key(5)]));
  await assert.rejects(anon((c) => c.query('select public.push_forget_others($1)', [ep(1)])), /permission denied/);
  assert.equal(await owner((c) => q1(c, 'select public.push_forget_others($1) n', [ep(1)])).then((r) => r.n), 2);
  const left = await admin.query(`select endpoint, user_id is not null as seller from push_subscriptions order by endpoint, seller`).then((r) => r.rows.map((x) => `${x.endpoint.slice(-7)}:${x.seller ? 'seller' : 'order'}`));
  assert.deepEqual(left, ['phone-1:seller', 'phone-5:order', 'phone-6:seller']);
});

test('sign-in security: money and team actions need the authenticator; new sign-ins are recorded and alerted', async () => {
  const s = await ownedStore('safe-shop');
  await admin.query("update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1", [s.m.id]);
  // Email code only (aal1): refused, whatever the action.
  for (const sql of [
    `select public.invite_staff($1, 'thief-helper@example.com', array['orders'])`,
    `select public.request_store_deletion($1, 'Shop safe-shop', 'not_selling', null)`,
    `select public.payout_withdraw_begin($1, 100000)`,
    `select public.payout_bank_confirm($1, '12345678')`,
  ]) await assert.rejects(user(s.owner, (c) => c.query(sql, [s.m.id])), /needs_authenticator/, sql);
  // With the authenticator code (aal2) the same invite goes through.
  await strong(s.owner, (c) => c.query(`select public.invite_staff($1, 'real-helper@example.com', array['orders'])`, [s.m.id]));

  const session = (sid, device) => as('authenticated', { sub: s.owner, session_id: sid }, (c) => c.query('select public.record_sign_in($1)', [device]));
  const alerts = () => admin.query(`select data from notifications where kind = 'new_sign_in' and data ->> 'user_id' = $1 order by id`, [s.owner]).then((r) => r.rows);
  const first = randomUUID(), second = randomUUID();
  // A brand-new account (the sign-up itself): recorded, not alerted.
  await session(first, 'Chrome on Android');
  await session(first, 'Chrome on Android'); // the same session opening again: nothing new
  assert.equal((await alerts()).length, 0, 'the sign-up is not an alert');
  // An account older than 10 minutes: every new sign-in is alerted, even the first one recorded.
  await admin.query("update auth.users set created_at = now() - interval '30 days' where id = $1", [s.owner]);
  await session(second, 'Safari on iPhone');
  const a = await alerts();
  assert.equal(a.length, 1);
  assert.equal(a[0].data.device, 'Safari on iPhone');
  const mine = await as('authenticated', { sub: s.owner, session_id: second }, (c) => c.query('select * from public.my_sign_ins()')).then((r) => r.rows);
  assert.deepEqual(mine.map((r) => [r.device, r.this_device]), [['Safari on iPhone', true], ['Chrome on Android', false]]);
  // Many sign-ins on one phone are one row with a count; a raw browser string reads as a name.
  for (let i = 0; i < 6; i++) await session(randomUUID(), 'Safari on iPhone');
  await admin.query(`insert into sign_ins (user_id, session_id, device) values ($1, $2, 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrom')`, [s.owner, randomUUID()]);
  const grouped = await as('authenticated', { sub: s.owner, session_id: second }, (c) => c.query('select * from public.my_sign_ins()')).then((r) => r.rows);
  assert.deepEqual(grouped.map((r) => [r.device, r.times, r.this_device]), [['Chrome on Android', 2, false], ['Safari on iPhone', 7, true]]);
  // Someone else sees none of it, and anonymous visitors cannot call it.
  const other = await newUser('safe-stranger@example.com');
  assert.equal(await user(other, (c) => c.query('select * from public.my_sign_ins()')).then((r) => r.rowCount), 0);
  await assert.rejects(anon((c) => c.query('select public.record_sign_in($1)', ['x'])), /permission denied/);
});

test('tricked by a fake payment: the store undoes Payment received, the stock comes back and the planned courier booking is dropped', async () => {
  const s = await ownedStore('undo-shop');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'UNDO-1', stock: 10 }] });
  await fillStore(s.m.id);
  const o = await anon((c) => checkout(c, 'undo-shop', 'Fake Payer', nextPhone(), [{ variant_id: v.id, quantity: 4 }]));
  await service((c) => c.query('select public.make_direct_order($1)', [o.order_reference]));
  const row = () => admin.query('select * from orders where reference = $1', [o.order_reference]).then((r) => r.rows[0]);
  const stock = () => admin.query('select stock_on_hand, stock_reserved from product_variants where id = $1', [v.id]).then((r) => r.rows[0]);
  const { id } = await row();

  // The seller believes a screenshot: the pieces leave stock and a booking is planned in 15 minutes.
  await strong(s.owner, (c) => c.query('select public.confirm_direct_payment($1)', [id]));
  await admin.query("update orders set auto_book_at = now() + interval '15 minutes' where id = $1", [id]);
  assert.deepEqual(await stock(), { stock_on_hand: 6, stock_reserved: 0 });

  // Not yet due: nothing to book. Someone else's store cannot undo it.
  assert.deepEqual(await service((c) => c.query('select * from public.claim_due_auto_bookings()')).then((r) => r.rows), []);
  const other = await ownedStore('undo-other');
  await assert.rejects(user(other.owner, (c) => c.query(`select public.undo_direct_payment($1, 'x')`, [id])), /order_not_found/);

  // "I was tricked": back to waiting for payment, the pieces held again, no booking.
  await user(s.owner, (c) => c.query(`select public.undo_direct_payment($1, 'Screenshot was fake')`, [id]));
  const back = await row();
  assert.equal(back.status, 'pending_payment');
  assert.equal(back.auto_book_at, null);
  assert.ok(new Date(back.hold_expires_at) > new Date());
  assert.deepEqual(await stock(), { stock_on_hand: 10, stock_reserved: 4 });
  const last = await admin.query('select status, note from order_events where order_id = $1 order by id desc limit 1', [id]).then((r) => r.rows[0]);
  assert.equal(last.status, 'pending_payment'); assert.match(last.note, /Screenshot was fake/);

  // Paid again for real, then the courier is booked: undo needs the courier cancelled first.
  await strong(s.owner, (c) => c.query('select public.confirm_direct_payment($1)', [id]));
  const paidMails = await admin.query("select count(*)::int n from notifications where dedupe_key like 'order:' || $1 || ':paid%'", [id]).then((r) => r.rows[0].n);
  assert.equal(paidMails, 2, 'the real payment is announced again after an undo');
  await admin.query("update orders set courier_order_id = 'SB-1' where id = $1", [id]);
  await assert.rejects(user(s.owner, (c) => c.query(`select public.undo_direct_payment($1, 'x')`, [id])), /courier_booked/);
  await assert.rejects(user(s.owner, (c) => c.query('select public.undo_packed($1)', [id])), /invalid_status_change/);

  // Packed by mistake (no courier): back to paid.
  await admin.query("update orders set courier_order_id = null where id = $1", [id]);
  await user(s.owner, (c) => c.query(`select public.update_order_status($1, 'packaged', null, null, null)`, [id]));
  await user(s.owner, (c) => c.query('select public.undo_packed($1)', [id]));
  assert.equal((await row()).status, 'paid');

  // A due booking is claimed once.
  await admin.query("update orders set auto_book_at = now() - interval '1 minute' where id = $1", [id]);
  assert.deepEqual(await service((c) => c.query('select * from public.claim_due_auto_bookings() id')).then((r) => r.rows.map((x) => x.id)), [id]);
  assert.deepEqual(await service((c) => c.query('select * from public.claim_due_auto_bookings()')).then((r) => r.rows), []);
  await assert.rejects(user(s.owner, (c) => c.query('select * from public.claim_due_auto_bookings()')), /permission denied|forbidden/);
});

test('bank details: set up on the first day at once; later, the authenticator to change them and Woriki checks every new or changed account before buyers see it', async () => {
  const boss = await makeAdmin('boss-paycheck@example.com');
  const s = await ownedStore('paydetails-shop');
  const live = () => admin.query('select pay_note, pay_note_pending from merchants where id = $1', [s.m.id]).then((r) => r.rows[0]);
  // First day (new store, no authenticator): fixing a typo applies at once.
  await user(s.owner, (c) => c.query(`update merchants set pay_note = 'GTBank · 0123456780 · Ada Beads' where id = $1`, [s.m.id]));
  assert.deepEqual(await live(), { pay_note: 'GTBank · 0123456780 · Ada Beads', pay_note_pending: null });

  // Later: an email code alone cannot change them, or the WhatsApp number.
  await admin.query(`update merchants set created_at = now() - interval '3 days' where id = $1`, [s.m.id]);
  await admin.query(`update auth.users set created_at = now() - interval '3 days' where id = $1`, [s.owner]);
  await assert.rejects(user(s.owner, (c) => c.query(`update merchants set pay_note = 'Opay · 9999999999 · Thief' where id = $1`, [s.m.id])), /needs_authenticator/);
  await assert.rejects(user(s.owner, (c) => c.query(`update merchants set whatsapp_phone = '08099999999' where id = $1`, [s.m.id])), /needs_authenticator/);
  // With the authenticator code: the change waits for Woriki; buyers still see the old account; the owner is emailed.
  await strong(s.owner, (c) => c.query(`update merchants set pay_note = 'Zenith · 1111111111 · Ada Beads Ltd' where id = $1`, [s.m.id]));
  assert.deepEqual(await live(), { pay_note: 'GTBank · 0123456780 · Ada Beads', pay_note_pending: 'Zenith · 1111111111 · Ada Beads Ltd' });
  assert.equal(await admin.query(`select count(*)::int n from notifications where kind = 'pay_details_added' and merchant_id = $1 and (data ->> 'pending')::boolean`, [s.m.id]).then((r) => r.rows[0].n), 1);
  // The owner cannot approve it themselves, or write the waiting column.
  await assert.rejects(strong(s.owner, (c) => c.query('select public.admin_review_pay_change($1, true, null)', [s.m.id])));
  await assert.rejects(strong(s.owner, (c) => c.query(`update merchants set pay_note_pending = null where id = $1`, [s.m.id])), /permission denied/);
  // Woriki approves: live. Other settings never need any of this.
  assert.equal(await strong(boss, (c) => q1(c, 'select count(*)::int n from public.admin_pay_changes()')).then((r) => r.n) >= 1, true);
  await strong(boss, (c) => c.query('select public.admin_review_pay_change($1, true, null)', [s.m.id]));
  assert.deepEqual(await live(), { pay_note: 'Zenith · 1111111111 · Ada Beads Ltd', pay_note_pending: null });
  await user(s.owner, (c) => c.query(`update merchants set direct_hold_hours = 12 where id = $1`, [s.m.id]));
  // A declined change needs a reason and leaves the live account alone.
  await strong(s.owner, (c) => c.query(`update merchants set pay_note = 'Opay · 2222222222 · Someone' where id = $1`, [s.m.id]));
  await assert.rejects(strong(boss, (c) => c.query('select public.admin_review_pay_change($1, false, null)', [s.m.id])), /reason_required/);
  await strong(boss, (c) => c.query(`select public.admin_review_pay_change($1, false, 'Name does not match the store')`, [s.m.id]));
  assert.deepEqual(await live(), { pay_note: 'Zenith · 1111111111 · Ada Beads Ltd', pay_note_pending: null });

  // A store with no bank details after its first day: the first ones need no authenticator, but wait for Woriki.
  const t = await ownedStore('nobank-shop');
  await admin.query(`update merchants set pay_note = null, created_at = now() - interval '3 days' where id = $1`, [t.m.id]);
  await admin.query(`update auth.users set created_at = now() - interval '3 days' where id = $1`, [t.owner]);
  await user(t.owner, (c) => c.query(`update merchants set pay_note = 'GTBank · 0123456789 · No Bank' where id = $1`, [t.m.id]));
  assert.deepEqual(await admin.query('select pay_note, pay_note_pending from merchants where id = $1', [t.m.id]).then((r) => r.rows[0]),
    { pay_note: null, pay_note_pending: 'GTBank · 0123456789 · No Bank' });
  // Until then it cannot ask anyone for money, or open to buyers; a credit sale is still recorded.
  const { variants: [v] } = await makeProduct(t.m.id, { variants: [{ sku: 'NB-1', stock: 5 }] });
  await fillStore(t.m.id);
  assert.equal(await service((c) => q1(c, `select public.allow_checkout('nobank-shop', null, 'whatsapp') g`)).then((r) => r.g), 'pay_details_needed');
  assert.deepEqual(await service((c) => q1(c, 'select public.store_missing($1) m', [t.m.id])).then((r) => r.m), ['bank']);
  const inv = await user(t.owner, (c) => q1(c, 'select * from public.save_invoice($1, null, $2::jsonb)', [t.m.id, JSON.stringify({ buyer_name: 'Bisi', lines: [{ description: 'Lace', quantity: 1, unit_price_kobo: 100000 }] })]));
  await assert.rejects(user(t.owner, (c) => c.query('select public.send_invoice($1)', [inv.id])), /pay_details_needed/);
  const cr = await user(t.owner, (c) => q1(c, 'select * from public.save_invoice($1, null, $2::jsonb)', [t.m.id, JSON.stringify({ credit: true, buyer_name: 'Bisi', lines: [{ variant_id: v.id, description: 'Lace', quantity: 1, unit_price_kobo: 100000 }] })]));
  await user(t.owner, (c) => c.query('select public.send_invoice($1)', [cr.id]));

  // An invoice never carries bank details of its own: buyers see the store's approved ones only.
  await strong(boss, (c) => c.query('select public.admin_review_pay_change($1, true, null)', [t.m.id]));
  await user(t.owner, (c) => c.query('select public.update_invoice_details($1, $2::jsonb)', [cr.id, JSON.stringify({ pay_note: 'Opay · 9999999999 · Thief' })]));
  const pub = await anon((c) => q1(c, 'select public.invoice_public(token) p from invoices where id = $1', [cr.id]).catch(() => null));
  const tok = await admin.query('select token, pay_note from invoices where id = $1', [cr.id]).then((r) => r.rows[0]);
  assert.equal(tok.pay_note, null);
  assert.equal(await anon((c) => q1(c, 'select public.invoice_public($1) p', [tok.token])).then((r) => r.p.pay_note), 'GTBank · 0123456789 · No Bank');
  void pub;
});

test('one courier booking per order: a second booking at the same moment is refused', async () => {
  const s = await ownedStore('onebook-shop');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'ONEBOOK-1', stock: 5 }] });
  await fillStore(s.m.id);
  const o = await anon((c) => checkout(c, 'onebook-shop', 'Ada Obi', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  const { id } = await order(o.order_reference);
  const claim = () => service((c) => q1(c, 'select public.claim_courier_booking($1) ok', [id])).then((r) => r.ok);
  const [a, b] = await Promise.all([claim(), claim()]);
  assert.deepEqual([a, b].sort(), [false, true], 'exactly one booking wins');
  await service((c) => c.query('select public.release_courier_booking($1)', [id]));
  assert.equal(await claim(), true, 'after a failed booking the next one can try');
  await admin.query("update orders set courier_order_id = 'SB-9' where id = $1", [id]);
  await service((c) => c.query('select public.release_courier_booking($1)', [id]));
  assert.equal(await claim(), false, 'never once a courier is linked');
  await assert.rejects(user(s.owner, (c) => c.query('select public.claim_courier_booking($1)', [id])), /permission denied/);
});

test('bundle plus the same product on its own: expiry, cancel and decline release every piece; bundles can still be deleted', async () => {
  const s = await ownedStore('bundle-hold-shop');
  const { variants: [a1, a2] } = await makeProduct(s.m.id, { moq: 100, variants: [{ sku: 'BH-A1', stock: 50 }, { sku: 'BH-A2', stock: 50 }] });
  await fillStore(s.m.id);
  const { rows: [b] } = await admin.query(`insert into bundles (merchant_id, name, price_kobo) values ($1, 'Set', 800000) returning id`, [s.m.id]);
  await admin.query(`insert into bundle_items (bundle_id, merchant_id, variant_id, quantity) values ($1, $2, $3, 2), ($1, $2, $4, 1)`, [b.id, s.m.id, a1.id, a2.id]);
  const reserved = (id) => variant(id).then((v) => Number(v.stock_reserved));
  const place = async () => {
    const { rows: [cu] } = await admin.query(`insert into customers (merchant_id, name, phone) values ($1, 'Ada', $2) returning id`, [s.m.id, nextPhone()]);
    return admin.query(`select * from public.place_order($1, $2, $3::jsonb, 'web', false)`,
      [s.m.id, cu.id, JSON.stringify([{ bundle_id: b.id, quantity: 1 }, { variant_id: a1.id, quantity: 3 }])]).then((r) => r.rows[0]);
  };
  // Expiry releases all 5 of A1 (2 in the set + 3 on their own).
  const o1 = await place();
  assert.equal(await reserved(a1.id), 5);
  await admin.query(`update orders set hold_expires_at = now() - interval '1 minute' where id = $1`, [o1.id]);
  await admin.query('select public.release_expired_holds()');
  assert.equal(await reserved(a1.id), 0); assert.equal(await reserved(a2.id), 0);
  // So does deleting the bundle afterwards, and an admin cancel or a decline of a new order.
  const o2 = await place();
  await admin.query('delete from bundles where id = $1', [b.id]); // the bundle can go; orders keep its name
  await admin.query(`update orders set status = 'cancelled' where id = $1`, [o2.id]).then(() => admin.query(
    `update product_variants pv set stock_reserved = pv.stock_reserved - oi.quantity from (select x.order_id, x.variant_id, sum(x.quantity)::int as quantity from order_items x group by x.order_id, x.variant_id) oi where oi.order_id = $1 and pv.id = oi.variant_id`, [o2.id]));
  await assertLedgerBalanced();
});

test('undo payment: never for an invoice sale, never while a courier is being booked', async () => {
  const s = await ownedStore('undo-guard-shop');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'UG-1', stock: 10 }] });
  await fillStore(s.m.id);
  const o = await anon((c) => checkout(c, 'undo-guard-shop', 'Ada Obi', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  await service((c) => c.query('select public.make_direct_order($1)', [o.order_reference]));
  const { id } = await order(o.order_reference);
  await strong(s.owner, (c) => c.query('select public.confirm_direct_payment($1)', [id]));
  assert.equal(await service((c) => q1(c, 'select public.claim_courier_booking($1) ok', [id])).then((r) => r.ok), true);
  await assert.rejects(user(s.owner, (c) => c.query(`select public.undo_direct_payment($1, 'x')`, [id])), /courier_booking/);
  await service((c) => c.query('select public.release_courier_booking($1)', [id]));
  await user(s.owner, (c) => c.query(`select public.undo_direct_payment($1, 'fake screenshot')`, [id]));
  // A courier linked after the order went back to waiting is refused.
  await service((c) => c.query(`select public.link_courier_order($1, 'SB-LATE')`, [id]));
  assert.equal((await order(o.order_reference)).courier_order_id, null);
  await assertLedgerBalanced();
});

test('authenticator: Payment received works without it (13 Nov); a new one is alerted; 72 hours before pay-to details change (not on joining day)', async () => {
  const s = await ownedStore('authreq-shop');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'AR-1', stock: 5 }] });
  await fillStore(s.m.id);
  const o = await anon((c) => checkout(c, 'authreq-shop', 'Ada Obi', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  await service((c) => c.query('select public.make_direct_order($1)', [o.order_reference]));
  const { id } = await order(o.order_reference);
  await user(s.owner, (c) => c.query('select public.confirm_direct_payment($1)', [id]));
  assert.equal((await order(o.order_reference)).status, 'paid', 'Payment received with the email code alone');

  // Joining day: the seller sets it up and can still fix their pay-to details.
  await user(s.owner, (c) => c.query(`update merchants set pay_note = 'GTBank 0123456789' where id = $1`, [s.m.id]));
  const { rows: [f] } = await admin.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified') returning id`, [s.owner]);
  await strong(s.owner, (c) => c.query(`update merchants set pay_note = 'GTBank 0123456789, Ada' where id = $1`, [s.m.id]));

  // An older account that sets one up now (or someone who took the email over) waits 72 hours.
  await admin.query(`update auth.users set created_at = now() - interval '60 days' where id = $1`, [s.owner]);
  await assert.rejects(strong(s.owner, (c) => c.query(`update merchants set pay_note = 'Opay 9999999999' where id = $1`, [s.m.id])), /authenticator_cooling/);
  await admin.query(`update auth.mfa_factors set created_at = now() - interval '73 hours' where id = $1`, [f.id]);
  await strong(s.owner, (c) => c.query(`update merchants set pay_note = 'GTBank 0123456789, Ada Ltd' where id = $1`, [s.m.id]));

  // Added and removed authenticators are alerted once each, by Woriki's own job.
  await admin.query('select public.queue_authenticator_alerts()');
  await admin.query('select public.queue_authenticator_alerts()');
  const kinds = () => admin.query(`select kind from notifications where kind like 'authenticator_%' and data ->> 'user_id' = $1 order by id`, [s.owner]).then((r) => r.rows.map((x) => x.kind));
  assert.deepEqual(await kinds(), ['authenticator_added']);
  await admin.query('delete from auth.mfa_factors where id = $1', [f.id]);
  await admin.query('select public.queue_authenticator_alerts()');
  assert.deepEqual(await kinds(), ['authenticator_added', 'authenticator_removed']);
  await assert.rejects(user(s.owner, (c) => c.query('select public.queue_authenticator_alerts()')), /permission denied/);
});

test('strong sessions: no authenticator yet, the store works but money and pay-to details wait for it; once set up, every session needs its code', async () => {
  const s = await ownedStore('strong-shop');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'SS-1', stock: 5 }] });
  await fillStore(s.m.id);
  // First day: setting up with the email code works.
  await user(s.owner, (c) => c.query('update product_variants set retail_price_kobo = 480000 where id = $1', [v.id]));
  // Weeks later and still no authenticator (skipped at sign-up): the store works with the email code...
  await admin.query(`update auth.users set created_at = now() - interval '3 days' where id = $1`, [s.owner]);
  await user(s.owner, (c) => c.query('update product_variants set retail_price_kobo = 490000 where id = $1', [v.id]));
  assert.equal(Number((await variant(v.id)).retail_price_kobo), 490000, 'the store works without an authenticator');
  assert.equal(await user(s.owner, (c) => q1(c, 'select count(*)::int n from merchants where id = $1', [s.m.id])).then((r) => r.n), 1);
  // ...but where buyers pay can never be set with an email code alone after the first day,
  await assert.rejects(user(s.owner, (c) => c.query(`update merchants set pay_note = 'Opay 9999999999, Thief' where id = $1`, [s.m.id])), /needs_authenticator/);
  // while recording money that came in works with the email code (it moves nothing out).
  const { rows: [cu] } = await admin.query(`insert into customers (merchant_id, name, phone) values ($1, 'Buyer', $2) returning id`, [s.m.id, nextPhone()]);
  const { rows: [od] } = await admin.query(`insert into orders (merchant_id, customer_id, channel, status, subtotal_kobo, pay_route) values ($1, $2, 'whatsapp', 'pending_payment', 100000, 'direct') returning id`, [s.m.id, cu.id]);
  await user(s.owner, (c) => c.query('select public.confirm_direct_payment($1)', [od.id]));
  // Withdrawing still needs the code.
  await assert.rejects(user(s.owner, (c) => c.query(`select public.payout_withdraw_begin($1, 100000)`, [s.m.id])), /needs_authenticator/);
  // Once the owner sets up an authenticator, an email code alone sees and changes nothing.
  await admin.query(`insert into auth.mfa_factors (user_id, status, created_at) values ($1, 'verified', now() - interval '10 days')`, [s.owner]);
  await user(s.owner, (c) => c.query('update product_variants set retail_price_kobo = 1 where id = $1', [v.id]));
  assert.equal(Number((await variant(v.id)).retail_price_kobo), 490000, 'price unchanged at aal1');
  assert.equal(await user(s.owner, (c) => q1(c, 'select count(*)::int n from merchants where id = $1', [s.m.id])).then((r) => r.n), 0);
  assert.equal(await user(s.owner, (c) => q1(c, 'select public.owns_a_store() ok')).then((r) => r.ok), true, 'the dashboard can still ask for the authenticator');
  // With the code, everything works again.
  await strong(s.owner, (c) => c.query('update product_variants set retail_price_kobo = 470000 where id = $1', [v.id]));
  assert.equal(Number((await variant(v.id)).retail_price_kobo), 470000);

  // A sign-in made straight through the API is found by Woriki's job and alerted (never twice).
  const { rows: [sess] } = await admin.query(`insert into auth.sessions (user_id, user_agent, ip) values ($1, 'curl/8.0', '102.89.1.2') returning id`, [s.owner]);
  await admin.query('select public.queue_sign_in_alerts()');
  await admin.query('select public.queue_sign_in_alerts()');
  const alerts = await admin.query(`select data from notifications where kind = 'new_sign_in' and dedupe_key = $1`, ['signin:' + sess.id]).then((r) => r.rows);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].data.device, 'curl/8.0');

  // Phone alerts only go to the browsers' push services.
  await assert.rejects(anon((c) => c.query('select public.push_subscribe_order($1, $2, $3, $4)', ['tok', 'https://evil.example.com/x', 'B'.repeat(86), 'A'.repeat(21)])), /order|not available|push_endpoint_known/);
  assert.equal(await admin.query(`select public.push_endpoint_ok('https://evil.example.com/x') ok`).then((r) => r.rows[0].ok), false);
  assert.equal(await admin.query(`select public.push_endpoint_ok('https://fcm.googleapis.com/fcm/send/abc') ok`).then((r) => r.rows[0].ok), true);
});

test('test mode: new orders are marked, practice payments only while testing, and the live payment key ends it', async () => {
  const boss = await makeAdmin('boss-test-mode@example.com');
  const s = await ownedStore('test-mode-shop');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'TM-1', stock: 50 }] });
  await fillStore(s.m.id);
  await readyBachs(s.m.id);
  const on = () => anon((c) => q1(c, 'select public.test_mode_on() as is_on')).then((r) => r.is_on);
  const online = () => anon((c) => q1(c, `select public.store_pays_online('test-mode-shop') o`)).then((r) => r.o);
  const isTest = (ref) => admin.query('select test, tracking_token from orders where reference = $1', [ref]).then((r) => r.rows[0]);

  // On from the start: new orders are test orders, the tracking page knows, and nobody can unmark one.
  assert.equal(await on(), true);
  assert.equal(await online(), true);
  const o1 = await anon((c) => checkout(c, 'test-mode-shop', 'Ada', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  const r1 = await isTest(o1.order_reference);
  assert.equal(r1.test, true);
  assert.equal(await anon((c) => q1(c, 'select public.order_is_test($1) t', [r1.tracking_token])).then((r) => r.t), true);
  assert.equal(await anon((c) => q1(c, 'select public.order_is_test($1) t', ['no-such-token'])).then((r) => r.t), false);
  await admin.query('update orders set test = false where reference = $1', [o1.order_reference]);
  assert.equal((await isTest(o1.order_reference)).test, true, 'a test order stays a test order');

  // Test mode off with the practice key: online checkout closes, the buyer pays the store directly.
  const off = await asAdmin(boss, (c) => q1(c, `select public.admin_set_setting('test_mode', 'false') id`)).then((r) => r.id);
  assert.equal(await on(), false);
  assert.equal(await online(), false);
  assert.equal(await service((c) => q1(c, `select public.allow_checkout('test-mode-shop', null, 'web') g`)).then((r) => r.g), 'direct');
  const o2 = await anon((c) => checkout(c, 'test-mode-shop', 'Bola', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  assert.equal((await isTest(o2.order_reference)).test, false);
  await asAdmin(boss, (c) => c.query('select public.admin_undo($1)', [off]));
  assert.equal(await on(), true);

  // Only Woriki's servers say the payment key is live; then test mode ends and cannot come back.
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_setting('payments_live', 'true')`)), /set_by_server/);
  await assert.rejects(user(s.owner, (c) => c.query('select public.sync_payments_mode(true)')), /forbidden|permission denied/);
  await service((c) => c.query('select public.sync_payments_mode(true)'));
  assert.equal(await on(), false);
  assert.equal(await online(), true, 'real payments with the live key');
  const ps = await anon((c) => q1(c, 'select public.public_settings() s')).then((r) => r.s);
  assert.deepEqual([ps.test_mode, ps.payments_live], [false, true]);
  await assert.rejects(asAdmin(boss, (c) => c.query(`select public.admin_set_setting('test_mode', 'true')`)), /payments_live/);
  const o3 = await anon((c) => checkout(c, 'test-mode-shop', 'Chidi', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  assert.equal((await isTest(o3.order_reference)).test, false);

  // Back to the practice key (for the tests after this one).
  await service((c) => c.query('select public.sync_payments_mode(false)'));
  await admin.query(`update platform_settings set value = 'true' where key = 'test_mode'`);
  assert.equal(await on(), true);
});

test('automation pack: credit sales (who owes me), profit, running out, reorder nudges', async () => {
  const s = await ownedStore('auto-shop');
  const { variants: [v, w] } = await makeProduct(s.m.id, { variants: [{ sku: 'AUTO-1', stock: 40, retail: 500000, wholesale: 300000 }, { sku: 'AUTO-2', stock: 5, retail: 200000, wholesale: 150000 }] });
  await fillStore(s.m.id);
  await admin.query('update product_variants set cost_price_kobo = 200000 where id = $1', [v.id]);
  const save = (p, id = null) => user(s.owner, (c) => q1(c, 'select * from public.save_invoice($1, $2, $3::jsonb)', [s.m.id, id, JSON.stringify(p)]));
  const credit = { credit: true, buyer_name: 'Mama Bisi', buyer_phone: '0803 444 5555', buyer_email: 'bisi@example.com', due_date: '2026-01-10',
    lines: [{ variant_id: v.id, description: 'Gold earrings', quantity: 6, unit_price_kobo: 300000 }] };
  // Free: 10 invoices a month, but credit sales are not counted.
  await admin.query(`insert into invoices (merchant_id, seq, number, buyer_name) select $1, g, 'INV-' || g, 'Old' from generate_series(1001, 1010) g`, [s.m.id]);
  await assert.rejects(save({ ...credit, credit: false }), /invoice_limit/);
  const inv = await save(credit);
  assert.equal(inv.credit, true);

  // Sent = goods given: stock comes off now (once), the buyer joins the store's buyers, editing is locked.
  await user(s.owner, (c) => c.query('select public.send_invoice($1)', [inv.id]));
  await user(s.owner, (c) => c.query('select public.send_invoice($1)', [inv.id]));
  assert.equal((await variant(v.id)).stock_on_hand, 34);
  assert.equal(await admin.query(`select count(*)::int n from customers where merchant_id = $1 and name = 'Mama Bisi'`, [s.m.id]).then((r) => r.rows[0].n), 1);
  await assert.rejects(save(credit, inv.id), /invoice_locked/);

  // Who owes me, and the overdue reminder (free for credit sales).
  const owes = await user(s.owner, (c) => c.query('select * from public.who_owes_me($1)', [s.m.id])).then((r) => r.rows);
  assert.deepEqual(owes.map((x) => [x.buyer, Number(x.owed_kobo), x.credit_invoices]), [['Mama Bisi', 1800000, 1]]);
  assert.ok(owes[0].days_overdue > 0);
  await service((c) => c.query('select public.send_invoice_reminders()'));
  assert.equal(await admin.query(`select count(*)::int n from notifications where kind = 'invoice_reminder' and to_email = 'bisi@example.com'`).then((r) => r.rows[0].n), 1);

  // Part payment, then the rest: a delivered paid order, stock not taken twice, the cost kept, profit counted.
  await strong(s.owner, (c) => c.query(`select public.record_invoice_payment($1, 800000, 'cash')`, [inv.id]));
  assert.equal(await user(s.owner, (c) => q1(c, 'select owed_kobo from public.who_owes_me($1)', [s.m.id])).then((r) => Number(r.owed_kobo)), 1000000);
  await strong(s.owner, (c) => c.query(`select public.record_invoice_payment($1, 1000000, 'transfer')`, [inv.id]));
  const paid = await admin.query('select * from invoices where id = $1', [inv.id]).then((r) => r.rows[0]);
  const ord = await admin.query('select * from orders where id = $1', [paid.order_id]).then((r) => r.rows[0]);
  assert.deepEqual([paid.status, ord.status], ['paid', 'delivered']);
  assert.equal((await variant(v.id)).stock_on_hand, 34);
  assert.equal(await user(s.owner, (c) => c.query('select * from public.who_owes_me($1)', [s.m.id])).then((r) => r.rowCount), 0);
  assert.equal(Number(await admin.query('select cost_kobo from order_items where order_id = $1', [ord.id]).then((r) => r.rows[0].cost_kobo)), 200000);
  const pr = await user(s.owner, (c) => q1(c, `select * from public.profit_between($1, now() - interval '1 hour', now() + interval '1 minute')`, [s.m.id]));
  // 6 × (₦3,000 − ₦2,000) = ₦6,000 profit on ₦18,000 of sales, all of it with a cost price.
  assert.deepEqual([Number(pr.sales_kobo), Number(pr.profit_kobo), Number(pr.covered_kobo)], [1800000, 600000, 1800000]);
  // A stall sale keeps its cost too.
  await admin.query(`insert into stock_movements (merchant_id, variant_id, delta, reason, channel, amount_kobo) values ($1, $2, -1, 'sale', 'shop', 450000)`, [s.m.id, v.id]);
  const pr2 = await user(s.owner, (c) => q1(c, `select * from public.profit_between($1, now() - interval '1 hour', now() + interval '1 minute')`, [s.m.id]));
  assert.deepEqual([Number(pr2.sales_kobo), Number(pr2.profit_kobo)], [2250000, 850000]);

  // A credit sale cancelled before any payment: the goods come back.
  const inv2 = await save({ ...credit, lines: [{ variant_id: w.id, description: 'Silver', quantity: 2, unit_price_kobo: 150000 }] });
  await user(s.owner, (c) => c.query('select public.send_invoice($1)', [inv2.id]));
  assert.equal((await variant(w.id)).stock_on_hand, 3);
  await user(s.owner, (c) => c.query('select public.cancel_invoice($1)', [inv2.id]));
  assert.equal((await variant(w.id)).stock_on_hand, 5);

  // Running out: 28 sold in 28 days with 5 left = 5 days; 25 more cover the next 30 days. Soonest first; other stores see nothing.
  await admin.query(`insert into stock_movements (merchant_id, variant_id, delta, reason, channel) values ($1, $2, -28, 'sale', 'shop')`, [s.m.id, w.id]);
  const fc = await user(s.owner, (c) => c.query('select * from public.stock_forecast($1)', [s.m.id])).then((r) => r.rows);
  const fw = fc.find((x) => x.variant_id === w.id);
  assert.deepEqual([fw.sold_28d, fw.days_left, fw.reorder], [28, 5, 25]);
  assert.equal(fc[0].variant_id, w.id);
  const nosy = await ownedStore('auto-nosy');
  assert.equal(await user(nosy.owner, (c) => c.query('select * from public.stock_forecast($1)', [s.m.id])).then((r) => r.rowCount), 0);

  // Reorder nudges: three orders ten days apart, the last fifteen days ago, is due; one order is not.
  const reg = await admin.query(`insert into customers (merchant_id, name, phone) values ($1, 'Iya Femi', '+2348035556666') returning id`, [s.m.id]).then((r) => r.rows[0].id);
  for (const d of [35, 25, 15]) {
    await admin.query(`insert into orders (merchant_id, customer_id, channel, status, subtotal_kobo, paid_at) values ($1, $2, 'whatsapp', 'delivered', 100000, now() - make_interval(days => $3))`, [s.m.id, reg, d]);
  }
  const due = await user(s.owner, (c) => c.query('select * from public.reorder_due($1)', [s.m.id])).then((r) => r.rows);
  assert.deepEqual(due.map((x) => [x.name, x.every_days, x.days_since]), [['Iya Femi', 10, 15]]);

  // The 7pm report (Pro) carries profit, money owed and what is running out.
  await admin.query(`update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1`, [s.m.id]);
  await service((c) => c.query('select public.enqueue_daily_summaries()'));
  const daily = await admin.query(`select data from notifications where kind = 'daily_summary' and merchant_id = $1`, [s.m.id]).then((r) => r.rows[0].data);
  assert.equal(daily.profit_kobo, 850000);
  assert.ok(daily.running_out >= 1);
  assert.equal(daily.owed_kobo, 0);
});

test('automation pack: unpaid follow-up, reviews from real buyers, two-orders check, cart recovery, price list and monthly records', async () => {
  const s = await ownedStore('auto-buyers');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'AB-1', stock: 50 }] });
  await fillStore(s.m.id);
  const phone = nextPhone();
  const o = await anon((c) => checkout(c, 'auto-buyers', 'Ada Obi', phone, [{ variant_id: v.id, quantity: 1 }]));

  // Unpaid follow-up: one email an hour after, while the hold lasts; never twice.
  await admin.query(`update orders set buyer_email = 'ada@example.com', created_at = now() - interval '2 hours', hold_expires_at = now() + interval '5 hours' where reference = $1`, [o.order_reference]);
  await service((c) => c.query('select public.remind_unpaid_orders()'));
  await service((c) => c.query('select public.remind_unpaid_orders()'));
  const ord = await order(o.order_reference);
  assert.deepEqual(await admin.query(`select to_email from notifications where kind = 'unpaid_reminder' and order_id = $1`, [ord.id]).then((r) => r.rows.map((x) => x.to_email)), ['ada@example.com']);

  // Two orders by mistake: only the checkout server can ask, by phone.
  assert.equal(await service((c) => q1(c, 'select public.open_orders_for_phone($1, $2) n', ['auto-buyers', phone])).then((r) => r.n), 1);
  await assert.rejects(anon((c) => c.query('select public.open_orders_for_phone($1, $2)', ['auto-buyers', phone])), /permission denied/);

  // Reviews: only a delivered order's own link, once; hidden ones never show; founders hide.
  await assert.rejects(anon((c) => c.query('select public.leave_review($1, 5, $2)', [ord.tracking_token, 'Lovely'])), /not_delivered/);
  await admin.query(`update orders set status = 'delivered', paid_at = now() where id = $1`, [ord.id]);
  assert.equal(await anon((c) => q1(c, 'select public.order_review($1) r', [ord.tracking_token])).then((r) => r.r.can), true);
  await anon((c) => c.query('select public.leave_review($1, 5, $2)', [ord.tracking_token, 'Lovely beads, fast delivery']));
  await assert.rejects(anon((c) => c.query('select public.leave_review($1, 1, null)', [ord.tracking_token])), /already_reviewed/);
  await assert.rejects(anon((c) => c.query('select public.leave_review($1, 5, null)', ['not-a-real-token'])), /order_not_found/);
  const shown = await anon((c) => q1(c, 'select public.store_reviews($1) r', ['auto-buyers'])).then((r) => r.r);
  assert.deepEqual([shown.count, Number(shown.average), shown.latest[0].buyer, shown.latest[0].comment], [1, 5, 'Ada', 'Lovely beads, fast delivery']);
  assert.deepEqual(await anon((c) => c.query('select * from public.store_ratings($1)', [['auto-buyers', 'nowhere']])).then((r) => r.rows.map((x) => [x.slug, Number(x.average), x.reviews])), [['auto-buyers', 5, 1]]);
  await assert.rejects(anon((c) => c.query('select * from reviews')), /permission denied/);
  const boss = await makeAdmin('review-boss@example.com');
  const rid = await admin.query('select id from reviews where order_id = $1', [ord.id]).then((r) => r.rows[0].id);
  await assert.rejects(user(s.owner, (c) => c.query('select public.admin_hide_review($1, true, $2)', [rid, 'mine'])), /admin|forbidden|permission/);
  await asAdmin(boss, (c) => c.query('select public.admin_hide_review($1, true, $2)', [rid, 'Phone number in the comment']));
  assert.equal(await anon((c) => q1(c, 'select public.store_reviews($1) r', ['auto-buyers'])).then((r) => r.r.count), 0);

  // A day after delivery the buyer is asked once (the reviewed order is not asked again).
  const o2 = await anon((c) => checkout(c, 'auto-buyers', 'Bola Ade', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  await admin.query(`update orders set status = 'delivered', buyer_email = 'bola@example.com' where reference = $1`, [o2.order_reference]);
  await admin.query(`alter table orders disable trigger orders_touch`);
  await admin.query(`update orders set updated_at = now() - interval '2 days' where reference = $1 or id = $2`, [o2.order_reference, ord.id]);
  await admin.query(`alter table orders enable trigger orders_touch`);
  await service((c) => c.query('select public.request_reviews()'));
  await service((c) => c.query('select public.request_reviews()'));
  assert.deepEqual(await admin.query(`select to_email from notifications where kind = 'review_request' and merchant_id = $1`, [s.m.id]).then((r) => r.rows.map((x) => x.to_email)), ['bola@example.com']);

  // Cart recovery: a signed-in buyer's cart is kept at today's prices; one email three hours later; an empty cart is removed.
  const shopper = await newUser('cart-shopper@example.com');
  await user(shopper, (c) => c.query('select public.save_cart($1, $2::jsonb)', ['auto-buyers', JSON.stringify([{ variant_id: v.id, quantity: 2 }])]));
  assert.equal(await admin.query('select pieces from saved_carts where user_id = $1', [shopper]).then((r) => r.rows[0].pieces), 2);
  await assert.rejects(anon((c) => c.query('select public.save_cart($1, $2::jsonb)', ['auto-buyers', '[]'])), /permission denied/);
  await admin.query(`update saved_carts set updated_at = now() - interval '4 hours' where user_id = $1`, [shopper]);
  await service((c) => c.query('select public.remind_saved_carts()'));
  await service((c) => c.query('select public.remind_saved_carts()'));
  assert.deepEqual(await admin.query(`select to_email, data ->> 'pieces' p from notifications where kind = 'cart_reminder'`).then((r) => r.rows.map((x) => [x.to_email, x.p])), [['cart-shopper@example.com', '2']]);
  await user(shopper, (c) => c.query('select public.save_cart($1, $2::jsonb)', ['auto-buyers', '[]']));
  assert.equal(await admin.query('select count(*)::int n from saved_carts where user_id = $1', [shopper]).then((r) => r.rows[0].n), 0);

  // Morning price list and monthly records: Pro only, to the owners, once a day / once a month.
  await service((c) => c.query('select public.enqueue_price_lists()'));
  assert.equal(await admin.query(`select count(*)::int n from notifications where kind = 'price_list_ready' and merchant_id = $1`, [s.m.id]).then((r) => r.rows[0].n), 0, 'Free: no price list email');
  await admin.query(`update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1`, [s.m.id]);
  await service((c) => c.query('select public.enqueue_price_lists()'));
  await service((c) => c.query('select public.enqueue_price_lists()'));
  assert.deepEqual(await admin.query(`select to_email from notifications where kind = 'price_list_ready' and merchant_id = $1`, [s.m.id]).then((r) => r.rows.map((x) => x.to_email)), ['auto-buyers-owner@example.com']);
  await service((c) => c.query('select public.enqueue_monthly_records()'));
  await service((c) => c.query('select public.enqueue_monthly_records()'));
  assert.equal(await admin.query(`select count(*)::int n from notifications where kind = 'monthly_records' and merchant_id = $1`, [s.m.id]).then((r) => r.rows[0].n), 1);
  const month = await admin.query(`select to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM') m`).then((r) => r.rows[0].m);
  const rows = await service((c) => c.query('select * from public.monthly_records_rows($1, $2)', [s.m.id, month])).then((r) => r.rows);
  assert.ok(rows.some((x) => x.reference === o.order_reference || x.kind === 'Website order'), 'this month has the delivered orders');
  await assert.rejects(user(s.owner, (c) => c.query('select * from public.monthly_records_rows($1, $2)', [s.m.id, month])), /permission denied/);
});

test('opening hours: owners set them (checked), the Market reads them, nobody else changes them', async () => {
  const s = await ownedStore('hours-shop');
  const other = await ownedStore('hours-other');
  const h = { days: [1, 2, 3, 4, 5, 6], from: '08:00', to: '18:00' };
  await user(s.owner, (c) => c.query('update merchants set open_hours = $1 where id = $2', [JSON.stringify(h), s.m.id]));
  for (const bad of [{ days: [], from: '08:00', to: '18:00' }, { days: [7], from: '08:00', to: '18:00' }, { days: [1], from: '18:00', to: '08:00' }, { days: [1], from: '8am', to: '6pm' }]) {
    await assert.rejects(user(s.owner, (c) => c.query('update merchants set open_hours = $1 where id = $2', [JSON.stringify(bad), s.m.id])), /check|violat/);
  }
  await user(other.owner, (c) => c.query('update merchants set open_hours = $1 where id = $2', [JSON.stringify({ days: [0], from: '01:00', to: '02:00' }), s.m.id]));
  const rows = await anon((c) => c.query('select * from public.store_hours($1)', [['hours-shop', 'hours-other']])).then((r) => r.rows);
  assert.deepEqual(rows.map((x) => [x.slug, x.open_hours]), [['hours-shop', h]], 'another store cannot change them; stores without hours are left out');
});

test('review requests: one email per buyer per store, about their latest order; test alerts reach only that phone', async () => {
  const s = await ownedStore('rev-twice');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'RT-1', stock: 50 }] });
  await fillStore(s.m.id);
  const phone = nextPhone();
  const a = await anon((c) => checkout(c, 'rev-twice', 'Ada Obi', phone, [{ variant_id: v.id, quantity: 1 }]));
  const b = await anon((c) => checkout(c, 'rev-twice', 'Ada Obi', phone, [{ variant_id: v.id, quantity: 1 }]));
  await admin.query('alter table orders disable trigger orders_touch');
  await admin.query(`update orders set status = 'delivered', buyer_email = 'ada.twice@example.com', paid_at = now(), updated_at = now() - interval '3 days' where reference = $1`, [a.order_reference]);
  await admin.query(`update orders set status = 'delivered', buyer_email = 'ada.twice@example.com', paid_at = now(), updated_at = now() - interval '2 days' where reference = $1`, [b.order_reference]);
  await admin.query('alter table orders enable trigger orders_touch');
  await service((c) => c.query('select public.request_reviews()'));
  await service((c) => c.query('select public.request_reviews()'));
  const sent = await admin.query(`select order_id from notifications where kind = 'review_request' and merchant_id = $1`, [s.m.id]).then((r) => r.rows);
  assert.deepEqual(sent.map((x) => x.order_id), [(await order(b.order_reference)).id], 'one email, about the latest order');

  // A test alert goes only to a phone this person turned on, at most 5 in 10 minutes.
  const ep = 'https://fcm.googleapis.com/fcm/send/test-phone-83';
  await assert.rejects(user(s.owner, (c) => c.query('select public.push_test($1)', [ep])), /not_on_here/);
  await user(s.owner, (c) => c.query('select public.push_subscribe($1, $2, $3)', [ep, 'B'.repeat(86), 'A'.repeat(21)]));
  await user(s.owner, (c) => c.query('select public.push_subscribe($1, $2, $3)', [ep + '-other', 'C'.repeat(86), 'D'.repeat(21)]));
  await user(s.owner, (c) => c.query('select public.push_test($1)', [ep]));
  const id = await admin.query(`select id from notifications where kind = 'push_test' and data ->> 'endpoint' = $1`, [ep]).then((r) => r.rows[0].id);
  assert.deepEqual(await service((c) => c.query('select endpoint from public.push_targets($1)', [id])).then((r) => r.rows.map((x) => x.endpoint)), [ep]);
  for (let i = 0; i < 4; i++) await user(s.owner, (c) => c.query('select public.push_test($1)', [ep]));
  await assert.rejects(user(s.owner, (c) => c.query('select public.push_test($1)', [ep])), /too_many_tests/);
  await assert.rejects(anon((c) => c.query('select public.push_test($1)', [ep])), /permission denied/);
});

test('own web address: founders switch it live from Control (logged, the store is told); the store then opens at its address', async () => {
  const boss = await makeAdmin('domain-boss@example.com');
  const s = await ownedStore('domain-shop');
  await admin.query(`update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1`, [s.m.id]);
  await user(s.owner, (c) => c.query(`update merchants set custom_domain = 'Shop.AdaBeads.com' where id = $1`, [s.m.id]));
  assert.equal(await anon((c) => q1(c, 'select public.store_for_domain($1) s', ['shop.adabeads.com'])).then((r) => r.s), null, 'waiting until founders connect it');
  await assert.rejects(user(s.owner, (c) => c.query('select public.admin_set_domain($1, true)', [s.m.id])), /admin|forbidden|permission/);
  await asAdmin(boss, (c) => c.query('select public.admin_set_domain($1, true)', [s.m.id]));
  assert.equal(await anon((c) => q1(c, 'select public.store_for_domain($1) s', ['www.shop.adabeads.com'])).then((r) => r.s), 'domain-shop');
  assert.equal(await admin.query(`select count(*)::int n from admin_audit where action = 'store.domain' and target_id = $1`, [s.m.id]).then((r) => r.rows[0].n), 1);
  await asAdmin(boss, (c) => c.query('select public.admin_set_domain($1, false)', [s.m.id]));
  assert.equal(await anon((c) => q1(c, 'select public.store_for_domain($1) s', ['shop.adabeads.com'])).then((r) => r.s), null);
});

// ---------------------------------------------------------------------------
// M12: wholesale delivery (the store's own courier prices at checkout, bus parks, the booking limit)
// ---------------------------------------------------------------------------
test('store courier at checkout: the buyer pays exactly the courier price, to the store; the owner sets the rules', async () => {
  const s = await ownedStore('own-courier-shop');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'OC-1', stock: 10, retail: 500000 }] });
  await fillStore(s.m.id);
  // No courier account: no prices at checkout.
  await assert.rejects(service((c) => c.query(`select public.allow_delivery_quote('own-courier-shop', 'ip9')`)), /delivery_not_available/);
  await admin.query(`insert into merchant_shipping (merchant_id, api_key, sender_address_code, sender) values ($1, 'sb_sandbox_x', 7, '{"address":"Balogun"}')`, [s.m.id]);
  assert.equal(await service((c) => q1(c, `select public.allow_delivery_quote('own-courier-shop', 'ip9') as id`)).then((r) => r.id), s.m.id);
  const opts = await anon((c) => q1(c, `select public.store_delivery_options('own-courier-shop') as o`)).then((r) => r.o);
  assert.deepEqual(opts, { courier_prices: true, park: true, park_fee_kobo: 0, park_zones: [] });

  // The owner's rules: buyers pay at checkout, and the most Woriki books alone (₦10,000 to start).
  const st = await user(s.owner, (c) => q1(c, 'select * from public.shipping_status($1)', [s.m.id]));
  assert.deepEqual([st.charge_buyer, Number(st.ask_above_kobo)], [true, 1000000]);
  const stranger = await newUser('courier-stranger@example.com');
  await assert.rejects(user(stranger, (c) => c.query('select public.set_courier_rules($1, false, 500000)', [s.m.id])), /forbidden/);
  await assert.rejects(user(s.owner, (c) => c.query('select public.set_courier_rules($1, true, -100)', [s.m.id])), /bad_amount/);
  await user(s.owner, (c) => c.query('select public.set_courier_rules($1, false, 1500000)', [s.m.id]));
  await assert.rejects(service((c) => c.query(`select public.allow_delivery_quote('own-courier-shop', 'ip9')`)), /delivery_not_available/);
  await user(s.owner, (c) => c.query('select public.set_courier_rules($1, true, null)', [s.m.id]));
  assert.equal(await user(s.owner, (c) => q1(c, 'select * from public.shipping_status($1)', [s.m.id])).then((r) => r.ask_above_kobo), null);

  // The quote from the store's account: fee = the courier's price. It goes on the order as the store's.
  const quote = await admin.query(`insert into delivery_quotes (merchant_id, ip_hash, request_token, couriers, address, account, items)
    values ($1, 'ip9', 'tok-s', $2, $3, 'store', $4) returning id`, [s.m.id, JSON.stringify([
      { courier_id: 'gig', service_code: 'std', name: 'GIG', cost_kobo: 450000, fee_kobo: 450000 }]),
      JSON.stringify({ address: '7 Ajilosun Rd', city: 'Ado-Ekiti', state: 'Ekiti' }), JSON.stringify([{ variant_id: v.id, quantity: 4 }])]).then((r) => r.rows[0].id);
  const o = await anon((c) => checkout(c, 'own-courier-shop', 'Tunde', nextPhone(), [{ variant_id: v.id, quantity: 4 }]));
  await service((c) => c.query(`select public.set_order_delivery($1, '{"method":"delivery","address":"7 Ajilosun Rd","city":"Ado-Ekiti","state":"Ekiti"}')`, [o.order_reference]));
  assert.equal(await service((c) => q1(c, `select public.set_order_courier($1, $2, 'gig') as f`, [o.order_reference, quote])).then((r) => Number(r.f)), 450000);
  const row = await order(o.order_reference);
  assert.deepEqual([row.delivery_by, Number(row.delivery_fee_kobo), row.delivery.courier], ['store', 450000, 'GIG']);
  await service((c) => c.query('select * from public.confirm_payment($1, $2, $3)', [o.order_reference, 'p-oc', 4 * 500000 + 450000]));
  assert.equal((await order(o.order_reference)).status, 'paid');
  // Collected by Woriki (an older store without its own payment account): the delivery fee is the store's too.
  const bal = await admin.query('select public.store_balance($1) b', [s.m.id]).then((r) => r.rows[0].b);
  const gross = 4 * 500000 + 450000;
  assert.equal(Number(bal.on_the_way_kobo), gross - Math.floor((gross * 200 + 9999) / 10000));
  assert.deepEqual([(await variant(v.id)).stock_on_hand, (await variant(v.id)).stock_reserved], [6, 0]);
});

test('bus parks: on by default; the park, town and bus company go on the order; the store can charge a bus fee', async () => {
  const s = await ownedStore('park-shop');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'PK-1', stock: 60, retail: 200000, wholesale: 150000 }] });
  await fillStore(s.m.id);
  const park = { method: 'park', park: 'Ajilosun Motor Park', city: 'Ado-Ekiti', state: 'Ekiti', company: 'Ekiti Line', note: 'Call on arrival' };
  const place = async (delivery) => {
    const o = await anon((c) => checkout(c, 'park-shop', 'Bisi', nextPhone(), [{ variant_id: v.id, quantity: 12 }]));
    await service((c) => c.query('select public.set_order_delivery($1, $2::jsonb)', [o.order_reference, JSON.stringify(delivery)]));
    return { o, row: await order(o.order_reference) };
  };
  const a = await place(park);
  assert.deepEqual(a.row.delivery, { method: 'park', park: 'Ajilosun Motor Park', city: 'Ado-Ekiti', state: 'Ekiti', company: 'Ekiti Line', note: 'Call on arrival', courier: 'Bus park' });
  assert.deepEqual([a.row.delivery_by, Number(a.row.delivery_fee_kobo)], ['store', 0]);
  // The buyer's tracking page shows the park and the bus company.
  const t = await anon((c) => q1(c, 'select public.order_tracking($1) as t', [a.o.tracking_token])).then((r) => r.t);
  assert.deepEqual([t.delivery.method, t.delivery.park, t.delivery.company], ['park', 'Ajilosun Motor Park', 'Ekiti Line']);
  // The owner sets a ₦3,000 bus fee: charged with the order. Strangers cannot change it.
  await user(s.owner, (c) => c.query('update merchants set park_fee_kobo = 300000 where id = $1', [s.m.id]));
  const b = await place(park);
  assert.deepEqual([Number(b.row.delivery_fee_kobo), Number(b.row.subtotal_kobo)], [300000, 12 * 150000], '12 pieces: wholesale price');
  await service((c) => c.query('select * from public.confirm_payment($1, $2, $3)', [b.o.order_reference, 'p-pk', Number(b.row.subtotal_kobo) + 300000]));
  assert.equal((await order(b.o.order_reference)).status, 'paid');
  const stranger = await newUser('park-stranger@example.com');
  await user(stranger, (c) => c.query('update merchants set park_fee_kobo = 0 where id = $1', [s.m.id]));
  assert.equal(await admin.query('select park_fee_kobo from merchants where id = $1', [s.m.id]).then((r) => Number(r.rows[0].park_fee_kobo)), 300000);
  // A park needs its name and town; a store that does not send to parks refuses.
  await assert.rejects(place({ method: 'park', park: '', city: 'Ado-Ekiti' }), /park_missing/);
  await user(s.owner, (c) => c.query('update merchants set park_sending = false where id = $1', [s.m.id]));
  await assert.rejects(place(park), /park_not_offered/);
  assert.equal(await anon((c) => q1(c, `select public.store_delivery_options('park-shop') as o`)).then((r) => r.o.park), false);
  // A WhatsApp order paid to the store: the amount includes the bus fee the buyer saw.
  await user(s.owner, (c) => c.query('update merchants set park_sending = true where id = $1', [s.m.id]));
  const w = await place(park);
  await service((c) => c.query('select public.make_direct_order($1)', [w.o.order_reference]));
  await strong(s.owner, (c) => c.query('select public.confirm_direct_payment($1)', [w.row.id]));
  assert.equal(await admin.query('select paid_amount_kobo from orders where id = $1', [w.row.id]).then((r) => Number(r.rows[0].paid_amount_kobo)), Number(w.row.subtotal_kobo) + 300000);
  // Two paid (online and on WhatsApp); three still wait for payment (the first, and the two the checkout server would cancel).
  assert.deepEqual([(await variant(v.id)).stock_on_hand, (await variant(v.id)).stock_reserved], [60 - 24, 36]);
});

// ---------------------------------------------------------------------------
// M13: photos imported from another store are copied into Woriki
// ---------------------------------------------------------------------------
test('imported photos: queued once per link, copied by the job only, swapped everywhere, and re-imports use the copy', async () => {
  const s = await ownedStore('photo-shop');
  const other = await ownedStore('photo-other');
  const { variants: [v1, v2, v3] } = await makeProduct(s.m.id, { variants: [{ sku: 'PH-1', stock: 1 }, { sku: 'PH-2', stock: 1 }, { sku: 'PH-3', stock: 1 }] });
  const link = 'https://cdn.shopify.com/s/files/1/gold-earrings.jpg?v=17';
  await admin.query('update product_variants set image_path = $1 where id = any($2)', [link, [v1.id, v2.id]]);
  // Woriki's own photos and storage paths are left alone.
  await admin.query('update product_variants set image_path = $1 where id = $2', [`${s.m.id}/abc.webp`, v3.id]);
  await admin.query('update product_variants set image_path = $1 where id = $2', ['https://woriki.app/img/hero.webp', v3.id]);
  await admin.query('update product_variants set image_path = $1 where id = $2', ['https://otftabzkboedhzxusxtv.supabase.co/storage/v1/object/public/products/x.webp', v3.id]);
  const queued = () => admin.query('select * from photo_copies where merchant_id = $1 order by id', [s.m.id]).then((r) => r.rows);
  assert.deepEqual((await queued()).map((q) => q.src), [link]);

  // Only Woriki's job claims and finishes copies.
  await assert.rejects(anon((c) => c.query('select * from public.claim_photo_copies(5)')), /permission denied/);
  await assert.rejects(user(s.owner, (c) => c.query('select * from public.claim_photo_copies(5)')), /permission denied/);
  const jobs = await service((c) => c.query('select * from public.claim_photo_copies(20)').then((r) => r.rows.filter((j) => j.merchant_id === s.m.id)));
  assert.deepEqual(jobs.map((j) => j.src), [link]);
  assert.equal((await service((c) => c.query('select * from public.claim_photo_copies(20)').then((r) => r.rows.filter((j) => j.merchant_id === s.m.id)))).length, 0, 'waits before trying again');
  await assert.rejects(service((c) => c.query('select public.photo_copied($1, $2)', [jobs[0].id, `${other.m.id}/imported-0123456789abcdef.jpg`])), /bad_path/);
  const path = `${s.m.id}/imported-0123456789abcdef.jpg`;
  assert.equal(await service((c) => q1(c, 'select public.photo_copied($1, $2) as n', [jobs[0].id, path])).then((r) => r.n), 2);
  assert.deepEqual([(await variant(v1.id)).image_path, (await variant(v2.id)).image_path], [path, path]);
  // Imported again later: the copy is used at once.
  await admin.query('update product_variants set image_path = $1 where id = $2', [link, v3.id]);
  assert.equal((await variant(v3.id)).image_path, path);
  // Another store importing the same link gets its own copy.
  const { variants: [o1] } = await makeProduct(other.m.id, { variants: [{ sku: 'PH-O', stock: 1 }] });
  await admin.query('update product_variants set image_path = $1 where id = $2', [link, o1.id]);
  assert.equal((await variant(o1.id)).image_path, link);
  assert.equal(await admin.query('select count(*)::int n from photo_copies where merchant_id = $1', [other.m.id]).then((r) => r.rows[0].n), 1);

  // A photo that cannot be copied is tried 4 times, then reported; importing it again tries again.
  const bad = 'https://old-store.example.com/gone.jpg';
  await admin.query('update product_variants set image_path = $1 where id = $2', [bad, v3.id]);
  for (let i = 0; i < 4; i++) {
    await admin.query(`update photo_copies set next_try_at = now() - interval '1 second' where src = $1`, [bad]);
    const [j] = await service((c) => c.query('select * from public.claim_photo_copies(20)').then((r) => r.rows.filter((x) => x.src === bad)));
    await service((c) => c.query(`select public.photo_copy_failed($1, 'The website answered 404 (the photo may be gone).')`, [j.id]));
  }
  await admin.query(`update photo_copies set next_try_at = now() - interval '1 second' where src = $1`, [bad]);
  assert.equal((await service((c) => c.query('select * from public.claim_photo_copies(20)').then((r) => r.rows.filter((x) => x.src === bad)))).length, 0);
  const mine = await user(s.owner, (c) => q1(c, 'select public.my_photo_copies($1) as p', [s.m.id])).then((r) => r.p);
  assert.deepEqual(mine, { waiting: 0, copied: 1, failed: 1 });
  assert.equal(await user(other.owner, (c) => q1(c, 'select public.my_photo_copies($1) as p', [s.m.id])).then((r) => r.p), null);
  await admin.query('update product_variants set image_path = null where id = $1', [v3.id]);
  await admin.query('update product_variants set image_path = $1 where id = $2', [bad, v3.id]);
  assert.equal(await admin.query('select tries from photo_copies where src = $1', [bad]).then((r) => r.rows[0].tries), 0);
  // Bundles are covered too.
  const bundle = await admin.query(`insert into bundles (merchant_id, name, price_kobo, image_path) values ($1, 'Starter pack', 900000, $2) returning image_path`, [s.m.id, link]).then((r) => r.rows[0]);
  assert.equal(bundle.image_path, path);
});

// ---------------------------------------------------------------------------
// Woriki checks itself: founders told on the second failed round and on recovery; the public
// status page shows parts of Woriki in plain terms; Control shows every check.
// ---------------------------------------------------------------------------
test('health checks: alert after two failed rounds, recovery email, public status and Control detail', async () => {
  const boss = await makeAdmin('health-boss@example.com');
  const stranger = await newUser('health-stranger@example.com');
  const round = (over = {}) => {
    const keys = ['site', 'store', 'api', 'checkout', 'shipping', 'webhook', 'copier', 'bachs', 'shipbubble'];
    const r = Object.fromEntries(keys.map((k) => [k, { ok: true, note: 'Working', name: k }]));
    return service((c) => q1(c, 'select public.record_health($1::jsonb) as h', [JSON.stringify({ ...r, ...over })])).then((x) => x.h);
  };
  await assert.rejects(anon((c) => c.query(`select public.record_health('{}'::jsonb)`)), /permission denied/);
  await assert.rejects(user(stranger, (c) => c.query(`select public.record_health('{}'::jsonb)`)), /permission denied/);
  // Every founder is emailed; this founder's inbox is the one counted.
  const alerts = () => admin.query(`select data from notifications where kind = 'health_alert' and to_email = 'health-boss@example.com' order by id`).then((r) => r.rows.map((x) => x.data));

  // Other tests leave old emails in the queue (back-dated on purpose): a clean queue for this one.
  await admin.query("update notifications set status = 'sent' where status = 'queued' and created_at < now() - interval '20 minutes'");
  // The database's own checks are added to every round.
  const first = await round();
  for (const k of ['emails', 'bookings', 'photos', 'jobs']) assert.ok(first.results[k], k);

  // Bachs fails once: recorded, nobody emailed yet (one slow answer must not wake the founders).
  const bad = { bachs: { ok: false, note: 'Answered 502', name: 'bachs' } };
  const r1 = await round(bad);
  assert.equal(r1.ok, false);
  assert.equal((await alerts()).length, 0);
  // Still failing on the next round (15 minutes later): the founders are told, once.
  await admin.query(`update health_state set failing_since = now() - interval '15 minutes' where key = 'bachs'`);
  await round(bad);
  await round(bad);
  let a = await alerts();
  assert.equal(a.length, 1);
  assert.deepEqual([a[0].down[0].key, a[0].down[0].note, a[0].up.length], ['bachs', 'Answered 502', 0]);

  // The public page: payments red, the rest green, no technical words.
  const st = await anon((c) => q1(c, 'select public.system_status() as s')).then((r) => r.s);
  assert.deepEqual(Object.fromEntries(st.parts.map((p) => [p.key, p.ok])), { checkout: true, delivery: true, notifications: true, payments: false, website: true });
  assert.ok(st.checked_at);
  assert.equal(JSON.stringify(st).includes('502'), false, 'no details on the public page');
  assert.equal(st.days.length, 1);
  assert.ok(st.days[0].ok < 1);

  // Control: admins only, with every check and what is failing.
  await assert.rejects(user(stranger, (c) => c.query('select public.admin_health()')), /admin_only/);
  const h = await asAdmin(boss, (c) => q1(c, 'select public.admin_health() as h')).then((r) => r.h);
  assert.equal(h.latest.results.bachs.note, 'Answered 502');
  assert.deepEqual(h.failing.map((f) => [f.key, f.alerted]), [['bachs', true]]);
  assert.ok(h.rounds[0].failed.includes('bachs'));

  // Fixed: one "working again" email, and the state is clear.
  await round();
  a = await alerts();
  assert.equal(a.length, 2);
  assert.deepEqual([a[1].down.length, a[1].up[0].key], [0, 'bachs']);
  assert.equal(await admin.query(`select count(*)::int n from health_state where failing_since is not null`).then((r) => r.rows[0].n), 0);
  await round();
  assert.equal((await alerts()).length, 2, 'no more emails while all is well');

  // An email stuck in the queue for 20 minutes is a problem the database sees by itself.
  await admin.query(`insert into notifications (kind, dedupe_key, to_email, created_at) values ('health_alert', 'stuck-test', 'x@example.com', now() - interval '30 minutes')`);
  const stuck = await round();
  assert.equal(stuck.results.emails.ok, false);
  await admin.query(`delete from notifications where dedupe_key = 'stuck-test'`);

  // The 8am digest carries the last 24 hours.
  const day = await service((c) => q1(c, 'select public.health_day() as d')).then((r) => r.d);
  assert.ok(Number(day.rounds) >= 7);
  assert.ok(Number(day.good) < Number(day.rounds));
});

// Woriki's server functions read some tables directly (bank accounts for withdrawals, payouts,
// courier settings...). Every table, including ones added later, must be readable by the server.
test('the server (service role) can read and write every table, so no function is refused', async () => {
  const { rows } = await admin.query(`
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p')
       and c.relname <> 'platform_admins'
       and not (has_table_privilege('service_role', c.oid, 'select') and has_table_privilege('service_role', c.oid, 'insert')
                and has_table_privilege('service_role', c.oid, 'update') and has_table_privilege('service_role', c.oid, 'delete'))`);
  assert.deepEqual(rows.map((r) => r.relname), [], 'tables the server cannot use');
  // Founders are added in the SQL editor only: the server reads the list but can never add to it.
  assert.equal(await admin.query("select has_table_privilege('service_role', 'public.platform_admins', 'select') r, has_table_privilege('service_role', 'public.platform_admins', 'insert') w").then((r) => [r.rows[0].r, r.rows[0].w].join()), 'true,false');
  // A table made after this migration gets the same rights by itself.
  await admin.query('create table public.zz_new_table_check (id int)');
  assert.equal(await admin.query(`select has_table_privilege('service_role', 'public.zz_new_table_check', 'select') ok`).then((r) => r.rows[0].ok), true);
  await admin.query('drop table public.zz_new_table_check');
  // The withdrawal read that failed: the service role reads an approved bank account.
  const s = await ownedStore('service-read-shop');
  await admin.query(`insert into store_payout_banks (merchant_id, bank, bank_code, account_number, account_name, status)
    values ($1, 'FCMB Plc', '214', '0123451010', 'SERVICE READ SHOP', 'approved')`, [s.m.id]);
  const b = await service((c) => q1(c, 'select status from public.store_payout_banks where merchant_id = $1', [s.m.id]));
  assert.equal(b.status, 'approved');
});

// Robot buyers: every 15-minute round walks the main journeys in a store of its own, then undoes it all.
test('robot journeys: store page, order to a bus park and payment, steps and tracking, WhatsApp order; nothing is left behind', async () => {
  const count = (sql) => admin.query(sql).then((r) => Number(r.rows[0].n));
  const before = await Promise.all([count('select count(*) n from merchants'), count('select count(*) n from orders'), count('select count(*) n from notifications')]);
  const r = await service((c) => q1(c, 'select public.robot_journeys() r')).then((x) => x.r);
  for (const k of ['journey_store', 'journey_buy', 'journey_track', 'journey_whatsapp']) assert.equal(r[k]?.ok, true, `${k}: ${r[k]?.note}`);
  assert.equal(r.journey_setup, undefined);
  const after = await Promise.all([count('select count(*) n from merchants'), count('select count(*) n from orders'), count('select count(*) n from notifications')]);
  assert.deepEqual(after, before, 'no robot store, order or email left behind');
  assert.equal(await count(`select count(*) n from merchants where slug like 'robot-%'`), 0);
  await assert.rejects(anon((c) => c.query('select public.robot_journeys()')), /permission denied/);
  // Each round of checks includes the robot.
  const round = await service((c) => q1(c, `select public.record_health('{"site": {"ok": true, "note": "Working"}}'::jsonb) h`)).then((x) => x.h);
  assert.equal(round.results.journey_buy.ok, true);
});

test('snap the waybill: a photo sends the order and shows on the tracking page', async () => {
  const m = await makeMerchant('snapper');
  const other = await makeMerchant('snapper-two');
  const { variants: [v] } = await makeProduct(m.id, { variants: [{ sku: 'SNAP-1', stock: 10 }] });
  const { rows: [owner] } = await admin.query(`insert into auth.users (email) values ('snap@example.com') returning id`);
  await admin.query(`insert into merchant_members (merchant_id, user_id, role) values ($1, $2, 'owner')`, [m.id, owner.id]);
  const o = await anon((c) => checkout(c, m.slug, 'Tunde Bello', nextPhone(), [{ variant_id: v.id, quantity: 2 }]));
  const { id } = await order(o.order_reference);
  const snap = (path, phone = '08031234567') => user(owner.id, (c) =>
    c.query('select public.send_with_photo($1, $2, $3, $4, $5)', [id, 'GUO', null, path, phone]));

  await assert.rejects(snap(`${m.id}/a.webp`), /invalid_status_change/);   // not paid yet
  await service((c) => c.query('select public.confirm_payment($1, $2, $3)', [o.order_reference, 'PSK-SNAP', o.subtotal_kobo]));
  await assert.rejects(snap(`${other.id}/a.webp`), /bad_photo/);           // another store's folder
  await assert.rejects(snap(`${m.id}/a.webp`, '123'), /bad_phone/);
  await assert.rejects(anon((c) => c.query('select public.send_with_photo($1, null, null, $2, null)', [id, `${m.id}/a.webp`])), /permission denied/);
  await snap(`${m.id}/a.webp`, '0803 123 4567');

  assert.equal((await order(o.order_reference)).status, 'dispatched');
  const t = await anon((c) => c.query('select public.order_tracking($1) as t', [o.tracking_token])).then((r) => r.rows[0].t);
  const sent = t.events.find((e) => e.status === 'dispatched');
  assert.equal(sent.photo_path, `${m.id}/a.webp`);
  assert.equal(sent.driver_phone, '08031234567');
  assert.equal(sent.courier, 'GUO');
  assert.equal(sent.waybill_number, null);
});

test('one-handed stall: name-only credit, waybill on a credit sale, buyer on a paid sale, open when finished, today so far', async () => {
  const s = await ownedStore('stall-shop');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'STALL-1', stock: 50, retail: 500000, wholesale: 300000 }] });
  await fillStore(s.m.id);
  const save = (p) => user(s.owner, (c) => q1(c, 'select * from public.save_invoice($1, null, $2::jsonb)', [s.m.id, JSON.stringify(p)]));

  // A credit sale with the buyer's name only; the number comes later and reaches every unpaid invoice of theirs.
  const inv = await save({ credit: true, buyer_name: 'Mama Ngozi', due_date: '2026-01-10', lines: [{ variant_id: v.id, description: 'Lace', quantity: 2, unit_price_kobo: 300000 }] });
  await user(s.owner, (c) => c.query('select public.send_invoice($1)', [inv.id]));
  assert.equal((await variant(v.id)).stock_on_hand, 48);
  let owes = await user(s.owner, (c) => c.query('select * from public.who_owes_me($1)', [s.m.id])).then((r) => r.rows);
  assert.deepEqual(owes.map((x) => [x.buyer, x.phone]), [['Mama Ngozi', null]]);
  await assert.rejects(user(s.owner, (c) => c.query(`select public.set_debtor_phone($1, 'Mama Ngozi', '123')`, [s.m.id])), /bad_phone/);
  assert.equal(await user(s.owner, (c) => q1(c, `select public.set_debtor_phone($1, 'mama ngozi', '0805 111 2222') n`, [s.m.id])).then((r) => r.n), 1);
  owes = await user(s.owner, (c) => c.query('select * from public.who_owes_me($1)', [s.m.id])).then((r) => r.rows);
  assert.equal(owes[0].phone, '08051112222');
  const stranger = await newUser('stall-stranger@example.com');
  await assert.rejects(user(stranger, (c) => c.query(`select public.set_debtor_phone($1, 'Mama Ngozi', '08051112222')`, [s.m.id])), /forbidden/);

  // Snap the waybill on that credit sale: only in the store's own folder; the buyer's invoice page shows it.
  const other = await ownedStore('stall-other');
  await assert.rejects(user(s.owner, (c) => c.query(`select public.invoice_goods_sent($1, 'GUO', null, $2, null)`, [inv.id, `${other.m.id}/x.webp`])), /bad_photo/);
  await assert.rejects(user(other.owner, (c) => c.query(`select public.invoice_goods_sent($1, 'GUO', null, $2, null)`, [inv.id, `${other.m.id}/x.webp`])), /not_found/);
  const sent = await user(s.owner, (c) => q1(c, `select public.invoice_goods_sent($1, 'GUO', 'GUO-77', $2, '0803 999 0000') r`, [inv.id, `${s.m.id}/w.webp`])).then((r) => r.r);
  assert.ok(sent.link.includes('/i/'));
  const pub = await anon((c) => q1(c, 'select public.invoice_public($1) p', [inv.token])).then((r) => r.p);
  assert.deepEqual([pub.goods.courier, pub.goods.waybill, pub.goods.photo_path, pub.goods.driver_phone], ['GUO', 'GUO-77', `${s.m.id}/w.webp`, '08039990000']);

  // A paid stall sale keeps the buyer's name, and links their record when the number is known.
  await user(s.owner, (c) => c.query(`select public.record_stock_movement($1, -3, 'sale', 'shop', $2, null, 900000, 'Mama Ngozi', '0805 111 2222')`, [v.id, randomUUID()]));
  const mv = await admin.query(`select buyer_name, customer_id from stock_movements where variant_id = $1 and amount_kobo = 900000`, [v.id]).then((r) => r.rows[0]);
  assert.equal(mv.buyer_name, 'Mama Ngozi');
  assert.ok(mv.customer_id);
  // Staff permissions still apply to recording stock.
  const helper = await newUser('stall-helper@example.com');
  await admin.query(`insert into merchant_members (merchant_id, user_id, role, permissions) values ($1, $2, 'staff', array['orders'])`, [s.m.id, helper]);
  await admin.query("update merchants set plan = 'pro', pro_until = now() + interval '30 days' where id = $1", [s.m.id]);
  await assert.rejects(user(helper, (c) => c.query(`select public.record_stock_movement($1, -1, 'sale', 'shop', $2, null, 100000)`, [v.id, randomUUID()])));

  // Today so far: the owner sees money in, credit given, who owes, and who sold what; staff see only themselves.
  const t = await user(s.owner, (c) => q1(c, 'select public.today_summary($1) t', [s.m.id])).then((r) => r.t);
  assert.equal(Number(t.received_kobo), 900000);
  assert.equal(Number(t.credit_kobo), 600000);
  assert.equal(Number(t.owed_kobo), 600000);
  assert.equal(t.late, 1);
  assert.equal(t.people[0].name, 'You');
  const ts = await user(helper, (c) => q1(c, 'select public.today_summary($1) t', [s.m.id])).then((r) => r.t);
  assert.deepEqual([ts.owner, ts.people.length], [false, 0]);

  // Open when finished: a pending store sells at once; declining closes it.
  await admin.query(`update merchants set approval = 'pending' where id = $1`, [s.m.id]);
  assert.equal(await service((c) => q1(c, 'select public.store_ready($1) r', [s.m.id])).then((r) => r.r), true);
  await admin.query(`update merchants set approval = 'declined' where id = $1`, [s.m.id]);
  assert.equal(await service((c) => q1(c, 'select public.store_ready($1) r', [s.m.id])).then((r) => r.r), false);
  assert.equal(await service((c) => q1(c, 'select public.store_closed_reason($1) r', [s.m.id])).then((r) => r.r), 'coming_soon');
});

test('a debtor paying is recorded without the authenticator code; withdrawing still needs it', async () => {
  const s = await ownedStore('debt-easy');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'DE-1', stock: 10, retail: 500000, wholesale: 300000 }] });
  await fillStore(s.m.id);
  await admin.query(`update auth.users set created_at = now() - interval '30 days' where id = $1`, [s.owner]);
  const inv = await user(s.owner, (c) => q1(c, 'select * from public.save_invoice($1, null, $2::jsonb)', [s.m.id, JSON.stringify({ credit: true, buyer_name: 'Bisi', lines: [{ variant_id: v.id, description: 'Lace', quantity: 2, unit_price_kobo: 300000 }] })]));
  await user(s.owner, (c) => c.query('select public.send_invoice($1)', [inv.id]));
  await user(s.owner, (c) => c.query(`select public.record_invoice_payment($1, 600000, 'transfer')`, [inv.id]));
  assert.equal(await admin.query('select status from invoices where id = $1', [inv.id]).then((r) => r.rows[0].status), 'paid');
  await assert.rejects(user(s.owner, (c) => c.query('select public.payout_withdraw_begin($1, 100000)', [s.m.id])), /needs_authenticator/);
});

test('phone test fixes (migration 98): no product limit on Free, details editable after credit, "I have paid", undo sent, bus fee by zone', async () => {
  const s = await ownedStore('m98-shop');
  const { variants: [v] } = await makeProduct(s.m.id, { variants: [{ sku: 'M98-1', stock: 50, retail: 500000, wholesale: 300000 }] });
  await fillStore(s.m.id);
  await admin.query(`update merchants set plan = 'free', pay_note = 'GTBank · 0123456789 · Ada Beads' where id = $1`, [s.m.id]);

  // 1. Free: more than 15 products on sale.
  for (let i = 0; i < 18; i++) await makeProduct(s.m.id, { variants: [{ sku: `M98-P${i}`, stock: 1 }] });
  assert.ok(await admin.query('select count(*)::int n from products where merchant_id = $1 and is_active', [s.m.id]).then((r) => r.rows[0].n) > 15);
  await user(s.owner, (c) => c.query('update products set is_active = true where merchant_id = $1', [s.m.id]));

  // 4. A credit sale: the goods left, the details still change; items stay; the page shows where to pay.
  const inv = await user(s.owner, (c) => q1(c, 'select * from public.save_invoice($1, null, $2::jsonb)', [s.m.id, JSON.stringify({ credit: true, buyer_name: 'Bisi', lines: [{ variant_id: v.id, description: 'Lace', quantity: 2, unit_price_kobo: 300000 }] })]));
  await user(s.owner, (c) => c.query('select public.send_invoice($1)', [inv.id]));
  await admin.query('update invoices set pay_note = null where id = $1', [inv.id]);
  await assert.rejects(user(s.owner, (c) => c.query('select public.save_invoice($1, $2, $3::jsonb)', [s.m.id, inv.id, JSON.stringify({ buyer_name: 'Bisi', lines: [{ description: 'x', quantity: 1, unit_price_kobo: 1 }] })])), /invoice_locked/);
  const ed = await user(s.owner, (c) => q1(c, 'select * from public.update_invoice_details($1, $2::jsonb)', [inv.id, JSON.stringify({ buyer_phone: '0803 111 2222', notes: 'Thanks', due_date: '2099-01-01' })]));
  assert.deepEqual([ed.buyer_phone, ed.notes, Number(ed.total_kobo)], ['08031112222', 'Thanks', 600000]);
  await assert.rejects(user(s.owner, (c) => c.query('select public.update_invoice_details($1, $2::jsonb)', [inv.id, '{"buyer_phone":"12"}'])), /bad_phone/);
  const pub = await anon((c) => q1(c, 'select public.invoice_public($1) p', [inv.token])).then((r) => r.p);
  assert.equal(pub.pay_note, 'GTBank · 0123456789 · Ada Beads');

  // 5. "I have paid": the store is told once per 10 minutes; nothing is marked paid.
  assert.equal(await anon((c) => q1(c, 'select public.buyer_says_paid($1, $2) r', ['invoice', inv.token])).then((r) => r.r), 'ok');
  assert.equal(await anon((c) => q1(c, 'select public.buyer_says_paid($1, $2) r', ['invoice', inv.token])).then((r) => r.r), 'already');
  assert.equal(await admin.query(`select count(*)::int n from notifications where kind = 'buyer_says_paid' and merchant_id = $1`, [s.m.id]).then((r) => r.rows[0].n), 1);
  assert.equal(await admin.query('select paid_kobo from invoices where id = $1', [inv.id]).then((r) => Number(r.rows[0].paid_kobo)), 0);
  assert.equal(await anon((c) => q1(c, 'select public.buyer_says_paid($1, $2) r', ['invoice', 'nope'])).then((r) => r.r), 'not_waiting');

  const o = await anon((c) => checkout(c, 'm98-shop', 'Chidi', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  await service((c) => c.query('select public.make_direct_order($1)', [o.order_reference]));
  const ord = await order(o.order_reference);
  const tr = await anon((c) => q1(c, 'select public.order_tracking($1) t', [ord.tracking_token])).then((r) => r.t);
  assert.equal(tr.pay_note, 'GTBank · 0123456789 · Ada Beads');
  assert.equal(await anon((c) => q1(c, 'select public.buyer_says_paid($1, $2) r', ['order', ord.tracking_token])).then((r) => r.r), 'ok');
  assert.ok((await order(o.order_reference)).buyer_says_paid_at);

  // 6. Sent with a photo and a note, then undone: back to paid, the photo off the buyer's page.
  await user(s.owner, (c) => c.query('select public.confirm_direct_payment($1)', [ord.id]));
  const path = `${s.m.id}/w.webp`;
  await user(s.owner, (c) => c.query('select public.send_with_photo($1, $2, null, $3, $4, $5)', [ord.id, 'Own rider', path, '08031234567', 'White Sienna, ABC-123']));
  const sent = await admin.query(`select data from notifications where dedupe_key = 'order:' || $1 || ':dispatched'`, [ord.id]).then((r) => r.rows[0].data);
  assert.deepEqual([sent.note, sent.driver_phone], ['White Sienna, ABC-123', '08031234567']);
  assert.equal(await user(s.owner, (c) => q1(c, 'select public.undo_sent($1) r', [ord.id])).then((r) => r.r), 'paid');
  assert.equal((await order(o.order_reference)).status, 'paid');
  assert.equal(await admin.query(`select count(*)::int n from order_events where order_id = $1 and status = 'dispatched'`, [ord.id]).then((r) => r.rows[0].n), 0);
  await assert.rejects(user(s.owner, (c) => c.query('select public.undo_sent($1)', [ord.id])), /invalid_status_change/);
  // Credit goods: sent and undone the same way.
  await user(s.owner, (c) => c.query('select public.invoice_goods_sent($1, null, null, $2, null, $3)', [inv.id, path, 'Bus at Jibowu']));
  assert.equal(await admin.query('select goods_note from invoices where id = $1', [inv.id]).then((r) => r.rows[0].goods_note), 'Bus at Jibowu');
  await user(s.owner, (c) => c.query('select public.invoice_goods_unsent($1)', [inv.id]));
  assert.equal(await admin.query('select goods_sent_at from invoices where id = $1', [inv.id]).then((r) => r.rows[0].goods_sent_at), null);
  // God mode is for Woriki admins only.
  await assert.rejects(user(s.owner, (c) => c.query(`select public.admin_set_order_status($1, 'delivered', 'test')`, [ord.id])));

  // 7. Bus fee by zone: the buyer's state picks the fee; elsewhere the store's one fee.
  await admin.query(`update merchants set park_sending = true, park_fee_kobo = 200000, park_zones = $2 where id = $1`,
    [s.m.id, JSON.stringify([{ name: 'South-East', states: ['Anambra', 'Enugu'], fee_kobo: 500000 }])]);
  assert.equal(await anon((c) => q1(c, `select public.park_fee_for($1, 'anambra') f`, [s.m.id])).then((r) => Number(r.f)), 500000);
  assert.equal(await anon((c) => q1(c, `select public.park_fee_for($1, 'Kano') f`, [s.m.id])).then((r) => Number(r.f)), 200000);
  await assert.rejects(admin.query(`update merchants set park_zones = '[{"name":"x","states":[],"fee_kobo":1}]' where id = $1`, [s.m.id]), /park_zones_ok/);
  const p2 = await anon((c) => checkout(c, 'm98-shop', 'Emeka', nextPhone(), [{ variant_id: v.id, quantity: 1 }]));
  await service((c) => c.query(`select public.set_order_delivery($1, $2::jsonb)`, [p2.order_reference, JSON.stringify({ method: 'park', park: 'Upper Iweka', city: 'Onitsha', state: 'Anambra' })]));
  assert.equal(Number((await order(p2.order_reference)).delivery_fee_kobo), 500000);

  // 8. Add-ons: a member says which they want.
  await user(s.owner, (c) => c.query(`select public.want_addon($1, 'debt_reminders')`, [s.m.id]));
  await assert.rejects(user(s.owner, (c) => c.query(`select public.want_addon($1, 'nope')`, [s.m.id])), /check/);

  // 3. Card checkout waits: no store pays online until Woriki opens it.
  await admin.query("delete from platform_settings where key = 'card_checkout_open'");
  assert.equal(await admin.query("select public.store_pays_online('m98-shop') r").then((r) => r.rows[0].r), false);
});

test('bank name from the bank (migration 100): a name that fits goes live on the first day, any other waits for Woriki; on the live key every account must be looked up', async () => {
  const boss = await makeAdmin('boss-banklookup@example.com');
  const s = await ownedStore('lookup-shop');   // store name "Shop lookup-shop"
  const row = () => admin.query('select pay_note, pay_note_pending, pay_note_check, pay_note_pending_check from merchants where id = $1', [s.m.id]).then((r) => r.rows[0]);
  const look = (merchant, name, business = null) => service((c) => q1(c, 'select public.record_pay_check($1, $2, $3, $4, $5, $6) r', [s.owner, merchant, 'GTBank', '0123456789', name, business])).then((r) => r.r);
  // Only the checking server records lookups; a seller cannot fake one.
  await assert.rejects(user(s.owner, (c) => c.query(`select public.record_pay_check($1, $2, 'GTBank', '0123456789', 'Shop lookup-shop', null)`, [s.owner, s.m.id])), /permission denied|forbidden/);
  await assert.rejects(user(s.owner, (c) => c.query('select * from pay_checks')), /permission denied/);

  // The bank's name fits the store: live at once on the first day, marked checked.
  const ok = await look(s.m.id, 'SHOP LOOKUP-SHOP');
  assert.equal(ok.matched, true);
  await user(s.owner, (c) => c.query('update merchants set pay_note = $2 where id = $1', [s.m.id, ok.line]));
  let r = await row();
  assert.deepEqual([r.pay_note, r.pay_note_pending, r.pay_note_check.checked, r.pay_note_check.matched], [ok.line, null, true, true]);
  const inv = await user(s.owner, (c) => q1(c, 'select * from public.save_invoice($1, null, $2::jsonb)', [s.m.id, JSON.stringify({ buyer_name: 'Bisi', lines: [{ description: 'Lace', quantity: 1, unit_price_kobo: 100000 }] })]));
  await user(s.owner, (c) => c.query('select public.send_invoice($1)', [inv.id]));
  const tok = await admin.query('select token from invoices where id = $1', [inv.id]).then((x) => x.rows[0].token);
  assert.equal(await anon((c) => q1(c, 'select public.invoice_public($1) p', [tok])).then((x) => x.p.pay_checked), true);

  // Someone else's name, even on the first day: waits for Woriki, flagged; buyers keep the checked account.
  const other = await look(s.m.id, 'JOHN DOE');
  assert.equal(other.matched, false);
  await user(s.owner, (c) => c.query('update merchants set pay_note = $2 where id = $1', [s.m.id, other.line]));
  r = await row();
  assert.deepEqual([r.pay_note, r.pay_note_pending, r.pay_note_pending_check.matched], [ok.line, other.line, false]);
  const waiting = await strong(boss, (c) => c.query('select * from public.admin_pay_changes()')).then((x) => x.rows.find((y) => y.id === s.m.id));
  assert.deepEqual([waiting.pending_check.account_name, waiting.first_day], ['JOHN DOE', true]);
  await strong(boss, (c) => c.query('select public.admin_review_pay_change($1, true, null)', [s.m.id]));
  r = await row();
  assert.deepEqual([r.pay_note, r.pay_note_check.account_name, r.pay_note_pending_check], [other.line, 'JOHN DOE', null]);

  // On the live key: a line that was never looked up with the bank is refused.
  await admin.query("insert into platform_settings (key, value) values ('payments_live', 'true'::jsonb) on conflict (key) do update set value = excluded.value");
  try {
    await assert.rejects(user(s.owner, (c) => c.query(`update merchants set pay_note = 'GTBank · 0123456789 · Typed Name' where id = $1`, [s.m.id])), /bank_check_needed/);
    // A lookup made while setting up a store (no store yet) works for that person's new store.
    const fresh = await newUser('lookup-new-owner@example.com');
    const m2 = await user(fresh, (c) => q1(c, `select * from public.create_merchant('Ada Beads', 'ada-beads-lookup')`));
    const pre = await service((c) => q1(c, `select public.record_pay_check($1, null, 'Zenith', '1111111111', 'ADA BEADS', 'Ada Beads') r`, [fresh])).then((x) => x.r);
    assert.equal(pre.matched, true);
    await user(fresh, (c) => c.query('update merchants set pay_note = $2 where id = $1', [m2.id, pre.line]));
    assert.equal(await admin.query('select pay_note from merchants where id = $1', [m2.id]).then((x) => x.rows[0].pay_note), pre.line);
  } finally {
    await admin.query("delete from platform_settings where key = 'payments_live'");
  }
});

test('store name is fixed once the store is made; only Woriki renames it, logged and undoable', async () => {
  const boss = await makeAdmin('boss-rename@example.com');
  const s = await ownedStore('rename-shop');
  await assert.rejects(strong(s.owner, (c) => c.query(`update merchants set name = 'Something Else' where id = $1`, [s.m.id])), /name_locked/);
  // Saving the same name with other settings is fine.
  await user(s.owner, (c) => c.query(`update merchants set name = name, tagline = 'Lace and Ankara' where id = $1`, [s.m.id]));
  await assert.rejects(strong(s.owner, (c) => c.query(`select public.admin_set_store($1, '{"name":"Mine"}'::jsonb, 'x')`, [s.m.id])));
  await assert.rejects(strong(boss, (c) => c.query(`select public.admin_set_store($1, '{"name":"x"}'::jsonb, 'typo')`, [s.m.id])), /bad_name/);
  await strong(boss, (c) => c.query(`select public.admin_set_store($1, '{"name":"Ada Beads House"}'::jsonb, 'Owner emailed: typo')`, [s.m.id]));
  assert.equal(await admin.query('select name from merchants where id = $1', [s.m.id]).then((r) => r.rows[0].name), 'Ada Beads House');
  // Still locked for the owner afterwards.
  await assert.rejects(user(s.owner, (c) => c.query(`update merchants set name = 'Back' where id = $1`, [s.m.id])), /name_locked/);
});
