import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture } from '../../src/contracts/fixtures.mjs';
import { validateRecord } from '../../src/contracts/index.mjs';
import { partners } from '../../src/partners/index.mjs';
import { makeGoal } from '../../src/travel-ui/index.mjs';
import { quoteTransfer } from '../../src/transfers/index.mjs';

const now = '2026-12-31T18:00:00Z';
const checked = '2026-12-31T16:00:00Z';
const expiry = '2027-01-03T00:00:00Z';
const sourceProgram = 'ultimate-rewards';
const destination = 'world-of-hyatt';
const productId = 'chase-sapphire-preferred';
const accountId = 'funding-card';
const shopperId = 'shopper-demo';
const verifiedRatio = { numerator: 3, denominator: 4 };

const balance = { accountId, sourceProgram, sourcePoints: 90_000, destinationPoints: 0, checkedAt: checked };
const award = { points: 60_000, taxesFeesCents: 10_000, verified: true, checkedAt: checked };
const cash = { amountCents: 140_000, taxesFeesCents: 10_000, checkedAt: checked };

function goal(extra = {}) {
  return fixture('Goal', { program: destination, startDate: '2027-03-01', endDate: '2027-03-02',
    fundingAccountId: accountId, awardQuote: award, cashQuote: cash, balances: [balance], ...extra });
}

function route(extra = {}) {
  const entry = partners(sourceProgram, productId, now).find(partner => partner.destination === destination);
  return { ...entry, accountId, shopperId, eligible: true, issuerConfirmed: true, issuerCheckedAt: checked,
    minTransfer: 1_000, estimatedDelayHours: 2, feeCents: 2_000, valuePerPointMicros: 12_000, ...extra };
}

function bonus(extra = {}) {
  return fixture('Bonus', { sourceProgram, destination, eligibleProductIds: [productId],
    effectiveFrom: checked, effectiveUntil: expiry, checkedAt: checked, accountVerified: true,
    accountId, accountCheckedAt: checked, ...extra });
}

test('a confirmed 25% bonus closes the directed 4-to-3 gap in 64,000 instead of 80,000', () => {
  const without = quoteTransfer(goal(), route(), null, now);
  assert.deepEqual(route().ratio, verifiedRatio);
  assert.equal(without.status, 'ready');
  assert.equal(without.sourceRequired, 80_000);
  assert.equal(without.transferSteps[0].previousDestinationPoints, 59_250);
  assert.deepEqual(without.tripPreference, { verified: true, shopperId, currency: sourceProgram, validUntil: without.validUntil });

  const withBonus = quoteTransfer(goal(), route(), bonus(), now);
  assert.equal(validateRecord('Quote', withBonus), withBonus);
  assert.equal(withBonus.status, 'ready');
  assert.deepEqual([withBonus.remainingGap, withBonus.sourceRequired, withBonus.baseSourceRequired, withBonus.shortfallPoints],
    [60_000, 64_000, 80_000, 0]);
  assert.deepEqual(withBonus.transferSteps[0], { sourceProgram, destination, accountId,
    sourcePoints: 64_000, basePoints: 48_000, bonusPoints: 12_000, destinationPoints: 60_000,
    bonusId: 'bonus-demo', previousSourcePoints: 63_000, previousDestinationPoints: 59_062 });
  assert.equal(withBonus.estimatedPostedAt, '2026-12-31T20:00:00.000Z');
  assert.deepEqual(withBonus.cashComparison, { basis: 'all-priced-points', cashTotalCents: 150_000, awardFeesCents: 10_000,
    transferFeeCents: 2_000, pointsCostCents: 76_800, redemptionCostCents: 88_800, savingsCents: 61_200, moreExpensiveByCents: null });
});

test('zero known gap yields zero transfer and a missing price or unselected balance stays unknown', () => {
  const enough = goal({ balances: [{ ...balance, sourcePoints: null, destinationPoints: 61_000 }] });
  const result = quoteTransfer(enough, route(), bonus(), now);
  assert.equal(result.status, 'no-transfer');
  assert.deepEqual([result.remainingGap, result.sourceRequired, result.baseSourceRequired], [0, 0, 0]);
  assert.equal(result.tripPreference, null);
  assert.equal(result.cashComparison.transferFeeCents, 0);
  assert.deepEqual(result.transferSteps, []);
  assert.equal(quoteTransfer(goal({ awardQuote: null }), route(), null, now).remainingGap, null);
  assert.equal(quoteTransfer(goal({ balances: [] }), route(), null, now).remainingGap, null);
});

