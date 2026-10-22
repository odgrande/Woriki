import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dominant, fromFileName, nearestName, toHex, type RGB } from './colour.ts';

test('colour names a buyer would use', () => {
  assert.equal(nearestName([215, 178, 60]), 'Gold');
  assert.equal(nearestName([50, 180, 165]), 'Turquoise');
  assert.equal(nearestName([10, 10, 10]), 'Black');
  assert.equal(nearestName([190, 190, 195]), 'Silver');
  assert.equal(nearestName([25, 40, 95]), 'Navy');
  assert.equal(toHex([212, 175, 55]), '#D4AF37');
});

test('main colour ignores the background', () => {
  // 20x20 white photo with a 10x10 turquoise item in the middle.
  const w = 20, h = 20, px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const item = x >= 5 && x < 15 && y >= 5 && y < 15;
    const c: RGB = item ? [48, 181, 168] : [250, 250, 250];
    px.set([...c, 255], i);
  }
  const c = dominant(px, w, h);
  assert.equal(nearestName(c), 'Turquoise');
});

test('product name and colour from the file name', () => {
  assert.deepEqual(fromFileName('twisted-hoops_gold.jpg'), { name: 'Twisted hoops', colour: 'Gold' });
  assert.deepEqual(fromFileName('Bead necklace ROSE GOLD 2.png'), { name: 'Bead necklace', colour: 'Rose gold' });
  assert.deepEqual(fromFileName('IMG_2041.jpg'), { name: '', colour: null });
});

test('a colour with no name gets the name of its swatch; a typed name always wins', async () => {
  const { colourLabel } = await import('./colour.ts');
  assert.equal(colourLabel('', '#D4AF37'), 'Gold');
  assert.equal(colourLabel('  ', '#4c21ec'), 'Blue');
  assert.equal(colourLabel('Purple', '#9312F6'), 'Purple');
  assert.equal(colourLabel('', null), '');
  assert.equal(colourLabel('', 'nonsense'), '');
});
