import test from 'node:test';
import assert from 'node:assert/strict';
import {
  distanceM, pointInRing, distanceToRingM, ringCenter, ringExtentM, validPoint,
  locate, locationError, isLocationError,
  matchBrand, searchBrands, merchantLabel, scopeOf,
  categoryForTypes, categoryLabel,
  identify, cleanLabel, slugMerchant,
  decide, LIMITS, toStore, placeLabel,
} from '../../src/detect/engine/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';

// Synthetic positions only: an empty spot at 40N 100W in the North American plains.
const BASE = { latitude: 40, longitude: -100 };
const M = { north: 111320, east: 111320 * Math.cos((BASE.latitude * Math.PI) / 180) };
const offset = (point, north, east) => ({ latitude: point.latitude + north / M.north, longitude: point.longitude + east / M.east });
/** Meters north and east of the synthetic base. */
const at = (north, east = 0) => offset(BASE, north, east);
/** A closed square outline of the given full width, centered on a point. */
const square = (center, width) => {
  const h = width / 2;
  return [offset(center, h, h), offset(center, -h, h), offset(center, -h, -h), offset(center, h, -h), offset(center, h, h)];
};
const near = (actual, expected, tolerance = 0.05) => assert.ok(Math.abs(actual - expected) <= expected * tolerance,
  `Expected about ${expected} m, received ${actual}`);

const raw = (key, name, types, point, extra = {}) => ({ key, name, brand: null, types, point, rings: null, ...extra });
const node = (key, name, types, point, extra) => identify(raw(key, name, types, point, extra));
const way = (key, name, types, center, width, extra) => identify(raw(key, name, types, center, { rings: [square(center, width)], ...extra }));
const store = (storeId, merchantId, coordinates, extra = {}) => fixture('Store', { storeId, merchantId, label: storeId,
  category: 'drugstore', coordinates, ...extra });
const FIX = { ...BASE, accuracy: 10 };

function scheduler() {
  let next = 0;
  const timers = new Map();
  return {
    setTimer(fn) { timers.set(++next, fn); return next; },
    clearTimer(id) { timers.delete(id); },
    expire() { const due = [...timers.values()]; timers.clear(); for (const fn of due) fn(); },
    get size() { return timers.size; },
  };
}

function fakeProvider({ oneShot = false } = {}) {
  const calls = { watches: [], cleared: [] };
  const geolocation = {
    getCurrentPosition(success, failure, options) { calls.oneShot = { success, failure, options }; },
    watchPosition(success, failure, options) {
      const id = calls.watches.length + 1;
      calls.watches.push({ id, success, failure, options });
      return id;
    },
    clearWatch(id) { calls.cleared.push(id); },
  };
  if (oneShot) delete geolocation.watchPosition;
  const active = () => calls.watches.at(-1);
  const position = (latitude, longitude, accuracy, timestamp = 0) => ({ coords: { latitude, longitude, accuracy }, timestamp });
  calls.fix = (latitude, longitude, accuracy, timestamp) => (oneShot ? calls.oneShot : active()).success(position(latitude, longitude, accuracy, timestamp));
  calls.fail = code => (oneShot ? calls.oneShot : active()).failure({ code, message: 'synthetic failure' });
  return { geolocation, calls };
}

test('geometry measures short distances, outlines and containment', () => {
  assert.equal(validPoint({ latitude: 91, longitude: 0 }), false);
  assert.equal(validPoint({ latitude: 0, longitude: NaN }), false);
  assert.throws(() => distanceM(BASE, { latitude: 0 }), TypeError);
  near(distanceM(BASE, at(0, 0)), 0, 0);
  near(distanceM(BASE, at(0, 100)), 100);
  near(distanceM(BASE, at(100, 0)), 100);
  const outline = square(at(0, 0), 120);
  assert.equal(pointInRing(BASE, outline), true);
  assert.equal(pointInRing(at(0, 80), outline), false);
  assert.equal(pointInRing(BASE, [[at(0, 0), at(1, 0)]]), false, 'Two vertices are not an outline');
  assert.equal(pointInRing(BASE, [[at(0, 0), at(1, 0), { latitude: 95, longitude: 0 }]]), false, 'An invalid vertex voids an outline');
  assert.equal(distanceToRingM(BASE, outline), 0);
  near(distanceToRingM(at(0, 80), outline), 20);
  near(ringExtentM(ringCenter(outline), outline), 60 * Math.SQRT2);
  assert.equal(ringCenter([[BASE]]), null);
  assert.ok(Number.isNaN(distanceToRingM(BASE, [BASE])));
});