test('insufficient funds report the destination shortfall without pooling another account', () => {
  const other = { ...balance, accountId: 'household-other', sourcePoints: 300_000, destinationPoints: 70_000 };
  const short = goal({ balances: [{ ...balance, sourcePoints: 63_999 }, other] });
  const out = quoteTransfer(short, route(), bonus(), now);
  assert.equal(out.status, 'insufficient-points');
  assert.equal(out.shortfallPoints, 938);
  assert.equal(out.sourceRequired, 64_000);
  assert.equal(out.remainingGap, 60_000);
  assert.equal(out.tripPreference, null);
  assert.deepEqual(out.transferSteps, []);
  assert.equal(quoteTransfer(short, route({ accountId: other.accountId }), bonus(), now).status, 'unavailable');
  const restricted = quoteTransfer(goal(), route({ eligible: false }), null, now);
  assert.equal(restricted.status, 'unavailable');
  assert.ok(restricted.verificationFlags.includes('account-ineligible'));
  const disputed = quoteTransfer(goal(), route({ sourcePoints: 100_000 }), null, now);
  assert.ok(disputed.verificationFlags.includes('balance-conflict'));
  const staleDestination = goal({ balances: [{ ...balance, sourcePoints: null, checkedAt: '2026-12-30T12:00:00Z' }] });
  const partiallyRefreshed = quoteTransfer(staleDestination, route({ sourcePoints: 90_000, balanceCheckedAt: now }), null, now);
  assert.equal(partiallyRefreshed.status, 'conditional');
  assert.ok(partiallyRefreshed.verificationFlags.includes('balance-stale'));
});

test('bonus credits, bonus-eligible source points and overall transfer limits cap independently', () => {
  const capped = quoteTransfer(goal(), route(), bonus({ capBonusPoints: 5_000 }), now);
  assert.equal(capped.sourceRequired, 74_000);
  assert.equal(capped.transferSteps[0].bonusPoints, 5_000);
  const eligibleSourceCap = quoteTransfer(goal(), route(), bonus({ capSourcePoints: 28_000 }), now);
  assert.equal(eligibleSourceCap.sourceRequired, 73_000);
  assert.equal(eligibleSourceCap.transferSteps[0].bonusPoints, 5_250);
  const routeLimited = quoteTransfer(goal(), route({ limits: { maxSourcePoints: 63_000 } }), bonus(), now);
  assert.equal(routeLimited.sourceRequired, null);
  assert.equal(routeLimited.shortfallPoints, 938);
  assert.equal(routeLimited.status, 'insufficient-points');
  const minimum = quoteTransfer(goal(), route({ minTransfer: 65_001 }), bonus(), now);
  assert.equal(minimum.sourceRequired, 66_000);
  assert.equal(minimum.transferSteps[0].previousSourcePoints, null);
});

test('public, unregistered, wrong-account, expired and stale bonuses never alter verified recommendations', () => {
  const { accountVerified, accountId: personalAccount, accountCheckedAt, ...publicLead } = bonus();
  const publicQuote = quoteTransfer(goal(), route(), publicLead, now);
  assert.equal(publicQuote.sourceRequired, 80_000);
  assert.equal(publicQuote.hypotheticalBonusSourceRequired, 64_000);
  assert.equal(publicQuote.transferSteps[0].bonusId, null);
  const notRegistered = quoteTransfer(goal(), route(), bonus({ registration: 'Register in account' }), now);
  assert.ok(notRegistered.verificationFlags.includes('bonus-registration-required'));
  assert.equal(notRegistered.sourceRequired, 80_000);
  const wrongAccount = quoteTransfer(goal(), route(), bonus({ accountId: 'other' }), now);
  assert.equal(wrongAccount.sourceRequired, 80_000);
  const expiredBonus = quoteTransfer(goal(), route(), bonus({ effectiveUntil: now }), now);
  assert.equal(expiredBonus.hypotheticalBonusSourceRequired, null);
  assert.equal(expiredBonus.sourceRequired, 80_000);
  const oldSource = quoteTransfer(goal(), route(), bonus({ checkedAt: '2026-12-25T00:00:00Z' }), now);
  assert.ok(oldSource.verificationFlags.includes('bonus-source-stale'));
  assert.equal(oldSource.sourceRequired, 80_000);
  const wrongProduct = quoteTransfer(goal(), route(), bonus({ eligibleProductIds: ['other-product'] }), now);
  assert.equal(wrongProduct.hypotheticalBonusSourceRequired, null);
  const expiredRoute = quoteTransfer(goal(), route({ effectiveUntil: now }), null, now);
  assert.equal(expiredRoute.status, 'unavailable');
  assert.equal(expiredRoute.tripPreference, null);
});

