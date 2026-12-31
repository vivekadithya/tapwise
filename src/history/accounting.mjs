const cycleType = 'cyclePurchaseCount';

export const isAmount = value => Number.isSafeInteger(value) && value >= 0;
export const isId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);

export function epoch(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 19) === value.slice(0, 19) ? time : NaN;
}

export function findCard(state, cardId) {
  return state.profile?.cards.find(card => card.cardId === cardId);
}

function sameInterval(a, b) {
  return epoch(a.start) === epoch(b.start) && epoch(a.end) === epoch(b.end);
}

function inInterval(balance, occurredAt) {
  return balance.confirmed === true && epoch(balance.start) <= occurredAt && occurredAt < epoch(balance.end);
}

function exactOne(records) {
  return records.length === 1 ? records[0] : null;
}

function intervalKeys(record) {
  return { start: new Date(epoch(record.start)).toISOString(), end: new Date(epoch(record.end)).toISOString() };
}

export function setCycleCount(event, state) {
  const { cardId, start, end, count, id } = event;
  const card = findCard(state, cardId);
  if (!card || !(epoch(start) < epoch(end)) || !isAmount(count)) throw new TypeError('Choose a card, valid cycle and count.');
  const overlaps = card.counters.filter(balance => balance?.type === cycleType && balance.confirmed === true
    && !sameInterval(balance, event) && epoch(balance.start) < epoch(end) && epoch(balance.end) > epoch(start));
  if (overlaps.length) throw new TypeError('This cycle overlaps an existing confirmed billing cycle.');
  const matching = card.counters.filter(balance => balance?.type === cycleType && sameInterval(balance, event));
  const eventIds = [...new Set(matching.flatMap(balance => balance.purchaseEventIds ?? [])), id];
  const replacement = { type: cycleType, count, confirmed: true, ...intervalKeys(event), purchaseEventIds: eventIds };
  card.counters = [...card.counters.filter(balance => !matching.includes(balance)), replacement];
}

function cycleEffect(purchase, card, at) {
  if (!purchase.countsForCycle) return [];
  const cycle = exactOne(card.counters.filter(item => item?.type === cycleType && isAmount(item.count) && inInterval(item, at)));
  return cycle ? [{ target: 'cycle', cardId: card.cardId, ...intervalKeys(cycle), delta: 1 }] : [];
}

function capEffects(purchase, card, at) {
  return purchase.capSpends.flatMap(({ groupId, cents }) => {
    if (!cents) return [];
    const cap = exactOne(card.caps.filter(item => item?.groupId === groupId && isAmount(item.remainingCents) && inInterval(item, at)));
    if (!cap) throw new TypeError('Confirm the cap balance for this purchase date before tracking capped spend.');
    return [{ target: 'cap', cardId: card.cardId, groupId, ...intervalKeys(cap), delta: -cents }];
  });
}

function offerEffects(purchase, state) {
  const store = state.stores.find(item => item.storeId === purchase.storeId);
  return purchase.redeemedOffers.flatMap(({ offerId, cents }) => {
    const offer = state.offers.find(item => item.id === offerId);
    if (!offer || offer.merchantId !== store?.merchantId || !offer.eligibleCardIds.includes(purchase.actualCardId)
        || (offer.method !== null && offer.method !== purchase.method)) {
      throw new TypeError('Choose a recorded offer for this merchant, card and payment method.');
    }
    const ref = { offerId, checkedAt: offer.checkedAt };
    const effects = [];
    if (offer.remainingUses !== null) effects.push({ target: 'offerUse', ...ref, delta: -1 });
    if (offer.maximumBenefitLeftCents !== null && cents !== null) effects.push({ target: 'offerCap', ...ref, delta: -cents });
    return effects;
  });
}

export function computeEffects(purchase, state, previous) {
  const card = findCard(state, purchase.actualCardId);
  const at = epoch(purchase.occurredAt);
  const samePayment = previous?.actualCardId === purchase.actualCardId && epoch(previous.occurredAt) === at;
  const oldEffects = previous?.trackedEffects ?? [];
  const cycle = samePayment && previous.countsForCycle === purchase.countsForCycle
    ? oldEffects.filter(effect => effect.target === 'cycle') : cycleEffect(purchase, card, at);
  const caps = samePayment && JSON.stringify(previous.capSpends) === JSON.stringify(purchase.capSpends)
    ? oldEffects.filter(effect => effect.target === 'cap') : capEffects(purchase, card, at);
  const sameOfferScope = samePayment && previous.storeId === purchase.storeId && previous.method === purchase.method;
  const offers = sameOfferScope && JSON.stringify(previous.redeemedOffers) === JSON.stringify(purchase.redeemedOffers)
    ? oldEffects.filter(effect => effect.target === 'offerUse' || effect.target === 'offerCap') : offerEffects(purchase, state);
  return [...cycle, ...caps, ...offers];
}

function balanceFor(effect, state) {
  const { target, cardId, offerId, groupId, checkedAt } = effect;
  if (target === 'offerUse' || target === 'offerCap') {
    const offer = state.offers.find(item => item.id === offerId && epoch(item.checkedAt) === epoch(checkedAt));
    return [offer, target === 'offerUse' ? 'remainingUses' : 'maximumBenefitLeftCents'];
  }
  const card = findCard(state, cardId);
  if (target === 'cap') {
    return [exactOne((card?.caps ?? []).filter(item => item?.confirmed === true && item.groupId === groupId
      && sameInterval(item, effect))), 'remainingCents'];
  }
  return [exactOne((card?.counters ?? []).filter(item => item?.type === cycleType && item.confirmed === true
    && sameInterval(item, effect))), 'count'];
}

/** Reverse the prior effect and apply the replacement as one net update per balance. */
export function reconcileEffects(state, previous, replacement) {
  const differences = new Map();
  for (const [effects, sign] of [[previous, -1n], [replacement, 1n]]) {
    for (const { delta, ...effect } of effects) {
      const [record, field] = balanceFor(effect, state);
      if (!record || !isAmount(record[field])) continue;
      if (!differences.has(record)) differences.set(record, new Map());
      const fields = differences.get(record);
      fields.set(field, (fields.get(field) ?? 0n) + sign * BigInt(delta));
    }
  }
  for (const [record, fields] of differences) {
    for (const [field, delta] of fields) {
      const result = BigInt(record[field]) + delta;
      if (result < 0 || result > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new RangeError('A reward balance would be invalid. Check the reported balance and retry.');
      }
      record[field] = Number(result);
    }
  }
}
