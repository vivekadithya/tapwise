import { validateRecord } from '../contracts/index.mjs';
import { validateState } from '../storage/index.mjs';
import { computeEffects, epoch, findCard, isAmount, isId, reconcileEffects, setCycleCount } from './accounting.mjs';

const methods = ['applePay', 'physical'];
const types = ['tap', 'confirm', 'correct', 'refund', 'reverse', 'cycleCount'];

function observed(input) {
  if (input === null) return null;
  if (!Array.isArray(input?.items)) throw new TypeError('Enter the reported reward currency and units.');
  return { items: input.items.map(reward => {
    const { currency, units } = reward ?? {};
    if (typeof currency !== 'string' || !currency.trim() || !isAmount(units?.numerator)
        || !isAmount(units?.denominator) || !units.denominator) throw new TypeError('Enter valid reported reward units.');
    return { currency, units: { numerator: units.numerator, denominator: units.denominator } };
  }) };
}

function recommendation(event, state, storeId) {
  const pick = event.pick;
  if (!pick) return null;
  validateRecord('Pick', pick);
  if (pick.storeId !== storeId) throw new TypeError('The recommendation belongs to a different store.');
  if (!pick.cardId) return null;
  const card = findCard(state, pick.cardId);
  if (!card || !methods.includes(pick.method)) throw new TypeError('The recommendation must belong to a card in this shopper’s wallet.');
  const valuations = Object.fromEntries(Object.entries({ ...state.profile.valuations, ...card.valuations })
    .filter(([, value]) => isAmount(value)));
  return {
    cardId: pick.cardId, storeId, method: pick.method, quoteTime: pick.quoteTime,
    estimatedCents: isAmount(pick.estimatedCents) ? pick.estimatedCents : null,
    quotedSubtotalCents: isAmount(event.quotedSubtotalCents) ? event.quotedSubtotalCents : null,
    perDollar: pick.perDollar === true,
    rewards: pick.rewards.map(item => ({
      ...observed({ items: [item] }).items[0], offerId: item.offerId ?? null,
    })),
    valuations,
  };
}

function balances(entries, key, allowUnknown) {
  if (!Array.isArray(entries)) throw new TypeError('Enter a list of reported reward claims.');
  const seen = new Set();
  return entries.map(entry => {
    const id = entry?.[key];
    const cents = entry?.cents ?? null;
    if (!isId(id) || seen.has(id) || (!isAmount(cents) && !(allowUnknown && cents === null))) {
      throw new TypeError('Enter each reported reward claim once with valid units.');
    }
    seen.add(id);
    return { [key]: id, cents };
  }).sort((a, b) => a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0);
}

function requireCard(state, cardId, method, pending, previous) {
  if (pending && cardId === null) return;
  const card = findCard(state, cardId);
  if (!card || !methods.includes(method) || (!card.methods.includes(method)
      && !(previous?.actualCardId === cardId && previous.method === method))) {
    throw new TypeError('Choose the actual card and payment method used.');
  }
}

function field(event, previous, key, fallback) {
  return Object.hasOwn(event, key) ? event[key] : previous?.[key] ?? fallback;
}

function eventMatch(purchase, eventId) {
  return purchase.id === eventId || purchase.purchaseEventIds?.includes(eventId);
}

function activeRefunds(state, purchase) {
  return state.purchases.filter(row => row.refundId === purchase.id && row.confirmation === 'refunded');
}

function totals(refunds) {
  return refunds.reduce((sum, row) => sum + BigInt(row.amountCents ?? 0), 0n);
}

function syncEffects(state, purchase, previous = purchase) {
  const refunds = activeRefunds(state, purchase);
  const fullyRefunded = refunds.some(row => row.fullRefund)
    || (refunds.length > 0 && purchase.amountCents !== null && totals(refunds) === BigInt(purchase.amountCents));
  const replacement = purchase.confirmation === 'confirmed' && !fullyRefunded ? purchase.trackedEffects : [];
  reconcileEffects(state, previous?.appliedEffects ?? [], replacement ?? []);
  purchase.appliedEffects = replacement ?? [];
}

function captured(event, state, previous, pending) {
  const storeId = field(event, previous, 'storeId', null);
  const amountCents = field(event, previous, 'amountCents', null);
  const actualCardId = field(event, previous, 'actualCardId', null);
  const method = pending ? 'applePay' : field(event, previous, 'method', null);
  const occurredAt = event.transactionAt ?? previous?.occurredAt ?? event.occurredAt;
  if (!isId(storeId) || (amountCents !== null && !isAmount(amountCents)) || !Number.isFinite(epoch(occurredAt))) {
    throw new TypeError('Choose a store and valid purchase date and amount.');
  }
  requireCard(state, actualCardId, method, pending, previous);
  const canAttachQuote = !previous || previous.confirmation === 'pending';
  const quote = previous?.recommendation ?? (canAttachQuote ? recommendation(event, state, storeId) : null);
  const newConfirmed = previous?.confirmation !== 'confirmed';
  const purchase = {
    ...previous, version: 1, id: previous?.id ?? event.id, shopperId: state.shopperId, storeId, amountCents,
    actualCardId, method, occurredAt, confirmation: pending ? 'pending' : 'confirmed', refundId: null,
    recommendedCardId: previous?.recommendedCardId ?? quote?.cardId ?? null, recommendation: quote,
    observedRewards: pending ? null : observed(field(event, previous, 'observedRewards', null)),
    countsForCycle: !pending && field(event, newConfirmed ? null : previous, 'countsForCycle', newConfirmed) === true,
    capSpends: pending ? [] : balances(field(event, previous, 'capSpends', []), 'groupId', false),
    redeemedOffers: pending ? [] : balances(field(event, previous, 'redeemedOffers', []), 'offerId', true),
    purchaseEventIds: [...(previous?.purchaseEventIds ?? []), event.id],
  };
  const linked = activeRefunds(state, purchase);
  if (linked.some(row => epoch(row.occurredAt) < epoch(occurredAt))
      || (linked.length > 0 && amountCents !== null && totals(linked) > BigInt(amountCents))
      || (previous && previous.amountCents !== amountCents && linked.some(row => row.fullRefund))) {
    throw new TypeError('Correct the linked refund before moving the purchase or changing its amount.');
  }
  purchase.trackedEffects = pending ? [] : computeEffects(purchase, state, newConfirmed ? null : previous);
  syncEffects(state, purchase, previous);
  return validateRecord('Purchase', purchase);
}

