import { test } from 'node:test';
import assert from 'node:assert/strict';
import { learnWords, matchItems, parseVoice, pickReading } from './voiceStock.ts';

test('what happened and how many', () => {
  assert.deepEqual(parseVoice('Sold three gold hoops'), { kind: 'sale', qty: 3, naira: null, words: ['gold', 'hoops'] });
  assert.deepEqual(parseVoice('add twenty turquoise'), { kind: 'restock', qty: 20, naira: null, words: ['turquoise'] });
  assert.deepEqual(parseVoice('Twenty five black bags arrived'), { kind: 'restock', qty: 25, naira: null, words: ['black', 'bags'] });
  assert.deepEqual(parseVoice('counted 12 silver chains'), { kind: 'count', qty: 12, naira: null, words: ['silver', 'chains'] });
  assert.deepEqual(parseVoice('we have only 4 red ones left'), { kind: 'count', qty: 4, naira: null, words: ['red'] });
  assert.equal(parseVoice('I have sold two').kind, 'sale');
  assert.equal(parseVoice('new stock came in, forty navy').kind, 'restock');
  assert.equal(parseVoice('sold a gold hoop').qty, 1);
  assert.equal(parseVoice('two dozen white shirts arrived').qty, 24);
  assert.equal(parseVoice('a dozen white shirts arrived').qty, 12);
  assert.equal(parseVoice('one hundred and fifty pieces counted').qty, 150);
  assert.equal(parseVoice('gold hoops').kind, null);
});

test('money said with the sale', () => {
  assert.equal(parseVoice('sold three gold hoops for nine thousand').naira, 9000);
  assert.equal(parseVoice('sold 3 gold hoops for 9,000 naira').naira, 9000);
  assert.equal(parseVoice('sold two for ₦4500').naira, 4500);
  assert.equal(parseVoice('sold two bags at 5k').naira, 5000);
  assert.equal(parseVoice('sold one for two thousand five hundred').naira, 2500);
  assert.equal(parseVoice('sold three for a thousand naira').naira, 1000);
  assert.equal(parseVoice('sold three gold hoops for nine thousand').qty, 3);
});

test('finds the item from the words', () => {
  const items = [
    { id: '1', product: 'Hoop earrings', label: 'Gold' },
    { id: '2', product: 'Hoop earrings', label: 'Silver' },
    { id: '3', product: 'Ankara tote bag', label: 'Turquoise' },
    { id: '4', product: 'Leather bag', label: 'Black' },
  ];
  assert.equal(matchItems(['gold', 'hoops'], items)[0].id, '1');
  assert.equal(matchItems(['silver'], items)[0].id, '2');
  assert.equal(matchItems(['turquoise'], items)[0].id, '3');
  assert.equal(matchItems(['black', 'bags'], items)[0].id, '4');
  assert.deepEqual(matchItems(['bags'], items).map((i) => i.id).sort(), ['3', '4']);
  assert.deepEqual(matchItems(['shoes'], items), []);
  assert.deepEqual(matchItems([], items), []);
});

test('Nigerian English and Pidgin', () => {
  assert.equal(parseVoice('e don sell two gold hoops').kind, 'sale');
  assert.equal(parseVoice('e don sell two gold hoops').qty, 2);
  assert.deepEqual(parseVoice('customer carry three black bags').words, ['black', 'bags']);
  assert.equal(parseVoice('customer carry three black bags').kind, 'sale');
  assert.equal(parseVoice('twenty turquoise don land').kind, 'restock');
  assert.equal(parseVoice('forty pieces enter today').kind, 'restock');
  assert.equal(parseVoice('supplier bring fifty navy').kind, 'restock');
  assert.deepEqual(parseVoice('e remain four black bags'), { kind: 'count', qty: 4, naira: null, words: ['black', 'bags'] });
  assert.equal(parseVoice('we get twelve silver').kind, 'count');
  assert.deepEqual(parseVoice('the gold hoops don finish'), { kind: 'count', qty: 0, naira: null, words: ['gold', 'hoops'] });
  assert.deepEqual(parseVoice('gold hoops sold out'), { kind: 'count', qty: 0, naira: null, words: ['gold', 'hoops'] });
  assert.equal(parseVoice('sold two for nine thou').naira, 9000);
  assert.equal(parseVoice('abeg sold one oga for 5k').naira, 5000);
});

const store = [
  { id: 'n1', product: 'Layered bead necklace', label: 'Gold' },
  { id: 'n2', product: 'Chain necklace', label: 'Silver' },
  { id: 'h1', product: 'Hoop earrings', label: 'Gold' },
];

test('picks the guess that fits the store', () => {
  // The phone's first guess is wrong; a later one names a real product.
  assert.equal(pickReading(['weird did necklace 5', 'layered bead necklace 5'], store), 'layered bead necklace 5');
  assert.equal(pickReading(['sold two gold hoops'], store), 'sold two gold hoops');
  // Close mishearings still find the item.
  assert.equal(matchItems(['layerd', 'beads', 'neckless'], store)[0].id, 'n1');
});

test('learns how this seller says an item', () => {
  const heard = parseVoice('weird did necklace 5').words;
  // Before: "necklace" fits two items equally.
  assert.equal(matchItems(heard, store).length, 2);
  const learned = learnWords({}, heard, store[0]);
  assert.deepEqual(Object.keys(learned).sort(), ['did', 'weird']);
  assert.equal(matchItems(heard, store, 5, learned)[0].id, 'n1');
  // Words already in the name are not stored again.
  assert.deepEqual(learnWords({}, ['layered', 'necklace'], store[0]), {});
});
