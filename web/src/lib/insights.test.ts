import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailySales, tierSplit, topProducts, weekOnWeek } from './insights.ts';

const now = new Date('2026-10-21T10:00:00Z'); // 11:00 in Lagos
const item = (name: string, quantity: number, price: number, tier = 'retail') =>
  ({ quantity, unit_price_kobo: price, price_tier: tier, product_variants: { products: { name } } });
const o = (created: string, status: string, items: ReturnType<typeof item>[]) =>
  ({ created_at: created, status, channel: 'web', subtotal_kobo: items.reduce((s, i) => s + i.quantity * i.unit_price_kobo, 0), order_items: items });

const orders = [
  o('2026-10-21T08:00:00Z', 'paid', [item('Hoops', 2, 450000)]),
  o('2026-10-20T23:30:00Z', 'delivered', [item('Hoops', 12, 300000, 'wholesale')]), // 00:30 on the 21st in Lagos
  o('2026-10-20T10:00:00Z', 'packaged', [item('Beads', 1, 1250000)]),
  o('2026-10-19T10:00:00Z', 'pending_payment', [item('Beads', 5, 1250000)]), // not paid: ignored
  o('2026-10-10T10:00:00Z', 'delivered', [item('Anklet', 3, 200000)]),
  o('2026-09-01T10:00:00Z', 'delivered', [item('Old', 99, 100)]), // too old for 30 days
];

test('daily sales use Lagos days, count only paid orders and fill empty days', () => {
  const d = dailySales(orders, 14, now);
  assert.equal(d.length, 14);
  assert.equal(d[13].label, '21 Oct');
  assert.equal(d[13].kobo, 900000 + 3600000);
  assert.equal(d[13].orders, 2);
  assert.equal(d[12].kobo, 1250000);
  assert.equal(d[11].kobo, 0); // the unpaid order on the 19th
  assert.equal(d[2].kobo, 600000); // 10 Oct
});

test('wholesale vs retail split and best sellers over 30 days', () => {
  assert.deepEqual(tierSplit(orders, 30, now), { wholesale: 3600000, retail: 900000 + 1250000 + 600000 });
  const top = topProducts(orders, 5, 30, now);
  assert.deepEqual(top.map((t) => [t.name, t.pieces]), [['Hoops', 14], ['Anklet', 3], ['Beads', 1]]);
});

test('this week vs last week', () => {
  const w = weekOnWeek(orders, now);
  assert.equal(w.thisWeek, 900000 + 3600000 + 1250000);
  assert.equal(w.lastWeek, 600000);
});

test('orders by channel', async () => {
  const { channelSplit } = await import('./insights.ts');
  const list = [...orders, { ...orders[0], channel: 'whatsapp' }];
  const c = channelSplit(list, 30, now);
  assert.equal(c.whatsapp.orders, 1);
  assert.equal(c.web.orders, 4);
});
