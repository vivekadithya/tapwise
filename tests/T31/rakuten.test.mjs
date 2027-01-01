import assert from 'node:assert/strict';
import test from 'node:test';
import { findRakutenOffer } from '../../src/checkout/rakuten.mjs';

const store = { merchantId: 'cvs', label: 'CVS Pharmacy #123' };
const sample = { version: 1, coverage: 'partial', checkedAt: '2026-12-31T00:00:00Z',
  offers: [{ merchant: 'CVS Pharmacy', rate: '5%' }, { merchant: 'Nordstrom Rack', rate: '2%' }] };
const now = '2026-12-31T12:00:00Z';

test('shows a current advertised offer only for a matching store', () => {
  assert.equal(findRakutenOffer(sample, store, now)?.rate, '5%');
  assert.equal(findRakutenOffer(sample, { merchantId: 'nordstrom', label: 'Nordstrom' }, now), null);
  assert.equal(findRakutenOffer(sample, { ...store, label: 'CVS Pharmacy (inside Target)' }, now), null);
  assert.equal(findRakutenOffer(sample, store, '2027-01-02T00:00:00Z'), null);
  assert.equal(findRakutenOffer(sample, store, '2026-12-30T00:00:00Z'), null);
  assert.equal(findRakutenOffer(null, store, now), null);
});

test('conflicting rates cannot produce an activation prompt', () => {
  assert.equal(findRakutenOffer({ ...sample, offers: [...sample.offers, { merchant: 'CVS', rate: '10%' }] }, store, now), null);
});