test('locate keeps the most accurate fix and resolves early once it is good enough', async () => {
  const timers = scheduler();
  const { geolocation, calls } = fakeProvider();
  const pending = locate({ provider: geolocation, ...timers });
  calls.fix(40, -100, 80, Date.parse('2026-12-31T18:00:00Z'));
  calls.fix(40.00001, -100.00001, 45);
  let settled = false;
  void pending.then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false, 'An approximate fix must not resolve early');
  calls.fix(40.00002, -100.00002, 12, Date.parse('2026-12-31T18:00:00Z'));
  const fix = await pending;
  assert.deepEqual(fix, { latitude: 40.00002, longitude: -100.00002, accuracy: 12, at: '2026-12-31T18:00:00.000Z' });
  assert.deepEqual(calls.cleared, [1], 'The watch must be released after a fix');
  assert.equal(timers.size, 0);
  assert.equal(calls.watches[0].options.enableHighAccuracy, true);
});

test('locate returns its best fix when the time budget ends', async () => {
  const timers = scheduler();
  const { geolocation, calls } = fakeProvider();
  const pending = locate({ provider: geolocation, ...timers, budgetMs: 4000 });
  calls.fix(40, -100, 90);
  calls.fix(40, -100, 65);
  calls.fix(40, -100, 70);
  timers.expire();
  assert.equal((await pending).accuracy, 65);
});

test('locate waits through a transient error but rejects a permission denial at once', async () => {
  const waiting = scheduler();
  const transient = fakeProvider();
  const pending = locate({ provider: transient.geolocation, ...waiting });
  transient.calls.fail(2);
  let settled = false;
  void pending.finally(() => { settled = true; });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(settled, false, 'A transient error must not end the read');
  transient.calls.fix(40, -100, 15);
  assert.equal((await pending).accuracy, 15);

  const denied = fakeProvider();
  const refusing = locate({ provider: denied.geolocation, ...scheduler() });
  denied.calls.fail(1);
  await assert.rejects(refusing, error => isLocationError(error) && error.code === 'denied');
  assert.equal(denied.calls.cleared.length, 1, 'A denial releases the watch');
});

test('locate reports a timeout when no fix arrives, and keeps a fix when a denial follows it', async () => {
  const timers = scheduler();
  const { geolocation, calls } = fakeProvider();
  const pending = locate({ provider: geolocation, ...timers, budgetMs: 1000 });
  calls.fail(2);
  calls.fail(3);
  assert.equal(timers.size, 1, 'Transient errors leave the budget running');
  timers.expire();
  await assert.rejects(pending, error => error.code === 'timeout' && error.name === 'LocationError');

  const late = scheduler();
  const flaky = fakeProvider();
  const kept = locate({ provider: flaky.geolocation, ...late });
  flaky.calls.fix(40, -100, 55);
  flaky.calls.fail(1);
  assert.equal((await kept).accuracy, 55, 'A fix already in hand survives a later denial');
});

test('locate works with a one-shot provider and maps its error codes', async () => {
  const shot = fakeProvider({ oneShot: true });
  const pending = locate({ provider: shot.geolocation, ...scheduler() });
  shot.calls.fix(40, -100, 8);
  assert.equal((await pending).accuracy, 8);
  for (const [code, expected] of [[1, 'denied'], [2, 'unavailable'], [3, 'timeout']]) {
    const failing = fakeProvider({ oneShot: true });
    const rejection = locate({ provider: failing.geolocation, ...scheduler() });
    failing.calls.fail(code);
    await assert.rejects(rejection, error => error.code === expected);
  }
});

