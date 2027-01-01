import { matchBrand, merchantLabel } from './brands.mjs';
import { categoryForTypes, typeLabel } from './categories.mjs';
import { validPoint } from './geometry.mjs';

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const GROUPS = ['shop', 'amenity', 'tourism', 'office', 'leisure'];

/** Merchant ID for a place outside the directory. Same rule as a typed merchant name. */
export function slugMerchant(label) {
  const id = String(label ?? '').normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 128);
  return id || 'merchant';
}

/** A place name without store numbers and similar suffixes, so one business does not look like many. */
export function cleanLabel(name) {
  return String(name ?? '').normalize('NFC')
    .replace(/\s*[-–—]?\s*\b(?:store|branch|location)\s*#?\s*[A-Za-z]?-?\d+(?=\s|$)/gi, '')
    .replace(/\s*#\s*\d+(?=\s|$)/g, '')
    .replace(/\s*[-–—]\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 120);
}

/**
 * Turn one raw place from a lookup into a candidate, or null when it is not a single merchant
 * (a mall, a vacant shop, a bench) or has no usable point.
 * A brand fixes the merchant ID and category. A fuel desk always stays Gas, whatever its brand.
 * Without a brand, one map type gives the category. Payment data from the map is never read.
 */
export function identify(raw) {
  if (!raw || typeof raw !== 'object' || !validPoint(raw.point)) return null;
  const types = {};
  for (const group of GROUPS) {
    const value = raw.types?.[group];
    if (typeof value === 'string' && value) types[group] = value;
  }
  const brand = matchBrand({ name: raw.name, brand: raw.brand, types });
  const typed = categoryForTypes(types);
  if (typeof typed === 'string' || (!typed && !brand)) return null;

  let category;
  let confirmed;
  let categoryBasis;
  if (types.amenity === 'fuel') {
    category = 'gas';
    confirmed = true;
    categoryBasis = brand ? 'brand' : 'type';
  } else if (brand) {
    category = brand.category;
    confirmed = !brand.uncertain;
    categoryBasis = 'brand';
  } else {
    category = typed.id;
    confirmed = typed.confirmed;
    categoryBasis = 'type';
  }

  const name = cleanLabel(raw.name);
  const label = name || (brand ? merchantLabel(brand.id) : null) || typeLabel(types);
  if (!label) return null;
  const rings = (Array.isArray(raw.rings) ? raw.rings : []).filter(ring => Array.isArray(ring) && ring.length >= 3);
  return {
    key: typeof raw.key === 'string' && ID.test(raw.key) ? raw.key : `place-${slugMerchant(label)}`,
    label,
    name: name || null,
    brand: brand ? brand.id : null,
    merchantId: brand?.id ?? slugMerchant(label),
    category,
    categoryBasis,
    categoryConfirmed: confirmed,
    types,
    point: { latitude: raw.point.latitude, longitude: raw.point.longitude },
    rings: rings.length ? rings : null,
    methods: brand?.methods ?? null,
    networks: brand?.networks ?? null,
  };
}
