import { test } from 'node:test';
import assert from 'node:assert/strict';
import { learnWords, matchBuyer, matchItems, parseVoice, pickReading, readSale } from './voiceStock.ts';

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

test('a sale with a buyer who pays later', () => {
  const thu = '2026-11-12';   // a Thursday
  const a = readSale('Chidi carry 5 cartons of lace, him go pay Friday', thu);
  assert.equal(a.buyer, 'Chidi');
  assert.equal(a.credit, true);
  assert.equal(a.due, '2026-11-13');
  assert.deepEqual(parseVoice(a.rest), { kind: 'sale', qty: 5, naira: null, words: ['cartons', 'lace'] });

  const b = readSale('Aboki Chidi carry 5 cartons of gold chain, he go balance me Friday', thu);
  assert.equal(b.buyer, 'Chidi');
  assert.equal(b.credit, true);
  assert.deepEqual(parseVoice(b.rest).words, ['cartons', 'gold', 'chain']);

  const c = readSale('sold three bags to Mama Ngozi for ninety thousand on credit', thu);
  assert.equal(c.buyer, 'Mama Ngozi');
  assert.equal(c.credit, true);
  assert.equal(c.due, null);
  const pc = parseVoice(c.rest);
  assert.equal(pc.qty, 3); assert.equal(pc.naira, 90000); assert.deepEqual(pc.words, ['bags']);

  const d = readSale('Emeka buy 2 cartons, e go pay next week', thu);
  assert.equal(d.buyer, 'Emeka'); assert.equal(d.credit, true); assert.equal(d.due, '2026-11-19');
  assert.deepEqual(parseVoice(d.rest).words, ['cartons']);
  assert.equal(readSale('Tunde collect ten bags, he owes me, he go pay tomorrow', thu).due, '2026-11-13');
  const e = readSale('Bisi carry 4 wrappers, she go pay in 3 days', thu);
  assert.equal(e.due, '2026-11-15'); assert.equal(parseVoice(e.rest).qty, 4);
  assert.equal(readSale('Bisi carry 4 wrappers, she go pay month end', thu).due, '2026-11-30');
  assert.equal(readSale('Bisi carry 4 wrappers, she go pay Thursday', thu).due, '2026-11-19');
});

test('a paid sale stays a paid sale', () => {
  const a = readSale('sold three gold hoops for nine thousand', '2026-11-12');
  assert.equal(a.buyer, null); assert.equal(a.credit, false);
  assert.deepEqual(parseVoice(a.rest), parseVoice('sold three gold hoops for nine thousand'));
  const b = readSale('Chidi buy 2 cartons lace for 40k', '2026-11-12');
  assert.equal(b.buyer, 'Chidi'); assert.equal(b.credit, false);
  assert.equal(parseVoice(b.rest).naira, 40000);
  assert.equal(readSale('I sold two', '2026-11-12').buyer, null);
  assert.equal(readSale('twenty turquoise don land', '2026-11-12').buyer, null);
  assert.equal(readSale('e remain four black bags', '2026-11-12').credit, false);
});

test('finds the buyer the store already knows', () => {
  const buyers = [{ name: 'Chidi Okafor', phone: '08031234567' }, { name: 'Mama Ngozi', phone: '08051234567' }, { name: 'Chinedu Eze', phone: '0809' }];
  assert.equal(matchBuyer('Chidi', buyers)?.phone, '08031234567');
  assert.equal(matchBuyer('mama ngozi', buyers)?.phone, '08051234567');
  assert.equal(matchBuyer('Chidi Okafor', buyers)?.name, 'Chidi Okafor');
  assert.equal(matchBuyer('Emeka', buyers), null);
});
