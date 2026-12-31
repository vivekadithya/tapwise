import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, previewBackup } from '../../src/storage/index.mjs';
import { makeSnapshot } from '../../src/snapshot/index.mjs';
import { catalog } from '../../src/catalog/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';

test('private arrival JSON excludes address, coordinates, card identity and trip records', () => {
  const now = '2027-01-01T00:00:00Z';
  const state = emptyState('private-shopper');
  state.profile = fixture('Profile', { shopperId: state.shopperId,
    cards:[fixture('Card',{ shopperId: state.shopperId, cardId:'private-card', productId:'amex-everyday' })] });
  state.stores.push(fixture('Store', { address:'12 Private Street', coordinates:{ latitude: 30, longitude: 90 } }));
  const exported = makeSnapshot({ state, revision: 12, ...catalog(now), privateMode: true }, now);
  assert.deepEqual(Object.values(exported.stores)[0], { label: 'CVS', pick: null, base: null });
  for (const privateField of ['private-shopper','private-card','Private Street','coordinates']) {
    assert.ok(!JSON.stringify(exported).includes(privateField));
  }
  const backup = previewBackup({ version: 1, revision: 12, shopperId: state.shopperId, state });
  assert.equal(backup.state.stores[0].address, '12 Private Street');
});
