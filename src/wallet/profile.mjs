/**
 * TapWise household wallet profile normalizer.
 * Pure, bounded, offline. No network, no secrets, no ambient state.
 *
 * normalizeProfile(shopperId, displayName, privacy, valuations, cards)
 * → { version: 1, shopperId, displayName, reminderPrivate, valuations, cards }
 *
 * Throws TypeError / RangeError with a field-prefixed message on invalid input.
 */

const VERSION = 1;

const OWNERSHIPS = new Set(['owner', 'authorized', 'shared']);
const METHODS = new Set(['applePay', 'physical']);

// Decimal cents-per-point: digits with an optional fraction of 1–4 places.
const VALUATION_RE = /^\d+(?:\.\d{1,4})?$/;

function fail(kind, message) {
  const Ctor = kind === 'range' ? RangeError : TypeError;
  throw new Ctor(message);
}

function isBlankString(v) {
  return typeof v === 'string' && v.trim() === '';
}

function requireNonEmptyString(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    fail('type', `${field}: must be a non-empty string`);
  }
  return value.trim();
}

/**
 * Convert a decimal cents-per-point string to integer millionths of USD,
 * exactly (cents × 10000), via string arithmetic — no floating point.
 * "1.2" → 12000, "0.0001" → 1, "1.2345" → 12345.
 */
function centsToMillionths(str) {
  const [whole, frac = ''] = str.split('.');
  const frac4 = (frac + '0000').slice(0, 4);
  return Number(whole) * 10000 + Number(frac4);
}

function normalizeValuations(valuations) {
  if (valuations == null) return {};
  if (typeof valuations !== 'object' || Array.isArray(valuations)) {
    fail('type', 'valuations: must be an object mapping program IDs to strings');
  }
  const out = Object.create(null);
  for (const [programId, raw] of Object.entries(valuations)) {
    if (raw == null || isBlankString(raw)) continue; // omit blank
    if (typeof raw !== 'string' || !VALUATION_RE.test(raw.trim())) {
      fail('type', `valuations.${programId}: malformed valuation "${String(raw)}" (expected decimal string, up to 4 places)`);
    }
    const millionths = centsToMillionths(raw.trim());
    if (!Number.isSafeInteger(millionths)) {
      fail('range', `valuations.${programId}: value exceeds safe integer range`);
    }
    out[programId] = millionths;
  }
  return out;
}

function normalizeCard(card, index, shopperId, seenIds, defaults) {
  if (card == null || typeof card !== 'object' || Array.isArray(card)) {
    fail('type', `cards[${index}]: must be an object`);
  }
  const field = `cards[${index}]`;

  const cardId = requireNonEmptyString(card.cardId, `${field}.cardId`);
  if (seenIds.has(cardId)) fail('range', `${field}.cardId: duplicate card ID "${cardId}"`);
  seenIds.add(cardId);

  const productId = requireNonEmptyString(card.productId, `${field}.productId`);

  if (!OWNERSHIPS.has(card.ownership)) {
    fail('type', `${field}.ownership: must be 'owner', 'authorized' or 'shared'`);
  }
  const ownership = card.ownership;

  if (typeof card.enabled !== 'boolean') {
    fail('type', `${field}.enabled: must be a boolean`);
  }
  const enabled = card.enabled;

  if (!Array.isArray(card.methods)) {
    fail('type', `${field}.methods: must be an array`);
  }
  for (const m of card.methods) {
    if (!METHODS.has(m)) fail('type', `${field}.methods: invalid method "${String(m)}"`);
  }
  const methods = Array.from(card.methods);

  if (typeof card.default !== 'boolean') {
    fail('type', `${field}.default: must be a boolean`);
  }
  const isDefault = card.default;
  if (isDefault) {
    if (defaults.count >= 1) {
      fail('range', `${field}.default: multiple default cards are not allowed`);
    }
    if (!enabled) fail('range', `${field}.default: a default card must be enabled`);
    if (!methods.includes('applePay')) {
      fail('range', `${field}.default: a default card must include the 'applePay' method`);
    }
    defaults.count += 1;
  }

  const counters = card.counters == null ? [] : Array.from(card.counters);
  const caps = card.caps == null ? [] : Array.from(card.caps);
  if (card.counters != null && !Array.isArray(card.counters)) {
    fail('type', `${field}.counters: must be an array`);
  }
  if (card.caps != null && !Array.isArray(card.caps)) {
    fail('type', `${field}.caps: must be an array`);
  }

  return {
    version: VERSION,
    shopperId,
    cardId,
    productId,
    ownership,
    enabled,
    methods,
    default: isDefault,
    counters,
    caps,
    valuations: {},
  };
}

function normalizeCards(cards, shopperId) {
  if (cards == null) return [];
  if (!Array.isArray(cards)) fail('type', 'cards: must be an array');
  const seenIds = new Set();
  const defaults = { count: 0 };
  return cards.map((card, i) => normalizeCard(card, i, shopperId, seenIds, defaults));
}

export function normalizeProfile(shopperId, displayName, privacy, valuations, cards) {
  const id = requireNonEmptyString(shopperId, 'shopperId');
  const name = requireNonEmptyString(displayName, 'displayName');

  // privacy → reminderPrivate: strict boolean or the exact string 'private'.
  let reminderPrivate;
  if (typeof privacy === 'boolean') {
    reminderPrivate = privacy;
  } else if (privacy === 'private') {
    reminderPrivate = true;
  } else if (privacy === 'shared') {
    reminderPrivate = false;
  } else if (privacy == null) {
    reminderPrivate = true;
  } else {
    fail('type', 'privacy: must be a boolean or \'private\' | \'shared\'');
  }

  return {
    version: VERSION,
    shopperId: id,
    displayName: name,
    reminderPrivate,
    valuations: normalizeValuations(valuations),
    cards: normalizeCards(cards, id),
  };
}