test('locate ignores invalid positions, defaults a missing accuracy and rejects without a provider', async () => {
  const timers = scheduler();
  const { geolocation, calls } = fakeProvider();
  const pending = locate({ provider: geolocation, ...timers });
  calls.fix(95, -100, 5);
  calls.fix(40, -100, NaN);
  assert.equal(timers.size, 1, 'Neither position ended the read');
  timers.expire();
  assert.equal((await pending).accuracy, 100, 'A missing accuracy defaults to 100 m');
  await assert.rejects(locate({ provider: null, ...scheduler() }), error => error.code === 'unavailable');
  await assert.rejects(locate({ provider: {}, ...scheduler() }), error => error.code === 'unavailable');
  assert.throws(() => locate({ budgetMs: 0 }), TypeError);
  assert.throws(() => locationError('elsewhere'), TypeError);
});

test('the brand directory resolves canonical merchant IDs without false matches', () => {
  const brand = (name, types, tag) => matchBrand({ name, types, brand: tag })?.id ?? null;
  const shop = { shop: 'department_store' };
  const pharmacy = { amenity: 'pharmacy' };
  const fuelType = { amenity: 'fuel' };
  const food = { amenity: 'restaurant' };
  const hotel = { tourism: 'hotel' };
  assert.equal(brand('CVS Pharmacy', pharmacy), 'cvs');
  assert.equal(brand('CVS Photo #2213', { amenity: 'photography_studio' }), 'cvs');
  assert.equal(brand('Costco Wholesale', shop), 'costco');
  assert.equal(brand("Sam's Club", shop), 'sams-club', 'Must match the catalog excluded-merchant ID');
  assert.equal(brand("Sam's Club Fuel Center", fuelType), 'sams-club');
  assert.equal(brand("BJ's Wholesale Club", shop), 'bjs');
  assert.equal(brand("BJ's Restaurant & Brewhouse", food), null, 'A same-initial restaurant is not the club');
  assert.equal(brand('Walmart Supercenter', shop), 'walmart');
  assert.equal(brand('Walmart Neighborhood Market', { shop: 'supermarket' }), 'walmart');
  assert.equal(brand('Target', shop), 'target');
  assert.equal(brand('Target Optical', { shop: 'optician' }), 'target');
  assert.equal(brand('Kroger', { shop: 'supermarket' }), 'kroger');
  assert.equal(brand("Trader Joe's", { shop: 'supermarket' }), 'trader-joes');
  assert.equal(brand('H-E-B', { shop: 'supermarket' }), 'heb');
  assert.equal(brand('Giant', { shop: 'supermarket' }), 'giant');
  assert.equal(brand('Giant Burger', food), null, 'An exact-only alias must not match a longer name');
  assert.equal(brand('Shell', fuelType), 'shell');
  assert.equal(brand('Chevron Station 9', fuelType), 'chevron');
  assert.equal(brand('Shellfish Grill', food), null, 'A fuel brand must not match a restaurant');
  assert.equal(brand('Marathon', food), null);
  assert.equal(brand('Marathon', fuelType), 'marathon');
  assert.equal(brand('Circle K', { shop: 'convenience' }), 'circle-k');
  assert.equal(brand('Circle K', fuelType), 'circle-k');
  assert.equal(brand('Tesla Supercharger', { amenity: 'charging_station' }), 'tesla');
  assert.equal(brand('Courtyard by Marriott Dallas', hotel), 'marriott');
  assert.equal(brand('The Ritz-Carlton, Dallas', hotel), 'marriott');
  assert.equal(brand('Fairfield by Marriott Inn & Suites', hotel), 'marriott');
  assert.equal(brand('Fairfield Auto Body', { shop: 'car_repair' }), null, 'A lodging brand must not match a repair shop');
  assert.equal(brand('citizenM Dallas', hotel), null, 'Unverified Bonvoy listings stay unmapped');
  assert.equal(brand('Some Hotel', hotel, 'Westin'), 'marriott', 'A brand tag identifies an unnamed brand place');
  assert.equal(brand('Chipotle Mexican Grill', food), 'chipotle');
  assert.equal(brand('Cava Grill', food), null);
  assert.equal(matchBrand({ name: 'Walmart Supercenter', types: shop, brand: 'Walmart' }).uncertain, true, 'The tag alone must not pick the market variant');
  assert.equal(matchBrand({ name: 'Walmart Neighborhood Market', types: shop, brand: 'Walmart' }).uncertain, undefined);
  assert.equal(merchantLabel('costco'), 'Costco');
  assert.equal(scopeOf({ amenity: 'fuel' }), 'fuel');
  assert.equal(scopeOf({ tourism: 'motel' }), 'lodging');
  assert.equal(scopeOf({ shop: 'supermarket' }), 'shop');
  const search = searchBrands('cos').map(entry => entry.id);
  assert.ok(search.includes('costco') && search.length <= 8);
  assert.deepEqual(searchBrands('c'), []);
  assert.ok(searchBrands('wal').map(entry => entry.id).join() === 'walmart,walgreens' || searchBrands('wal').map(entry => entry.id).join() === 'walgreens,walmart');
  for (const id of ['target', 'walmart', 'costco', 'sams-club', 'bjs', 'marriott']) {
    assert.equal(brand(merchantLabel(id), id === 'marriott' ? hotel : shop, merchantLabel(id) ?? undefined), id, `Brand tag lookup must find ${id}`);
  }
});

