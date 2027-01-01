import test from 'node:test';
import assert from 'node:assert/strict';
import { canConfirmCategory, createDetection, sourceNote } from '../../src/here/controller.mjs';
import { headingFor } from '../../src/here/index.mjs';
import { lookupError } from '../../src/detect/osm/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';

// Synthetic positions only, at the empty spot the engine tests use.
const BASE = { latitude: 40, longitude: -100, accuracy: 10 };
const at = (north, east = 0) => ({
  latitude: BASE.latitude + north / 111320, longitude: BASE.longitude + east / (111320 * Math.cos((40 * Math.PI) / 180)),
});
const square = (center, width) => {
  const corner = (north, east) => ({ latitude: center.latitude + north / 111320, longitude: center.longitude + east / (111320 * Math.cos((40 * Math.PI) / 180)) });
  const h = width / 2;
  return [corner(h, h), corner(-h, h), corner(-h, -h), corner(h, -h), corner(h, h)];
};
const raw = (key, name, types, point, extra = {}) => ({ key, name, brand: null, types, point, rings: null, ...extra });
const MARKET = raw('osm-way-1', 'Synthetic Market', { shop: 'supermarket' }, BASE, { rings: [square(BASE, 140)] });
const TARGET = raw('osm-way-2', 'Target', { shop: 'department_store' }, at(20), { rings: [square(at(20), 160)], brand: 'Target' });
const CVS = raw('osm-node-3', 'CVS Pharmacy', { amenity: 'pharmacy' }, at(8), { brand: 'CVS' });
const saved = (storeId, merchantId, coordinates = null, extra = {}) => fixture('Store',
  { storeId, merchantId, label: storeId === 'cvs-main' ? 'CVS Main' : storeId, category: 'drugstore', confidence: 'confirmed', coordinates, ...extra });

const provider = kind => ({
  getCurrentPosition(success, failure) {
    if (kind === 'fix') success({ coords: BASE, timestamp: 0 });
    else failure({ code: kind === 'denied' ? 1 : 2 });
  },
});

function setup({
  kind = 'fix', places = [], coverage = 200, allowed = false, online = true,
  remembered = [], stores = [], initialStore = null, slow = false,
} = {}) {
  const calls = { lookups: 0, allowed: 0, remembers: [], positions: [] };
  const options = {
    provider: provider(kind),
    lookup: async position => {
      calls.lookups++;
      calls.positions.push(position);
      if (calls.failWith) throw lookupError(calls.failWith);
      const answer = { places, coverage, cached: false };
      return slow ? new Promise(done => { calls.release = () => done(answer); }) : answer;
    },
    remembered: () => remembered,
    saved: () => stores,
    lookupAllowed: () => allowed,
    allowLookup: () => { calls.allowed++; allowed = true; },
    online: () => online,
    remember: async (store, position) => { calls.remembers.push({ store, position }); return { ...store, coordinates: position }; },
    initialStore,
  };
  const detection = createDetection(options);
  const seen = [];
  detection.subscribe(state => seen.push(state.phase));
  return { detection, calls, seen, options };
}

test('a match from the lookup becomes the store without a tap, and the fix stays out of the state', async () => {
  const { detection, calls, seen } = setup({ places: [MARKET], allowed: true });
  await detection.start();
  assert.equal(detection.state.phase, 'ready');
  assert.equal(detection.state.store.label, 'Synthetic Market');
  assert.equal(detection.state.store.category, 'grocery');
  assert.equal(detection.state.source, 'lookup');
  assert.equal(detection.state.reason, 'inside');
  assert.equal(calls.lookups, 1);
  assert.equal(sourceNote(detection.state), 'You are here · OpenStreetMap');
  assert.deepEqual(seen.at(-1), 'ready');
  assert.ok(seen.includes('locating'), 'The screen hears that a read began');
  const serialized = JSON.stringify(detection.state);
  assert.ok(!serialized.includes('latitude') && !serialized.includes('longitude') && !serialized.includes('40.'),
    'No part of the fix or a map outline reaches the screen state');
  assert.equal(headingFor(detection.state), 'Which store are you in?');
});

