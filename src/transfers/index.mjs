import { validateRecord } from '../contracts/index.mjs';
import { cashCosts, isWhole, least, minimumTransfer, safeNumber } from './math.mjs';

const hour = 3_600_000;
const day = 24 * hour;
const maxInstant = Date.parse('9999-12-31T23:59:59.999Z');
const id = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

const reasons = {
  ready: 'The verified route covers the award gap within the reported balance and timing.',
  conditional: 'Verify the flagged details before choosing a transfer.',
  'no-transfer': 'The reported destination balance covers the award without a transfer.',
  'insufficient-points': 'The selected funding account and route limits do not cover the award gap.',
  'cash-better': 'The cash booking costs less than the estimated redemption.',
  unavailable: 'No usable transfer route is confirmed for this funding account and award.',
};

function epoch(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 19) === value.slice(0, 19) ? time : NaN;
}

function cutoffFor(record, at, age) {
  const checked = epoch(record?.checkedAt);
  const expires = record?.validUntil == null ? Infinity : epoch(record.validUntil);
  const cutoff = Math.min(checked + age, expires);
  return checked <= at && at < cutoff ? cutoff : null;
}

function checkObservation(record, at, age, deadlines) {
  const expires = cutoffFor(record, at, age);
  if (expires !== null) deadlines.push(expires);
  return expires !== null;
}

function currentTerms(record, at) {
  const start = epoch(record.effectiveFrom);
  const end = record.effectiveUntil === null ? Infinity : epoch(record.effectiveUntil);
  return start <= at && at < end;
}

function sameBooking(quote, goal) {
  return ['resortId', 'program', 'startDate', 'endDate', 'guests', 'room']
    .every(field => quote[field] === undefined || quote[field] === goal[field]);
}

function accountBalance(goal, route, accountId, flags) {
  const entries = goal.balances.filter(row => row?.accountId === accountId
    && (!route || row.sourceProgram === route.sourceProgram));
  if (entries.length > 1) {
    flags.add('balance-conflict');
    return null;
  }
  const saved = entries[0];
  const incoming = ['sourcePoints', 'destinationPoints'].filter(key => isWhole(route?.[key]));
  if (incoming.some(key => isWhole(saved?.[key]) && saved[key] !== route[key])) {
    flags.add('balance-conflict');
    return null;
  }
  const { sourcePoints, destinationPoints } = saved ?? {};
  const completedFromRoute = incoming.some(key => !isWhole(saved?.[key]));
  // A new app-entered balance can fill a gap only when its funding account and date are explicit.
  const fromRoute = completedFromRoute && accountId && Number.isFinite(epoch(route.balanceCheckedAt));
  if (!saved && !fromRoute) return null;
  const reported = fromRoute ? { checkedAt: route.balanceCheckedAt, validUntil: route.balanceValidUntil } : null;
  return {
    sourcePoints: isWhole(sourcePoints) ? sourcePoints : fromRoute ? route.sourcePoints : null,
    destinationPoints: isWhole(destinationPoints) ? destinationPoints : fromRoute ? route.destinationPoints : null,
    sourceObservation: isWhole(sourcePoints) ? saved : reported,
    destinationObservation: isWhole(destinationPoints) ? saved : reported,
  };
}

function termsOf(route) {
  const { increment, ratio, limits, minTransfer } = route;
  const other = [limits?.minSourcePoints, limits?.maxSourcePoints, limits?.remainingSourcePoints, minTransfer];
  if (!isWhole(increment) || increment === 0 || ratio.numerator === 0
      || other.some(value => value != null && !isWhole(value))) return null;
  return {
    ratio, increment,
    minimum: Math.max(increment, minTransfer ?? 0, limits?.minSourcePoints ?? 0),
    maximum: Math.min(limits?.maxSourcePoints ?? Number.MAX_SAFE_INTEGER, limits?.remainingSourcePoints ?? Number.MAX_SAFE_INTEGER),
  };
}

