import assert from 'node:assert/strict';
import test from 'node:test';
import { catalog } from '../../src/catalog/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';
import { validateRecord } from '../../src/contracts/index.mjs';
import { rank } from '../../src/ranking/index.mjs';

const now = '2026-12-30T18:00:00Z';
const start = '2026-12-30T00:00:00Z';
const end = '2027-01-03T08:00:00Z';
const visit = fixture('Visit', { now });
const store = fixture('Store', { merchantId: 'cvs', acceptedMethods: ['physical', 'applePay'], acceptedNetworks: ['amex', 'visa'] });
const amex = fixture('Card', { cardId: 'amex', productId: 'amex-everyday', valuations: {} });
const bonvoy = fixture('Card', { cardId: 'marriott', productId: 'marriott-bonvoy-boundless', valuations: {} });
const citi = fixture('Card', { cardId: 'citi', productId: 'costco-anywhere-visa', valuations: {} });
const chase = fixture('Card', { cardId: 'chase', productId: 'chase-sapphire-preferred', valuations: {} });
const profile = fixture('Profile', {
  cards: [amex, bonvoy], valuations: { 'membership-rewards': 18_000, bonvoy: 7_000, 'ultimate-rewards': 15_000 },
});

function calculate({ visitChanges = {}, storeChanges = {}, profileChanges = {}, ...overrides } = {}) {
  const current = fixture('Visit', { ...visit, ...visitChanges });
  return rank(current, {
    ...catalog(current.now),
    store: fixture('Store', { ...store, ...storeChanges }),
    profile: fixture('Profile', { ...profile, ...profileChanges }), offers: [], ...overrides,
  });
}

function offer(id, terms = {}) {
  return fixture('Offer', {
    id, sourceOfferId: id, source: 'issuer', merchantId: store.merchantId,
    eligibleCardIds: [amex.cardId], start, end, checkedAt: start,
    maximumBenefitLeftCents: null,
    evidence: { exclusionsCleared: true, validUntil: '2026-12-31T03:00:00Z' }, ...terms,
  });
}

const credit = offer('issuer-credit', { stackRestrictions: ['allow:rakuten:linked-credit'] });
const linked = offer('linked-credit', {
  source: 'rakuten', method: 'physical', thresholdCents: 0, fixedCents: null, basisPoints: 500,
  stackRestrictions: ['allow:issuer:issuer-credit'],
});
const units = (numerator, denominator = 1) => ({ numerator, denominator });
const tripPreference = { verified: true, shopperId: visit.shopperId, currency: 'bonvoy', validUntil: end };

test('actual catalog and evaluator produce the CVS base, stack and named threshold fallback', () => {
  const base = calculate();
  assert.equal(validateRecord('Pick', base), base);
  assert.deepEqual([base.cardId, base.method, base.estimatedCents], ['amex', 'applePay', 90]);
  assert.deepEqual(base.rewards, [{ currency: 'membership-rewards', units: units(50), offerId: null }]);
  assert.deepEqual(base.alternatives.map(a => [a.cardId, a.method, a.estimatedCents]), [
    ['amex', 'physical', 90], ['marriott', 'applePay', 70], ['marriott', 'physical', 70],
  ]);

  const fifty = calculate({ offers: [credit, linked] });
  assert.deepEqual([fifty.cardId, fifty.method, fifty.estimatedCents], ['amex', 'physical', 840]);
  assert.equal(fifty.validUntil, '2026-12-31T03:00:00.000Z');
  assert.deepEqual(fifty.rewards.map(({ currency, offerId, units }) => [currency, offerId, units]), [
    ['membership-rewards', null, units(50)],
    ['cashback-cents', 'issuer-credit', units(500)], ['cashback-cents', 'linked-credit', units(250)],
  ]);
  assert.deepEqual(fifty.thresholdFallback, { thresholdCents: 5_000, cardId: 'amex', method: 'physical' });
  assert.match(fifty.conditions.find(condition => condition.includes('$50.00')), /Below that, use Amex EveryDay/);

  const below = calculate({ offers: [linked, credit], visitChanges: { eligibleSubtotalCents: 4_999 } });
  assert.deepEqual([below.method, below.estimatedCents], ['physical', 340]);
  assert.deepEqual(below.rewards.map(item => [item.offerId, item.units]), [[null, units(4_999, 100)], ['linked-credit', units(4_999, 20)]]);
  assert.equal(below.thresholdFallback, null);
});

