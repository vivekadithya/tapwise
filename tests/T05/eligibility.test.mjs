import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture } from '../../src/contracts/fixtures.mjs';
import { evaluateOffers } from '../../src/eligibility/index.mjs';

const store = fixture('Store');
const visit = fixture('Visit', { merchantId: store.merchantId });
const card = fixture('Card', { valuations: { 'membership-rewards': 18_000 } });
const verified = { validUntil: '2026-12-20T08:00:00Z', exclusionsCleared: true };

function offer(id, overrides = {}) {
  return fixture('Offer', {
    id, sourceOfferId: id, source: 'issuer', thresholdCents: 0,
    maximumBenefitLeftCents: null, evidence: verified, ...overrides,
  });
}

function percent(id, basisPoints, changes = {}) {
  return offer(id, { fixedCents: null, basisPoints, ...changes });
}

function evaluate(offers, visitChanges = {}, method = 'physical', cardChanges = {}) {
  return evaluateOffers(fixture('Visit', { ...visit, ...visitChanges }),
    fixture('Card', { ...card, ...cardChanges }), method, offers);
}

function allow(source, id) {
  return `allow:${source}:${id}`;
}

const ratio = (numerator, denominator = 1) => ({ numerator, denominator });
const itemIds = result => result.items.map(item => item.offerId);

test('CVS threshold and a physical linked reward use the eligible subtotal exactly', () => {
  const credit = offer('issuer-credit', {
    thresholdCents: 5_000, stackRestrictions: [allow('rakuten', 'linked-credit')],
  });
  const linked = percent('linked-credit', 500, {
    source: 'rakuten', method: 'physical', stackRestrictions: [allow('issuer', 'issuer-credit')],
  });
  const fifty = evaluate([linked, credit]);
  assert.deepEqual(fifty, {
    items: [
      { offerId: 'issuer-credit', currency: 'cashback-cents', units: ratio(500),
        validUntil: '2026-12-20T08:00:00.000Z', perDollar: false },
      { offerId: 'linked-credit', currency: 'cashback-cents', units: ratio(250),
        validUntil: '2026-12-20T08:00:00.000Z', perDollar: false },
    ],
    excluded: [], conditional: [],
  });
  const below = evaluate([credit, linked], { eligibleSubtotalCents: 4_999 });
  assert.deepEqual(itemIds(below), ['linked-credit']);
  assert.deepEqual(below.items[0].units, ratio(4_999, 20));
  assert.match(below.excluded[0].reason, /below the offer minimum/);
  const wallet = evaluate([linked, credit], {}, 'applePay');
  assert.deepEqual(itemIds(wallet), ['issuer-credit']);
  assert.match(wallet.excluded[0].reason, /different payment method/);
});

test('unknown subtotal confirms only uncapped percentages with an explicit zero minimum', () => {
  const result = evaluate([
    offer('fixed'),
    percent('capped', 500, { maximumBenefitLeftCents: 100 }),
    percent('minimum', 500, { thresholdCents: 5_000 }),
    percent('no-confirmed-minimum', 500, { thresholdCents: null }),
    percent('per-dollar', 333),
  ], { eligibleSubtotalCents: null });
  assert.deepEqual(result.items, [{
    offerId: 'per-dollar', perDollar: true, currency: 'cashback-cents',
    units: ratio(333, 100), validUntil: '2026-12-20T08:00:00.000Z',
  }]);
  assert.deepEqual(result.conditional.map(entry => entry.offerId),
    ['capped', 'fixed', 'minimum', 'no-confirmed-minimum']);
  assert.match(result.conditional[3].reason, /Confirm the offer’s minimum/);
  assert.deepEqual(result.excluded, []);
});

test('normalized local-date deadlines observe start inclusion, local rollover and end exclusion', () => {
  const localDeadline = offer('local-deadline', {
    start: '2026-12-31T08:00:00Z', end: '2027-01-01T08:00:00Z',
    evidence: { ...verified, validUntil: '2027-01-02T08:00:00Z' },
  });
  assert.match(evaluate([localDeadline], { now: '2026-12-31T07:59:59.999Z' }).excluded[0].reason,
    /has not started/);
  assert.deepEqual(itemIds(evaluate([localDeadline], { now: localDeadline.start })), ['local-deadline']);
  const before = evaluate([localDeadline], { now: '2027-01-01T07:59:59.999Z' });
  assert.equal(visit.timezone, 'America/Los_Angeles');
  assert.equal(before.items[0].validUntil, '2027-01-01T08:00:00.000Z');
  assert.match(evaluate([localDeadline], { now: localDeadline.end }).excluded[0].reason, /ended/);

  const dst = offer('spring-forward', {
    start: '2027-03-14T05:00:00Z', end: '2027-03-15T04:00:00Z',
    evidence: { ...verified, validUntil: '2027-03-16T04:00:00Z' },
  });
  const justBeforeMidnight = { timezone: 'America/New_York', now: '2027-03-15T03:59:59.999Z' };
  assert.deepEqual(itemIds(evaluate([dst], justBeforeMidnight)), ['spring-forward']);
  assert.match(evaluate([dst], { ...justBeforeMidnight, now: dst.end }).excluded[0].reason, /ended/);

  const impossible = { ...localDeadline, end: localDeadline.start };
  assert.match(evaluate([impossible], { now: impossible.start }).conditional[0].reason, /Confirm the start and end/);
});

