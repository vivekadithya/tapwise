import assert from 'node:assert/strict';
import test from 'node:test';
import { discover } from '../../src/discovery/index.mjs';

test('only requested merchant name is sent and supported leads are deduplicated and unverified', async () => {
  const row = { offerId: 'test-1', merchantName: 'CVS Pharmacy', domainSld: 'cvs', bank: 'Amex', title: '$5 back' };
  const fetcher = async (url, options) => {
    assert.equal(url, 'https://data.offer.love/v1/search?q=CVS');
    assert.equal(options.credentials, 'omit');
    return new Response(JSON.stringify({ total: 5, per_page: 4, results: [
      row, row, { ...row, offerId: 'test-2', bank: 'Capital One' }, { ...row, offerId: 'test-3', domainSld: 'costco', merchantName: 'Costco' },
    ] }));
  };
  const result = await discover('CVS', undefined, { fetcher, memory: new Map() });
  assert.equal(result.status, 'ready');
  assert.equal(result.partial, true);
  assert.equal(result.candidates.length, 1);
  assert.deepEqual(result.candidates[0].evidence, { kind: 'public' });
});

test('rate limits or failed fetches preserve stale cache or a public-link fallback', async () => {
  const memory = new Map();
  const fetcher = async () => new Response(JSON.stringify({ results: [] }));
  await discover('CVS', undefined, { fetcher, memory, clock: () => 0 });
  const stale = await discover('CVS', undefined, {
    fetcher: async () => new Response('', { status: 429 }), memory, clock: () => 36_000_000,
  });
  assert.equal(stale.status, 'stale');
  assert.equal(stale.reason, 'rate-limited');
  const blocked = await discover('CVS', undefined, { fetcher: async () => { throw new TypeError(); }, memory: new Map() });
  assert.equal(blocked.status, 'unavailable');
  assert.match(blocked.fallback, /offer\.love/);
});
