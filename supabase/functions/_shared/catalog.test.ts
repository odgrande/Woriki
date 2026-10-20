import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalogCsv, FEED_HEADER } from './catalog.ts';

const base = { product_id: 'p1', product_name: 'Twisted hoops', description: 'Gold, "18k" look, light', variant_id: 'v1',
  sku: 'HOOP-GOLD', label: 'Gold', options: { colour: 'Gold' }, image_path: 'm/1.webp', retail_price_kobo: 450050, available: 4 };
const opts = { site: 'https://woriki.pages.dev/', slug: 'ada', brand: 'Ada Beads', photo: (p: string) => `https://cdn/${p}`, logo: null };

test('one row per variant in Meta catalogue format', () => {
  const [head, row] = catalogCsv([base], opts).trim().split('\n');
  assert.equal(head, FEED_HEADER.join(','));
  assert.equal(row, 'HOOP-GOLD,p1,Twisted hoops · Gold,"Gold, ""18k"" look, light",in stock,new,4500.50 NGN,https://woriki.pages.dev/s/ada/p/p1,https://cdn/m/1.webp,Ada Beads,Gold,,4');
});

test('sold out shows as out of stock; no picture falls back to the logo or is skipped', () => {
  const out = catalogCsv([{ ...base, available: 0 }, { ...base, sku: 'NOPIC', image_path: null }], opts).trim().split('\n');
  assert.equal(out.length, 2);
  assert.match(out[1], /out of stock/);
  const withLogo = catalogCsv([{ ...base, image_path: null }], { ...opts, logo: 'https://cdn/logo.png' });
  assert.match(withLogo, /https:\/\/cdn\/logo\.png/);
});