test('eligibility failures distinguish shopper, merchant, card, channel and payment mismatches', () => {
  const result = evaluate([
    offer('online', { channel: 'online' }),
    offer('other-card', { eligibleCardIds: ['different-card'] }),
    offer('other-merchant', { merchantId: 'different-merchant' }),
    offer('other-shopper', { shopperId: 'different-shopper' }),
    offer('wallet-only', { method: 'applePay' }),
    offer('any-channel', { channel: 'any' }),
    offer('unknown-cards', { eligibleCardIds: [] }),
    offer('unknown-channel', { channel: 'unknown' }),
    offer('unknown-method', { method: 'unknown' }),
  ]);
  assert.deepEqual(itemIds(result), ['any-channel']);
  assert.deepEqual(result.excluded.map(entry => entry.offerId),
    ['online', 'other-card', 'other-merchant', 'other-shopper', 'wallet-only']);
  assert.deepEqual(result.conditional.map(entry => entry.offerId),
    ['unknown-cards', 'unknown-channel', 'unknown-method']);

  const valid = [offer('valid')];
  assert.match(evaluate(valid, { merchantId: null }).conditional[0].reason, /Confirm the merchant/);
  assert.match(evaluate(valid, {}, 'physical', { enabled: false }).excluded[0].reason, /unavailable/);
  assert.match(evaluate(valid, {}, 'physical', { methods: ['applePay'] }).excluded[0].reason, /unavailable/);
  assert.match(evaluate(valid, {}, 'physical', { shopperId: 'other' }).excluded[0].reason, /different shopper/);
});

test('public leads, activation, freshness, use counts and exclusion evidence stay out of confirmed value', () => {
  const result = evaluate([
    offer('unconfirmed', { activation: 'unknown' }),
    offer('future-check', { checkedAt: '2026-12-01T08:00:00.001Z' }),
    offer('no-evidence', { evidence: null }),
    offer('expired-evidence', { evidence: { ...verified, validUntil: visit.now } }),
    offer('public-kind', { evidence: { ...verified, kind: 'public' } }),
    offer('public-flag', { evidence: { ...verified, publicLead: true } }),
    offer('uses-unconfirmed', { remainingUses: null }),
    offer('uses-exhausted', { remainingUses: 0 }),
    offer('exclusions-unconfirmed', { exclusions: ['gift-cards'], evidence: { ...verified, exclusionsCleared: false } }),
  ]);
  assert.deepEqual(result.items, []);
  assert.deepEqual(result.excluded.map(entry => entry.offerId), ['uses-exhausted']);
  assert.deepEqual(Object.fromEntries(result.conditional.map(({ offerId, reason }) => [offerId, reason])), {
    'exclusions-unconfirmed': 'Confirm that the offer exclusions are cleared.',
    'expired-evidence': 'Refresh the offer’s eligibility evidence.',
    'future-check': 'Refresh the offer’s eligibility evidence.',
    'no-evidence': 'Refresh the offer’s eligibility evidence.',
    'public-flag': 'Confirm this public lead on the shopper’s account.',
    'public-kind': 'Confirm this public lead on the shopper’s account.',
    unconfirmed: 'Confirm offer activation.',
    'uses-unconfirmed': 'Confirm the number of remaining uses.',
  });

  assert.deepEqual(itemIds(evaluate([
    offer('cleared', { exclusions: ['gift-cards'] }),
  ])), ['cleared']);
});

