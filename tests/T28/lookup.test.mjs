import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLookup, queryFor, radiusFor, parsePlaces, lookupError, isLookupError,
  nearbyPlaces, LIMITS, ENDPOINT,
} from '../../src/detect/osm/index.mjs';
import { identify, decide } from '../../src/detect/engine/index.mjs';

// Synthetic positions only, at the same empty spot the engine tests use.
const BASE = { latitude: 40, longitude: -100, accuracy: 10 };
const at = (north, east = 0, accuracy = 10) => ({
  latitude: BASE.latitude + north / 111320, longitude: BASE.longitude + east / (111320 * Math.cos((40 * Math.PI) / 180)), accuracy,
});
const corner = (north, east) => ({ lat: at(north, east).latitude, lon: at(north, east).longitude });

const NODE = { type: 'node', id: 11, ...corner(8, 0), tags: { name: 'CVS Pharmacy', brand: 'CVS', amenity: 'pharmacy', 'payment:apple_pay': 'no' } };
const WAY = { type: 'way', id: 12, bounds: { minlat: 0, minlon: 0, maxlat: 1, maxlon: 1 },
  geometry: [corner(-40, -40), corner(60, -40), corner(60, 40), corner(-40, 40), corner(-40, -40)],
  tags: { name: 'Costco Wholesale', brand: 'Costco', shop: 'department_store' } };
/** One outline split across two outer ways, plus an inner courtyard way that is not part of the footprint. */
const RELATION = { type: 'relation', id: 13, members: [
  { type: 'way', ref: 1, role: 'outer', geometry: [corner(100, -30), corner(160, -30), corner(160, 30)] },
  { type: 'way', ref: 2, role: 'outer', geometry: [corner(100, -30), corner(100, 30), corner(160, 30)] },
  { type: 'way', ref: 3, role: 'inner', geometry: [corner(120, -5), corner(130, -5), corner(130, 5), corner(120, -30)] },
], tags: { name: 'Synthetic Market', shop: 'supermarket' } };

const json = (elements, status = 200) => new Response(JSON.stringify({ elements }), { status, headers: { 'content-type': 'application/json' } });
const body = init => Object.fromEntries(init.body);

function fakeFetch(responder) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, init });
    if (init.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return responder(init, calls.length);
  };
  return { fetcher, calls };
}

function scheduler() {
  const timers = new Map();
  let next = 0;
  return {
    setTimer(fn) { timers.set(++next, fn); return next; },
    clearTimer(id) { timers.delete(id); },
    get size() { return timers.size; },
  };
}

function clock(start = 1_000_000) {
  let time = start;
  return { now: () => time, advance: ms => { time += ms; } };
}

test('the query carries only a rounded position and a radius, for recognized business types', () => {
  assert.equal(radiusFor(10), 200);
  assert.equal(radiusFor(120), 220);
  assert.equal(radiusFor(5000), 300);
  assert.equal(radiusFor(Number.NaN), 200);
  const query = queryFor({ latitude: 40.123456789, longitude: -100.987654321, accuracy: 10 });
  assert.match(query, /^\[out:json\]\[timeout:10\];\(/);
  assert.match(query, /\);\nout tags geom;$/);
  assert.ok(query.includes('around:200,40.12346,-100.98765'), 'Coordinates are rounded to about one meter');
  assert.ok(!query.includes('40.123456'), 'The full position is never written');
  assert.ok(query.includes('nwr["shop"]["shop"!~"^(mall|vacant|no|closed)$"]'), 'Malls and closed shops are not requested');
  assert.ok(query.includes('nwr["amenity"~"^(restaurant|fast_food|cafe|bar|pub|biergarten|food_court|ice_cream|fuel|charging_station|pharmacy|car_rental|bus_station|train_station|taxi|ferry_terminal|car_wash|car_repair|cinema|theatre|nightclub|casino|post_office|clinic|dentist|doctors|hospital|veterinary|marketplace)$"]'));
  assert.ok(query.includes('nwr["tourism"~"^(hotel|motel|guest_house|hostel|apartment|camp_site|caravan_site|chalet|aparthotel)$"]'));
  assert.ok(query.includes('nwr["office"~"^(travel_agent)$"]'));
  assert.ok(!query.includes('parking'), 'Parking outlines surround stores and are not requested');
  for (const word of ['shopper', 'card', 'offer', 'token', 'history']) assert.ok(!query.includes(word), `The query must not mention ${word}`);
});

