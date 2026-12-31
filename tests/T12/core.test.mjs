import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateCheckout } from '../../src/integration/core/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';
import { makeSnapshot } from '../../src/snapshot/index.mjs';
import { catalog } from '../../src/catalog/index.mjs';

test('an exported base and the checkout agree on a saved store for the active shopper', () => {
  const now = '2026-12-31T08:00:00Z';
  const store = fixture('Store');
  const card = fixture('Card', { productId: 'amex-everyday', valuations: { 'membership-rewards': 18000 } });
  const state = { version: 1, shopperId: card.shopperId, profile: fixture('Profile', { cards: [card] }),
    stores: [store], offers: [] };
  const result = evaluateCheckout(state, store, now, null);
  const snapshot = makeSnapshot({ state, revision: 1, ...catalog(now), privateMode: false }, now);
  assert.equal(result.cardId, card.cardId);
  assert.equal(snapshot.stores[store.storeId].base.method, result.method);
  assert.equal(snapshot.stores[store.storeId].base.card, 'Amex EveryDay');
});