test('a remembered place answers before any lookup', async () => {
  const place = saved('cvs-main', 'cvs', at(12));
  const { detection, calls } = setup({ places: [MARKET], allowed: true, remembered: [place] });
  await detection.start();
  assert.equal(detection.state.phase, 'ready');
  assert.equal(detection.state.store, place);
  assert.equal(detection.state.source, 'remembered');
  assert.equal(calls.lookups, 0, 'No coordinates leave the device for a remembered place');
  assert.equal(sourceNote(detection.state), 'Remembered place');
});

test('a denied permission leaves manual search, and a brand can be chosen offline', async () => {
  const { detection, calls } = setup({ kind: 'denied', allowed: true });
  await detection.start();
  assert.equal(detection.state.phase, 'permission');
  assert.equal(detection.state.error.code, 'denied');
  assert.equal(calls.lookups, 0);
  detection.openSearch();
  assert.equal(detection.state.searching, true);
  const found = detection.search('cos');
  assert.equal(found[0].kind, 'brand');
  assert.equal(found[0].brand.id, 'costco');
  detection.select(found[0]);
  assert.equal(detection.state.phase, 'ready');
  assert.equal(detection.state.searching, false);
  assert.equal(detection.state.store.storeId, 'brand-costco');
  assert.equal(detection.state.store.merchantId, 'costco');
  assert.deepEqual(detection.state.store.acceptedNetworks, ['visa']);
  assert.equal(detection.state.store.coordinates, null);
  assert.equal(sourceNote(detection.state), 'Chosen by you');
  assert.throws(() => detection.select({ kind: 'other' }), TypeError);
});

test('a lost fix is reported as unavailable and a retry can succeed', async () => {
  const { detection } = setup({ kind: 'lost', allowed: true, places: [MARKET] });
  await detection.start();
  assert.equal(detection.state.phase, 'unavailable');
  assert.equal(detection.state.error.code, 'unavailable');
  const retry = createDetection({ provider: provider('fix'), lookup: async () => ({ places: [MARKET], coverage: 200 }), lookupAllowed: () => true });
  await retry.start();
  assert.equal(retry.state.phase, 'ready');
  assert.equal(headingFor(detection.state), 'Which store are you in?');
});

test('the lookup waits for consent, and declining keeps manual search', async () => {
  const { detection, calls } = setup({ places: [MARKET] });
  await detection.start();
  assert.equal(detection.state.phase, 'consent');
  assert.equal(calls.lookups, 0, 'Nothing is sent before the shopper enables the lookup');
  detection.openSearch();
  assert.equal(detection.state.searching, true, 'Declining leaves the manual search open');
  detection.closeSearch();
  await detection.allowLookup();
  assert.equal(calls.allowed, 1, 'The host is told to remember the setting');
  assert.equal(calls.lookups, 1);
  assert.equal(detection.state.phase, 'ready');
});

test('an ambiguous result asks first, and a chosen sub-store uses its host', async () => {
  const { detection } = setup({ places: [TARGET, CVS], allowed: true });
  await detection.start();
  assert.equal(detection.state.phase, 'choice');
  assert.equal(detection.state.store, null, 'No pick is produced while the store is ambiguous');
  assert.deepEqual(detection.state.options.map(option => option.label), ['Target', 'CVS Pharmacy (inside Target)'],
    'Options show the sub-store with its host');
  assert.deepEqual(Object.keys(detection.state.options[1]).sort(), ['contains', 'distance', 'key', 'kind', 'label'],
    'An option carries a name and a distance, never a coordinate');
  assert.ok(!JSON.stringify(detection.state).includes('latitude'));
  detection.choose(detection.state.options[1]);
  assert.equal(detection.state.phase, 'ready');
  assert.equal(detection.state.store.label, 'CVS Pharmacy (inside Target)');
  assert.equal(detection.state.store.merchantId, 'target');
  assert.equal(detection.state.store.confidence, 'unknown');
  assert.equal(detection.state.reason, 'chosen');
  assert.throws(() => detection.choose(null), TypeError);
});

