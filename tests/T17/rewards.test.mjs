import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCheckout } from '../../src/integration/core/index.mjs';
import { recordPurchase } from '../../src/history/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';

test('confirmed spend and manually reported redemption change the next CVS recommendation', () => {
  const shopperId = 'shopper-demo', cardId = 'amex-one';
  const now = '2026-12-31T08:00:00Z', end = '2027-01-02T08:00:00Z';
  const store = fixture('Store', { merchantId: 'cvs', acceptedNetworks: ['amex'], acceptedMethods: ['physical', 'applePay'] });
  const profile = fixture('Profile', { shopperId, cards: [fixture('Card', {
    cardId, productId: 'amex-everyday', valuations: { 'membership-rewards': 18000 },
  })] });
  const credit = fixture('Offer', { id: 'cvs-credit', sourceOfferId: 'issuer-1', source: 'amex', merchantId: 'cvs',
    eligibleCardIds: [cardId], start: '2026-12-30T00:00:00Z', end, checkedAt: now,
    evidence: { kind: 'manual', exclusionsCleared: true, validUntil: end }, method:'physical',
  });
  const state = { version: 1, shopperId, profile, stores: [store], purchases: [], goals: [], offers: [credit] };
  assert.equal(evaluateCheckout({ ...state, offers: [{ ...credit, evidence: { ...credit.evidence, kind:'public' } }] }, store, now, 5000).estimatedCents, 90);
  const pick = evaluateCheckout(state, store, now, 5000);
  assert.equal(pick.method, 'physical');
  assert.equal(pick.estimatedCents, 590);
  const event = { version: 1, id:'receipt-one', type:'confirm', shopperId, occurredAt: now,
    storeId: store.storeId, actualCardId: cardId, method:'physical', amountCents: 5000, pick, quotedSubtotalCents: 5000,
    redeemedOffers: [{ offerId:'cvs-credit', cents:500 }],
  };
  const next = recordPurchase(event, state).state;
  assert.equal(next.offers[0].remainingUses, 0);
  assert.equal(evaluateCheckout(next, store, now, 5000).estimatedCents, 90);
  const reversed = recordPurchase({ version: 1, id: 'undo-one', type: 'reverse', shopperId,
    occurredAt: now, purchaseId: next.purchases[0].id }, next).state;
  assert.equal(evaluateCheckout(reversed, store, now, 5000).estimatedCents, 590);
});