test('one request returns raw places with points and outlines, and decides nothing', async () => {
  const timers = scheduler();
  const { fetcher, calls } = fakeFetch(() => json([NODE, WAY, RELATION]));
  const lookup = createLookup({ fetcher, ...timers });
  const result = await lookup(BASE);
  assert.deepEqual(calls.map(call => call.url), [ENDPOINT], 'One request goes to the one named provider');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(Object.keys(body(calls[0].init)), ['data'], 'The body carries the query and nothing else');
  assert.deepEqual(Object.keys(calls[0].init).sort(), ['body', 'method', 'signal'], 'No shopper data travels with the request');
  assert.equal(result.cached, false);
  assert.equal(result.coverage, 200);
  assert.equal(timers.size, 0, 'The timeout is cleared once the request settles');

  const [pharmacy, warehouse, market] = result.places;
  for (const place of result.places) assert.deepEqual(Object.keys(place).sort(), ['brand', 'key', 'name', 'point', 'rings', 'types']);
  assert.equal(pharmacy.key, 'osm-node-11');
  assert.equal(pharmacy.rings.length, 0);
  assert.ok(Math.abs(pharmacy.point.latitude - NODE.lat) < 1e-9);
  assert.equal(warehouse.key, 'osm-way-12');
  assert.equal(warehouse.rings.length, 1);
  assert.ok(Math.abs(warehouse.point.latitude - at(10, 0).latitude) < 1e-9 && Math.abs(warehouse.point.longitude - BASE.longitude) < 1e-9,
    'An outline is placed at its area center, between its 40 m south and 60 m north edges');
  assert.equal(market.key, 'osm-relation-13');
  assert.equal(market.rings.length, 1, 'Split outer ways are joined into one outline');
  assert.equal(market.rings[0].length, 6, 'The inner courtyard is excluded and the ring is closed');
  assert.equal(identify(market).category, 'grocery');

  assert.equal(identify(pharmacy).merchantId, 'cvs', 'Identity is decided by the engine, not the adapter');
  assert.equal(identify(pharmacy).methods, null);
  assert.equal(identify({ ...NODE, types: { shop: 'mall' }, point: { latitude: NODE.lat, longitude: NODE.lon } }), null);
});

test('closed, removed, untagged and misplaced elements are dropped', () => {
  const element = (id, tags, extra = {}) => ({ type: 'node', id, ...corner(0, 0), tags, ...extra });
  const places = parsePlaces([
    element(1, { shop: 'supermarket', disused: 'yes' }),
    element(2, { shop: 'supermarket', abandoned: 'yes' }),
    element(3, { amenity: 'cafe', opening_hours: 'closed' }),
    element(4, { amenity: 'cafe', opening_hours: 'Mo-Su off' }),
    element(5, { amenity: 'bench' }),
    element(6, null),
    { type: 'node', id: 7, lat: 'x', lon: 0, tags: { shop: 'bakery' } },
    element(8, { shop: 'bakery', brand: '  ', name: '  ' }),
    { type: 'way', id: 9, geometry: [corner(0, 0), corner(5, 5)], tags: { amenity: 'fuel' } },
    { type: 'way', id: 10, geometry: 'not a list', tags: { amenity: 'fuel' } },
    { type: 'way', id: 11, tags: { amenity: 'fuel' } },
    { type: 'relation', id: 12, members: 'nope', tags: { shop: 'supermarket' } },
    { type: 'relation', id: 13, members: [{ type: 'way', role: 'outer', geometry: 'nope' }], tags: { shop: 'supermarket' } },
    null,
  ]);
  assert.deepEqual(places.map(place => place.key), ['osm-node-5', 'osm-node-8', 'osm-way-9']);
  assert.equal(places[1].name, null);
  assert.equal(places[1].brand, null);
  assert.equal(places[2].rings.length, 0, 'An open line is not an outline');
  assert.ok(places[2].point, 'An open line still has a midpoint');
  assert.deepEqual(parsePlaces(null), []);
  assert.deepEqual(parsePlaces('nope'), []);
});