function selectBonus(bonus, route, at, accountId, postedAt, flags, deadlines) {
  if (!bonus) return { hypothetical: null, verified: null };
  const ignored = { hypothetical: null, verified: null };
  if (bonus.sourceProgram !== route.sourceProgram || bonus.destination !== route.destination
      || !bonus.eligibleProductIds?.includes(route.productId) || bonus.rate.numerator <= 0) {
    flags.add('bonus-inapplicable');
    return ignored;
  }
  if (bonus.effectiveUntil === null || !currentTerms(bonus, at)) {
    flags.add('bonus-outside-effective-window');
    return ignored;
  }
  const sourceExpiry = cutoffFor(bonus, at, 2 * day);
  if (sourceExpiry === null) {
    flags.add('bonus-source-stale');
    return ignored;
  }
  if ([bonus.capSourcePoints, bonus.capBonusPoints].some(cap => cap != null && !isWhole(cap))) {
    flags.add('bonus-cap-unknown');
    return ignored;
  }
  const cutoff = epoch(bonus.effectiveUntil);
  deadlines.push(cutoff, sourceExpiry);
  if (bonus.mustPostBeforeEnd === true && !(postedAt < cutoff)) {
    flags.add('bonus-posting-too-late');
    return ignored;
  }
  if (bonus.mustPostBeforeEnd === true) deadlines.push(cutoff - (postedAt - at));
  const accountExpiry = cutoffFor({ checkedAt: bonus.accountCheckedAt,
    validUntil: bonus.accountValidUntil }, at, day);
  if (bonus.accountVerified !== true || bonus.accountId !== accountId || accountExpiry === null) {
    flags.add('bonus-account-verification-required');
    return { hypothetical: bonus, verified: null };
  }
  if (bonus.registration !== null && bonus.registrationConfirmed !== true) {
    flags.add('bonus-registration-required');
    return { hypothetical: bonus, verified: null };
  }
  deadlines.push(accountExpiry);
  return { hypothetical: null, verified: bonus };
}

function transferStep(plan, route, bonus) {
  if (plan.source === null) return [];
  return [{
    sourceProgram: route.sourceProgram, destination: route.destination, accountId: route.accountId,
    sourcePoints: safeNumber(plan.source), basePoints: safeNumber(plan.base), bonusPoints: safeNumber(plan.extra),
    destinationPoints: safeNumber(plan.total), bonusId: bonus?.id ?? null,
    previousSourcePoints: plan.previous === null ? null : safeNumber(plan.previous),
    previousDestinationPoints: plan.previousDestination === null ? null : safeNumber(plan.previousDestination),
  }];
}