test('Rakuten requires a confirmed card link and independent Apple Pay tracking evidence', () => {
  const linked = percent('linked', 500, { source: 'rakuten' });
  assert.match(evaluate([{ ...linked, linkedCard: 'unknown' }]).conditional[0].reason, /card is linked/);
  assert.deepEqual(itemIds(evaluate([linked])), ['linked']);
  assert.match(evaluate([linked], {}, 'applePay').conditional[0].reason, /tracks this Apple Pay purchase/);
  assert.deepEqual(itemIds(evaluate([{
    ...linked, evidence: { ...verified, walletTrackingConfirmed: true },
  }], {}, 'applePay')), ['linked']);
  assert.match(evaluate([offer('uncertain-issuer', {
    evidence: { ...verified, walletTrackingConfirmed: false },
  })], {}, 'applePay').conditional[0].reason, /tracks this Apple Pay purchase/);
});

test('cash caps, fixed points, uncertain calculation terms and precise comparison', () => {
  const cappedPercent = percent('percentage', 500, { maximumBenefitLeftCents: 249 });
  assert.deepEqual(evaluate([cappedPercent]).items[0].units, ratio(249));
  assert.deepEqual(evaluate([offer('fixed', { maximumBenefitLeftCents: 123 })]).items[0].units, ratio(123));
  assert.match(evaluate([offer('exhausted', { maximumBenefitLeftCents: 0 })]).excluded[0].reason, /cap is exhausted/);

  const points = offer('point', { fixedCents: null, extraPoints: 1,
    evidence: { ...verified, currency: 'membership-rewards' } });
  assert.deepEqual(evaluate([points]).items[0], {
    offerId: 'point', currency: 'membership-rewards', units: ratio(1),
    validUntil: '2026-12-20T08:00:00.000Z', perDollar: false,
  });
  assert.match(evaluate([{ ...points, maximumBenefitLeftCents: 50 }]).conditional[0].reason, /points cap/);
  assert.match(evaluate([{ ...points, evidence: verified }]).conditional[0].reason, /points currency/);
  assert.match(evaluate([points], {}, 'physical', { valuations: {} }).conditional[0].reason, /Set a valuation/);
  assert.match(evaluate([offer('mixed', { basisPoints: 500 })]).conditional[0].reason, /benefit calculation/);
  assert.match(evaluate([offer('missing', { fixedCents: null })]).conditional[0].reason, /benefit calculation/);

  assert.deepEqual(itemIds(evaluate([percent('cash', 179), points], { eligibleSubtotalCents: 100 })), ['point']);
  assert.deepEqual(itemIds(evaluate([percent('cash', 180), points], { eligibleSubtotalCents: 100 })), ['cash']);
  assert.deepEqual(itemIds(evaluate([percent('a-small', 1), percent('b-larger', 2)],
    { eligibleSubtotalCents: 1 })), ['b-larger']);
  assert.deepEqual(evaluate([percent('high-rate', 12_500)], { eligibleSubtotalCents: 100 }).items[0].units, ratio(125));
  const largest = Number.MAX_SAFE_INTEGER;
  assert.deepEqual(evaluate([percent('large', 10_000)], { eligibleSubtotalCents: largest }).items[0].units, ratio(largest));
  assert.deepEqual(evaluate([percent('large', 1)], { eligibleSubtotalCents: largest }).items[0].units, ratio(largest, 10_000));
  assert.match(evaluate([percent('overflow', 9_999)], { eligibleSubtotalCents: largest }).conditional[0].reason,
    /outside the supported range/);
});

test('equivalent imports collapse under a stable id, while conflicting imports fail closed', () => {
  const canonical = offer('a', { sourceOfferId: 'shared', eligibleCardIds: ['other-card', card.cardId],
    exclusions: ['gift-cards', 'pharmacy'] });
  const copy = { ...canonical, id: 'z', eligibleCardIds: [card.cardId, 'other-card', 'other-card'],
    exclusions: ['pharmacy', 'gift-cards'], checkedAt: '2026-11-30T08:00:00Z' };
  assert.deepEqual(evaluate([copy, canonical]), evaluate([canonical, copy]));
  assert.deepEqual(itemIds(evaluate([copy, canonical])), ['a']);

  for (const conflicting of [{ fixedCents: 700 }, { activation: 'unknown' }, { stackRestrictions: ['exclusive'] },
    { evidence: { ...verified, kind: 'public' } }]) {
    const result = evaluate([{ ...copy, ...conflicting }, canonical]);
    assert.deepEqual(result.items, []);
    assert.deepEqual(result.conditional, [{ offerId: 'a', reason: 'Resolve conflicting imported records for this offer.' }]);
  }

  const sameId = { ...canonical, source: 'other-source' };
  assert.deepEqual(evaluate([canonical, sameId]).items, []);
  assert.equal(evaluate([canonical, sameId]).conditional.length, 2);
  const differentSource = { ...sameId, id: 'b', stackRestrictions: [allow('issuer', 'shared')] };
  assert.deepEqual(itemIds(evaluate([
    { ...canonical, stackRestrictions: [allow('other-source', 'shared')] }, differentSource,
  ])), ['a', 'b']);
});

