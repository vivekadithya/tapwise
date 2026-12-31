import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture } from '../../src/contracts/fixtures.mjs';
import { emptyState, validateState } from '../../src/storage/index.mjs';
import { commitPurchase, recordPurchase } from '../../src/history/index.mjs';

const shopperId = 'shopper-demo';
const occurredAt = '2026-12-30T18:00:00Z';
const start = '2026-12-01T08:00:00Z';
const end = '2027-01-01T08:00:00Z';
const endNext = '2027-02-01T08:00:00Z';
const storeId = 'demo-cvs';
const slot = { type: 'cyclePurchaseCount', confirmed: true, start, end, count: 19 };
const nextSlot = { ...slot, start: end, end: endNext, count: 0 };
const cap = { groupId: 'grocery-cap', remainingCents: 6_000, confirmed: true, start, end };
const product = 'amex-everyday';
const observed = { items: [{ currency: 'points', units: { numerator: 60, denominator: 1 } }] };

function initial() {
  const cards = [fixture('Card', { productId: product, counters: [slot, nextSlot], caps: [cap] }),
    fixture('Card', { cardId: 'other', productId: 'marriott-bonvoy-boundless', counters: [{ ...slot, count: 0 }] })];
  return structuredClone({ ...emptyState(shopperId), profile: fixture('Profile', { cards, valuations: { bonvoy: 7_000 } }),
    stores: [fixture('Store')], offers: [fixture('Offer')], goals: [fixture('Goal')] });
}

function event(id, type, fields = {}) {
  return { version: 1, id, type, shopperId, occurredAt, ...fields };
}

function paid(id, fields = {}) {
  return event(id, 'confirm', { storeId, actualCardId: 'card-demo', method: 'physical', amountCents: 5_000, ...fields });
}

const count = (state, card = 0, interval = 0) => state.profile.cards[card].counters[interval].count;
const offerUses = state => state.offers[0].remainingUses;
const applied = (state, event) => recordPurchase(event, state).state;

test('a Wallet tap and explicit manual confirmation affect the counter once', () => {
  const original = initial();
  const tap = event('tap-1', 'tap', { storeId, actualCardId: 'card-demo', amountCents: 5_000 });
  const pending = recordPurchase(tap, original);
  assert.equal(pending.purchase.confirmation, 'pending');
  assert.equal(pending.purchase.method, 'applePay');
  assert.equal(count(pending.state), 19);
  assert.equal(offerUses(pending.state), 1);
  assert.equal(recordPurchase(tap, pending.state).changed, false);

  const confirm = paid('manual-1', { purchaseId: 'tap-1', method: 'applePay', observedRewards: observed,
    redeemedOffers: [{ offerId: 'offer-demo', cents: 500 }] });
  const confirmed = recordPurchase(confirm, pending.state);
  assert.equal(confirmed.state.purchases.length, 1);
  assert.equal(confirmed.purchase.id, 'tap-1');
  assert.equal(count(confirmed.state), 20);
  assert.equal(offerUses(confirmed.state), 0);
  assert.equal(confirmed.state.offers[0].maximumBenefitLeftCents, 0);
  assert.deepEqual(confirmed.purchase.observedRewards, observed);
  assert.equal(recordPurchase(confirm, confirmed.state).changed, false);
  assert.equal(recordPurchase({ ...confirm, id: 'same-local-target' }, confirmed.state).changed, false);
  assert.equal(count(original), 19);
  assert.equal(original.purchases.length, 0);
  assert.deepEqual(confirmed.state.goals, original.goals);
  assert.deepEqual(confirmed.state.stores, original.stores);
  assert.equal(validateState(confirmed.state), confirmed.state);
});

test('distinct equal purchases do not merge and pending capture can attach after manual saving', () => {
  const first = applied(initial(), paid('one'));
  const second = applied(first, paid('two'));
  const attached = recordPurchase(event('tap-2', 'tap', { purchaseId: 'one' }), second);
  assert.deepEqual(attached.state.purchases.map(row => row.id), ['one', 'two']);
  assert.equal(count(attached.state), 21);
  assert.equal(recordPurchase(event('tap-2', 'tap', { purchaseId: 'one' }), attached.state).changed, false);
  assert.throws(() => recordPurchase(event('arrival', 'arrival', { storeId }), attached.state), TypeError);
});

