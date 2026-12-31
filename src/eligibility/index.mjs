import { validateRecord } from '../contracts/index.mjs';

const cash = 'cashback-cents';
const methods = ['applePay', 'physical'];
const scale = 10_000n;
const cashValuation = 10_000n;
const maxInteger = BigInt(Number.MAX_SAFE_INTEGER);

function byId(left, right) {
  const a = left.offerId ?? '';
  const b = right.offerId ?? '';
  return a < b ? -1 : a > b ? 1 : 0;
}

function publicLead(evidence) {
  return evidence?.kind === 'public' || evidence?.publicLead === true;
}

function sourceKey(offer) {
  if (typeof offer?.source === 'string' && typeof offer?.sourceOfferId === 'string') {
    return JSON.stringify([offer.source, offer.sourceOfferId]);
  }
  return null;
}

function allowToken(offer) {
  return `allow:${offer.source}:${offer.sourceOfferId}`;
}

function terms(offer, now) {
  const set = entries => [...new Set(entries)].sort();
  const evidence = offer.evidence;
  return JSON.stringify([
    offer.shopperId, set(offer.eligibleCardIds), offer.merchantId, offer.channel,
    offer.method, offer.activation, offer.linkedCard, Date.parse(offer.start),
    Date.parse(offer.end), offer.thresholdCents, offer.fixedCents, offer.basisPoints,
    offer.extraPoints, offer.maximumBenefitLeftCents, offer.remainingUses,
    set(offer.exclusions), set(offer.stackRestrictions), Date.parse(offer.checkedAt) > now,
    Date.parse(evidence?.validUntil), evidence?.exclusionsCleared === true,
    evidence?.walletTrackingConfirmed, evidence?.currency, publicLead(evidence),
  ]);
}

function reject(reason) {
  return { excluded: reason };
}

function needs(reason) {
  return { conditional: reason };
}

function checkEligibility(offer, { visit, card, method, now }) {
  const { evidence } = offer;
  if (offer.shopperId !== visit.shopperId || card.shopperId !== visit.shopperId) {
    return reject('This offer belongs to a different shopper.');
  }
  if (!card.enabled || !card.methods.includes(method)) {
    return reject('This card or payment method is unavailable.');
  }
  if (offer.eligibleCardIds.length && !offer.eligibleCardIds.includes(card.cardId)) {
    return reject('This card does not qualify for the offer.');
  }
  if (visit.merchantId && offer.merchantId !== visit.merchantId) {
    return reject('This offer is for a different merchant.');
  }
  if (offer.channel !== 'any' && offer.channel !== 'unknown' && visit.channel !== 'unknown'
      && offer.channel !== visit.channel) {
    return reject('This offer does not apply to this shopping channel.');
  }
  if (methods.includes(offer.method) && offer.method !== method) {
    return reject('This offer requires a different payment method.');
  }
  const start = Date.parse(offer.start);
  const end = Date.parse(offer.end);
  if (start >= end) return needs('Confirm the start and end of this offer.');
  if (now < start) return reject('This offer has not started.');
  if (now >= end) return reject('This offer has ended.');
  if (offer.remainingUses === 0) return reject('This offer has no uses remaining.');
  if (visit.eligibleSubtotalCents !== null && offer.thresholdCents > visit.eligibleSubtotalCents) {
    return reject('The eligible subtotal is below the offer minimum.');
  }

  if (publicLead(evidence)) return needs('Confirm this public lead on the shopper’s account.');
  if (!visit.merchantId) return needs('Confirm the merchant for this visit.');
  if (!offer.eligibleCardIds.length) return needs('Confirm which cards qualify for this offer.');
  if (offer.channel !== 'any' && (offer.channel === 'unknown' || visit.channel === 'unknown')) {
    return needs('Confirm the eligible shopping channel.');
  }
  if (offer.method !== null && !methods.includes(offer.method)) {
    return needs('Confirm the eligible payment method.');
  }
  if (offer.activation !== 'confirmed') return needs('Confirm offer activation.');
  if (offer.source === 'rakuten' && offer.linkedCard !== 'confirmed') {
    return needs('Confirm that this card is linked to Rakuten.');
  }
  if (method === 'applePay' && evidence?.walletTrackingConfirmed !== true
      && (offer.source === 'rakuten' || evidence?.walletTrackingConfirmed !== undefined)) {
    return needs('Confirm that the offer tracks this Apple Pay purchase.');
  }
  if (offer.remainingUses === null) return needs('Confirm the number of remaining uses.');
  const evidenceUntil = Date.parse(evidence?.validUntil);
  if (Date.parse(offer.checkedAt) > now || !Number.isFinite(evidenceUntil) || now >= evidenceUntil) {
    return needs('Refresh the offer’s eligibility evidence.');
  }
  if (evidence.exclusionsCleared !== true) return needs('Confirm that the offer exclusions are cleared.');
  return { validUntil: new Date(Math.min(end, evidenceUntil)).toISOString() };
}