test('a repeated opening reuses a recent answer and reports how far it can be trusted', async () => {
  const time = clock();
  const { fetcher, calls } = fakeFetch(() => json([WAY]));
  const lookup = createLookup({ fetcher, now: time.now });
  const first = await lookup(BASE);
  assert.equal(first.cached, false);
  assert.equal(first.coverage, 200, 'A fresh answer is complete out to its radius');
  const again = await lookup({ ...BASE });
  assert.equal(again.cached, true);
  assert.equal(again.coverage, 100, 'A reused answer is trusted only half a radius from the new fix');
  assert.equal(again.places, first.places);
  assert.equal(calls.length, 1, 'The shared service is not asked twice for one spot');

  time.advance(LIMITS.pauseMs + 1);
  const near = await lookup(at(0, 80));
  assert.equal(near.cached, true, 'A fix within half the radius of an earlier one is a cache hit');
  assert.equal(calls.length, 1);

  time.advance(LIMITS.cacheMs + 1);
  const stale = await lookup(BASE);
  assert.equal(stale.cached, false, 'An answer older than a minute is not reused');
  assert.equal(calls.length, 2);

  time.advance(LIMITS.pauseMs + 1);
  const wide = await lookup({ ...at(0, 150), accuracy: 400 });
  assert.equal(wide.cached, false, 'A different radius is a different question');
  assert.equal(wide.coverage, radiusFor(400));
});

test('a pause between requests protects the shared service', async () => {
  const time = clock();
  const { fetcher, calls } = fakeFetch(() => json([]));
  const lookup = createLookup({ fetcher, now: time.now });
  await lookup(BASE);
  await assert.rejects(lookup(at(0, 500)), error => isLookupError(error) && error.code === 'paused');
  assert.equal(calls.length, 1, 'A paused request never reaches the service');
  time.advance(LIMITS.pauseMs);
  await lookup(at(0, 500));
  assert.equal(calls.length, 2);
});

test('the memory of answers is bounded', async () => {
  const time = clock();
  const { fetcher } = fakeFetch(() => json([]));
  const memory = new Map();
  const lookup = createLookup({ fetcher, now: time.now, memory, cacheEntries: 2, pauseMs: 0 });
  for (const east of [0, 500, 1000, 1500]) await lookup(at(0, east));
  assert.equal(memory.size, 2, 'Only the newest answers are kept');
  assert.equal((await lookup(at(0, 0))).cached, false, 'The oldest answer has been forgotten');
});

