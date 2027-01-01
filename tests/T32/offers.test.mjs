import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import {
  directory, feedUrl, findRakutenOffer, limits, loadRakutenOffers, maxAge, merchantKey, readSnapshot,
} from '../../src/checkout/rakuten.mjs';
import { allowed, maxBatches, readDirectory } from '../../tools/rakuten-page.mjs';

const NOW = '2027-01-02T12:00:00Z';
const offer = (merchant, rate) => ({ merchant, rate });
const snapshot = (offers, extra = {}) => ({ version: 1, coverage: 'partial', checkedAt: '2027-01-02T08:00:00Z', offers, ...extra });
const store = { merchantId: 'cvs', label: 'CVS Pharmacy #123' };
const feed = snapshot([offer('CVS Pharmacy', '5%'), offer('Nordstrom Rack', '2%')]);

async function temporary() {
  return mkdtemp(join(tmpdir(), 'tapwise-offers-'));
}

const python = spawnSync('python3', ['--version'], { encoding: 'utf8' }).status === 0
  ? spawnSync('which', ['python3'], { encoding: 'utf8' }).stdout.trim() : null;
const script = new URL('../../tools/rakuten_refresh.py', import.meta.url).pathname;
// Every refresh subprocess runs without Node, even when Chromium is installed.
// Fixture parsing and static verification do not need a browser.
const run = args => spawnSync(python ?? 'python3', [script, ...args], { encoding: 'utf8', env: { ...process.env, PATH: '/nonexistent' } });

const tile = (merchant, rate, status = 'available') => `<div data-testid="offer_tile" offerstatus="${status}"><div><span>${merchant}</span><span>${rate}</span><span>Details</span></div></div>`;
const page = tiles => `<!doctype html><html><body><section>${tiles.join('')}</section></html>`;

test('a snapshot is accepted only in its documented shape, and only its permitted fields are kept', () => {
  const read = readSnapshot(feed, NOW);
  assert.equal(read.ok, true);
  assert.equal(read.reason, null);
  assert.deepEqual(read.snapshot, feed, 'The clean copy has the same content');
  assert.equal(readSnapshot(snapshot([offer('Demo Market', '3%')], { coverage: 'synthetic' }), NOW).ok, true);
  assert.equal(readSnapshot({ ...feed, checkedAt: '2027-01-02T08:00:00+00:00' }, NOW).ok, true, 'An explicit UTC offset is accepted');
  const unlabelled = (({ coverage, ...rest }) => rest)(feed);
  assert.equal(readSnapshot(unlabelled, NOW).snapshot.coverage, 'partial', 'A missing coverage label reads as partial');
  assert.equal(findRakutenOffer(unlabelled, store, NOW)?.rate, '5%', 'An unlabelled file still matches');
  assert.equal(readSnapshot(feed).ok, true, 'Freshness is checked only when a clock is supplied');
  // NOW is 2027-01-02T12:00:00Z, so the limit falls at 2027-01-01T10:00:00Z.
  assert.equal(readSnapshot(snapshot([], { checkedAt: '2027-01-01T09:59:59Z' }), NOW).reason, 'stale', '26 hours is the limit');
  assert.equal(readSnapshot(snapshot([], { checkedAt: '2027-01-01T10:00:00Z' }), NOW).reason, 'stale', 'Exactly 26 hours is already stale');
  assert.equal(readSnapshot(snapshot([], { checkedAt: '2027-01-01T10:00:01Z' }), NOW).reason, null, 'One second inside the limit');
  assert.equal(readSnapshot(snapshot([], { checkedAt: '2027-01-02T12:00:01Z' }), NOW).reason, 'future', 'A file from the future is not trusted');
  assert.equal(maxAge, 26 * 60 * 60 * 1000);
});