function exactUnits(scaledUnits) {
  let a = scaledUnits;
  let b = scale;
  while (b !== 0n) [a, b] = [b, a % b];
  const numerator = scaledUnits / a;
  if (numerator > maxInteger) return null;
  return { numerator: Number(numerator), denominator: Number(scale / a) };
}

function calculateBenefit(offer, subtotal, valuations) {
  const { fixedCents, basisPoints, extraPoints, thresholdCents, maximumBenefitLeftCents } = offer;
  if ([fixedCents, basisPoints, extraPoints].filter(amount => amount !== null).length !== 1) {
    return needs('Confirm the offer’s benefit calculation.');
  }
  if (extraPoints !== null && maximumBenefitLeftCents !== null) {
    return needs('Confirm the units and remaining amount of the points cap.');
  }
  if (maximumBenefitLeftCents === 0) return reject('The offer’s remaining benefit cap is exhausted.');
  if (thresholdCents === null) return needs('Confirm the offer’s minimum eligible subtotal.');
  const perDollar = subtotal === null;
  if (perDollar && (basisPoints === null || thresholdCents !== 0 || maximumBenefitLeftCents !== null)) {
    return needs('Enter the eligible subtotal to evaluate this offer.');
  }

  const currency = extraPoints === null ? cash : offer.evidence.currency;
  if (typeof currency !== 'string' || !currency.trim()) return needs('Confirm the offer’s points currency.');
  if (currency !== cash && !Object.hasOwn(valuations, currency)) {
    return needs('Set a valuation for the offer’s points currency.');
  }
  const valuation = currency === cash ? cashValuation : BigInt(valuations[currency]);

  // Represent every award on the same scale, in ten-thousandths of its native unit.
  let amount = basisPoints === null
    ? BigInt(fixedCents ?? extraPoints) * scale
    : BigInt(subtotal ?? 100) * BigInt(basisPoints);
  if (maximumBenefitLeftCents !== null) {
    const cap = BigInt(maximumBenefitLeftCents) * scale;
    if (cap < amount) amount = cap;
  }
  if (amount === 0n || valuation === 0n) return reject('This offer adds no value to this purchase.');
  const units = exactUnits(amount);
  if (units === null) return needs('The exact benefit is outside the supported range.');
  return { currency, units, perDollar, value: amount * valuation };
}

function explicitlyAllows(offer, other, ambiguousTokens) {
  const token = allowToken(other);
  return !ambiguousTokens.has(token) && offer.stackRestrictions.includes(token)
    && offer.stackRestrictions.every(restriction => restriction.startsWith('allow:'));
}

function canStack(left, right, ambiguousTokens) {
  return explicitlyAllows(left, right, ambiguousTokens)
    && explicitlyAllows(right, left, ambiguousTokens);
}

