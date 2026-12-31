import test from 'node:test';
import assert from 'node:assert/strict';
import { partners } from '../../src/partners/index.mjs';
const date = '2027-01-01T00:00:00Z';
test('Sapphire Preferred uses product-specific, directed Hyatt ratio', () => {
  const rows = partners('ultimate-rewards', 'chase-sapphire-preferred', date);
  assert.equal(rows.length, 14);
  assert.deepEqual(rows.find(row => row.destination === 'world-of-hyatt').ratio, { numerator: 3, denominator: 4 });
  assert.equal(rows[0].increment, 1000);
  assert.deepEqual(partners('world-of-hyatt', 'chase-sapphire-preferred', date), []);
});
test('directory does not infer Costco partners, and unknown conditions stay explicit', () => {
  assert.deepEqual(partners('cashback-cents', 'costco-anywhere-visa', date), []);
  const rows = partners('bonvoy', 'marriott-bonvoy-boundless', date);
  assert.equal(rows.length, 37);
  assert.equal(rows.find(row => row.destination === 'koru').ratio.denominator, 200);
  assert.equal(rows[0].increment, null);
  assert.equal(rows[0].needsVerification, true);
  assert.ok(partners('ultimate-rewards', 'chase-sapphire-preferred', '2027-04-01T00:00:00Z').every(row => row.needsVerification));
});