test('nothing nearby, a failed lookup and being offline each leave a way forward', async () => {
  const empty = setup({ places: [], allowed: true });
  await empty.detection.start();
  assert.equal(empty.detection.state.phase, 'none');
  empty.detection.openSearch();
  assert.equal(empty.detection.state.searching, true);

  const busy = setup({ places: [MARKET], allowed: true });
  busy.calls.failWith = 'busy';
  await busy.detection.start();
  assert.equal(busy.detection.state.phase, 'failed');
  assert.equal(busy.detection.state.error.code, 'busy');
  assert.match(busy.detection.state.error.message, /busy/);
  assert.ok(busy.seen.includes('looking'), 'The screen hears that a lookup began');
  delete busy.calls.failWith;
  await busy.detection.retryLookup();
  assert.equal(busy.detection.state.phase, 'ready');
  assert.equal(busy.calls.lookups, 2);

  const offline = setup({ places: [MARKET], allowed: true, online: false });
  await offline.detection.start();
  assert.equal(offline.detection.state.phase, 'failed');
  assert.equal(offline.detection.state.error.code, 'offline');
  assert.equal(offline.calls.lookups, 0, 'An offline opening sends nothing');

  const known = setup({ remembered: [saved('cvs-main', 'cvs', at(12))], online: false });
  await known.detection.start();
  assert.equal(known.detection.state.phase, 'ready', 'A remembered place still answers offline');
});

test('manual search covers saved stores, brands and categories', async () => {
  const place = saved('cvs-main', 'cvs', null, { aliases: ['Corner Drug'] });
  const { detection } = setup({ stores: [place] });
  const all = detection.search('');
  assert.deepEqual(all.filter(item => item.kind === 'saved').map(item => item.label), ['CVS Main']);
  assert.ok(all.some(item => item.kind === 'category' && item.id === 'restaurant'), 'Categories are offered for an empty search');
  assert.ok(!all.some(item => item.kind === 'category' && item.id === 'dining'), 'Categories are listed by their ID, not their label');
  assert.ok(!all.some(item => item.kind === 'category' && item.id === 'general'), 'General spend is not offered as a search result');
  assert.equal(detection.search('corner')[0].kind, 'saved', 'Aliases are searched');
  assert.equal(detection.search('trad')[0].brand.id, 'trader-joes');
  assert.equal(detection.search('wal').some(item => item.kind === 'saved'), false, 'A brand already saved is not offered twice');
  const dining = detection.search('dining').find(item => item.kind === 'category');
  assert.equal(dining.id, 'restaurant');
  detection.select(dining);
  assert.equal(detection.state.store.storeId, 'category-restaurant');
  assert.equal(detection.state.store.merchantId, 'category-restaurant');
  assert.equal(detection.state.store.category, 'restaurant');
  assert.equal(detection.state.store.confidence, 'confirmed');
  detection.select(all.find(item => item.kind === 'saved'));
  assert.equal(detection.state.store, place);
  assert.equal(detection.state.source, 'saved');
  assert.equal(sourceNote(detection.state), 'Chosen by you', 'A saved store picked by hand is the shopper’s choice');
});

