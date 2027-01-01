/**
 * Detection controller for the first screen. No DOM, no clock, no storage of its own.
 *
 * The host injects a Geolocation provider, a lookup function, the shopper's saved places, whether the
 * online lookup is allowed, connectivity, and a way to remember a place. The fix stays inside this
 * module and reaches the host only when the shopper asks to remember a place.
 */

import {
  CATEGORIES, categoryLabel, decide, identify, isLocationError, locate, merchantLabel, placeLabel, searchBrands, textKey, toStore,
} from '../detect/engine/index.mjs';

const OFFLINE_MESSAGE = 'You are offline. Choose a store, or use a place you remembered.';

/** What the screen may see of a candidate: a name and a distance. Never a coordinate. */
function slim(option) {
  if (!option) return null;
  return { key: option.key, label: placeLabel(option), distance: option.distance, contains: Boolean(option.contains),
    kind: option.kind ?? 'lookup' };
}

/** Short line shown under the store name: where the answer came from and how far it was. */
export function sourceNote({ source, reason, place }) {
  if (source === 'remembered' && reason === 'remembered') return 'Remembered place';
  if (source === 'manual' || (source === 'saved' && reason === 'manual')) return 'Chosen by you';
  if (source === 'saved') return 'Last used';
  if (place && reason === 'inside') return 'You are here · OpenStreetMap';
  if (place && Number.isFinite(place.distance)) return `About ${Math.max(1, Math.round(place.distance))} m away · OpenStreetMap`;
  return 'OpenStreetMap';
}

/** True when the shopper may confirm the category of this store on this screen.
 * Only a transient store can be changed here. A saved record is edited on the Saved stores screen. */
export const canConfirmCategory = ({ store, source }) => Boolean(store) && (source === 'lookup' || source === 'manual');