test('map types map to categories, with unconfirmed results where issuer coding is uncertain', () => {
  assert.deepEqual(categoryForTypes({ shop: 'supermarket' }), { id: 'grocery', confirmed: true });
  assert.deepEqual(categoryForTypes({ amenity: 'fast_food' }), { id: 'restaurant', confirmed: true });
  assert.deepEqual(categoryForTypes({ amenity: 'fuel' }), { id: 'gas', confirmed: true });
  assert.deepEqual(categoryForTypes({ amenity: 'charging_station' }), { id: 'ev-charging', confirmed: true });
  assert.deepEqual(categoryForTypes({ tourism: 'motel' }), { id: 'travel', confirmed: true });
  assert.deepEqual(categoryForTypes({ amenity: 'train_station' }), { id: 'transit', confirmed: true });
  assert.deepEqual(categoryForTypes({ shop: 'wholesale' }), { id: 'warehouse', confirmed: true });
  assert.deepEqual(categoryForTypes({ shop: 'bakery' }), { id: 'grocery', confirmed: false });
  assert.deepEqual(categoryForTypes({ shop: 'mobile_phone' }), { id: 'phone-plan', confirmed: false });
  assert.deepEqual(categoryForTypes({ shop: 'car_repair' }), { id: 'general', confirmed: true });
  assert.equal(categoryForTypes({ shop: 'mall' }), 'container');
  assert.equal(categoryForTypes({ shop: 'vacant' }), 'skip');
  assert.equal(categoryForTypes({ amenity: 'waste_basket' }), null);
  assert.equal(categoryForTypes({ amenity: 'school' }), null);
  assert.equal(categoryLabel('restaurant'), 'Dining');
  assert.equal(categoryLabel('nope'), null);
});

test('identify turns raw places into candidates and discards anything that is not one merchant', () => {
  const cvs = node('osm-node-1', 'CVS Pharmacy', { amenity: 'pharmacy' }, at(0, 0), { brand: 'CVS' });
  assert.equal(cvs.merchantId, 'cvs');
  assert.equal(cvs.category, 'drugstore');
  assert.equal(cvs.categoryConfirmed, true);
  assert.equal(cvs.categoryBasis, 'brand');
  const costco = way('osm-way-2', 'Costco Wholesale', { shop: 'department_store' }, at(0, 0), 120);
  assert.equal(costco.category, 'warehouse');
  assert.deepEqual(costco.networks, ['visa'], 'Only the reviewed Costco restriction is carried');
  assert.deepEqual(costco.methods, ['applePay', 'physical']);
  assert.equal(costco.rings.length, 1);
  const gas = node('osm-node-3', 'Costco Gas Center', { amenity: 'fuel' }, at(0, 0));
  assert.equal(gas.merchantId, 'costco');
  assert.equal(gas.category, 'gas', 'A fuel desk keeps the gas category over its brand');
  const market = node('osm-node-4', 'Kroger #123', { shop: 'supermarket' }, at(0, 0), { tags: { 'payment:apple_pay': 'no' } });
  assert.equal(market.label, 'Kroger');
  assert.equal(market.methods, null, 'Crowd-sourced payment tags are never read');
  assert.equal(market.networks, null);
  const bjs = node('osm-node-5', "BJ's Restaurant & Brewhouse", { amenity: 'restaurant' }, at(0, 0));
  assert.equal(bjs.merchantId, 'bj-s-restaurant-brewhouse', 'Outside the directory the typed-name rule applies');
  assert.equal(bjs.category, 'restaurant');
  assert.equal(node('osm-node-6', 'Synthetic Mall', { shop: 'mall' }, at(0, 0)), null);
  assert.equal(node('osm-node-7', 'Bench', { amenity: 'bench' }, at(0, 0)), null);
  assert.equal(node('', 'Closed Shop', { shop: 'vacant' }, at(0, 0)), null);
  assert.equal(node('osm-node-8', '', { amenity: 'restaurant' }, at(0, 0)).label, 'Restaurant');
  assert.equal(node('osm-node-9', 'anything', { amenity: 'cafe' }, { latitude: 95, longitude: 0 }), null);
  assert.equal(node('bad key', 'Cafe', { amenity: 'cafe' }, at(0, 0)).key, 'place-cafe');
  assert.equal(cleanLabel('Safeway - Store #1520 - Pharmacy'), 'Safeway - Pharmacy');
  assert.equal(cleanLabel('Walmart Supercenter - Store T-0714'), 'Walmart Supercenter');
  assert.equal(slugMerchant('Le Méridien Hotel'), 'le-meridien-hotel');
  assert.equal(slugMerchant('***'), 'merchant');
});

