import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture } from '../../src/contracts/fixtures.mjs';
import { validateRecord } from '../../src/contracts/index.mjs';

// Reference for the documented action sequence. Core iOS behavior needs an actual Shortcut.
function choose(file, id, at) {
  if (file == null) return 'refresh';
  if (file.version !== 1) return 'refresh';
  if (!Object.hasOwn(file.stores, id)) return 'branch';
  const branch = file.stores[id];
  return [branch.pick, branch.base].find(value => value?.card && value.reason
    && ['physical', 'applePay'].includes(value.method) && Date.parse(value.validUntil) > Date.parse(at))?.method ?? 'generic';
}

test('validated arrival fixture uses future promo, independently fresh base, then generic', () => {
  const snapshot = fixture('Snapshot');
  const sample = JSON.parse(JSON.stringify(snapshot));
  validateRecord('Snapshot', sample);
  assert.equal(choose(sample, 'demo-cvs', '2026-12-01T08:01:00Z'), 'physical');
  assert.equal(choose(sample, 'demo-cvs', '2026-12-02T08:00:00Z'), 'applePay');
  assert.equal(choose(sample, 'demo-cvs', '2026-12-08T08:00:00Z'), 'generic');
  const privateSample = fixture('Snapshot', { stores: { 'demo-cvs': { label: 'CVS', pick: null, base: null } } });
  assert.equal(choose(privateSample, 'demo-cvs', '2026-12-01T08:01:00Z'), 'generic');
  assert.equal(choose(null, 'demo-cvs', ''), 'refresh');
  const bad = { ...sample, version: 2 };
  assert.throws(() => validateRecord('Snapshot', bad));
  assert.equal(choose(bad, 'demo-cvs', ''), 'refresh');
  assert.equal(choose(sample, 'other-cvs', ''), 'branch');
});
