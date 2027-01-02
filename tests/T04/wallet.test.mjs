import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProfile } from '../../src/wallet/profile.mjs';
import { validateRecord } from '../../src/contracts/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';
import { catalog } from '../../src/catalog/index.mjs';
import { rank } from '../../src/ranking/index.mjs';

test('shopper valuations use exact millionths and every card belongs to its shopper', () => {
  const card = { cardId: 'demo', productId: 'amex-everyday', methods: ['physical'],
    enabled: true, default: false, ownership: 'owner' };
  const one = normalizeProfile('first', 'First', true, { 'membership-rewards': '1.2345' }, [card]);
  const two = normalizeProfile('second', 'Second', false, { 'membership-rewards': '1.6' }, [{ ...card, methods: ['applePay'] }]);
  assert.equal(validateRecord('Profile', one).valuations['membership-rewards'], 12345);
  assert.equal(validateRecord('Profile', two).valuations['membership-rewards'], 16000);
  assert.equal(one.cards[0].shopperId, 'first');
  assert.equal(two.cards[0].shopperId, 'second');
  assert.throws(() => normalizeProfile('first', 'First', true, {}, [{ ...card, default: true }]));
});

test('a shared card can be available only in Apple Pay', () => {
  const card = { cardId: 'shared-demo', productId: 'chase-sapphire-preferred', methods: ['applePay'],
    enabled: true, default: false, ownership: 'shared' };
  const profile = normalizeProfile('first', 'First', true, {}, [card]);
  assert.equal(validateRecord('Profile', profile).cards[0].ownership, 'shared');
  assert.deepEqual(profile.cards[0].methods, ['applePay']);
  const now = '2026-12-30T18:00:00Z';
  const result = rank(fixture('Visit', { shopperId: 'first', now }), {
    ...catalog(now), profile,
    store: fixture('Store', { category: 'restaurant', acceptedMethods: ['applePay'], acceptedNetworks: ['visa'] }), offers: [],
  });
  assert.equal(result.cardId, 'shared-demo');
  assert.equal(result.method, 'applePay');
});