test('unknown subtotal keeps a base pick, estimates percentage rewards per dollar and exposes conditional thresholds', () => {
  const emptyAmount = { eligibleSubtotalCents: null };
  const base = calculate({ offers: [credit], visitChanges: emptyAmount });
  assert.deepEqual([base.cardId, base.method, base.estimatedCents, base.perDollar], ['amex', 'applePay', 2, true]);
  assert.equal(base.rewards.length, 1);
  assert.deepEqual(base.conditionalOffers.map(a => [a.cardId, a.method, a.offerId, a.thresholdCents]), [
    ['amex', 'applePay', 'issuer-credit', 5_000], ['amex', 'physical', 'issuer-credit', 5_000],
  ]);
  const withPercentage = calculate({ offers: [credit, linked], visitChanges: emptyAmount });
  assert.deepEqual([withPercentage.cardId, withPercentage.method, withPercentage.estimatedCents], ['amex', 'physical', 7]);
  assert.deepEqual(withPercentage.rewards.map(reward => reward.units), [units(1), units(5)]);
  const differentCard = calculate({ offers: [offer('marriott-minimum', { eligibleCardIds: ['marriott'], method: 'physical' })], visitChanges: emptyAmount });
  assert.deepEqual(differentCard.conditionalOffers.map(a => [a.cardId, a.method, a.thresholdCents]), [['marriott', 'physical', 5_000]]);
});

test('known payment restrictions, wrong shoppers, disabled cards and mismatched stores cannot win', () => {
  const visaOnly = calculate({ storeChanges: { acceptedNetworks: ['visa'], acceptedMethods: ['physical'] } });
  assert.deepEqual([visaOnly.cardId, visaOnly.method, visaOnly.estimatedCents], ['marriott', 'physical', 70]);
  assert.deepEqual(visaOnly.alternatives, []);
  const unauthorized = { ...amex, shopperId: 'other-shopper' };
  const disabled = { ...bonvoy, enabled: false };
  const none = calculate({ profileChanges: { cards: [unauthorized, disabled] } });
  assert.deepEqual([none.cardId, none.method, none.estimatedCents], [null, null, null]);
  assert.match(none.recoveryAction, /accepted payment methods/);
  assert.ok(Date.parse(none.validUntil) > Date.parse(now));
  assert.equal(calculate({ storeChanges: { acceptedNetworks: [] } }).cardId, null);
  assert.equal(calculate({ storeChanges: { acceptedMethods: [] } }).cardId, null);
  assert.match(calculate({ profileChanges: { shopperId: 'other-shopper' } }).recoveryAction, /Switch/);
  assert.match(calculate({ storeChanges: { storeId: 'other-store' } }).reason, /does not match/);

  const authorized = calculate({ profileChanges: { cards: [{ ...amex, ownership: 'authorized', methods: ['physical'] }] } });
  assert.deepEqual([authorized.cardId, authorized.method], ['amex', 'physical']);
  const unknown = calculate({ storeChanges: { acceptedNetworks: null, acceptedMethods: null } });
  assert.equal(unknown.cardId, 'amex');
  assert.ok(unknown.uncertaintyFlags.includes('method-acceptance-unknown'));
  assert.ok(unknown.uncertaintyFlags.includes('network-acceptance-unknown'));
});

test('exact valuations and stable IDs break ties after eligible trip and payment preferences', () => {
  const profileChanges = { valuations: { 'membership-rewards': 14_000, bonvoy: 7_000 },
    cards: [amex, bonvoy, { ...amex, cardId: 'zzz' }] };
  assert.deepEqual([calculate({ profileChanges }).cardId, calculate({ profileChanges }).method], ['amex', 'applePay']);
  const trip = calculate({ profileChanges, tripPreference });
  assert.equal(trip.cardId, 'marriott');
  assert.match(trip.reason, /Tied.*verified trip/);
  assert.equal(calculate({ profileChanges, tripPreference: { ...tripPreference, verified: false } }).cardId, 'amex');
  assert.equal(calculate({ profileChanges, tripPreference: { ...tripPreference, shopperId: 'other-shopper' } }).cardId, 'amex');
  assert.equal(calculate({ profileChanges, tripPreference: { ...tripPreference, validUntil: now } }).cardId, 'amex');
  assert.equal(calculate({ profileChanges: { ...profileChanges, cards: [{ ...amex, methods: ['physical'] }, bonvoy] } }).cardId, 'marriott');

  const exact = calculate({ profileChanges: { valuations: { 'membership-rewards': 14_000, bonvoy: 7_020 } } });
  assert.equal(exact.cardId, 'marriott');
  assert.equal(exact.estimatedCents, 70);
  assert.equal(exact.alternatives.find(candidate => candidate.cardId === 'amex').estimatedCents, 70);
});

