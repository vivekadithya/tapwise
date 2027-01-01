/** Pieces of automatic store detection that touch shopper data or installation settings. Pure. */

import { validateRecord } from '../../contracts/index.mjs';

const LOOKUP = '.lookup';

/** Whether the shopper enabled the online store lookup for this installation. Off unless explicitly allowed. */
export function readLookup(storage, key) {
  try {
    return storage?.getItem(key + LOOKUP) === 'allowed';
  } catch {
    return false;
  }
}

/** Remember or withdraw the online store lookup for this installation. It is a setting, not shopper data. */
export function writeLookup(storage, key, allowed) {
  storage.setItem(key + LOOKUP, allowed ? 'allowed' : 'off');
}

/** The same store record without anything that describes where it is. */
export function withoutLocation(store) {
  return { ...store, address: null, coordinates: null };
}

/** A new shopper state with the store saved. A record with the same ID is replaced in place. */
export function withSavedStore(state, store) {
  validateRecord('Store', store);
  const exists = state.stores.some(item => item.storeId === store.storeId);
  return {
    ...state,
    stores: exists ? state.stores.map(item => (item.storeId === store.storeId ? store : item)) : [...state.stores, store],
  };
}

/** The store a shopper picked from the Saved stores screen, or the only saved store, when there is just one. */
export function fallbackStore(state, activeStoreId) {
  return state.stores.find(store => store.storeId === activeStoreId)
    ?? (state.stores.length === 1 ? state.stores[0] : null);
}
