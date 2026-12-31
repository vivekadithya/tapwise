import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGoal } from '../../src/travel-ui/index.mjs';

test('wishlist can store an unpriced resort or a dated user quote for one funding account', () => {
  const fields = { id: 'goal-cancun', property: { id: 'ziva', name: 'Hyatt Ziva Cancun' },
    program: 'world-of-hyatt', startDate: '2027-06-02', endDate: '2027-06-05', guests: 2, room: 'Standard',
    awards: '', cash: '', fees: '', available: false, eligibility: false, watch: true };
  const empty = makeGoal(fields, '2027-01-01T00:00:00Z');
  assert.equal(empty.awardQuote, null);
  assert.equal(empty.fundingAccountId, null);
  const priced = makeGoal({ ...fields, awards: '60000', fees: '3.05', cash: '1900', eligible: true, available: true,
    sourcePoints: '80000', destinationPoints: '10000', account: { cardId: 'chase-owner', currency: 'ultimate-rewards' },
  }, '2027-01-01T00:00:00Z');
  assert.equal(priced.awardQuote.taxesFeesCents, 305);
  assert.equal(priced.balances[0].destinationPoints, 10000);
  assert.equal(priced.issuerConfirmed, true);
});
