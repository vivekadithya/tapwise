/**
 * One request to the OpenStreetMap Overpass API for the businesses around a fix.
 *
 * This module asks for no consent and decides no identity: it sends a rounded position and a search
 * radius to one named provider and returns raw places for the engine to identify. It keeps what it
 * learned only in memory, for a minute, so a repeated opening does not ask twice.
 * Tests inject a fetcher; nothing here calls the network on its own.
 */

import { NON_MERCHANT_SHOPS, TYPE_KEYS, distanceM, ringCenter, validPoint } from '../engine/index.mjs';

export const ENDPOINT = 'https://overpass-api.de/api/interpreter';

export const LIMITS = Object.freeze({
  // A wide radius is needed to see the runner-up, not only the nearest business.
  minRadiusM: 200,
  maxRadiusM: 300,
  accuracyMarginM: 100,
  timeoutMs: 8000,
  pauseMs: 5000,
  cacheMs: 60000,
  cacheEntries: 8,
  maxChars: 2000000,
  maxElements: 1000,
});

const MESSAGES = Object.freeze({
  invalid: 'A valid position is required.',
  offline: 'You appear to be offline.',
  busy: 'The map service is busy. Wait a moment and try again.',
  paused: 'Wait a few seconds before looking up again.',
  unavailable: 'Nearby stores could not be looked up right now.',
  aborted: 'The lookup was canceled.',
  timeout: 'The lookup took too long.',
  malformed: 'The map service returned something TapWise could not read.',
  'too-large': 'The map service returned too much to read safely.',
});

export function lookupError(code, cause) {
  if (!Object.hasOwn(MESSAGES, code)) throw new TypeError(`Unknown lookup error: ${code}`);
  return Object.assign(new Error(MESSAGES[code]), { name: 'LookupError', code, cause });
}

export const isLookupError = error => error?.name === 'LookupError';

const finite = Number.isFinite;
const rounded = (value, places) => (finite(value) ? Number(value.toFixed(places)) : null);

/** Search radius for an accuracy in meters. Wider fixes search wider, within fixed bounds. */
export function radiusFor(accuracy) {
  const meters = finite(accuracy) && accuracy >= 0 ? accuracy : 100;
  return Math.round(Math.min(LIMITS.maxRadiusM, Math.max(LIMITS.minRadiusM, meters + LIMITS.accuracyMarginM)));
}

/** The Overpass QL for one fix. Coordinates are written with five decimals, about one meter. */
export function queryFor(fix, radius = radiusFor(fix?.accuracy)) {
  const lat = Number(fix.latitude).toFixed(5);
  const lon = Number(fix.longitude).toFixed(5);
  const around = `around:${radius},${lat},${lon}`;
  const exact = values => `^(${values.join('|')})$`;
  const lines = [
    `nwr["shop"]["shop"!~"${exact(NON_MERCHANT_SHOPS)}"](${around});`,
    `nwr["amenity"~"${exact(TYPE_KEYS.amenity)}"](${around});`,
    `nwr["tourism"~"${exact(TYPE_KEYS.tourism)}"](${around});`,
    `nwr["office"~"${exact(TYPE_KEYS.office)}"](${around});`,
    `nwr["leisure"~"${exact(TYPE_KEYS.leisure)}"](${around});`,
  ];
  return `[out:json][timeout:10];(\n${lines.join('\n')}\n);\nout tags geom;`;
}

const same = (a, b) => a.latitude === b.latitude && a.longitude === b.longitude;
const pointOf = ({ lat, lon }) => (finite(lat) && finite(lon) ? { latitude: lat, longitude: lon } : null);

/** Join outline pieces that share end points into closed rings. Open lines are not outlines. */
function ringsFromWays(ways) {
  const pending = ways.filter(way => Array.isArray(way) && way.length >= 2).map(way => way.filter(Boolean));
  const rings = [];
  while (pending.length) {
    let line = pending.shift();
    let closed = line.length > 3 && same(line[0], line[line.length - 1]);
    for (let guard = 0; !closed && guard < pending.length; guard++) {
      const tail = line[line.length - 1];
      const index = pending.findIndex(piece => same(tail, piece[0]) || same(tail, piece[piece.length - 1]));
      if (index < 0) break;
      const [piece] = pending.splice(index, 1);
      line = line.concat(same(tail, piece[0]) ? piece : piece.reverse());
      closed = same(line[0], line[line.length - 1]);
    }
    if (closed) rings.push(line);
  }
  return rings;
}

const mean = points => {
  const total = points.reduce((sum, point) => ({ latitude: sum.latitude + point.latitude, longitude: sum.longitude + point.longitude }),
    { latitude: 0, longitude: 0 });
  return pointOf({ lat: total.latitude / points.length, lon: total.longitude / points.length });
};

/** A place that has closed or been removed must never be offered. */
function isDead(tags) {
  const hours = String(tags.opening_hours ?? '').trim();
  return ['disused', 'abandoned', 'removed', 'destroyed', 'razed'].some(key => tags[key] === 'yes')
    || /^(?:mo-su\s+)?(?:closed|off)$/i.test(hours);
}