test('a timeout, a cancellation and a network failure are told apart', async () => {
  const hanging = init => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
  const slow = fakeFetch(hanging);
  await assert.rejects(createLookup({ fetcher: slow.fetcher, timeoutMs: 20 })(BASE), error => error.code === 'timeout' && error.message === 'The lookup took too long.');

  const waiting = fakeFetch(hanging);
  const controller = new AbortController();
  const pending = createLookup({ fetcher: waiting.fetcher, timeoutMs: 2000 })(BASE, { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, error => error.code === 'aborted');

  const gone = fakeFetch(() => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(createLookup({ fetcher: gone.fetcher })(BASE), error => error.code === 'offline');

  const abortedAlready = fakeFetch(hanging);
  await assert.rejects(createLookup({ fetcher: abortedAlready.fetcher })(BASE, { signal: AbortSignal.abort() }), error => error.code === 'aborted');

  const unreadable = fakeFetch(async () => ({ ok: true, text: () => Promise.reject(new DOMException('Aborted', 'AbortError')) }));
  const cancelBody = new AbortController();
  const reading = createLookup({ fetcher: unreadable.fetcher })(BASE, { signal: cancelBody.signal });
  cancelBody.abort();
  await assert.rejects(reading, error => error.code === 'aborted');
});

test('service errors and unreadable bodies are typed', async () => {
  const cases = [
    [() => json([], 429), 'busy'], [() => json([], 504), 'busy'], [() => json([], 509), 'busy'],
    [() => json([], 406), 'unavailable'], [() => json([], 500), 'unavailable'],
    [() => new Response('<html><h1>406 Not Acceptable</h1></html>', { status: 200 }), 'malformed'],
    [() => new Response('{"remark": "runtime error: Query ran out of memory"}', { status: 200 }), 'unavailable'],
    [() => new Response('{"osm3s": {}}', { status: 200 }), 'malformed'],
    [() => new Response('[]', { status: 200 }), 'malformed'],
  ];
  for (const [respond, code] of cases) {
    const { fetcher } = fakeFetch(respond);
    const lookup = createLookup({ fetcher, now: clock().now });
    await assert.rejects(lookup(BASE), error => isLookupError(error) && error.code === code, `Expected ${code}`);
  }
  const big = fakeFetch(() => json([NODE]));
  await assert.rejects(createLookup({ fetcher: big.fetcher, maxElements: 0 })(BASE), error => error.code === 'too-large');
  await assert.rejects(createLookup({ fetcher: big.fetcher, maxChars: 10 })(BASE), error => error.code === 'too-large');
  const heavy = fakeFetch(() => new Response('{}', { status: 200, headers: { 'content-length': String(LIMITS.maxChars + 1) } }));
  await assert.rejects(createLookup({ fetcher: heavy.fetcher })(BASE), error => error.code === 'too-large');
  const empty = fakeFetch(() => json([]));
  assert.deepEqual(await createLookup({ fetcher: empty.fetcher })(BASE), { places: [], coverage: 200, cached: false });
});

test('an invalid position never reaches the network, and unknown error codes are rejected', async () => {
  const { fetcher, calls } = fakeFetch(() => json([]));
  await assert.rejects(createLookup({ fetcher })({ latitude: 95, longitude: 0 }), error => error.code === 'invalid');
  await assert.rejects(createLookup({ fetcher })(null), error => error.code === 'invalid');
  assert.equal(calls.length, 0);
  assert.throws(() => lookupError('elsewhere'), TypeError);
  assert.equal(typeof nearbyPlaces, 'function');
  assert.equal(LIMITS.maxRadiusM, 300, 'The contract promises a radius of at most 300 m');
});

test('a looked-up answer feeds the engine end to end', async () => {
  const fix = at(20, 0, 12);
  const neighbor = { type: 'node', id: 21, ...corner(90, 0), tags: { name: 'Synthetic Deli', amenity: 'restaurant' } };
  const { fetcher } = fakeFetch(() => json([WAY, neighbor, RELATION]));
  const lookup = createLookup({ fetcher, now: clock().now });
  const answer = await lookup(fix);
  const candidates = answer.places.map(identify).filter(Boolean);
  const result = decide(fix, { nearby: candidates, coverage: answer.coverage });
  assert.equal(result.status, 'match');
  assert.equal(result.reason, 'inside');
  assert.equal(result.store.label, 'Costco Wholesale');
  assert.deepEqual(result.store.acceptedNetworks, ['visa']);
  assert.equal(result.store.coordinates, null);
  assert.ok(!JSON.stringify(result.store).includes('100.'), 'No part of the position reaches the store record');
});
