import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalog } from '../../src/catalog/index.mjs';

const asOf = '2026-12-31T07:00:00Z';
const { products, rules } = catalog(asOf);

function findRule(currency, category, merchantId) {
  const product = products.find(item => item.currency === currency);
  return rules.find(rule => rule.productId === product.productId
    && rule.scope.category === category
    && rule.scope.merchantId === merchantId
    && rule.condition === null);
}

test('five supported products each have a sourced general earn rate', () => {
  assert.equal(products.length, 5);
  assert.equal(new Set(products.map(product => product.productId)).size, 5);
  const baseRates = {
    'membership-rewards': 1,
    'wells-fargo-rewards': 1,
    bonvoy: 2,
    'cashback-cents': 1,
    'ultimate-rewards': 1,
  };
  for (const product of products) {
    assert.equal(findRule(product.currency, 'general').rate.numerator, baseRates[product.currency]);
    assert.match(product.sourceUrl, /^https:\/\//);
  }
  assert.equal(rules.some(rule => rule.scope.category === 'drugstore'), false);
  assert.equal(products.some(product => product.productId === 'unknown-card'), false);
});

test('Costco fuel and warehouse rates are distinct and earn cash cents', () => {
  const warehouse = findRule('cashback-cents', 'warehouse', 'costco');
  const fuel = findRule('cashback-cents', 'gas', 'costco');
  const otherFuel = findRule('cashback-cents', 'gas');
  assert.equal(warehouse.rate.numerator, 2);
  assert.equal(fuel.rate.numerator, 5);
  assert.equal(otherFuel.rate.numerator, 4);
  assert.equal(fuel.cap.limitCents, 700_000);
  assert.deepEqual(otherFuel.cap, fuel.cap);
  assert.equal(products.find(product => product.currency === 'cashback-cents').transferEligible, false);
});

test('Boundless links eligible categories to one cap and separates Marriott stays', () => {
  const grocery = findRule('bonvoy', 'grocery');
  const restaurant = findRule('bonvoy', 'restaurant');
  assert.equal(grocery.cap.limitCents, 600_000);
  assert.deepEqual(restaurant.cap, grocery.cap);
  assert.equal(grocery.rate.numerator, 3);
  assert.equal(findRule('bonvoy', 'travel', 'marriott').rate.numerator, 6);
  assert.equal(findRule('bonvoy', 'general').rate.numerator, 2);
});

test('EveryDay has a separate billing cycle bonus and a capped grocery rate', () => {
  const grocery = findRule('membership-rewards', 'grocery');
  const bonus = rules.find(rule => rule.currency === 'membership-rewards' && rule.condition);
  assert.equal(grocery.rate.numerator, 2);
  assert.equal(grocery.cap.limitCents, 600_000);
  assert.deepEqual(bonus.condition, {
    type: 'cyclePurchaseCount',
    minimum: 20,
    multiplier: { numerator: 6, denominator: 5 },
  });
});

test('invalid dates fail, and returned records are independent across calls', () => {
  assert.throws(() => catalog('2026-02-30T00:00:00Z'), TypeError);
  assert.throws(() => catalog('2026-12-30'), TypeError);
  const changed = catalog(asOf);
  changed.rules[0].rate.numerator = 1000;
  assert.deepEqual(catalog(asOf), { products, rules });
});
