import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCheckout } from '../../src/integration/core/index.mjs';
import { fallbackStore, readLookup, withSavedStore, withoutLocation, writeLookup } from '../../src/integration/core/detection.mjs';
import { identify, toStore } from '../../src/detect/engine/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';

// Synthetic positions only.
const POINT = { latitude: 40, longitude: -100 };
const now = '2026-12-31T08:00:00Z';
const detected = (name, brand, types) => toStore(identify({ key: `osm-node-${name.length}`, name, brand, types, point: POINT }));

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: key => (data.has(key) ? data.get(key) : null), setItem: (key, value) => data.set(key, String(value)), data };
}

test('the online lookup is off until the shopper allows it, and can be withdrawn', () => {
  const storage = memoryStorage();
  const key = 'tapwise.household';
  assert.equal(readLookup(storage, key), false);
  writeLookup(storage, key, true);
  assert.equal(storage.data.get('tapwise.household.lookup'), 'allowed');
  assert.equal(readLookup(storage, key), true);
  writeLookup(storage, key, false);
  assert.equal(storage.data.get('tapwise.household.lookup'), 'off', 'Withdrawing is recorded, not just forgotten');
  assert.equal(readLookup(storage, key), false);
  const broken = { getItem() { throw new Error('blocked'); } };
  assert.equal(readLookup(broken, key), false, 'A blocked store never reads as allowed');
  assert.equal(readLookup(null, key), false);
  assert.equal(readLookup(memoryStorage({ 'tapwise.household.lookup': 'yes' }), key), false, 'Only the exact word allows it');
  assert.throws(() => writeLookup(broken, key, true));
});

test('a detected store is saved without a location, and an existing record is replaced in place', () => {
  const shopperId = 'shopper-demo';
  const state = { version: 1, shopperId, profile: null, stores: [], offers: [], purchases: [], goals: [] };
  const store = detected('CVS Pharmacy', 'CVS', { amenity: 'pharmacy' });
  const withOne = withSavedStore(state, store);
  assert.equal(state.stores.length, 0, 'Saving never mutates the previous state');
  assert.deepEqual(withOne.stores, [store]);
  const located = { ...store, coordinates: POINT };
  const replaced = withSavedStore(withOne, located);
  assert.equal(replaced.stores.length, 1, 'The same store is not saved twice');
  assert.deepEqual(replaced.stores[0].coordinates, POINT);
  const other = fixture('Store', { storeId: 'other' });
  assert.deepEqual(withSavedStore(replaced, other).stores.map(item => item.storeId), [store.storeId, 'other']);
  assert.throws(() => withSavedStore(state, { label: 'not a record' }), TypeError);
  assert.deepEqual(withoutLocation({ ...store, address: '12 Synthetic Way', coordinates: POINT }),
    { ...store, address: null, coordinates: null });
});

test('the fallback is the last chosen saved store, or the only saved store', () => {
  const one = fixture('Store', { storeId: 'one' });
  const two = fixture('Store', { storeId: 'two' });
  const state = { stores: [one, two] };
  assert.equal(fallbackStore(state, 'two'), two);
  assert.equal(fallbackStore(state, 'gone'), null);
  assert.equal(fallbackStore(state, null), null);
  assert.equal(fallbackStore({ stores: [one] }, null), one);
  assert.equal(fallbackStore({ stores: [] }, null), null);
});

