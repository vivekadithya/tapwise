import test from 'node:test';
import assert from 'node:assert/strict';
import { merchantOptions } from '../../src/offers-ui/index.mjs';
import { identify, toStore } from '../../src/detect/engine/index.mjs';

test('offer merchants reuse the detected canonical ID and keep saved branches first', () => {
  const cvs = toStore(identify({ key: 'node-1', name: 'CVS Pharmacy', point: { latitude: 0, longitude: 0 }, types: { amenity: 'pharmacy' } }));
  const options = merchantOptions([
    { merchantId: 'shop-local', label: 'Local Store' },
    { merchantId: 'target', label: 'My Target' },
    { merchantId: 'target', label: 'Other Target' },
  ], cvs);
  assert.deepEqual(options.slice(0, 2), [['shop-local', 'Local Store'], ['target', 'My Target']]);
  assert.ok(options.some(([id]) => id === 'costco'));
  assert.equal(options.filter(([id]) => id === 'target').length, 1);
  assert.equal(options.filter(([id]) => id === 'cvs').length, 1);
  assert.deepEqual(options.at(-1), ['cvs', 'CVS Pharmacy · Detected at checkout']);
});

test('unreviewed detected merchants require saving, and older offers remain editable', () => {
  const detected = { merchantId: 'local-market', label: 'Local Market' };
  assert.ok(!merchantOptions([], detected).some(([id]) => id === 'local-market'));
  assert.deepEqual(merchantOptions([detected], detected)[0], ['local-market', 'Local Market']);
  assert.deepEqual(merchantOptions([], null, 'legacy-shop').at(-1), ['legacy-shop', 'legacy-shop']);
});
