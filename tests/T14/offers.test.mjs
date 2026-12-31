import test from 'node:test';
import assert from 'node:assert/strict';
import { offerRecord, rakutenUrl } from '../../src/offers-ui/index.mjs';
const base = { id: 'demo', source: 'rakuten', cardId: 'amex', merchantId: 'cvs', kind: 'percent',
  value: '5', minimum: '0', cap: '', expiry: '2099-01-02', uses: '1', channel: 'inStore', method: 'physical',
  activated: false, linked: false, termsChecked: false, compatible: ['allow:amex:example'], exclusive: false };
test('a Rakuten lead requires explicit confirmation, independent of the issuer link', () => {
  const unknown = offerRecord(base, 'demo-shopper', '2099-01-01T00:00:00Z');
  assert.equal(unknown.activation, 'unconfirmed');
  assert.equal(unknown.linkedCard, 'unconfirmed');
  assert.equal(unknown.basisPoints, 500);
  assert.equal(unknown.evidence.exclusionsCleared, false);
  const active = offerRecord({ ...base, activated: true, termsChecked: true, linked: true, exclusive: true },
    'demo-shopper', '2099-01-01T00:00:00Z');
  assert.equal(active.activation, 'confirmed');
  assert.deepEqual(active.stackRestrictions, ['exclusive']);
  assert.match(rakutenUrl, /rakuten\.com\/in-store/);
});
