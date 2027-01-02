import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
const read = name => readFileSync(new URL(name, root), 'utf8');
const contract = read('CONTRACT.md');
const orders = read('TASKS.md');

test('the contract allows location on opening and drops the per-visit saved-store requirement', () => {
  assert.ok(!contract.includes('Request location only for a user-initiated nearby search'),
    'Location must no longer be limited to a user-initiated search');
  assert.ok(!contract.includes('and save a specific store. On every distinct arrival'),
    'Setup must no longer require saving a store');
  assert.match(contract, /identifies the likely store without a per-visit store selection/);
  assert.match(contract, /Ask which store only when nearby places are ambiguous/);
  assert.match(contract, /does not run while the app is closed/);
  assert.match(contract, /neither reads nor changes the Apple Pay default card/);
});

test('the lookup names its sources, what it sends and when it may run', () => {
  const section = contract.split('## Automatic store detection')[1].split('\n## ')[0];
  assert.match(section, /OpenStreetMap Overpass API at `overpass-api\.de`/);
  assert.match(section, /rounded to about one meter/);
  assert.match(section, /search radius of at most 300 m/);
  assert.match(section, /Overture Maps tiles from the site host/);
  assert.match(section, /revealing the approximate area/);
  assert.match(section, /send no shopper, card, offer, history or identifier data/);
  assert.match(section, /only when no remembered place matches and the app is online/);
  assert.match(section, /before the shopper enables it/);
  assert.match(section, /can withdraw the setting at any time/);
});

test('the sources are ordered and a fix is never stored', () => {
  const section = contract.split('## Automatic store detection')[1].split('\n## ')[0];
  const first = section.indexOf('First, remembered places on the device');
  const second = section.indexOf('Second, an online place lookup for unfamiliar positions, only after the shopper enables it');
  const third = section.indexOf('Third, a manual search by store name, brand or category that works offline and is always available');
  assert.ok(first > 0 && second > first && third > second, 'Sources must be listed in order');
  assert.match(section, /Never write a fix to shopper state, local storage, backups, exports, logs or tests/);
  assert.match(section, /never collect location history/);
  assert.match(contract, /A detected store is a transient record for that opening\. It is saved only when the shopper remembers the place or records a payment there\./);
});

test('match, ask and category confidence rules are stated', () => {
  const section = contract.split('## Automatic store detection')[1].split('\n## ')[0];
  assert.match(section, /only when the fix is inside one business, or when one candidate is clearly nearer than the next/);
  assert.match(section, /uses the host's merchant ID, because the host processes the payment/);
  assert.match(section, /A category from a reviewed brand or an unambiguous map type counts as confirmed/);
  assert.match(section, /Payment-method tags from map data are crowd-sourced/);
  assert.match(section, /not the merchant code an issuer will apply/);
  for (const phrase of ['Two businesses 14 m apart produce a choice', 'One at 30 m with the next at 90 m produces a match',
    'the chosen sub-store uses the host merchant and an unconfirmed category', 'No fix or footprint is written to shopper state']) {
    assert.ok(contract.includes(phrase), `Missing reference case: ${phrase}`);
  }
});

test('the contract defines the detection records and interfaces', () => {
  const row = contract.split('\n').find(line => line.startsWith('| T27–T29 |')) ?? '';
  for (const iface of ['`locate(provider, options)`', '`nearbyPlaces(fix, options)`', '`identify(place)`',
    '`decide(fix, {remembered, nearby})`', '`toStore(candidate)`', 'and `mount(root, services)` for the automatic checkout screen']) {
    assert.ok(row.includes(iface), `Missing interface: ${iface}`);
  }
  assert.match(contract, /\| Fix \/ Place \| Transient detection records, never persisted\./);
  assert.match(contract, /\| Detection \| status of match, choice or none, an optional transient Store/);
  assert.match(contract, /Offer lookup, store lookup and bonus monitoring are optional network features\./);
});

test('the work orders cover detection and the release depends on them', () => {
  for (const key of ['T26', 'T27', 'T28', 'T29', 'T30', 'T31', 'T32', 'T33', 'T34', 'T35']) {
    assert.match(orders, new RegExp(`^## ${key} `, 'm'), `Missing work order ${key}`);
    assert.match(orders, new RegExp(`^- Test: \`node --test tests/${key}/\\*\.test\.mjs\`$`, 'm'));
  }
  assert.match(orders, /## T25 Personal release and regression audit\n\n- Model: GLM\n- Needs: T17 T24 T32 T34 T35\n/);
  assert.match(orders, /- Owns: src\/detect\/engine\/\n/);
  assert.match(orders, /- Owns: src\/detect\/osm\/\n/);
  assert.match(orders, /- Owns: src\/here\/\n/);
  const output = execFileSync('python3', ['plan.py'], { cwd: fileURLToPath(root), encoding: 'utf8' });
  const count = orders.match(/^## T\d{2} /gm).length;
  assert.match(output, new RegExp(`^${count} validated orders\\.`, 'm'));
});
