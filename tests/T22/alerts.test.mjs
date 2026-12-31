import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAlerts, makeWatchList } from '../../src/alerts/index.mjs';
const now = '2027-01-02T08:00:00Z';
const watch = { watchId: 'goal-one', active: true, eligible: true, sourceProgram: 'ultimate-rewards',
  destination: 'world-of-hyatt', productId: 'chase-sapphire-preferred', propertyName: 'Private trip' };
const source = { id: 'demo', url: 'https://example.com/bonus', checkedAt: now };
const bonus = { version: 1, id: 'demo-id', sourcePromotionId: 'demo-promo', sourceProgram: watch.sourceProgram,
  destination: watch.destination, eligibleProductIds: [watch.productId], rate: { numerator: 1, denominator: 4 },
  effectiveFrom: '2027-01-01T08:00:00Z', effectiveUntil: '2027-01-02T09:00:00Z',
  eligibility: null, registration: null, sourceUrl: source.url, checkedAt: source.checkedAt };
const feed = { version: 1, complete: true, source, bonuses: [bonus] };
test('a repeat refresh deduplicates while amended terms alert once', () => {
  const first = evaluateAlerts([watch], feed, [], now);
  assert.equal(first.alerts.length, 1);
  assert.equal(first.alerts[0].status, 'verification-required');
  const seen = [first.alerts[0].key];
  const refreshed = { ...feed, source: { ...source, checkedAt: '2027-01-02T08:05:00Z' } };
  assert.equal(evaluateAlerts([watch], refreshed, seen, '2027-01-02T08:06:00Z').alerts.length, 0);
  const changed = { ...feed, bonuses: [{ ...bonus, rate: { numerator: 1, denominator: 3 } }] };
  assert.equal(evaluateAlerts([watch], changed, seen, now).alerts.length, 1);
});
test('stale, ended, unknown eligibility, paused and unavailable inputs do not generate alerts', () => {
  assert.equal(evaluateAlerts([watch], feed, [], bonus.effectiveUntil).alerts.length, 0);
  assert.equal(evaluateAlerts([watch], feed, [], '2027-01-06T10:00:00Z').status, 'stale');
  assert.equal(evaluateAlerts([watch], null, [], now).status, 'unavailable');
  assert.equal(evaluateAlerts([{ ...watch, active: false }], feed, [], now).alerts.length, 0);
  assert.equal(evaluateAlerts([watch], { ...feed, bonuses: [{ ...bonus, eligibleProductIds: [] }] }, [], now).alerts.length, 0);
  assert.equal(makeWatchList([watch]).watches[0].propertyName, undefined);
});