test('the catalog rules apply to a detected Costco, and its Visa-only policy removes other networks', () => {
  const costco = detected('Costco Wholesale', 'Costco', { shop: 'department_store' });
  const amex = fixture('Card', { cardId: 'amex', productId: 'amex-everyday', valuations: { 'membership-rewards': 25000 } });
  const citi = fixture('Card', { cardId: 'citi', productId: 'costco-anywhere-visa', valuations: {} });
  const state = { version: 1, shopperId: amex.shopperId, profile: fixture('Profile', { cards: [amex, citi] }),
    stores: [], offers: [], purchases: [], goals: [] };
  const pick = evaluateCheckout(state, costco, now, 5000);
  assert.equal(pick.cardId, 'citi');
  assert.equal(pick.estimatedCents, 100, 'Two percent back on a $50 basket');
  assert.equal(pick.method, 'applePay', 'Costco takes Apple Pay, so no method caution is needed');
  assert.equal(evaluateCheckout(state, { ...costco, acceptedNetworks: null }, now, 5000).cardId, 'amex',
    'Without the reviewed restriction the higher-valued Amex card would have won');
  const gas = detected('Costco Gas Center', 'Costco', { amenity: 'fuel' });
  assert.equal(gas.category, 'gas');
  assert.equal(gas.acceptedNetworks.join(), 'visa');
});

test('a superstore keeps its category unconfirmed until the shopper confirms it', () => {
  const target = detected('Target', 'Target', { shop: 'department_store' });
  assert.equal(target.merchantId, 'target');
  assert.equal(target.category, 'grocery');
  assert.equal(target.confidence, 'unknown');
  const amex = fixture('Card', { cardId: 'amex', productId: 'amex-everyday', valuations: { 'membership-rewards': 18000 } });
  const bonvoy = fixture('Card', { cardId: 'bonvoy', productId: 'marriott-bonvoy-boundless', valuations: { bonvoy: 7000 },
    caps: [{ groupId: 'bonvoy-boundless-combined-6000', remainingCents: 600000, confirmed: true,
      start: '2026-12-01T00:00:00Z', end: '2027-01-01T00:00:00Z' }] });
  const state = { version: 1, shopperId: amex.shopperId, profile: fixture('Profile', { cards: [amex, bonvoy] }),
    stores: [], offers: [], purchases: [], goals: [] };
  const unconfirmed = evaluateCheckout(state, target, now, 5000);
  assert.equal(unconfirmed.cardId, 'amex');
  assert.ok(unconfirmed.uncertaintyFlags.includes('category-unconfirmed'));
  const confirmed = evaluateCheckout(state, { ...target, confidence: 'confirmed' }, now, 5000);
  assert.equal(confirmed.cardId, 'bonvoy', 'Once confirmed as Grocery, the catalog\'s supermarket rule applies to it');
  assert.ok(!confirmed.uncertaintyFlags.includes('category-unconfirmed'));
  // The catalog excludes Target from the Amex supermarket bonus, so Amex stays on its base rate of 90 cents,
  // not the 180 that two points per dollar would give.
  assert.equal(confirmed.alternatives.find(option => option.cardId === 'amex').estimatedCents, 90);
  const market = detected('Walmart Neighborhood Market', 'Walmart', { shop: 'supermarket' });
  assert.equal(market.confidence, 'confirmed');
  const grocery = evaluateCheckout(state, market, now, 5000);
  assert.equal(grocery.cardId, 'bonvoy', 'Three Bonvoy points beat one Membership Rewards point at a supermarket');
  assert.equal(grocery.estimatedCents, 105);
  const nested = { ...toStore({ ...identify({ key: 'sub', name: 'CVS Pharmacy', brand: 'CVS', types: { amenity: 'pharmacy' }, point: POINT }) }) };
  assert.equal(nested.confidence, 'confirmed');
});

test('a detected store is never ranked with a location, and the pick never carries one', () => {
  const store = detected('Synthetic Market', null, { shop: 'supermarket' });
  assert.equal(store.coordinates, null);
  assert.equal(store.address, null);
  const card = fixture('Card', { cardId: 'amex', productId: 'amex-everyday', valuations: { 'membership-rewards': 18000 } });
  const state = { version: 1, shopperId: card.shopperId, profile: fixture('Profile', { cards: [card] }),
    stores: [], offers: [], purchases: [], goals: [] };
  const pick = evaluateCheckout(state, store, now, null);
  assert.equal(pick.perDollar, true);
  assert.equal(pick.estimatedCents, 2, 'One point at 1.8 cents per dollar, rounded once');
  assert.ok(!JSON.stringify(pick).includes('latitude'));
});
