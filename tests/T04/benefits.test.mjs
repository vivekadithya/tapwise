import test from 'node:test';
import assert from 'node:assert/strict';
import { benefits } from '../../src/wallet/benefits.mjs';
import { catalog } from '../../src/catalog/index.mjs';

const { products, rules } = catalog('2026-12-31T00:00:00Z');
const forCard = id => benefits(rules.filter(rule => rule.productId === id));

test('picker uses the active in-store catalog and shows shared limits', () => {
  for (const product of products) assert.ok(forCard(product.productId).lines.length);
  const bonvoy = forCard('marriott-bonvoy-boundless');
  assert.equal(bonvoy.highlight, '6× Marriott');
  assert.ok(bonvoy.lines.includes('3× dining, supermarkets, gas · first $6,000 combined'));
  assert.ok(bonvoy.lines.includes('2× other purchases'));
  assert.equal(forCard('costco-anywhere-visa').highlight, 'Up to 5% Costco gas');
  assert.ok(!forCard('chase-sapphire-preferred').lines.join(' ').includes('online-grocery'));
  assert.equal(benefits([]).highlight, 'No active rates');
});
