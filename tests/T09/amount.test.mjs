import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount } from '../../src/checkout/amount.mjs';

test('checkout converts valid USD values to exact cents at the threshold', () => {
  for (const [input, expected] of [['50', 5000], ['49.99', 4999], ['.5', 50], [' ', null], ['0', 0],
    ['90071992547409.91', Number.MAX_SAFE_INTEGER]]) assert.equal(parseAmount(input), expected);
  for (const input of ['.', '1e3', '-1', '1,000', '49.999', '90071992547409.92']) {
    assert.throws(() => parseAmount(input), RangeError);
  }
});
