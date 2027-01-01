import { distanceM, distanceToRingM, pointInRing, ringCenter, ringExtentM, validPoint } from './geometry.mjs';
import { toStore } from './store.mjs';

/** Distances in meters. A change here is a change to the match-or-ask rule in CONTRACT.md. */
export const LIMITS = Object.freeze({
  // A nearer candidate must beat the next by at least this much to match without asking.
  matchGapM: 25,
  // A second candidate this close to one that contains the fix makes the result a choice.
  nearM: 25,
  // Candidates farther than this are not offered.
  choiceRadiusM: 250,
  maxOptions: 5,
  // A remembered place matches alone inside this radius, clamped to these bounds by accuracy.
  rememberedMinM: 25,
  rememberedMaxM: 60,
  rememberedSeparationM: 80,
  // Above this accuracy nothing matches automatically; the shopper chooses instead.
  dominanceMaxAccuracyM: 200,
  // Two candidates of one merchant this close together are the same business mapped twice.
  samePlaceM: 120,
});

const DEFAULT_ACCURACY_M = 100;
const text = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byDistance = (a, b) => a.distance - b.distance || a.extentM - b.extentM || text(a.label, b.label) || text(a.key, b.key);
const options = (places, limit = LIMITS.maxOptions) => places.slice().sort(byDistance).slice(0, limit);

/** Distance from the fix to a detected place: 0 inside its footprint, otherwise to its nearest edge or point. */
function measure(candidate, fix) {
  const rings = (Array.isArray(candidate.rings) ? candidate.rings : []).filter(ring => Array.isArray(ring) && ring.length >= 3);
  let distance = distanceM(fix, candidate.point);
  let contains = false;
  let extentM = 0;
  if (rings.length) {
    const edges = rings.map(ring => distanceToRingM(fix, ring)).filter(Number.isFinite);
    if (edges.length) {
      distance = Math.min(distance, ...edges);
      contains = distance === 0;
    }
    const center = ringCenter(rings[0]);
    extentM = center ? Math.max(...rings.map(ring => ringExtentM(center, ring))) : 0;
  }
  return { ...candidate, rings: rings.length ? rings : null, distance, contains, extentM };
}

/** A remembered place is the shopper's own saved record, so it is never second-guessed by map data. */
function measureRemembered(store, fix) {
  const point = { latitude: store.coordinates.latitude, longitude: store.coordinates.longitude };
  return {
    key: store.storeId, kind: 'remembered', store, label: store.label, merchantId: store.merchantId,
    category: store.category, categoryConfirmed: store.confidence === 'confirmed',
    point, rings: null, distance: distanceM(fix, point), contains: false, extentM: 0,
    methods: store.acceptedMethods, networks: store.acceptedNetworks,
  };
}

/**
 * Mark sub-stores whose point lies inside a larger merchant's footprint. A sub-store of a different
 * merchant is nested in that host. A sub-store of the same merchant is the same business, so it is
 * absorbed into the host. Fuel desks are separate facilities and are never absorbed.
 */
function nest(places) {
  for (const place of places) {
    const hosts = places.filter(host => host !== place && host.rings && host.extentM > place.extentM
      && host.rings.some(ring => pointInRing(place.point, ring)));
    const foreign = hosts.filter(host => host.merchantId !== place.merchantId);
    if (foreign.length) place.nestedIn = foreign.reduce((smallest, host) => (host.extentM < smallest.extentM ? host : smallest));
    else if (place.category !== 'gas' && hosts.length) place.absorbedInto = hosts[0];
  }
}

/** Collapse one business that the map records twice, such as a point and an outline. Fuel desks stay separate. */
function merge(places) {
  const rank = place => (place.kind === 'remembered' ? 4 : 0) + (place.contains ? 2 : 0) + (place.rings ? 1 : 0);
  const groups = [];
  for (const place of places) {
    const group = groups.find(items => items[0].merchantId === place.merchantId
      && (items[0].category === 'gas') === (place.category === 'gas')
      && items.some(item => distanceM(item.point, place.point) <= LIMITS.samePlaceM));
    if (group) group.push(place);
    else groups.push([place]);
  }
  return groups.map(items => {
    const lead = items.slice().sort((a, b) => rank(b) - rank(a) || byDistance(a, b))[0];
    return { ...lead, distance: Math.min(...items.map(item => item.distance)), contains: items.some(item => item.contains) };
  });
}