test('category confirmation applies to a transient store only', async () => {
  const { detection } = setup({ places: [TARGET], allowed: true });
  await detection.start();
  assert.equal(detection.state.phase, 'ready', 'The department store alone contains the fix');
  assert.equal(detection.state.store.label, 'Target');
  assert.equal(detection.state.store.confidence, 'unknown', 'A superstore may be rung up as grocery or general');
  const before = detection.state.store;
  detection.confirmCategory('grocery');
  assert.equal(detection.state.store.confidence, 'confirmed');
  assert.equal(detection.state.store.category, 'grocery');
  assert.equal(detection.state.store.storeId, before.storeId, 'Confirming keeps the stable ID');
  assert.throws(() => detection.confirmCategory('elsewhere'), TypeError);
  detection.confirmCategory(null);
  assert.equal(detection.state.store.confidence, 'unknown');
  detection.select({ kind: 'saved', store: saved('cvs-main', 'cvs') });
  detection.confirmCategory('gas');
  assert.equal(detection.state.store.category, 'drugstore', 'A saved record is never changed from this screen');
  assert.equal(canConfirmCategory({ store: before, source: 'manual' }), true);
  assert.equal(canConfirmCategory({ store: before, source: 'remembered' }), false);
  assert.equal(canConfirmCategory({ store: null, source: 'lookup' }), false);
});

test('remembering a place hands over the fix only when the shopper asks', async () => {
  const place = saved('cvs-main', 'cvs', at(12));
  const { detection, calls } = setup({ places: [MARKET], allowed: true });
  await detection.start();
  assert.equal(calls.remembers.length, 0);
  await detection.rememberPlace();
  assert.equal(calls.remembers.length, 1);
  const released = calls.remembers[0].position;
  assert.deepEqual([released.latitude, released.longitude, released.accuracy], [BASE.latitude, BASE.longitude, BASE.accuracy],
    'The fix is released for this one request');
  assert.deepEqual(calls.remembers[0].store.storeId, 'osm-way-1');
  assert.equal(detection.state.store.coordinates.latitude, BASE.latitude, 'The saved record now carries the place');
  assert.equal(detection.state.source, 'remembered');
  assert.equal(detection.state.remembered, true);
  assert.equal(sourceNote(detection.state), 'Remembered place');
  const remembered = setup({ remembered: [place] });
  await remembered.detection.start();
  await remembered.detection.rememberPlace();
  assert.equal(remembered.calls.remembers.length, 1);
});

test('the last used store shows while locating and stays when nothing is found', async () => {
  const last = saved('cvs-main', 'cvs');
  const { detection, seen } = setup({ initialStore: last, places: [], allowed: true });
  assert.equal(detection.state.phase, 'idle');
  assert.equal(detection.state.source, 'saved');
  assert.equal(sourceNote(detection.state), 'Last used');
  await detection.start();
  assert.equal(detection.state.phase, 'none');
  assert.equal(detection.state.store, last);
  assert.deepEqual(seen, ['locating', 'looking', 'none']);
  const fresh = setup({ initialStore: last, places: [MARKET], allowed: true });
  await fresh.detection.start();
  assert.equal(fresh.detection.state.store.label, 'Synthetic Market', 'A detected store replaces the last used one');
});

test('a disposed controller ignores late answers and stops notifying', async () => {
  const { detection, calls, seen } = setup({ slow: true, allowed: true });
  const pending = detection.start();
  for (let turn = 0; turn < 6 && !calls.release; turn++) await Promise.resolve();
  assert.equal(typeof calls.release, 'function');
  detection.dispose();
  const heard = seen.length;
  const before = detection.state;
  calls.release();
  await pending;
  assert.equal(detection.state, before);
  assert.equal(seen.length, heard, 'No render is requested after disposal');
  assert.throws(() => createDetection({}), TypeError, 'A lookup function is required');
});

test('choosing a category while looking up a store wins over a late map response', async () => {
  const { detection, calls } = setup({ places: [MARKET], slow: true, allowed: true });
  const pending = detection.start();
  for (let turn = 0; turn < 6 && !calls.release; turn++) await Promise.resolve();
  detection.openSearch();
  detection.select(detection.search('Dining').find(item => item.kind === 'category'));
  calls.release();
  await pending;
  assert.equal(detection.state.store.category, 'restaurant');
  assert.equal(detection.state.source, 'manual');
});