test('malformed offers fail closed individually while invalid call boundaries throw', () => {
  const broken = { ...offer('broken'), version: 2 };
  assert.deepEqual(evaluate([offer('valid'), broken, null]).excluded, [
    { offerId: null, reason: 'The imported offer record is invalid.' },
    { offerId: 'broken', reason: 'The imported offer record is invalid.' },
  ]);
  assert.deepEqual(itemIds(evaluate([broken, offer('valid')])), ['valid']);
  assert.deepEqual(itemIds(evaluate([broken, offer('broken')])), []);
  assert.match(evaluate([broken, offer('broken')]).conditional[0].reason, /conflicting imported records/);
  assert.deepEqual(itemIds(evaluate([{ ...offer('bad-evidence'), evidence: [] }])), []);
  assert.throws(() => evaluateOffers({ ...visit, version: 2 }, card, 'physical', []), TypeError);
  assert.throws(() => evaluateOffers(visit, { ...card, methods: null }, 'physical', []), TypeError);
  assert.throws(() => evaluateOffers(visit, card, 'wallet', []), TypeError);
  assert.throws(() => evaluateOffers(visit, card, 'physical', null), TypeError);
});

test('a better compatible pair beats the best individual offer and exclusivity overrides explicit allows', () => {
  const offers = [
    offer('a', { fixedCents: 500, stackRestrictions: ['exclusive', allow('issuer', 'b'), allow('issuer', 'c')] }),
    offer('b', { fixedCents: 300, stackRestrictions: [allow('issuer', 'a'), allow('issuer', 'c')] }),
    offer('c', { fixedCents: 300, stackRestrictions: [allow('issuer', 'a'), allow('issuer', 'b')] }),
  ];
  assert.deepEqual(itemIds(evaluate(offers)), ['b', 'c']);
  assert.deepEqual(evaluate(offers).excluded, [{ offerId: 'a', reason: 'This offer conflicts with the selected offers.' }]);
  offers[2].stackRestrictions.pop();
  assert.deepEqual(itemIds(evaluate(offers)), ['a']);
  const oneSided = evaluate(offers.slice(1));
  assert.deepEqual(itemIds(oneSided), ['b']);
  assert.match(oneSided.conditional[0].reason, /Confirm that this offer can stack/);
});

test('source keys with ambiguous allow tokens cannot confirm a combination', () => {
  const offers = [
    offer('a', { stackRestrictions: [allow('issuer', 'alias:shared')] }),
    offer('b', { sourceOfferId: 'alias:shared', stackRestrictions: [allow('issuer', 'a')] }),
    offer('c', { source: 'issuer:alias', sourceOfferId: 'shared', stackRestrictions: [allow('issuer', 'a')] }),
  ];
  assert.deepEqual(itemIds(evaluate(offers)), ['a']);
  assert.deepEqual(evaluate(offers).conditional.map(entry => entry.offerId), ['b', 'c']);
});

test('selected subsets and stable ties agree with exhaustive search on every five-offer graph', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const edges = ids.flatMap((_, i) => ids.slice(i + 1).map((_, j) => [i, i + j + 1]));
  for (let graph = 0; graph < (1 << edges.length); graph++) {
    const values = ids.map((_, i) => 1 + (((graph >> i) + i * 3) % 13));
    const activeEdges = edges.filter((_, index) => graph & (1 << index));
    const offers = ids.map((id, i) => offer(id, {
      fixedCents: values[i],
      stackRestrictions: activeEdges.filter(edge => edge.includes(i))
        .map(edge => allow('issuer', ids[edge.find(other => other !== i)])),
    }));

    let bestValue = 0;
    let bestIds = [];
    for (let mask = 1; mask < (1 << ids.length); mask++) {
      const subset = ids.flatMap((_, i) => mask & (1 << i) ? [i] : []);
      const allowed = subset.every((i, index) => subset.slice(index + 1)
        .every(j => activeEdges.some(([left, right]) => left === i && right === j)));
      if (!allowed) continue;
      const value = subset.reduce((sum, i) => sum + values[i], 0);
      const subsetIds = subset.map(i => ids[i]);
      if (value > bestValue || (value === bestValue && subsetIds.join(',') < bestIds.join(','))) {
        bestValue = value;
        bestIds = subsetIds;
      }
    }

    assert.deepEqual(itemIds(evaluate(offers.toReversed())), bestIds, `compatibility graph ${graph}`);
  }
});
