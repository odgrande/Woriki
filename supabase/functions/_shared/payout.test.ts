import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bankList, feeFromEvent, resolvedName, verifiedName } from './payout.ts';
import { render } from './emails.ts';

test('the bank list is read whichever way it is wrapped, sorted, without duplicates or bad codes', () => {
  const raw = [{ code: '058', name: 'GTBank' }, { code: '044', name: 'Access Bank' }, { code: '058', name: 'GTBank again' }, { code: 'x y', name: 'Bad' }, { name: 'No code' }];
  const want = [{ code: '044', name: 'Access Bank' }, { code: '058', name: 'GTBank' }];
  assert.deepEqual(bankList(raw), want);
  assert.deepEqual(bankList({ data: raw }), want);
  assert.deepEqual(bankList({ data: { banks: raw } }), want);
  assert.deepEqual(bankList({ banks: [{ bank_code: '999992', bank_name: 'Opay' }] }), [{ code: '999992', name: 'Opay' }]);
  assert.deepEqual(bankList(null), []);
});

test('the account name comes from the bank’s answer, tidied; nothing when there is none', () => {
  assert.equal(resolvedName({ account_name: ' ADA  BEADS ENTERPRISES ' }), 'ADA BEADS ENTERPRISES');
  assert.equal(resolvedName({ data: { account_name: 'ADA BEADS LTD', account_number: '0123456789' } }), 'ADA BEADS LTD');
  assert.equal(resolvedName({ data: { name: 'KEMI WIGS' } }), 'KEMI WIGS');
  assert.equal(resolvedName({ data: {} }), null);
  assert.equal(resolvedName({ error: { message: 'not found' } }), null);
});

test('Bachs’s processing fee is read in kobo from the payment event, only in naira', () => {
  assert.equal(feeFromEvent({ processing_fee: '1125.00', processing_fee_currency: 'NGN' }), 112500n);
  assert.equal(feeFromEvent({ processing_fee: '300', processing_fee_currency: 'NGN' }), 30000n);
  assert.equal(feeFromEvent({ processing_fee: '1.5', processing_fee_currency: 'NGN' }), 150n);
  assert.equal(feeFromEvent({ processing_fee: null, processing_fee_currency: null }), null);
  assert.equal(feeFromEvent({ processing_fee: '1.85', processing_fee_currency: 'USD' }), null);
  assert.equal(feeFromEvent(undefined), null);
});

test('payout safety emails: the code, the bank account to check, and the decision', () => {
  const site = 'https://woriki.app';
  const code = render('payout_code', { store_name: 'Ada', code: '048213', purpose: 'withdraw', amount_kobo: 1000000, bank: 'GTBank', last4: '6789', account_name: 'ADA BEADS ENT', minutes: 10 }, site)!;
  assert.equal(code.subject, '048213 is your Woriki code to withdraw ₦10,000');
  assert.match(code.html, /never ask you for this code/);
  assert.match(render('payout_code', { code: '1', purpose: 'bank' }, site)!.subject, /to save a bank account/);
  const check = render('admin_payout_bank', { store_name: 'Odgrande Digital', bank: 'GTBank', account_name: 'ODGRANDE NIGERIA LIMITED', match: 'business', business_name: 'Odgrande Nigeria Limited', business_number: 'RC1029807', first: true }, site)!;
  assert.match(check.html, /CAC search/);
  assert.match(check.html, /RC1029807/);
  const no = render('payout_bank_reviewed', { store_name: 'Ada', approved: false, account_name: 'CHIDI OKAFOR', bank: 'Opay', last4: '1234', note: 'Personal account' }, site)!;
  assert.equal(no.subject, 'Bank account not approved for Ada');
  assert.match(no.html, /Personal account/);
  assert.match(render('payout_bank_reviewed', { store_name: 'Ada', approved: true, ready_at: '2026-10-28T10:00:00Z' }, site)!.subject, /approved for Ada/);
});

