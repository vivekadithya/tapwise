import { validateRecord } from '../contracts/index.mjs';
import { evaluateOffers } from '../eligibility/index.mjs';
import { earnBase, utcEpoch } from './earnings.mjs';
import { add, compare, fraction, multiply, roundCents, subtract, toRatio } from './exact.mjs';

const day = 24 * 60 * 60 * 1000;
const latest = Date.parse('9999-12-31T23:59:59.999Z');
const cash = 'cashback-cents';
const methods = ['applePay', 'physical'];
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function textOrder(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function payWith(method) {
  return method === 'applePay' ? 'Apple Pay' : 'the physical card';
}

function serialDate(time) {
  return new Date(Math.min(latest, time)).toISOString();
}

function requestedTrip(preference, visit, now) {
  return preference?.verified === true && preference.shopperId === visit.shopperId
    && utcEpoch(preference.validUntil) > now ? preference : null;
}

function noMatch(visit, now, reason, recoveryAction) {
  return validateRecord('Pick', {
    version: 1, storeId: visit.storeId, cardId: null, method: null, reason,
    rewards: [], estimatedCents: null, perDollar: visit.eligibleSubtotalCents === null,
    conditions: [], alternatives: [], uncertaintyFlags: [], conditionalOffers: [], thresholdFallback: null,
    quoteTime: visit.now, validUntil: serialDate(now + day), recoveryAction,
  });
}

function uniqueRecords(records, key) {
  const unique = new Map();
  for (const record of records) {
    const id = record[key];
    unique.set(id, unique.has(id) ? null : record);
  }
  return unique;
}

function offerDetails(offers, visit, card, method) {
  const details = new Map();
  for (const offer of offers) {
    if (offer?.version !== 1 || typeof offer.id !== 'string' || typeof offer.source !== 'string'
        || offer.shopperId !== visit.shopperId || offer.merchantId !== visit.merchantId
        || !Array.isArray(offer.eligibleCardIds)
        || (offer.eligibleCardIds.length > 0 && !offer.eligibleCardIds.includes(card.cardId))
        || (methods.includes(offer.method) && offer.method !== method)
        || !['unknown', 'any', visit.channel].includes(offer.channel)) continue;
    const end = utcEpoch(offer.end);
    const evidenceEnd = utcEpoch(offer.evidence?.validUntil);
    const cutoff = Number.isFinite(evidenceEnd) ? Math.min(end, evidenceEnd) : end;
    const scopeVerified = offer.eligibleCardIds.includes(card.cardId)
      && (offer.method === null || offer.method === method)
      && (offer.channel === 'any' || (offer.channel === visit.channel && visit.channel !== 'unknown'));
    const info = scopeVerified ? {
      source: offer.source,
      thresholdCents: Number.isSafeInteger(offer.thresholdCents) && offer.thresholdCents >= 0 ? offer.thresholdCents : null,
      validUntil: Number.isFinite(cutoff) ? serialDate(cutoff) : null,
    } : null;
    const existing = details.get(offer.id);
    if (existing === undefined) details.set(offer.id, info);
    else if (JSON.stringify(existing) !== JSON.stringify(info)) details.set(offer.id, null);
  }
  return details;
}

function nextOfferStart(offers, visit, card, method, now) {
  let next = Infinity;
  for (const offer of offers) {
    if (offer?.version !== 1 || offer.shopperId !== visit.shopperId || offer.merchantId !== visit.merchantId
        || offer.activation !== 'confirmed' || !Array.isArray(offer.eligibleCardIds)
        || !offer.eligibleCardIds.includes(card.cardId)
        || (offer.method !== null && offer.method !== method)
        || (offer.channel !== 'any' && offer.channel !== visit.channel)) continue;
    const start = utcEpoch(offer.start);
    if (start > now && start < utcEpoch(offer.end) && start < utcEpoch(offer.evidence?.validUntil)) {
      next = Math.min(next, start);
    }
  }
  return next;
}

function candidateValue(reward, valuations) {
  const valuation = reward.currency === cash ? 10_000
    : Object.hasOwn(valuations, reward.currency) ? valuations[reward.currency] : undefined;
  return valuation === undefined ? null : multiply(reward.units, fraction(valuation, 10_000));
}

function makeCandidate(context, card, product, method, base) {
  const { visit, state, now, trip, store } = context;
  const evaluated = evaluateOffers(visit, card, method, state.offers);
  const details = offerDetails(state.offers, visit, card, method);
  const confirmed = evaluated.items.map(({ units, ...item }) => ({
    ...item,
    units: fraction(units.numerator, units.denominator),
  }));
  const rewards = [];
  const uncertaintyFlags = [];
  if (store.acceptedMethods === null) uncertaintyFlags.push('method-acceptance-unknown');
  if (store.acceptedNetworks === null) uncertaintyFlags.push('network-acceptance-unknown');
  if (store.confidence !== 'confirmed') uncertaintyFlags.push('category-unconfirmed');
  if (!base.reward) uncertaintyFlags.push('base-rate-unknown');
  let score = fraction(0);
  let hasValue = false;
  let complete = Boolean(base.reward);
  for (const reward of [base.reward, ...confirmed]) {
    if (!reward) continue;
    const units = toRatio(reward.units);
    const cents = candidateValue(reward, card.valuations);
    if (units === null) uncertaintyFlags.push('reward-range-unsupported');
    else rewards.push({
      currency: reward.currency, units, offerId: reward.offerId,
      ...(reward.offerId === null ? {} : { ...details.get(reward.offerId), validUntil: reward.validUntil }),
    });
    if (cents === null) {
      uncertaintyFlags.push('valuation-unknown');
      complete = false;
    } else {
      score = add(score, cents);
      hasValue = true;
    }
  }
  const estimatedCents = hasValue ? roundCents(score) : null;
  if (hasValue && estimatedCents === null) uncertaintyFlags.push('reward-range-unsupported');
  const tripEligible = Boolean(trip && product.transferEligible === true
    && base.reward?.currency === trip.currency && candidateValue(base.reward, card.valuations) !== null);

  const conditionalOffers = evaluated.conditional
    .filter(({ offerId }) => details.has(offerId))
    .map(({ offerId, reason }) => ({
      offerId, reason, cardId: card.cardId, method,
      source: null, thresholdCents: null, validUntil: null, ...details.get(offerId),
    }));
  return {
    cardId: card.cardId, product, method, score, hasValue, complete, tripEligible, rewards, estimatedCents,
    uncertaintyFlags: [...new Set(uncertaintyFlags)], conditionalOffers, cycleAwarded: base.cycleAwarded,
    conditions: [...new Set([...base.notes.toSorted(), ...conditionalOffers.map(offer => offer.reason)])],
    deadlines: [
      ...base.deadlines, ...confirmed.map(offer => utcEpoch(offer.validUntil)),
      ...conditionalOffers.map(offer => utcEpoch(offer.validUntil)).filter(deadline => deadline > now),
      nextOfferStart(state.offers, visit, card, method, now),
      ...(tripEligible ? [utcEpoch(trip.validUntil)] : []),
    ],
    offersApplied: confirmed.length > 0,
  };
}

function compareCandidates(a, b) {
  return Number(b.hasValue) - Number(a.hasValue) || compare(b.score, a.score)
    || Number(b.complete) - Number(a.complete) || Number(b.tripEligible) - Number(a.tripEligible)
    || methods.indexOf(a.method) - methods.indexOf(b.method)
    || textOrder(a.product.productId, b.product.productId) || textOrder(a.cardId, b.cardId);
}

function candidatesFor(context) {
  const { visit, state, store, now, profile, cards, products } = context;
  const profileValuations = Object.fromEntries(Object.entries(profile.valuations)
    .filter(([, value]) => Number.isSafeInteger(value) && value >= 0));
  const candidates = [];
  for (const original of cards.values()) {
    if (!original?.enabled || original.shopperId !== visit.shopperId) continue;
    const product = products.get(original.productId);
    if (!product || typeof product.network !== 'string' || typeof product.currency !== 'string'
        || typeof product.label !== 'string' || !product.label.trim()
        || (store.acceptedNetworks !== null && !store.acceptedNetworks.includes(product.network))) continue;
    const card = { ...original, valuations: { ...profileValuations, ...original.valuations } };
    const usable = methods.filter(method => card.methods.includes(method)
      && (store.acceptedMethods === null || store.acceptedMethods.includes(method)));
    if (usable.length === 0) continue;
    const base = earnBase(store, visit, card, product, state.rules, now);
    for (const method of usable) candidates.push(makeCandidate(context, card, product, method, base));
  }
  return candidates.sort(compareCandidates);
}

function choose(candidates, visit, nearTieCents) {
  const best = candidates[0];
  if (!best?.complete || !best.hasValue || visit.eligibleSubtotalCents === null || nearTieCents === 0) return best;
  const allowance = fraction(nearTieCents);
  return candidates.find(candidate => candidate.complete && candidate.tripEligible
    && compare(add(candidate.score, allowance), best.score) >= 0) ?? best;
}

function summary(candidate) {
  return { cardId: candidate.cardId, method: candidate.method, rewards: candidate.rewards,
    estimatedCents: candidate.estimatedCents, uncertaintyFlags: candidate.uncertaintyFlags };
}

/** Rank feasible card/payment pairs without side effects or a hidden clock. */
export function rank(visit, state) {
  validateRecord('Visit', visit);
  const { store, profile, rules, products, offers, tripPreference } = state;
  const nearTieCents = state.nearTieCents ?? 0;
  validateRecord('Store', store);
  validateRecord('Profile', profile);
  if (![rules, products, offers].every(Array.isArray) || !Number.isSafeInteger(nearTieCents) || nearTieCents < 0) {
    throw new TypeError('Invalid ranking rules, products, offers or near-tie tolerance');
  }
  for (const rule of rules) validateRecord('Rule', rule);

  const now = Date.parse(visit.now);
  if (profile.shopperId !== visit.shopperId) {
    return noMatch(visit, now, 'This visit belongs to a different shopper.', 'Switch to the shopper for this visit.');
  }
  if (store.storeId !== visit.storeId) {
    return noMatch(visit, now, 'The selected store does not match this visit.', 'Choose the store or category for your visit.');
  }
  const rankedVisit = { ...visit, merchantId: store.merchantId };
  const context = {
    now, store, profile, state, visit: rankedVisit, trip: requestedTrip(tripPreference, visit, now),
    cards: uniqueRecords(profile.cards, 'cardId'), products: uniqueRecords(products.filter(Boolean), 'productId'),
  };
  const candidates = candidatesFor(context);
  const winner = choose(candidates, visit, nearTieCents);
  if (!winner) {
    return noMatch(visit, now, 'No available card and payment method match this store.',
      'Check accepted payment methods or add a card you can use.');
  }

  let reason = 'Highest confirmed reward value.';
  if (!winner.hasValue) reason = 'Available payment option. Reward value is unavailable.';
  else if (!winner.complete) reason = 'Highest available confirmed value. Some rewards could not be valued.';
  else if (winner.tripEligible && compare(winner.score, candidates[0].score) < 0) {
    const loss = subtract(candidates[0].score, winner.score);
    const amount = compare(loss, fraction(1)) < 0 ? 'less than $0.01' : `about ${usd.format(roundCents(loss) / 100)}`;
    reason = `Matches your verified trip preference at ${amount} less in estimated rewards.`;
  } else if (winner.tripEligible && candidates.some(candidate => !candidate.tripEligible && compare(candidate.score, winner.score) === 0)) {
    reason = 'Tied for highest confirmed reward value and matches your verified trip preference.';
  } else if (winner.offersApplied) reason = 'Highest confirmed reward value with eligible offers.';
  else if (winner.cycleAwarded) reason = 'Highest confirmed reward value with the cycle bonus.';

  const conditions = [...winner.conditions];
  const threshold = winner.rewards.reduce((minimum, item) => Math.max(minimum, item.thresholdCents ?? 0), 0);
  let thresholdFallback = null;
  let fallbackDeadlines = [];
  if (threshold > 0 && visit.eligibleSubtotalCents !== null) {
    const below = { ...rankedVisit, eligibleSubtotalCents: threshold - 1 };
    const fallbackCandidates = candidatesFor({ ...context, visit: below });
    const fallback = choose(fallbackCandidates, below, nearTieCents);
    thresholdFallback = { thresholdCents: threshold, cardId: fallback.cardId, method: fallback.method };
    fallbackDeadlines = fallbackCandidates.flatMap(candidate => candidate.deadlines);
    conditions.push(`An offer requires ${usd.format(threshold / 100)} in eligible spend. Below that, use ${fallback.product.label} with ${payWith(fallback.method)}.`);
  }

  const validUntil = candidates.reduce((cutoff, candidate) => {
    return candidate.deadlines.reduce((time, deadline) => Math.min(time, deadline), cutoff);
  }, now + (candidates.some(candidate => candidate.offersApplied) ? day : 7 * day));

  return validateRecord('Pick', {
    version: 1, storeId: visit.storeId, ...summary(winner), reason, perDollar: visit.eligibleSubtotalCents === null,
    conditions, alternatives: candidates.filter(candidate => candidate !== winner).map(summary),
    conditionalOffers: candidates.flatMap(candidate => candidate.conditionalOffers), thresholdFallback,
    quoteTime: visit.now, validUntil: serialDate(fallbackDeadlines.reduce((cutoff, deadline) => Math.min(cutoff, deadline), validUntil)),
    recoveryAction: null,
  });
}