test('a standalone store whose outline contains the fix matches without asking', () => {
  const market = way('osm-way-10', 'Synthetic Market', { shop: 'supermarket' }, at(0, 0), 140);
  const result = decide(FIX, { nearby: [market] });
  assert.equal(result.status, 'match');
  assert.equal(result.reason, 'inside');
  assert.equal(result.source, 'lookup');
  assert.equal(result.store.storeId, 'osm-way-10');
  assert.equal(result.store.category, 'grocery');
  assert.equal(result.store.confidence, 'confirmed');
  assert.equal(result.store.coordinates, null);
  assert.equal(result.store.address, null);
  assert.deepEqual(result.options, []);
  assert.throws(() => decide({ ...FIX, latitude: 200 }, { nearby: [market] }), TypeError);
});

test('two businesses 14 m apart produce a choice, while 30 m against 90 m produces a match', () => {
  const nearA = node('a', 'Synthetic A', { shop: 'bakery' }, at(10, 0));
  const nearB = node('b', 'Synthetic B', { shop: 'florist' }, at(10, 14));
  const choice = decide(FIX, { nearby: [nearB, nearA] });
  assert.equal(choice.status, 'choice');
  assert.deepEqual(choice.options.map(option => option.key), ['a', 'b'], 'Options are ordered by distance');
  assert.equal(choice.store, null, 'No pick is produced for an ambiguous fix');

  const lone = node('c', 'Synthetic C', { amenity: 'restaurant' }, at(30, 0));
  const far = node('d', 'Synthetic D', { shop: 'florist' }, at(0, 90));
  const result = decide(FIX, { nearby: [far, lone] });
  assert.equal(result.status, 'match');
  assert.equal(result.reason, 'dominant');
  assert.equal(result.store.label, 'Synthetic C');
  assert.equal(decide(FIX, { nearby: [far] }).status, 'match');
});

test('a wider accuracy radius demands a wider lead before a dominant match', () => {
  const lead = node('a', 'Synthetic A', { shop: 'florist' }, at(40, 0));
  const next = node('b', 'Synthetic B', { shop: 'bakery' }, at(0, 100));
  assert.equal(decide(FIX, { nearby: [lead, next] }).status, 'match', 'A 60 m lead matches at 10 m accuracy');
  assert.equal(decide({ ...FIX, accuracy: 120 }, { nearby: [lead, next] }).status, 'choice', 'The same lead is not enough at 120 m accuracy');
});