const match = (place, reason, accuracyM) => ({
  status: 'match', store: toStore(place), place, options: [],
  source: place.kind === 'remembered' ? 'remembered' : 'lookup', reason, accuracyM,
});

/** Without a lookup, only remembered places can answer. */
function rememberedOnly(known, accuracyM) {
  const base = { status: 'none', store: null, place: null, options: [], source: 'remembered', reason: 'no-remembered', accuracyM };
  const coarse = accuracyM > LIMITS.dominanceMaxAccuracyM;
  const radius = coarse ? LIMITS.choiceRadiusM : Math.min(Math.max(accuracyM, LIMITS.rememberedMinM), LIMITS.rememberedMaxM);
  const within = known.filter(place => place.distance <= radius);
  if (!within.length) return base;
  if (coarse) return { ...base, status: 'choice', reason: 'coarse', options: options(within) };
  const close = known.filter(place => place.distance <= LIMITS.rememberedSeparationM);
  if (within.length === 1 && close.length === 1) return match(within[0], 'remembered', accuracyM);
  return { ...base, status: 'choice', reason: 'ambiguous', options: options(close.length > 1 ? close : within) };
}

/**
 * Decide which store the fix is at, without a clock, network or storage.
 *
 * match: the fix is inside one business, or one candidate is clearly nearer than the next.
 * choice: several are plausible, so the shopper picks from the nearest few.
 * none: nothing is near. A detection never persists anything.
 * `coverage` is how many meters around the fix the lookup's list is complete for. A reused or narrow
 * answer cannot vouch for what lies beyond it, so nothing beyond it is matched or offered.
 */
export function decide(fix, { remembered = [], nearby = [], coverage = LIMITS.choiceRadiusM } = {}) {
  if (!validPoint(fix)) throw new TypeError('Detection requires a valid fix.');
  const accuracyM = Number.isFinite(fix.accuracy) && fix.accuracy >= 0 ? fix.accuracy : DEFAULT_ACCURACY_M;
  const reach = Number.isFinite(coverage) && coverage > 0 ? Math.min(coverage, LIMITS.choiceRadiusM) : LIMITS.choiceRadiusM;
  const known = (Array.isArray(remembered) ? remembered : [])
    .filter(store => typeof store?.storeId === 'string' && validPoint(store.coordinates))
    .map(store => measureRemembered(store, fix));
  const looked = (Array.isArray(nearby) ? nearby : [])
    .filter(candidate => candidate?.point && validPoint(candidate.point))
    .map(candidate => measure(candidate, fix));

  if (!looked.length) return rememberedOnly(known, accuracyM);

  nest(looked);
  const places = merge([...known, ...looked.filter(place => !place.absorbedInto)])
    .filter(place => place.distance <= reach).sort(byDistance);
  const base = { status: 'none', store: null, place: null, options: [], source: 'lookup', reason: 'nothing-nearby', accuracyM };
  if (!places.length) return base;
  if (accuracyM > LIMITS.dominanceMaxAccuracyM) return { ...base, status: 'choice', reason: 'coarse', options: options(places) };

  const inner = places.filter(place => place.contains).sort((a, b) => a.extentM - b.extentM)[0];
  if (inner) {
    // The host of a nested sub-store also contains the fix, but the fix is inside the more specific sub-store.
    const hostKey = inner.nestedIn?.key;
    const alternatives = places.filter(place => place !== inner && place.key !== hostKey && place.distance <= LIMITS.nearM);
    if (!alternatives.length) return match(inner, 'inside', accuracyM);
    return { ...base, status: 'choice', reason: 'ambiguous', options: options([...alternatives, inner]) };
  }

  const [best, next] = places;
  const gapNeeded = Math.max(LIMITS.matchGapM, Math.min(80, accuracyM / 2));
  if (!next || next.distance - best.distance >= gapNeeded) return match(best, 'dominant', accuracyM);
  return { ...base, status: 'choice', reason: 'ambiguous', options: options(places) };
}