function refunded(event, state, original) {
  if (original?.confirmation !== 'confirmed' || original.refundId !== null || epoch(event.occurredAt) < epoch(original.occurredAt)) {
    throw new TypeError('Choose a confirmed purchase and a refund date on or after that purchase.');
  }
  const prior = activeRefunds(state, original);
  const remaining = original.amountCents === null ? null : BigInt(original.amountCents) - totals(prior);
  const fullRefund = event.full === true;
  const amountCents = event.amountCents ?? (fullRefund && remaining !== null ? Number(remaining) : null);
  if (prior.some(row => row.fullRefund) || (remaining === 0n && prior.length > 0)
      || (!fullRefund && (!isAmount(amountCents) || amountCents === 0 || remaining === null))
      || (amountCents !== null && (!isAmount(amountCents) || (remaining !== null && BigInt(amountCents) > remaining)))
      || (fullRefund && remaining !== null && BigInt(amountCents) !== remaining)) {
    throw new RangeError('The refund must match the original purchase’s remaining amount.');
  }
  return validateRecord('Purchase', {
    version: 1, id: event.id, shopperId: state.shopperId, storeId: original.storeId,
    amountCents, actualCardId: original.actualCardId, recommendedCardId: null, method: original.method,
    occurredAt: event.occurredAt, confirmation: 'refunded', refundId: original.id, fullRefund,
    observedRewards: observed(event.observedRewards ?? null), purchaseEventIds: [event.id],
  });
}

/** Reduce a local checkout event to a detached, atomic repository replacement. */
export function recordPurchase(event, state) {
  validateState(state);
  if (event?.version !== 1 || !types.includes(event.type) || !isId(event.id)
      || event.shopperId !== state.shopperId || !Number.isFinite(epoch(event.occurredAt))) {
    throw new TypeError('Use a dated, versioned purchase event for the active shopper.');
  }
  const prior = state.purchases.find(purchase => eventMatch(purchase, event.id));
  const priorCount = state.profile?.cards.some(card => card.counters.some(count => count?.purchaseEventIds?.includes(event.id)));
  if (prior || priorCount) return { changed: false, state, purchase: prior ?? null };

  const next = structuredClone(state);
  let purchase = null;
  if (event.type === 'cycleCount') setCycleCount(event, next);
  else {
    const existing = event.purchaseId == null ? null : next.purchases.find(row => row.id === event.purchaseId);
    if (event.purchaseId != null && !existing) throw new TypeError('Choose an existing purchase.');
    if (event.type === 'refund') {
      purchase = refunded(event, next, existing);
      next.purchases.push(purchase);
      syncEffects(next, existing);
    } else if (event.type === 'reverse') {
      if (!existing || epoch(event.occurredAt) < epoch(existing.occurredAt)) throw new TypeError('Choose a recorded purchase or refund to reverse.');
      if (existing.confirmation === 'reversed') return { changed: false, state, purchase: state.purchases.find(row => row.id === existing.id) };
      existing.confirmation = 'reversed';
      existing.purchaseEventIds = [...(existing.purchaseEventIds ?? []), event.id];
      if (existing.refundId === null) syncEffects(next, existing);
      else {
        const original = next.purchases.find(row => row.id === existing.refundId);
        if (original) syncEffects(next, original);
      }
      purchase = existing;
    } else if (event.type === 'tap' && existing) {
      if (existing.refundId !== null || !['pending', 'confirmed'].includes(existing.confirmation)) {
        throw new TypeError('Choose a pending or confirmed purchase for this tap.');
      }
      existing.purchaseEventIds = [...(existing.purchaseEventIds ?? []), event.id];
      purchase = existing;
    } else {
      if (event.type === 'correct' && (!existing || existing.confirmation !== 'confirmed' || existing.refundId !== null)) {
        throw new TypeError('Choose a confirmed purchase to correct.');
      }
      if (event.type === 'confirm' && existing?.confirmation === 'confirmed') {
        return { changed: false, state, purchase: state.purchases.find(row => row.id === existing.id) };
      }
      if (event.type === 'confirm' && existing && existing.confirmation !== 'pending') throw new TypeError('Choose a pending purchase to confirm.');
      purchase = captured(event, next, existing, event.type === 'tap');
      if (existing) next.purchases[next.purchases.indexOf(existing)] = purchase;
      else next.purchases.push(purchase);
    }
  }
  return { changed: true, state: validateState(next), purchase };
}

/** Apply one optimistic transaction. The same event ID can be retried safely. */
export async function commitPurchase(repository, event, { expectedRevision } = {}) {
  const { state, revision } = await repository.read(event.shopperId);
  const change = recordPurchase(event, state);
  if (!change.changed) return { ...change, revision };
  if (expectedRevision !== undefined && expectedRevision !== revision) {
    const error = new Error('Purchase history changed. Reload before saving this change.');
    error.code = 'CONFLICT';
    throw error;
  }
  return { ...change, revision: await repository.change(event.shopperId, revision, change.state) };
}