function bestCombination(candidates, ambiguousTokens) {
  let best = [];
  let bestValue = 0n;
  const chosen = [];

  function search(available, value) {
    if (value > bestValue) {
      best = [...chosen];
      bestValue = value;
    }
    // Every award has positive value. Their sum bounds any compatible subset.
    let upper = value + available.reduce((sum, candidate) => sum + candidate.value, 0n);
    for (const [index, candidate] of available.entries()) {
      // Depth-first traversal in offer ID order visits tied subsets in ID order.
      if (upper <= bestValue) break;
      const next = available.slice(index + 1)
        .filter(other => canStack(candidate.offer, other.offer, ambiguousTokens));
      chosen.push(candidate);
      search(next, value + candidate.value);
      chosen.pop();
      upper -= candidate.value;
    }
  }

  search(candidates, 0n);
  return best;
}

/** Evaluate normalized offers for one versioned visit and one card/payment pair. */
export function evaluateOffers(visit, card, method, offers) {
  validateRecord('Visit', visit);
  validateRecord('Card', card);
  if (!methods.includes(method)) throw new TypeError('Invalid evaluation payment method');
  if (!Array.isArray(offers)) throw new TypeError('Expected an array of normalized offers');

  const result = { items: [], conditional: [], excluded: [] };
  const now = Date.parse(visit.now);
  const groups = new Map();
  const failedKeys = new Set();
  const ids = new Map();
  const reusedIds = new Set();
  const tokens = new Map();
  const ambiguousTokens = new Set();

  for (const offer of offers) {
    const key = sourceKey(offer);
    try {
      validateRecord('Offer', offer);
      if ([...offer.exclusions, ...offer.stackRestrictions].some(entry => typeof entry !== 'string')
          || (offer.evidence !== null && (typeof offer.evidence !== 'object' || Array.isArray(offer.evidence)))) {
        throw new TypeError('Invalid offer evidence or restrictions');
      }
    } catch {
      if (key !== null) failedKeys.add(key);
      const offerId = typeof offer?.id === 'string' ? offer.id : null;
      result.excluded.push({ offerId, reason: 'The imported offer record is invalid.' });
      continue;
    }
    const token = allowToken(offer);
    if (tokens.has(token) && tokens.get(token) !== key) ambiguousTokens.add(token);
    if (ids.has(offer.id) && ids.get(offer.id) !== key) reusedIds.add(offer.id);
    tokens.set(token, key);
    ids.set(offer.id, key);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(offer);
  }

  const candidates = [];
  for (const [key, group] of groups) {
    const offerId = group.map(offer => offer.id).sort()[0];
    const offer = group.find(record => record.id === offerId);
    const fingerprint = terms(offer, now);
    if (failedKeys.has(key) || group.some(record => reusedIds.has(record.id) || terms(record, now) !== fingerprint)) {
      result.conditional.push({ offerId, reason: 'Resolve conflicting imported records for this offer.' });
      continue;
    }

    const eligibility = checkEligibility(offer, { visit, card, method, now });
    const benefit = eligibility.validUntil
      ? calculateBenefit(offer, visit.eligibleSubtotalCents, card.valuations)
      : eligibility;
    if (benefit.excluded) result.excluded.push({ offerId, reason: benefit.excluded });
    else if (benefit.conditional) result.conditional.push({ offerId, reason: benefit.conditional });
    else {
      const { value, ...item } = benefit;
      candidates.push({ offerId, offer, value, item: { offerId, ...item, validUntil: eligibility.validUntil } });
    }
  }

  const best = bestCombination(candidates.sort(byId), ambiguousTokens);
  result.items = best.map(candidate => candidate.item);
  const selected = new Set(best);
  for (const candidate of candidates) {
    if (selected.has(candidate)) continue;
    const { offerId, offer } = candidate;
    const exclusive = offer.stackRestrictions.includes('exclusive')
      || best.some(candidate => candidate.offer.stackRestrictions.includes('exclusive'));
    if (exclusive) {
      result.excluded.push({ offerId, reason: 'This offer conflicts with the selected offers.' });
    } else {
      result.conditional.push({ offerId, reason: 'Confirm that this offer can stack with the selected offers.' });
    }
  }
  result.conditional.sort(byId);
  result.excluded.sort(byId);
  return result;
}