test('a pharmacy inside a department store produces a choice, and the sub-store uses its host', () => {
  const host = way('host', 'Target', { shop: 'department_store' }, at(20, 0), 160, { brand: 'Target' });
  const pharmacy = node('sub', 'CVS Pharmacy', { amenity: 'pharmacy' }, at(8, 0), { brand: 'CVS' });
  const result = decide(FIX, { nearby: [pharmacy, host] });
  assert.equal(result.status, 'choice');
  assert.deepEqual(result.options.map(option => option.key), ['host', 'sub']);
  assert.equal(toStore(result.options[0]).merchantId, 'target');
  const chosen = toStore(result.options[1]);
  assert.equal(chosen.storeId, 'sub');
  assert.equal(chosen.merchantId, 'target', 'The host processes the payment');
  assert.equal(chosen.label, 'CVS Pharmacy (inside Target)');
  assert.equal(chosen.category, 'grocery');
  assert.equal(chosen.confidence, 'unknown');
  assert.equal(chosen.nested, true);
  assert.equal(placeLabel(result.options[1]), 'CVS Pharmacy (inside Target)');
  assert.equal(placeLabel(result.options[0]), 'Target');

  // Standing in the pharmacy's own outlined area inside the host is a match on the pharmacy.
  const pharmacyArea = way('sub-area', 'CVS Pharmacy', { amenity: 'pharmacy' }, at(10, 0), 30, { brand: 'CVS' });
  const inside = decide(FIX, { nearby: [host, pharmacyArea] });
  assert.equal(inside.status, 'match');
  assert.equal(inside.store.merchantId, 'target');
  assert.equal(inside.store.nested, true);
});

test('a sub-store of the same brand is the same business and never splits the choice', () => {
  const host = way('host', 'Walmart Supercenter', { shop: 'department_store' }, at(10, 0), 200, { brand: 'Walmart' });
  const counter = node('sub', 'Walmart Pharmacy', { amenity: 'pharmacy' }, at(12, 0), { brand: 'Walmart' });
  const result = decide(FIX, { nearby: [counter, host] });
  assert.equal(result.status, 'match');
  assert.equal(result.store.merchantId, 'walmart');
  assert.equal(result.store.confidence, 'unknown', 'A supercenter may be rung up as grocery or general');
  assert.equal(result.store.label, 'Walmart Supercenter');
});

test('a fuel desk of the same brand stays separate from its warehouse', () => {
  const warehouse = way('host', 'Costco Wholesale', { shop: 'department_store' }, at(160, 0), 120, { brand: 'Costco' });
  const fuel = node('fuel', 'Costco Gas Center', { amenity: 'fuel' }, at(80, 0), { brand: 'Costco' });
  const result = decide(FIX, { nearby: [warehouse, fuel] });
  assert.equal(result.status, 'choice', 'Absorbing the fuel desk would have produced a lone match');
  assert.deepEqual(result.options.map(option => option.key), ['fuel', 'host']);
  const gas = toStore(result.options[0]);
  assert.equal(gas.category, 'gas');
  assert.equal(gas.merchantId, 'costco');
  assert.deepEqual(gas.acceptedNetworks, ['visa']);
  assert.equal(toStore(result.options[1]).category, 'warehouse');
});

test('one business mapped twice is collapsed, preferring a remembered record', () => {
  const outline = way('outline', 'CVS Pharmacy', { amenity: 'pharmacy' }, at(0, 0), 60, { brand: 'CVS' });
  const point = node('point', 'CVS Pharmacy', { amenity: 'pharmacy' }, at(5, 0), { brand: 'CVS' });
  const other = node('other', 'Synthetic Deli', { amenity: 'restaurant' }, at(9, 0));
  const result = decide(FIX, { nearby: [point, other, outline] });
  assert.equal(result.status, 'choice');
  assert.deepEqual(result.options.map(option => option.key), ['outline', 'other'], 'The point duplicate is merged into its outline');

  const saved = store('my-cvs', 'cvs', at(6, 0), { label: 'My CVS', acceptedNetworks: ['visa', 'amex'] });
  const merged = decide(FIX, { remembered: [saved], nearby: [point] });
  assert.equal(merged.status, 'match');
  assert.equal(merged.source, 'remembered');
  assert.equal(merged.store, saved, 'The shopper’s own record wins over map data for the same merchant');
});