test('anything outside the documented shape fails the whole snapshot', () => {
  const reasons = [
    [null, 'missing'], [undefined, 'missing'], ['text', 'malformed'], [[], 'malformed'], [7, 'malformed'],
    [{ ...feed, version: 2 }, 'unsupported'],
    [{ ...feed, coverage: 'complete' }, 'malformed'],
    [{ ...feed, checkedAt: 'yesterday' }, 'malformed'],
    [{ ...feed, offers: 'none' }, 'malformed'],
    [{ ...feed, offers: Array.from({ length: limits.offers + 1 }, () => offer('A', '1%')) }, 'malformed'],
    // Nothing beyond merchants and rates may travel in the public feed.
    [{ ...feed, shopperId: 'shopper-one' }, 'malformed'],
    [{ ...feed, coordinates: { latitude: 40, longitude: -100 } }, 'malformed'],
    [{ ...feed, account: 'anything' }, 'malformed'],
    [snapshot([{ merchant: 'CVS Pharmacy', rate: '5%', card: 'linked' }]), 'malformed'],
    [snapshot([{ merchant: 'CVS Pharmacy', rate: '5%', token: 'x' }]), 'malformed'],
    [snapshot([{ merchant: 'CVS Pharmacy' }]), 'malformed'],
    [snapshot([offer('CVS Pharmacy', '5 percent')]), 'malformed'],
    [snapshot([offer('CVS Pharmacy', '1000%')]), 'malformed'],
    [snapshot([offer('CVS Pharmacy', '$1,000.00')]), 'malformed'],
    [snapshot([offer('   ', '5%')]), 'malformed'],
    [snapshot([offer('x'.repeat(121), '5%')]), 'malformed'],
  ];
  for (const [input, reason] of reasons) assert.equal(readSnapshot(input, NOW).reason, reason, JSON.stringify(input)?.slice(0, 60));
  assert.equal(readSnapshot(feed, 'not a clock').reason, 'malformed');
});

test('a store sees one advertised rate only for an exact, current, unambiguous merchant match', () => {
  assert.deepEqual(findRakutenOffer(feed, store, NOW), { rate: '5%', checkedAt: feed.checkedAt, coverage: 'partial', demo: false });
  assert.equal(findRakutenOffer(feed, { merchantId: 'cvs-pharmacy-4213', label: 'CVS Pharmacy' }, NOW)?.rate, '5%', 'A branch matches by its name');
  assert.equal(findRakutenOffer(snapshot([offer('CVS', '5%')]), { merchantId: 'cvs', label: 'CVS' }, NOW)?.rate, '5%');
  assert.equal(merchantKey('Kroger - Store #1520 - Pharmacy'), 'krogerpharmacy');
  assert.equal(merchantKey('7-Eleven'), '7eleven');
  assert.equal(merchantKey('Forever 21'), 'forever21');
  assert.equal(merchantKey(42), '');

  const none = [
    ['an unrelated store', feed, { merchantId: 'nordstrom', label: 'Nordstrom' }],
    ['a sub-brand of another merchant', snapshot([offer('Target Optical', '5%')]), { merchantId: 'target', label: 'Target' }],
    ['the reverse variant', snapshot([offer('Nordstrom', '2%')]), { merchantId: 'nordstrom-rack', label: 'Nordstrom Rack' }],
    ['a category', feed, { merchantId: 'category-restaurant', label: 'Dining' }],
    ['a sub-store inside another merchant', feed, { merchantId: 'target', label: 'CVS Pharmacy (inside Target)' }],
    ['a stale file', snapshot([offer('CVS Pharmacy', '5%')], { checkedAt: '2027-01-01T09:59:00Z' }), store],
    ['a future file', snapshot([offer('CVS Pharmacy', '5%')], { checkedAt: '2027-01-03T00:00:00Z' }), store],
    ['no file', null, store],
    ['a malformed file', { ...feed, offers: [{ merchant: 'CVS Pharmacy', rate: '5%', extra: 1 }] }, store],
    ['an ambiguous rate', snapshot([offer('CVS Pharmacy', '5%'), offer('CVS', '10%')]), store],
    ['a store without a name', feed, { label: 'CVS' }],
  ];
  for (const [label, input, at] of none) assert.equal(findRakutenOffer(input, at, NOW), null, label);
  assert.equal(findRakutenOffer(snapshot([offer('CVS Pharmacy', '5%'), offer('CVS', '5%'), offer('CVS Pharmacy', '5%')]), store, NOW)?.rate, '5%',
    'The same rate listed more than once is one offer');
  const demo = findRakutenOffer(snapshot([offer('Demo Market', '3%')], { coverage: 'synthetic' }), { merchantId: 'demo-market', label: 'Grocery store' }, NOW);
  assert.deepEqual(demo, { rate: '3%', checkedAt: feed.checkedAt, coverage: 'synthetic', demo: true }, 'A demo snapshot is labeled as such');
});