test('stale or unavailable awards, an unknown cash estimate and delayed posting suppress recommendations', () => {
  const unverified = quoteTransfer(goal({ awardQuote: { ...award, verified: false } }), route(), bonus(), now);
  assert.equal(unverified.status, 'conditional');
  assert.equal(unverified.sourceRequired, 64_000);
  assert.equal(unverified.tripPreference, null);
  const stale = quoteTransfer(goal({ awardQuote: { ...award, checkedAt: '2026-12-30T18:00:00Z' } }), route(), null, now);
  assert.ok(stale.verificationFlags.includes('award-quote-stale'));
  assert.equal(stale.tripPreference, null);
  const noCash = quoteTransfer(goal({ cashQuote: null }), route(), null, now);
  assert.ok(noCash.verificationFlags.includes('cash-quote-required'));
  assert.equal(noCash.status, 'conditional');
  const noTiming = quoteTransfer(goal(), route({ estimatedDelayHours: null }), null, now);
  assert.ok(noTiming.verificationFlags.includes('posting-time-unverified'));
  const booking = goal({ awardQuote: { ...award, bookBy: '2026-12-31T21:00:00Z' } });
  assert.equal(quoteTransfer(booking, route(), null, now).validUntil, '2026-12-31T19:00:00.000Z');
  const late = quoteTransfer(booking, route({ estimatedDelayHours: 3 }), null, now);
  assert.ok(late.verificationFlags.includes('posting-too-late'));
  assert.equal(late.tripPreference, null);
  const lateForBonus = quoteTransfer(goal(), route(), bonus({ effectiveUntil: '2026-12-31T19:00:00Z', mustPostBeforeEnd: true }), now);
  assert.equal(lateForBonus.sourceRequired, 80_000);
  assert.ok(lateForBonus.verificationFlags.includes('bonus-posting-too-late'));
});

test('fees and exact opportunity cost can make cash better, with quote snapshots from the travel editor', () => {
  const cashBetter = quoteTransfer(goal({ cashQuote: { ...cash, amountCents: 60_000 } }), route(), bonus(), now);
  assert.equal(cashBetter.status, 'cash-better');
  assert.equal(cashBetter.cashComparison.moreExpensiveByCents, 18_800);
  assert.equal(cashBetter.savingsCents, null);
  assert.equal(cashBetter.tripPreference, null);
  const userGoal = makeGoal({ id: 'saved-goal', property: { id: 'resort', name: 'Example Resort', officialUrl: 'https://example.com' },
    program: destination, startDate: '2027-03-01', endDate: '2027-03-02', guests: 2, room: 'standard',
    awards: '60000', cash: '1500', fees: '100', account: { cardId: accountId, currency: sourceProgram },
    sourcePoints: '90000', destinationPoints: '10000', available: true, eligible: true, watch: true }, now);
  const fromUI = quoteTransfer(userGoal, route({ destinationValuePerPointMicros: 9_000 }), null, now);
  assert.equal(fromUI.status, 'ready');
  assert.equal(fromUI.remainingGap, 50_000);
  assert.equal(fromUI.sourceRequired, 67_000);
  assert.equal(fromUI.cashComparison.pointsCostCents, 89_400);
  assert.equal(quoteTransfer(userGoal, route(), null, now).cashComparison.basis, 'incremental-transfer');
});

test('binary search agrees with exhaustive enumeration across small fractional routes and both caps', () => {
  for (const numerator of [1, 2, 4]) {
    for (const denominator of [2, 3, 5]) {
      for (const increment of [1, 3, 5]) {
        for (const cap of [null, 0, 6]) {
          for (const gap of [1, 4, 8, 13]) {
            const partner = route({ ratio: { numerator, denominator }, increment, minTransfer: 4, limits: { maxSourcePoints: 28 } });
            const promo = bonus({ rate: { numerator: 2, denominator: 3 }, capSourcePoints: 17, capBonusPoints: cap });
            const request = goal({ awardQuote: { ...award, points: gap } });
            const actual = quoteTransfer(request, partner, promo, now);
            const feasible = [];
            for (let source = 4; source <= 28; source++) {
              if (source % increment !== 0) continue;
              const base = Math.floor(source * numerator / denominator);
              const promotedBase = Math.floor(Math.min(source, 17) * numerator / denominator);
              const extra = Math.min(cap ?? Infinity, Math.floor(promotedBase * 2 / 3));
              if (base + extra >= gap) feasible.push(source);
            }
            assert.equal(actual.sourceRequired, feasible[0] ?? null, JSON.stringify({ numerator, denominator, increment, cap, gap }));
          }
        }
      }
    }
  }
});