test('the opt-in near-tie tolerance compares exact cents, discloses a tradeoff and needs a known amount', () => {
  assert.equal(calculate({ tripPreference }).cardId, 'amex');
  assert.equal(calculate({ tripPreference, nearTieCents: 19 }).cardId, 'amex');
  const preferred = calculate({ tripPreference, nearTieCents: 20 });
  assert.equal(preferred.cardId, 'marriott');
  assert.match(preferred.reason, /\$0\.20 less/);
  assert.equal(preferred.alternatives[0].cardId, 'amex');
  assert.equal(calculate({ tripPreference, nearTieCents: 20, visitChanges: { eligibleSubtotalCents: null } }).cardId, 'amex');
  const ineligibleProducts = catalog(now).products.map(product => product.currency === 'bonvoy'
    ? { ...product, transferEligible: false } : product);
  assert.equal(calculate({ products: ineligibleProducts, tripPreference, nearTieCents: 20 }).cardId, 'amex');
  const pennies = calculate({ tripPreference, nearTieCents: 1,
    profileChanges: { valuations: { 'membership-rewards': 14_005, bonvoy: 7_000 } } });
  assert.match(pennies.reason, /less than \$0\.01/);
});

test('profile valuation fills gaps, card valuations override them and unknown values are disclosed', () => {
  const override = { ...amex, valuations: { 'membership-rewards': 10_000 } };
  assert.equal(calculate({ profileChanges: { cards: [override, bonvoy] } }).cardId, 'marriott');
  const onlyBonvoyValued = calculate({ profileChanges: { valuations: { bonvoy: 7_000 } } });
  assert.equal(onlyBonvoyValued.cardId, 'marriott');
  const unvalued = onlyBonvoyValued.alternatives.find(candidate => candidate.cardId === 'amex');
  assert.equal(unvalued.estimatedCents, null);
  assert.ok(unvalued.uncertaintyFlags.includes('valuation-unknown'));
  assert.deepEqual(unvalued.rewards[0].units, units(50));
  const partial = calculate({ offers: [credit], profileChanges: { valuations: { bonvoy: 7_000 } } });
  assert.equal(partial.estimatedCents, 500);
  assert.match(partial.reason, /Some rewards could not be valued/);
  assert.equal(calculate({ profileChanges: { cards: [citi], valuations: { 'cashback-cents': 1 } } }).estimatedCents, 50);
});

test('overlapping category and merchant tiers cannot double-count and ineligible scopes fall back', () => {
  const chaseOnly = { cards: [chase] };
  const airbnb = { category: 'vacation-rental', merchantId: 'airbnb' };
  assert.deepEqual(calculate({ storeChanges: airbnb, profileChanges: chaseOnly }).rewards[0].units, units(150));
  assert.deepEqual(calculate({ storeChanges: { ...airbnb, merchantId: 'other-rental' }, profileChanges: chaseOnly }).rewards[0].units, units(50));
  assert.deepEqual(calculate({ storeChanges: { ...airbnb, confidence: 'inferred' }, profileChanges: chaseOnly }).rewards[0].units, units(50));
  const grocery = { category: 'online-grocery', merchantId: 'independent-grocer' };
  assert.deepEqual(calculate({ storeChanges: grocery, visitChanges: { channel: 'online' }, profileChanges: chaseOnly }).rewards[0].units, units(150));
  assert.deepEqual(calculate({ storeChanges: grocery, profileChanges: chaseOnly }).rewards[0].units, units(50));
  assert.deepEqual(calculate({ storeChanges: { ...grocery, merchantId: 'target' }, visitChanges: { channel: 'online' }, profileChanges: chaseOnly }).rewards[0].units, units(50));
});