test('the feed is a plain same-origin GET with no cookies, and every failure resolves to nothing', async () => {
  const calls = [];
  const fetcher = async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify(feed), { status: 200 }); };
  assert.deepEqual(await loadRakutenOffers({ fetcher }), feed);
  const [{ url, init }] = calls;
  assert.equal(url, feedUrl.href);
  assert.ok(url.endsWith('/rakuten-offers.json'), 'The file sits at the site root next to the app');
  assert.equal(init.method, undefined, 'A plain GET');
  assert.equal(init.body, undefined, 'Nothing is sent');
  assert.equal(init.cache, 'no-store');
  assert.equal(init.credentials, 'omit', 'No cookie travels with the feed request');
  assert.equal(init.redirect, 'error', 'The feed cannot be redirected elsewhere');

  const failures = [
    [async () => new Response('Not found', { status: 404 }), 'absent'],
    [async () => { throw new TypeError('Failed to fetch'); }, 'offline'],
    [async () => new Response('<html>Not found</html>', { status: 200 }), 'not JSON'],
    [async () => new Response('x'.repeat(limits.bytes + 1), { status: 200 }), 'too large'],
    [async () => new Response('{}', { status: 200, headers: { 'content-length': String(limits.bytes + 1) } }), 'too large by header'],
    [() => new Promise((_, reject) => initSignal(reject)), 'too slow'],
  ];
  function initSignal(reject) { setImmediate(() => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))); }
  for (const [respond, label] of failures) {
    assert.equal(await loadRakutenOffers({ fetcher: respond, timeoutMs: 50 }), null, label);
  }
  assert.equal(await loadRakutenOffers({ fetcher: async () => ({ ok: false }) }), null);
  assert.equal(await loadRakutenOffers({ fetcher: undefined, url: new URL('https://example.invalid/rakuten-offers.json') }), null,
    'An unreachable origin resolves to nothing');
});

test('the service worker never answers the snapshot from its build cache', async () => {
  const listeners = {};
  let opened = 0;
  const source = await readFile(new URL('../../public/sw.js', import.meta.url), 'utf8');
  vm.runInNewContext(source, {
    URL,
    self: { registration: { scope: 'https://tapwise.example/' }, addEventListener: (type, handler) => { listeners[type] = handler; } },
    caches: { open: async () => { opened++; return { match: async () => new Response('cached') }; }, keys: async () => [] },
    fetch: async () => new Response('{}'),
  });
  const fire = (url, mode = 'cors') => {
    let responded = null;
    listeners.fetch({ request: { method: 'GET', url, mode }, respondWith: promise => { responded = promise; } });
    return responded;
  };
  assert.equal(fire('https://tapwise.example/rakuten-offers.json'), null, 'The snapshot is left to the network');
  assert.equal(opened, 0, 'The cache is not even opened for the snapshot');
  assert.notEqual(fire('https://tapwise.example/index.html', 'navigate'), null, 'The app shell still comes from the cache');
  assert.notEqual(fire('https://tapwise.example/src/shell/shell.css'), null);
  assert.equal(fire('https://other.example/rakuten-offers.json'), null, 'Other origins are not handled');
});