/** Quote a single directed, account-specific transfer without executing it. */
export function quoteTransfer(goal, route, bonus, now) {
  validateRecord('Goal', goal);
  if (route != null) validateRecord('Partner', route);
  if (bonus != null) validateRecord('Bonus', bonus);
  const at = epoch(now);
  if (!Number.isFinite(at)) throw new TypeError('Use a UTC instant for the transfer quote.');
  const flags = new Set();
  const blockers = new Set();
  const deadlines = [Math.min(at + day, maxInstant)];
  const block = flag => { flags.add(flag); blockers.add(flag); };
  const accountId = goal.fundingAccountId ?? route?.accountId ?? null;
  const result = {
    version: 1, goalId: goal.id, accountId, remainingGap: null, sourceRequired: null,
    baseSourceRequired: null, hypotheticalBonusSourceRequired: null, shortfallPoints: null,
    estimatedPostedAt: null, transferSteps: [], cashComparison: null, savingsCents: null, quotedAt: now,
  };
  function finish(status) {
    const validUntil = new Date(Math.min(...deadlines)).toISOString();
    const shopperId = route?.shopperId ?? goal.shopperId;
    const tripPreference = status === 'ready' && result.remainingGap > 0 && typeof shopperId === 'string'
      && id.test(shopperId) && (!goal.shopperId || goal.shopperId === shopperId)
      ? { verified: true, shopperId, currency: route.sourceProgram, validUntil } : null;
    return validateRecord('Quote', { ...result, status, reason: reasons[status], validUntil, tripPreference, verificationFlags: [...flags] });
  }

  const award = goal.awardQuote;
  if (!(goal.startDate < goal.endDate) || goal.guests === 0) block('trip-details-invalid');
  if (!isWhole(award?.points) || !sameBooking(award, goal)) {
    block('award-price-required');
    return finish('conditional');
  }
  if (award.verified !== true) block('award-availability-unverified');
  if (!checkObservation(award, at, day, deadlines)) block('award-quote-stale');
  const cash = goal.cashQuote;
  const cashVerified = cash && sameBooking(cash, goal) && cutoffFor(cash, at, day) !== null;
  if (!cashVerified) block('cash-quote-required');
  else deadlines.push(cutoffFor(cash, at, day));

  if (!accountId || (route && route.accountId !== accountId)
      || (goal.shopperId && route?.shopperId && goal.shopperId !== route.shopperId)) {
    block('funding-account-mismatch');
    return finish('unavailable');
  }
  const balance = accountBalance(goal, route, accountId, flags);
  if (!isWhole(balance?.destinationPoints)) {
    block('destination-balance-required');
    return finish('conditional');
  }
  if (!checkObservation(balance.destinationObservation, at, day, deadlines)) block('balance-stale');
  const gap = BigInt(Math.max(0, award.points - balance.destinationPoints));
  const destinationUsed = least(BigInt(award.points), BigInt(balance.destinationPoints));
  result.remainingGap = Number(gap);
  if (gap === 0n) {
    result.sourceRequired = 0;
    result.baseSourceRequired = 0;
    result.shortfallPoints = 0;
    const comparison = cashCosts({ cash: cashVerified ? cash : null, award, route, source: 0n, destinationUsed });
    result.cashComparison = comparison.details;
    result.savingsCents = comparison.details.savingsCents;
    if (comparison.cashBetter) return finish('cash-better');
    return finish(flags.has('balance-stale') || flags.has('award-quote-stale') || flags.has('award-availability-unverified')
      || flags.has('trip-details-invalid') ? 'conditional' : 'no-transfer');
  }

  if (!route || route.destination !== goal.program || !currentTerms(route, at)) {
    block('route-unavailable');
    return finish('unavailable');
  }
  if (route.eligible === false) {
    block('account-ineligible');
    return finish('unavailable');
  }
  if (route.eligible !== true || route.issuerConfirmed !== true) block('issuer-and-account-verification-required');
  const accountCheck = { checkedAt: route.issuerCheckedAt ?? balance.destinationObservation?.checkedAt, validUntil: route.issuerValidUntil };
  if (!checkObservation(accountCheck, at, day, deadlines)) block('issuer-verification-stale');
  const directoryValid = cutoffFor(route, at, 45 * day);
  if (directoryValid === null && !(route.issuerConfirmed === true && cutoffFor(accountCheck, at, day) !== null
      && Number.isFinite(epoch(route.issuerCheckedAt)))) block('route-source-stale');
  else if (directoryValid !== null) deadlines.push(directoryValid);
  if (route.effectiveUntil !== null) deadlines.push(epoch(route.effectiveUntil));
  if (route.registration !== null && route.registrationConfirmed !== true) block('registration-required');

  const terms = termsOf(route);
  if (!terms) {
    block('transfer-increment-or-limits-unknown');
    return finish('conditional');
  }
  const bookingDeadline = award.bookBy ?? goal.bookBy ?? `${goal.startDate}T00:00:00Z`;
  const bookBy = epoch(bookingDeadline);
  let postedAt = Infinity;
  if (isWhole(route.estimatedDelayHours) && route.estimatedDelayHours * hour <= maxInstant - at) {
    postedAt = at + route.estimatedDelayHours * hour;
    result.estimatedPostedAt = new Date(postedAt).toISOString();
  }
  if (!Number.isFinite(postedAt) || !Number.isFinite(bookBy)) block('posting-time-unverified');
  else if (postedAt >= bookBy) block('posting-too-late');
  else deadlines.push(bookBy - (postedAt - at));

  const base = minimumTransfer(gap, terms, null, terms.maximum);
  result.baseSourceRequired = base.source === null ? null : safeNumber(base.source);
  const promotion = selectBonus(bonus, route, at, accountId, postedAt, flags, deadlines);
  if (promotion.hypothetical) {
    const scenario = minimumTransfer(gap, terms, promotion.hypothetical, terms.maximum);
    result.hypotheticalBonusSourceRequired = scenario.source === null ? null : safeNumber(scenario.source);
  }
  const chosen = promotion.verified ? minimumTransfer(gap, terms, promotion.verified, terms.maximum) : base;
  result.sourceRequired = chosen.source === null ? null : safeNumber(chosen.source);
  if (!isWhole(balance.sourcePoints)) {
    block('source-balance-required');
    return finish('conditional');
  }
  if (!checkObservation(balance.sourceObservation, at, day, deadlines)) block('balance-stale');
  const feasible = minimumTransfer(gap, terms, promotion.verified, Math.min(balance.sourcePoints, terms.maximum));
  if (feasible.source === null) {
    result.shortfallPoints = safeNumber(gap - feasible.maxDestination);
    flags.add('insufficient-source-points-or-route-limit');
    return finish(blockers.size ? 'conditional' : 'insufficient-points');
  }
  result.shortfallPoints = 0;
  result.transferSteps = transferStep(feasible, route, promotion.verified);
  if (result.transferSteps[0].destinationPoints === null) block('display-range-exceeded');
  const comparison = cashCosts({ cash: cashVerified ? cash : null, award, route, source: feasible.source, destinationUsed });
  result.cashComparison = comparison.details;
  result.savingsCents = comparison.details.savingsCents;
  if (!comparison.comparable) block('cash-comparison-incomplete');
  if (comparison.details.basis === 'incremental-transfer') flags.add('existing-destination-points-unpriced');
  if (comparison.cashBetter) return finish('cash-better');
  return finish(blockers.size ? 'conditional' : 'ready');
}