test('a full refund releases tracked effects and reversing a refund restores them exactly once', () => {
  const paidState = applied(initial(), paid('purchase', { redeemedOffers: [{ offerId: 'offer-demo', cents: 400 }],
    capSpends: [{ groupId: cap.groupId, cents: 2_500 }], observedRewards: observed }));
  assert.equal(count(paidState), 20);
  assert.equal(paidState.profile.cards[0].caps[0].remainingCents, 3_500);
  assert.equal(paidState.offers[0].maximumBenefitLeftCents, 100);
  const partial = event('partial', 'refund', { purchaseId: 'purchase', amountCents: 1_000 });
  const partiallyRefunded = applied(paidState, partial);
  assert.equal(count(partiallyRefunded), 20);
  const full = event('full', 'refund', { purchaseId: 'purchase', full: true });
  const refunded = recordPurchase(full, partiallyRefunded);
  assert.equal(refunded.purchase.amountCents, 4_000);
  assert.equal(refunded.purchase.refundId, 'purchase');
  assert.equal(count(refunded.state), 19);
  assert.equal(offerUses(refunded.state), 1);
  assert.equal(refunded.state.profile.cards[0].caps[0].remainingCents, 6_000);
  assert.deepEqual(refunded.state.purchases[0].observedRewards, observed);
  assert.equal(recordPurchase(full, refunded.state).changed, false);
  assert.throws(() => recordPurchase({ ...full, id: 'over-refund' }, refunded.state), RangeError);
  const reverse = event('return-error', 'reverse', { purchaseId: 'full' });
  const restored = applied(refunded.state, reverse);
  assert.equal(count(restored), 20);
  assert.equal(offerUses(restored), 0);
  assert.equal(recordPurchase(reverse, restored).changed, false);
  const removed = applied(restored, event('remove-purchase', 'reverse', { purchaseId: 'purchase' }));
  assert.equal(count(removed), 19);
  assert.equal(offerUses(removed), 1);
});

test('billing cycles are start-inclusive, end-exclusive and use reported counts only', () => {
  const before = applied(initial(), paid('old', { occurredAt: '2027-01-01T07:59:59.999Z' }));
  assert.equal(count(before), 20);
  assert.equal(count(before, 0, 1), 0);
  const crossing = applied(before, paid('new', { occurredAt: end }));
  assert.equal(count(crossing), 20);
  assert.equal(count(crossing, 0, 1), 1);
  const correction = event('fix-cycle', 'cycleCount', { cardId: 'card-demo', start: end, end: endNext, count: 4 });
  const corrected = applied(crossing, correction);
  assert.equal(count(corrected, 0, 1), 4);
  assert.equal(recordPurchase(correction, corrected).changed, false);

  const unconfirmed = initial();
  unconfirmed.profile.cards[0].counters[0].confirmed = false;
  assert.equal(count(applied(unconfirmed, paid('without-verified-cycle'))), 19);
  assert.equal(count(applied(initial(), paid('not-qualifying', { countsForCycle: false }))), 19);
});

test('corrections move contributions without rewriting historical quotes, values or past calculations', () => {
  const pick = fixture('Pick', { quoteTime: occurredAt, estimatedCents: 90, perDollar: false,
    rewards: [{ currency: 'points', units: { numerator: 50, denominator: 1 }, offerId: null }] });
  const first = applied(initial(), paid('estimate', { pick, quotedSubtotalCents: 5_000, observedRewards: observed }));
  const changedValues = structuredClone(first);
  changedValues.profile.cards[0].valuations.points = 1;
  const updated = recordPurchase(event('correct-card', 'correct', { purchaseId: 'estimate', actualCardId: 'other',
    observedRewards: { items: [{ currency: 'bonvoy', units: { numerator: 100, denominator: 1 } }] } }), changedValues);
  assert.deepEqual(updated.purchase.recommendation, first.purchases[0].recommendation);
  assert.equal(updated.purchase.recommendation.valuations.points, 18_000);
  assert.equal(updated.purchase.recommendation.estimatedCents, 90);
  assert.equal(updated.purchase.actualCardId, 'other');
  assert.equal(updated.purchase.observedRewards.items[0].currency, 'bonvoy');
  assert.equal(count(updated.state), 19);
  assert.equal(count(updated.state, 1), 1);
  const err = event('wrong-shopper', 'correct', { shopperId: 'other-shopper', purchaseId: 'estimate' });
  assert.throws(() => recordPurchase(err, updated.state), /active shopper/);
});

test('an issuer refresh remains authoritative and an invalid change leaves state untouched', () => {
  const first = applied(initial(), paid('used', { redeemedOffers: [{ offerId: 'offer-demo', cents: 500 }] }));
  const beforeFailure = structuredClone(first);
  assert.throws(() => recordPurchase(paid('used-again', { redeemedOffers: [{ offerId: 'offer-demo', cents: 500 }] }), first), RangeError);
  assert.deepEqual(first, beforeFailure);
  const updated = structuredClone(first);
  updated.offers[0].checkedAt = '2026-12-31T18:00:00Z';
  const result = applied(updated, event('refund-after-refresh', 'refund', { purchaseId: 'used', full: true }));
  assert.equal(offerUses(result), 0);
  assert.equal(result.offers[0].maximumBenefitLeftCents, 0);
});

test('atomic commit uses one revision-checked write and safe replay skips an additional write', async () => {
  let saved = initial();
  let revision = 2;
  let calls = 0;
  const repository = {
    async read(id) { assert.equal(id, shopperId); return { revision, state: structuredClone(saved) }; },
    async change(id, expected, next) {
      assert.equal(id, shopperId);
      assert.equal(expected, revision);
      calls++;
      saved = next;
      return ++revision;
    },
  };
  const purchase = paid('commit');
  await assert.rejects(commitPurchase(repository, purchase, { expectedRevision: 1 }), { code: 'CONFLICT' });
  assert.equal(calls, 0);
  assert.equal((await commitPurchase(repository, purchase, { expectedRevision: 2 })).revision, 3);
  assert.equal((await commitPurchase(repository, purchase, { expectedRevision: 2 })).changed, false);
  assert.equal(calls, 1);
  assert.equal(count(saved), 20);
});