test('the scanner allows plain GETs to Rakuten only, and reads every batch in one page', async () => {
  const request = (method, url) => ({ method: () => method, url: () => url });
  assert.equal(allowed(request('GET', 'https://www.rakuten.com/in-store')), true);
  assert.equal(allowed(request('GET', 'https://static.rakuten.com/image.png')), true);
  assert.equal(allowed(request('POST', 'https://www.rakuten.com/in-store')), false, 'Nothing is ever posted');
  assert.equal(allowed(request('GET', 'https://analytics.example/collect')), false, 'No third party is contacted');
  assert.equal(allowed(request('GET', 'https://www.rakuten.com.evil.example/')), false);
  assert.equal(allowed(request('GET', 'file:///etc/passwd')), false);
  assert.equal(allowed(request('GET', 'not a url')), false);

  // A stand-in for the public page: tiles appear in batches behind See More.
  const fakePage = ({ first, perBatch, batches, failAt = Infinity, neverEnds = false }) => {
    let count = first;
    let clicks = 0;
    const navigations = [];
    const tiles = { first: () => ({ waitFor: async () => {} }), count: async () => count };
    const more = {
      isVisible: async () => neverEnds || clicks < batches,
      click: async () => {
        clicks++;
        if (clicks === failAt) throw Object.assign(new Error('Timeout 8000ms exceeded'), { name: 'TimeoutError' });
      },
    };
    return {
      navigations,
      clicks: () => clicks,
      locator: selector => (selector.includes('+ div') ? { getByRole: () => more } : tiles),
      goto: async url => { navigations.push(url); },
      waitForFunction: async () => { count += perBatch; },
      content: async () => page([tile('CVS Pharmacy', '5% In-Store')]),
    };
  };
  const quiet = { log: console.log, error: console.error };
  console.error = () => {};
  try {
    const fullPage = fakePage({ first: 21, perBatch: 20, batches: 3 });
    const full = await readDirectory(fullPage);
    assert.deepEqual([full.tiles, full.batches, full.paginationFailed], [81, 3, false]);
    const partial = await readDirectory(fakePage({ first: 21, perBatch: 21, batches: 3, failAt: 2 }));
    assert.deepEqual([partial.tiles, partial.batches, partial.paginationFailed], [42, 1, true], 'A failed batch keeps what loaded and is reported');
    assert.match(partial.html, /offer_tile/);
    const single = await readDirectory(fakePage({ first: 21, perBatch: 20, batches: 0 }));
    assert.deepEqual([single.tiles, single.batches, single.paginationFailed], [21, 0, false]);
    const endless = await readDirectory(fakePage({ first: 20, perBatch: 20, batches: 3, neverEnds: true }));
    assert.equal(endless.batches, maxBatches, 'The scan stops after a fixed number of batches');
    assert.equal(fullPage.navigations.length, 1, 'One page load per scan');
    assert.equal(fullPage.navigations[0], directory);
  } finally {
    console.error = quiet.error;
  }
});