test('cap crossings use the most specific uncapped fallback, and uncertain balances cannot unlock a tier', () => {
  const cap = { groupId: 'costco-fuel-combined-7000', remainingCents: 2_000, confirmed: true, start, end };
  const fuel = { storeChanges: { category: 'gas', merchantId: 'costco' } };
  const withCaps = caps => ({ ...fuel, profileChanges: { cards: [{ ...citi, caps }] } });
  const capped = calculate(withCaps([cap]));
  assert.equal(capped.estimatedCents, 130);
  assert.deepEqual(capped.rewards[0].units, units(130));
  assert.equal(capped.validUntil, '2027-01-03T08:00:00.000Z');
  for (const caps of [[], [{ ...cap, confirmed: false }], [{ ...cap, end: now }],
    [{ ...cap, start: end, end: '2027-02-01T00:00:00Z' }], [{ ...cap, remainingCents: 0 }],
    [cap, { ...cap, remainingCents: 3_000 }]]) {
    assert.equal(calculate(withCaps(caps)).estimatedCents, 50);
  }
  const perDollar = calculate({ ...withCaps([cap]), visitChanges: { eligibleSubtotalCents: null } });
  assert.equal(perDollar.estimatedCents, 1);
  assert.match(perDollar.conditions.join(' '), /Enter the eligible subtotal/);

  const actual = catalog(now);
  const base = actual.rules.find(rule => rule.productId === citi.productId && rule.scope.category === 'general');
  const fallback = { ...base, scope: { category: 'gas' }, rate: units(2) };
  assert.equal(calculate({ ...withCaps([cap]), rules: [...actual.rules, fallback] }).estimatedCents, 160);
});

test('the 20th purchase, reset, stale and unconfirmed intervals affect the cycle bonus correctly', () => {
  const dayEnd = '2026-12-31T18:00:00Z';
  const counter = { type: 'cyclePurchaseCount', count: 19, confirmed: true, start, end: dayEnd };
  const withCounters = (counters, visitChanges = {}) => calculate({ profileChanges: { cards: [{ ...amex, counters }] }, visitChanges });
  assert.equal(withCounters([{ ...counter, count: 18 }]).estimatedCents, 90);
  assert.equal(withCounters([counter]).estimatedCents, 108);
  assert.equal(withCounters([counter]).validUntil, '2026-12-31T18:00:00.000Z');
  assert.equal(withCounters([{ ...counter, count: 20 }]).estimatedCents, 108);
  assert.equal(withCounters([{ ...counter, confirmed: false }]).estimatedCents, 90);
  assert.equal(withCounters([counter], { now: dayEnd }).estimatedCents, 90);
  assert.equal(withCounters([counter, { ...counter, count: 0, start: dayEnd, end }], { now: dayEnd }).estimatedCents, 90);
  const allEarnings = calculate({ offers: [credit], profileChanges: { cards: [{ ...amex, counters: [counter] }] } });
  assert.equal(allEarnings.estimatedCents, 608);
});

test('a future change or expiry in the applicable rules or offers ends the quote at the exact instant', () => {
  const early = '2026-12-30T18:00:00.050Z';
  const late = '2026-12-30T18:00:00.100Z';
  const base = catalog(now).rules.find(rule => rule.productId === amex.productId && rule.condition === null && rule.scope.category === 'general');
  const future = { ...base, scope: { category: 'drugstore' }, rate: units(3), effectiveFrom: early, effectiveUntil: late };
  const rules = [...catalog(now).rules, future];
  assert.equal(calculate({ rules }).validUntil, early);
  assert.equal(calculate({ rules, visitChanges: { now: early } }).estimatedCents, 270);
  assert.equal(calculate({ rules, visitChanges: { now: early } }).validUntil, late);
  assert.equal(calculate({ rules, visitChanges: { now: late } }).estimatedCents, 90);
  assert.equal(calculate({ offers: [offer('future', { start: early })] }).validUntil, early);
  assert.equal(calculate({ offers: [offer('ending', { end: early })] }).validUntil, early);
  assert.equal(calculate({ offers: [offer('ending', { end: early })], visitChanges: { now: early } }).estimatedCents, 90);
});

test('shuffling source data leaves the entire result unchanged and public or conflicting offers add no value', () => {
  const actual = catalog(now);
  const dirtyOffers = [credit, linked, { ...credit, id: 'duplicate' },
    offer('public', { fixedCents: 1_000, evidence: { exclusionsCleared: true, validUntil: end, kind: 'public' } }),
    offer('conflict-z', { sourceOfferId: 'unresolved', fixedCents: 1_000 }),
    offer('conflict-a', { sourceOfferId: 'unresolved', fixedCents: 2_000 })];
  const expected = calculate({ offers: dirtyOffers });
  assert.equal(expected.estimatedCents, 840);
  assert.deepEqual(expected, calculate({
    offers: dirtyOffers.toReversed(), rules: actual.rules.toReversed(), products: actual.products.toReversed(),
    profileChanges: { cards: profile.cards.toReversed().map(card => ({ ...card, methods: card.methods.toReversed() })) },
  }));
  const otherShopper = offer('someone-else', { shopperId: 'other-shopper' });
  const ambiguousOther = calculate({ offers: [otherShopper, { ...otherShopper, fixedCents: 9_999 }] });
  assert.deepEqual(ambiguousOther.conditionalOffers, []);
});