export function createDetection({
  provider, locateOptions = {}, lookup, remembered = () => [], saved = () => [],
  lookupAllowed = () => false, allowLookup = () => {}, online = () => true, remember = async store => store,
  initialStore = null, initialReason = null,
} = {}) {
  if (typeof lookup !== 'function') throw new TypeError('createDetection requires a lookup function.');
  let fix = null;
  let disposed = false;
  let run = 0;
  /** Full candidates by key, kept private so the screen state never carries a coordinate. */
  const catalog = new Map();
  let state = {
    phase: 'idle', store: initialStore, place: null, source: initialStore ? 'saved' : null, reason: initialReason,
    error: null, searching: false, options: [], remembered: false,
  };
  const listeners = new Set();

  function publish(patch) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener(state);
  }
  const active = token => !disposed && token === run;

  /** Apply a decision. Returns false when nothing was near and the next source should be tried. */
  function apply(result) {
    for (const option of result.options) catalog.set(option.key, option);
    if (result.place) catalog.set(result.place.key, result.place);
    if (result.status === 'match') {
      publish({ phase: 'ready', store: result.store, place: slim(result.place), source: result.source, reason: result.reason,
        error: null, options: [], remembered: result.source === 'remembered' });
      return true;
    }
    if (result.status === 'choice') {
      publish({ phase: 'choice', store: null, place: null, source: result.source, reason: result.reason,
        error: null, options: result.options.map(slim) });
      return true;
    }
    return false;
  }

  async function look(token) {
    publish({ phase: 'looking', error: null });
    try {
      const answer = await lookup(fix);
      if (!active(token)) return;
      const candidates = (answer?.places ?? []).map(identify).filter(Boolean);
      if (apply(decide(fix, { remembered: remembered(), nearby: candidates, coverage: answer?.coverage }))) return;
      publish({ phase: 'none', error: null, options: [] });
    } catch (error) {
      if (!active(token)) return;
      publish({ phase: 'failed', error: { code: error?.code ?? 'unavailable', message: error?.message ?? 'Nearby stores could not be looked up.' } });
    }
  }

  /** Read the position, then work through the sources in order. Safe to call again. */
  async function start() {
    const token = ++run;
    fix = null;
    publish({ phase: 'locating', error: null, options: [], searching: false });
    let position;
    try {
      position = await locate({ provider, ...locateOptions });
    } catch (error) {
      if (!active(token)) return;
      const denied = isLocationError(error) && error.code === 'denied';
      publish({ phase: denied ? 'permission' : 'unavailable',
        error: { code: error?.code ?? 'unavailable', message: error?.message ?? 'Location is unavailable right now.' } });
      return;
    }
    if (!active(token)) return;
    fix = position;
    if (apply(decide(position, { remembered: remembered() }))) return;
    if (!online()) {
      publish({ phase: 'failed', error: { code: 'offline', message: OFFLINE_MESSAGE } });
      return;
    }
    if (!lookupAllowed()) {
      publish({ phase: 'consent', error: null });
      return;
    }
    await look(token);
  }

  function choose(option) {
    const full = catalog.get(option?.key);
    if (!full) throw new TypeError('Choose one of the offered stores.');
    publish({ phase: 'ready', store: toStore(full), place: slim(full), source: full.kind === 'remembered' ? 'remembered' : 'lookup',
      reason: 'chosen', error: null, options: [], searching: false, remembered: full.kind === 'remembered' });
  }

  /** Manual search across saved stores, reviewed brands and categories. Works offline. */
  function search(text) {
    const key = textKey(text);
    const stores = saved();
    const found = [];
    for (const store of stores) {
      const haystack = textKey([store.label, store.merchantId, ...(Array.isArray(store.aliases) ? store.aliases : [])].join(' '));
      if (!key || haystack.includes(key)) {
        found.push({ kind: 'saved', label: store.label, detail: categoryLabel(store.category) ?? 'Saved store', store });
      }
    }
    if (key) {
      for (const brand of searchBrands(text)) {
        if (!stores.some(store => store.merchantId === brand.id)) {
          found.push({ kind: 'brand', label: merchantLabel(brand.id) ?? brand.label, detail: categoryLabel(brand.category), brand });
        }
      }
    }
    for (const category of CATEGORIES) {
      const label = textKey(category.label);
      const id = textKey(category.id);
      if (key ? label.startsWith(key) || label.includes(` ${key}`) || id.startsWith(key) : category.id !== 'general') {
        found.push({ kind: 'category', label: category.label, detail: 'Any store', id: category.id });
      }
    }
    return found.slice(0, 12);
  }

  function select(item) {
    let store;
    if (item?.kind === 'saved') store = item.store;
    else if (item?.kind === 'brand') {
      store = toStore({ key: `brand-${item.brand.id}`, label: merchantLabel(item.brand.id) ?? item.brand.label, merchantId: item.brand.id,
        category: item.brand.category, categoryConfirmed: !item.brand.uncertain, methods: item.brand.methods ?? null, networks: item.brand.networks ?? null });
    } else if (item?.kind === 'category') {
      store = toStore({ key: `category-${item.id}`, label: categoryLabel(item.id), merchantId: `category-${item.id}`,
        category: item.id, categoryConfirmed: true });
    }
    if (!store) throw new TypeError('Select a saved store, a brand or a category.');
    ++run; // A pending fix or map response must not replace the shopper’s choice.
    publish({ phase: 'ready', store, place: null, source: item.kind === 'saved' ? 'saved' : 'manual', reason: 'manual',
      error: null, options: [], searching: false, remembered: false });
  }

  const api = {
    get state() { return state; },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start,
    choose,
    search,
    select,
    openSearch() { publish({ searching: true }); },
    closeSearch() { publish({ searching: false }); },
    allowLookup() {
      allowLookup();
      return fix ? look(run) : start();
    },
    retryLookup() {
      if (!fix) return start();
      if (!online() || !lookupAllowed()) return start();
      return look(++run);
    },
    /** Confirm or change the category of a detected store for this opening. */
    confirmCategory(id) {
      if (!state.store || !canConfirmCategory(state)) return;
      if (id !== null && !CATEGORIES.some(category => category.id === id)) throw new TypeError('Unknown category.');
      publish({ store: { ...state.store, category: id, confidence: id === null ? 'unknown' : 'confirmed' } });
    },
    /** Save this store as a place. The fix is handed over only for this explicit request. */
    async rememberPlace() {
      if (!state.store) return;
      const token = run;
      const stored = await remember(state.store, fix);
      if (disposed || token !== run) return;
      publish({ store: stored, source: 'remembered', reason: 'remembered', remembered: true });
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
  return api;
}