test('the refresh script parses, deduplicates and preserves the last good snapshot', { skip: python ? false : 'python3 is not installed' }, async () => {
  const dir = await temporary();
  const output = join(dir, 'rakuten-offers.json');
  const saved = join(dir, 'page.html');
  try {
    await writeFile(saved, page([
      tile('CVS Pharmacy', '5% In-Store'), tile('CVS Pharmacy', '5% In-Store'), tile('Nordstrom Rack', '2% In-Store'),
      tile('Sephora', '$10.00 In-Store'), tile('Finished Store', '5% In-Store', 'expired'), tile('Odd Store', '5 percent back'),
      '<span>not a tile</span>',
    ]));
    const good = run([output, '--html-file', saved]);
    assert.equal(good.status, 0, good.stderr);
    const written = JSON.parse(await readFile(output, 'utf8'));
    assert.deepEqual(written, { version: 1, coverage: 'partial', checkedAt: written.checkedAt, offers: [
      offer('CVS Pharmacy', '5%'), offer('Nordstrom Rack', '2%'), offer('Sephora', '$10.00')] });
    assert.match(written.checkedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/, 'UTC in the shared instant format');
    assert.match(good.stdout, /Indexed 3 public offers for 3 merchants, coverage partial/);
    assert.equal(readSnapshot(written, written.checkedAt).ok, true, 'The app accepts what the job writes');

    // Two rates for one merchant are kept and reported, because the app must not choose between them.
    await writeFile(saved, page([tile('CVS Pharmacy', '5% In-Store'), tile('CVS Pharmacy', '10% In-Store')]));
    const ambiguous = run([output, '--html-file', saved]);
    assert.equal(ambiguous.status, 0, ambiguous.stderr);
    assert.match(ambiguous.stdout, /2 public offers for 1 merchant.*1 merchant\(s\) advertise more than one rate/);
    assert.equal(findRakutenOffer(JSON.parse(await readFile(output, 'utf8')), store, NOW), null);

    // An empty or changed page never replaces a good snapshot with an empty one.
    const before = await readFile(output, 'utf8');
    for (const html of [page([]), page([tile('A', 'who knows')]), '<html>maintenance</html>', '']) {
      await writeFile(saved, html);
      const failed = run([output, '--html-file', saved]);
      assert.equal(failed.status, 1, html);
      assert.match(failed.stderr, /Kept the previous snapshot/);
      assert.equal(await readFile(output, 'utf8'), before);
    }
    assert.equal(run([output]).status !== 0, true, 'An output path without input does not write a snapshot');

    // The daily gate closes before any browser can start.
    const stamp = join(dir, `.${join(output).split('/').at(-1)}.${new Date().toISOString().slice(0, 10)}`);
    await writeFile(stamp, '');
    const gated = run([output]);
    assert.equal(gated.status, 0, gated.stderr);
    assert.match(gated.stdout, /already requested today/);
    assert.equal(await readFile(output, 'utf8'), before, 'A gated run changes nothing');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the demo snapshot names no real merchant, and the static check refuses live data', { skip: python ? false : 'python3 is not installed' }, async () => {
  const dir = await temporary();
  const feed = join(dir, 'rakuten-offers.json');
  const check = () => run(['--verify-static', dir]);
  try {
    const made = run([feed, '--synthetic']);
    assert.equal(made.status, 0, made.stderr);
    const demo = JSON.parse(await readFile(feed, 'utf8'));
    assert.deepEqual(demo.offers, [offer('Demo Market', '3%'), offer('Demo Bistro', '5%')]);
    assert.equal(demo.coverage, 'synthetic');
    assert.equal(readSnapshot(demo, new Date().toISOString()).ok, true, 'A fresh demo snapshot is current');
    assert.equal(findRakutenOffer(demo, store, new Date().toISOString()), null, 'A demo snapshot never matches a real store');
    assert.equal(findRakutenOffer(demo, { merchantId: 'demo-market', label: 'Grocery store' }, new Date().toISOString())?.demo, true);

    await writeFile(join(dir, 'index.html'), '<!doctype html><title>TapWise</title>');
    const worker = await readFile(new URL('../../public/sw.js', import.meta.url), 'utf8');
    const manifest = JSON.stringify({ version: 1, buildId: 'x', assets: ['index.html'] });
    await writeFile(join(dir, 'sw.js'), worker);
    await writeFile(join(dir, 'asset-manifest.json'), manifest);
    assert.equal(check().status, 0, 'A build with the demo snapshot passes');

    const refusals = [
      ['a live snapshot', () => writeFile(feed, JSON.stringify(snapshot([offer('CVS Pharmacy', '5%')])))],
      ['a live snapshot that claims to be demo data', () => writeFile(feed, JSON.stringify(snapshot([offer('CVS Pharmacy', '5%')], { coverage: 'synthetic' })))],
      ['a snapshot with extra fields', () => writeFile(feed, JSON.stringify({ ...demo, account: 'x' }))],
      ['an unreadable snapshot', () => writeFile(feed, '{not json')],
      ['an old live copy', () => writeFile(join(dir, 'rakuten-offers.old.json'), JSON.stringify(snapshot([])))],
      ['a precached snapshot', () => writeFile(join(dir, 'asset-manifest.json'), JSON.stringify({ version: 1, buildId: 'x', assets: ['index.html', 'rakuten-offers.json'] }))],
      ['a service worker without the bypass', () => writeFile(join(dir, 'sw.js'), 'self.addEventListener("fetch", () => {});')],
      ['a secret file', () => writeFile(join(dir, '.env'), 'TOKEN=secret')],
      ['local job output', async () => {
        await mkdir(join(dir, 'test-results/rakuten-site'), { recursive: true });
        await writeFile(join(dir, 'test-results/rakuten-site/rakuten-offers.json'), '{}');
      }],
    ];
    for (const [label, damage] of refusals) {
      await rm(join(dir, 'rakuten-offers.old.json'), { force: true });
      await rm(join(dir, '.env'), { force: true });
      await rm(join(dir, 'test-results'), { recursive: true, force: true });
      await writeFile(feed, JSON.stringify(demo));
      await writeFile(join(dir, 'sw.js'), worker);
      await writeFile(join(dir, 'asset-manifest.json'), manifest);
      await damage();
      const result = check();
      assert.notEqual(result.status, 0, `Must refuse ${label}`);
      assert.ok(result.stderr.trim().length > 0, `Must explain ${label}`);
      if (label === 'a live snapshot') assert.match(result.stderr, /Live offer data must not be published/);
      if (label === 'a live snapshot that claims to be demo data') assert.match(result.stderr, /must contain only the demo offers/);
    }
    await rm(feed, { force: true });
    await rm(join(dir, 'sw.js'), { force: true });
    await rm(join(dir, 'asset-manifest.json'), { force: true });
    await rm(join(dir, 'test-results'), { recursive: true, force: true });
    assert.equal(check().status, 0, 'A build with no snapshot at all passes');
    assert.notEqual(run(['--verify-static', join(dir, 'missing')]).status, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the Pages workflow publishes only demo offers and checks the build before upload', async () => {
  const workflow = await readFile(new URL('../../.github/workflows/pages.yml', import.meta.url), 'utf8');
  const order = ['npm run build', 'rakuten_refresh.py --synthetic', 'rakuten_refresh.py --verify-static', 'actions/upload-pages-artifact'];
  let position = -1;
  for (const step of order) {
    const at = workflow.indexOf(step);
    assert.ok(at > position, `${step} must come after the previous step`);
    position = at;
  }
  assert.match(workflow, /options: \[synthetic, none\]/);
  assert.match(workflow, /github\.event\.inputs\.offer_snapshot != 'none'/);
  assert.ok(!workflow.includes('test-results'), 'Local job output is never deployed');
  assert.ok(!/rakuten_refresh\.py "?\$TAPWISE_BUILD_DIR\/rakuten-offers\.json"?\s*$\n(.*\n)*?\s+run: npm/m.test(workflow));
  const live = [...workflow.matchAll(/rakuten_refresh\.py[^\n]*/g)].map(match => match[0]);
  assert.ok(live.every(line => line.includes('--synthetic') || line.includes('--verify-static')),
    `The workflow must not run the live reader: ${live.join(' | ')}`);
  const doc = await readFile(new URL('../../docs/rakuten-release.md', import.meta.url), 'utf8');
  for (const topic of ['Disable the job', 'Replace the source', 'Roll back the frontend', 'Live feed gate']) {
    assert.ok(doc.includes(topic), `The release note must cover: ${topic}`);
  }
});
