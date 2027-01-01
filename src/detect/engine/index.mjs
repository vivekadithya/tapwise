/** Place identification engine: pure, with no clock, network or storage. See README.md. */

export { distanceM, pointInRing, distanceToRingM, ringCenter, ringExtentM, validPoint } from './geometry.mjs';
export { locate, locationError, isLocationError } from './locate.mjs';
export { BRANDS, MERCHANTS, matchBrand, searchBrands, merchantLabel, scopeOf, textKey } from './brands.mjs';
export { CATEGORIES, categoryLabel, categoryForTypes, typeLabel, TYPE_KEYS, NON_MERCHANT_SHOPS } from './categories.mjs';
export { identify, cleanLabel, slugMerchant } from './identify.mjs';
export { decide, LIMITS } from './decide.mjs';
export { toStore, placeLabel } from './store.mjs';