/** Turn Overpass elements into raw places: key, name, brand, types, point and outlines. */
export function parsePlaces(elements) {
  const places = [];
  for (const element of Array.isArray(elements) ? elements : []) {
    const tags = element?.tags;
    if (!tags || typeof tags !== 'object' || Array.isArray(tags) || isDead(tags)) continue;
    const outline = (Array.isArray(element.geometry) ? element.geometry : []).map(pointOf).filter(Boolean);
    const rings = element.type === 'way'
      ? ringsFromWays([outline])
      : element.type === 'relation'
        ? ringsFromWays((Array.isArray(element.members) ? element.members : [])
          .filter(member => member?.type === 'way' && member.role !== 'inner')
          .map(member => (Array.isArray(member.geometry) ? member.geometry : []).map(pointOf)))
        : [];
    const point = element.type === 'node'
      ? pointOf(element)
      : rings.length ? ringCenter(rings[0]) : outline.length ? mean(outline) : null;
    if (!point || !validPoint(point)) continue;
    const types = {};
    for (const group of Object.keys(TYPE_KEYS)) {
      if (typeof tags[group] === 'string' && tags[group]) types[group] = tags[group];
    }
    places.push({
      key: `osm-${element.type}-${element.id}`,
      name: typeof tags.name === 'string' && tags.name.trim() ? tags.name.trim() : null,
      brand: typeof tags.brand === 'string' && tags.brand.trim() ? tags.brand.trim() : null,
      types, point, rings,
    });
  }
  return places;
}

const classify = (cause, timedOut, aborted) => {
  if (timedOut) return 'timeout';
  if (aborted) return 'aborted';
  return 'offline';
};

/**
 * Make `nearbyPlaces(fix, {signal})`. It resolves to {places, coverage, cached}: the raw places, how many
 * meters around the fix the list is complete for, and whether a recent answer was reused.
 * Rejects with a LookupError whose code is one of: invalid, offline, busy, paused, unavailable,
 * aborted, timeout, malformed, too-large.
 */
export function createLookup({
  fetcher = globalThis.fetch, endpoint = ENDPOINT, setTimer = globalThis.setTimeout,
  clearTimer = globalThis.clearTimeout, now = () => Date.now(), memory = new Map(), ...limits
} = {}) {
  const bound = { ...LIMITS, ...limits };
  let lastRequestAt = -Infinity;
  let serial = 0;

  async function request(query, signal) {
    const controller = new AbortController();
    let timedOut = false;
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) controller.abort();
    const timer = setTimer(() => {
      timedOut = true;
      controller.abort();
    }, bound.timeoutMs);
    const failure = cause => lookupError(classify(cause, timedOut, signal?.aborted), cause);
    try {
      let response;
      try {
        response = await fetcher(endpoint, { method: 'POST', body: new URLSearchParams({ data: query }), signal: controller.signal });
      } catch (cause) {
        throw failure(cause);
      }
      if (!response.ok) {
        throw lookupError([429, 503, 504, 509].includes(response.status) ? 'busy' : 'unavailable');
      }
      const length = Number(response.headers?.get?.('content-length'));
      if (length > bound.maxChars) throw lookupError('too-large');
      let text;
      try {
        text = await response.text();
      } catch (cause) {
        throw failure(cause);
      }
      if (typeof text !== 'string') throw lookupError('malformed');
      if (text.length > bound.maxChars) throw lookupError('too-large');
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        throw lookupError('malformed');
      }
      if (!json || typeof json !== 'object' || Array.isArray(json)) throw lookupError('malformed');
      if (typeof json.remark === 'string' && json.remark) throw lookupError('unavailable');
      if (!Array.isArray(json.elements)) throw lookupError('malformed');
      if (json.elements.length > bound.maxElements) throw lookupError('too-large');
      return parsePlaces(json.elements);
    } finally {
      clearTimer(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  return async function nearbyPlaces(fix, { signal } = {}) {
    if (!validPoint(fix)) throw lookupError('invalid');
    const radius = radiusFor(fix.accuracy);
    const time = now();
    const fresh = [...memory.values()].filter(entry => time - entry.at <= bound.cacheMs);
    const hit = fresh.find(entry => entry.radius === radius
      && distanceM(entry.center, fix) <= radius / 2);
    if (hit) return { places: hit.places, coverage: radius / 2, cached: true };
    if (time - lastRequestAt < bound.pauseMs) throw lookupError('paused');
    lastRequestAt = time;
    const places = await request(queryFor(fix, radius), signal);
    for (const [key, entry] of memory) if (time - entry.at > bound.cacheMs) memory.delete(key);
    while (memory.size >= bound.cacheEntries) memory.delete(memory.keys().next().value);
    memory.set(++serial, { center: { latitude: fix.latitude, longitude: fix.longitude }, radius, at: time, places });
    return { places, coverage: radius, cached: false };
  };
}

/** The production lookup. Consent, connectivity and error handling belong to the caller. */
export const nearbyPlaces = createLookup();