test('a remembered place within its radius matches without any lookup', () => {
  const saved = store('my-cvs', 'cvs', at(20, 0), { label: 'My CVS' });
  const result = decide(FIX, { remembered: [saved] });
  assert.equal(result.status, 'match');
  assert.equal(result.reason, 'remembered');
  assert.equal(result.source, 'remembered');
  assert.equal(result.store, saved);
  assert.equal(decide(FIX, { remembered: [] }).reason, 'no-remembered');
  assert.equal(decide(FIX, { remembered: [store('far', 'cvs', at(75, 0))] }).status, 'none', 'Outside the radius nothing matches');
  assert.equal(decide(FIX, { remembered: [store('wide', 'cvs', at(45, 0))] }).status, 'none', 'At 10 m accuracy the radius stays at its 25 m floor');
  assert.equal(decide({ ...FIX, accuracy: 50 }, { remembered: [store('wide', 'cvs', at(45, 0))] }).status, 'match', 'A 50 m fix widens the radius to 50 m');
  assert.equal(decide({ ...FIX, accuracy: 150 }, { remembered: [store('wide', 'cvs', at(70, 0))] }).status, 'none', 'The radius never exceeds 60 m');
  const two = decide(FIX, { remembered: [store('one', 'cvs', at(12, 0)), store('two', 'walgreens', at(30, 0))] });
  assert.equal(two.status, 'choice');
  assert.deepEqual(two.options.map(option => option.key), ['one', 'two']);
  assert.equal(toStore(two.options[0]).storeId, 'one');
  assert.equal(decide(FIX, { remembered: [fixture('Store'), { storeId: 'x' }] }).status, 'none', 'Places without coordinates cannot match');
});

test('a coarse fix never matches automatically', () => {
  const coarse = { ...FIX, accuracy: 900 };
  const market = way('osm-way-10', 'Synthetic Market', { shop: 'supermarket' }, at(0, 0), 140);
  const result = decide(coarse, { nearby: [market] });
  assert.equal(result.status, 'choice');
  assert.equal(result.reason, 'coarse');
  assert.equal(toStore(result.options[0]).storeId, 'osm-way-10');
  const remembered = decide(coarse, { remembered: [store('my-cvs', 'cvs', at(20, 0))] });
  assert.equal(remembered.status, 'choice');
  assert.equal(remembered.reason, 'coarse');
});

test('nothing within the choice radius is a none result, and a combined lookup still sees remembered places', () => {
  const far = node('far', 'Synthetic Far', { amenity: 'restaurant' }, at(0, 400));
  const result = decide(FIX, { nearby: [far] });
  assert.equal(result.status, 'none');
  assert.equal(result.reason, 'nothing-nearby');
  assert.equal(result.source, 'lookup');
  const saved = store('my-cvs', 'cvs', at(18, 0), { label: 'My CVS' });
  assert.equal(decide(FIX, { remembered: [saved], nearby: [far] }).store, saved);
  assert.equal(LIMITS.choiceRadiusM, 250);
  const edge = node('edge', 'Synthetic Edge', { amenity: 'restaurant' }, at(0, 150));
  assert.equal(decide(FIX, { nearby: [edge], coverage: 100 }).status, 'none', 'A narrow answer cannot vouch for a place beyond its coverage');
  assert.equal(decide(FIX, { nearby: [edge], coverage: 1000 }).status, 'match', 'Coverage never widens past the choice radius');
  assert.equal(decide(FIX, { nearby: [edge], coverage: Number.NaN }).status, 'match', 'An unusable coverage falls back to the full radius');
});

test('the decision is independent of input order and transient records stay stable and free of location', () => {
  const a = node('a', 'Synthetic A', { amenity: 'restaurant' }, at(10, 0));
  const b = node('b', 'Synthetic B', { shop: 'florist' }, at(12, 10));
  const c = way('c', 'Synthetic C', { amenity: 'cafe' }, at(30, 0), 20);
  const forward = decide(FIX, { nearby: [a, b, c] });
  const backward = decide(FIX, { nearby: [c, b, a] });
  assert.deepEqual(backward, forward);
  assert.deepEqual(toStore(a), toStore(node('a', 'Synthetic A', { amenity: 'restaurant' }, at(10, 0))));
  assert.equal(toStore(a).storeId, 'a');
  assert.equal(JSON.stringify(toStore(c)).includes('latitude'), false, 'A transient store carries no coordinates');
  assert.throws(() => toStore(null), TypeError);
  assert.throws(() => decide({ latitude: 40 }), TypeError);
  assert.throws(() => decide(null), TypeError);
});
