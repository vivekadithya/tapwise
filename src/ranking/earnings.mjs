import { add, compare, fraction, multiply } from './exact.mjs';

const cycleType = 'cyclePurchaseCount';

export function utcEpoch(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) return NaN;
  const epoch = Date.parse(value);
  return Number.isFinite(epoch) && new Date(epoch).toISOString().slice(0, 19) === value.slice(0, 19) ? epoch : NaN;
}

function scopedTo(rule, store, visit) {
  const { category, merchantId } = rule.scope;
  return (!merchantId || merchantId === store.merchantId)
    && (!category || category === 'general' || (store.confidence === 'confirmed' && category === store.category))
    && !rule.excludedMerchantIds?.includes(store.merchantId)
    && !(visit.channel === 'unknown' && rule.excludedChannels.length)
    && !rule.excludedChannels.includes(visit.channel);
}

function specificity({ scope }) {
  return 2 * Number(Boolean(scope.merchantId)) + Number(Boolean(scope.category && scope.category !== 'general'));
}

function addDeadline(deadlines, time, now) {
  if (time > now) deadlines.push(time);
}

function currentBalance(records, matches, field, now, deadlines) {
  const values = new Set();
  for (const record of records) {
    if (!record || record.confirmed !== true || !matches(record)
        || !Number.isSafeInteger(record[field]) || record[field] < 0) continue;
    const start = utcEpoch(record.start);
    const end = utcEpoch(record.end);
    if (!(start < end) || end <= now) continue;
    addDeadline(deadlines, start, now);
    if (start > now) continue;
    values.add(record[field]);
    addDeadline(deadlines, end, now);
  }
  return values.size === 1 ? values.values().next().value : null;
}

function validCap(cap) {
  return cap && typeof cap.groupId === 'string' && Number.isSafeInteger(cap.limitCents) && cap.limitCents >= 0;
}

function cycleMultiplier(condition) {
  if (condition?.type !== cycleType || !Number.isSafeInteger(condition.minimum) || condition.minimum < 0) return null;
  const { numerator, denominator } = condition.multiplier ?? {};
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator <= 0 || numerator <= denominator) return null;
  return fraction(numerator, denominator);
}

function priority(a, b) {
  return specificity(b.rule) - specificity(a.rule) || compare(b.rate, a.rate);
}

function spend(rate, cents) {
  return multiply(rate, fraction(cents, 100));
}

export function earnBase(store, visit, card, product, rules, now) {
  const deadlines = [];
  const notes = [];
  const rates = [];
  const cycles = [];
  const eligible = rules.filter(rule => rule.productId === product.productId
    && rule.currency === product.currency && scopedTo(rule, store, visit));
  for (const rule of eligible) {
    const start = Date.parse(rule.effectiveFrom);
    const end = rule.effectiveUntil === null ? Infinity : Date.parse(rule.effectiveUntil);
    if (start >= end || now >= end) continue;
    addDeadline(deadlines, start, now);
    if (start > now) continue;
    if (Number.isFinite(end)) addDeadline(deadlines, end, now);

    if (rule.condition !== null) {
      const multiplier = cycleMultiplier(rule.condition);
      if (multiplier && rule.cap === null) cycles.push({ rule, rate: multiplier });
      continue;
    }
    let capRemaining = Infinity;
    if (rule.cap !== null) {
      if (!validCap(rule.cap)) continue;
      const { groupId, limitCents } = rule.cap;
      const balance = currentBalance(card.caps, cap => cap.groupId === groupId, 'remainingCents', now, deadlines);
      if (balance === null) {
        notes.push('Confirm the remaining spend cap to use a capped earn rate.');
        continue;
      }
      capRemaining = Math.min(balance, limitCents);
      if (capRemaining === 0) continue;
      if (visit.eligibleSubtotalCents === null) {
        notes.push('Enter the eligible subtotal to apply the capped earn rate.');
        continue;
      }
    }
    rates.push({ rule, rate: fraction(rule.rate.numerator, rule.rate.denominator), capRemaining });
  }

  rates.sort((a, b) => priority(a, b) || (a.capRemaining < b.capRemaining ? 1 : a.capRemaining > b.capRemaining ? -1 : 0));
  const tier = rates[0];
  if (!tier) return { reward: null, deadlines, notes, cycleAwarded: false };

  const subtotal = visit.eligibleSubtotalCents ?? 100;
  const split = Math.min(tier.capRemaining, subtotal);
  let units = spend(tier.rate, split);
  if (split < subtotal) {
    const fallback = rates.find(candidate => candidate.capRemaining === Infinity);
    if (!fallback) return { reward: null, deadlines, notes, cycleAwarded: false };
    units = add(units, spend(fallback.rate, subtotal - split));
  }

  let cycleAwarded = false;
  if (cycles.length) {
    const count = currentBalance(card.counters, counter => counter.type === cycleType, 'count', now, deadlines);
    if (count === null) notes.push('Confirm the billing-cycle purchase count to use the cycle bonus.');
    else {
      const bonus = cycles.sort(priority).find(candidate => count >= candidate.rule.condition.minimum - 1);
      if (bonus) {
        units = multiply(units, bonus.rate);
        cycleAwarded = true;
      }
    }
  }
  return { reward: { currency: tier.rule.currency, units, offerId: null }, deadlines, notes, cycleAwarded };
}
