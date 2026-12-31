import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProfile } from '../../src/wallet/profile.mjs';
import { validateRecord } from '../../src/contracts/index.mjs';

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