test('Bachs money, destinations and payouts are read safely', async () => {
  const { decimalKobo, koboDecimal, destinationOf, payoutState } = await import('./payout.ts');
  assert.equal(decimalKobo('29581.15'), 2958115);
  assert.equal(decimalKobo('7000'), 700000);
  assert.equal(decimalKobo('-1'), null);
  assert.equal(koboDecimal(700005), '7000.05');
  assert.deepEqual(destinationOf({ id: 'pd_1', is_usable: true }), { id: 'pd_1', usable: true });
  assert.deepEqual(destinationOf({ data: { id: 'pd_2', is_usable: false, status: 'pending_review' } }), { id: 'pd_2', usable: false });
  assert.equal(destinationOf({ id: 'acct_x' }), null);
  assert.deepEqual(payoutState({ id: 'pay_1', status: 'pending', fee: '50.00' }), { status: 'processing', id: 'pay_1', fee_kobo: 5000, note: null });
  assert.equal(payoutState({ data: { withdrawal_id: 'pay_1', status: 'completed' } })!.status, 'paid');
  assert.match(payoutState({ id: 'pay_1', status: 'failed', failure_reason: 'Account closed.' })!.note!, /^Account closed\. The money is back/);
  assert.equal(payoutState({}), null);
});

test('what Bachs has checked is read as statuses only, in plain words', async () => {
  const { verificationOf } = await import('./payout.ts');
  // Your store today: nothing submitted, everything still due.
  assert.equal(verifiedName({ items: [{ first_name: 'Afeez', middle_name: 'Olanrewaju', last_name: 'Olayiwola', relationship: { representative: true } }] }), 'Afeez Olanrewaju Olayiwola');
  assert.equal(verifiedName({ items: [] }), null);
  const none = verificationOf({ requirements: { currently_due: ['persons.representative.first_name', 'persons.representative.dob', 'persons.representative.id_document', 'payout_destination'], eventually_due: [], past_due: [], pending_verification: [], errors: [] } }, { items: [] }, 'sandbox');
  assert.deepEqual([none.mode, none.identity, none.due], ['sandbox', 'missing', ['Your full name', 'Your date of birth', 'A photo of your ID', 'A bank account']]);
  const passed = verificationOf({ requirements: { currently_due: [], eventually_due: [], past_due: [], pending_verification: [], errors: [] } },
    { items: [{ id: 'per_1', relationship: { representative: true }, verification: { status: 'passed' } }] }, 'live');
  assert.deepEqual([passed.identity, passed.bvn, passed.due], ['passed', 'ok', []]);
  const bvnBad = verificationOf({ requirements: { currently_due: ['persons.per_1.bvn'], errors: [{ field: 'persons.per_1.bvn', reason: 'The name does not match the BVN.' }] } },
    { items: [{ relationship: { representative: true }, verification: { status: 'pending' } }] }, 'live');
  assert.deepEqual([bvnBad.identity, bvnBad.bvn, bvnBad.errors], ['pending', 'failed', ['The name does not match the BVN.']]);
});

test('message emails: the buyer gets the store’s words, a safety line and a way back; the store gets the reply', () => {
  const site = 'https://woriki.app';
  const b = render('buyer_message', { store_name: 'Ada Beads', preview: 'Packed!\nDelivery <tomorrow>', order_ref: 'WRK-1', buyer_name: 'Kemi Ade' }, site)!;
  assert.equal(b.subject, 'New message from Ada Beads about WRK-1');
  assert.match(b.html, /Packed!<br>Delivery &lt;tomorrow&gt;/);
  assert.match(b.html, /Never pay into a bank account/);
  assert.match(b.html, /\/me#messages/);
  const st = render('store_message', { store_name: 'Ada Beads', buyer_name: 'Kemi', preview: 'Thanks' }, site)!;
  assert.equal(st.subject, 'Kemi replied to Ada Beads');
  assert.match(st.html, /\/app\/messages/);
});
