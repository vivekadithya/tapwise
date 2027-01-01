/**
 * Built-app check for the checkout offer snapshot.
 * Usage: node tests/T32/app.mjs
 *
 * 1. Builds the static app the way the Pages workflow does, adds the demo snapshot and runs the static check.
 * 2. Serves the build at the site root, like Pages, and exercises the real app with the browser's real
 *    Geolocation and service worker. The OpenStreetMap request is answered with synthetic map data.
 * 3. Runs the daily scanner in a real browser against a synthetic directory page, so no request reaches Rakuten.
 * Nothing in this check reaches the network. Set TAPWISE_SCREENSHOT to write a picture of the checkout lead.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { findRakutenOffer, readSnapshot } from '../../src/checkout/rakuten.mjs';
import { scan } from '../../tools/rakuten-page.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const work = await mkdtemp(join(tmpdir(), 'tapwise-offer-path-'));
const site = join(work, 'site');
const feed = join(site, 'rakuten-offers.json');
const refresh = (...args) => spawnSync('python3', [join(root, 'tools/rakuten_refresh.py'), ...args], { encoding: 'utf8' });
const DEMO = [{ merchant: 'Demo Market', rate: '3%' }, { merchant: 'Demo Bistro', rate: '5%' }];
const snapshot = (offers, coverage, checkedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')) => JSON.stringify({ version: 1, coverage, checkedAt, offers }, null, 2) + '\n';
const spot = (north, east = 0) => ({ latitude: 40 + north / 111320, longitude: -100 + east / (111320 * Math.cos((40 * Math.PI) / 180)) });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.md': 'text/plain' };

// 1. Build, publish the demo snapshot and check the build, exactly as the workflow does.
execFileSync('node', [join(root, 'tools/build.mjs')], { cwd: root, env: { ...process.env, TAPWISE_BUILD_DIR: site }, stdio: 'pipe' });
const published = refresh('--synthetic', feed);
assert.equal(published.status, 0, published.stderr);
const checked = refresh('--verify-static', site);
assert.equal(checked.status, 0, checked.stderr);
const manifest = JSON.parse(await readFile(join(site, 'asset-manifest.json'), 'utf8'));
assert.ok(!manifest.assets.includes('rakuten-offers.json'), 'The snapshot is not a build asset, so the service worker does not precache it');
const demo = JSON.parse(await readFile(feed, 'utf8'));
assert.deepEqual(demo.offers, DEMO);
assert.equal(readSnapshot(demo, new Date().toISOString()).reason, null, 'The published snapshot is current');
assert.equal(findRakutenOffer(demo, { merchantId: 'cvs', label: 'CVS Pharmacy' }, new Date().toISOString()), null, 'A demo snapshot never matches a real store');

const server = createServer(async (req, res) => {
  try {
    const path = resolve(site, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!path.startsWith(site + sep)) throw new Error('outside site');
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': mime[extname(path)] ?? 'text/plain', 'cache-control': 'no-store' });
    res.end(body);
  } catch { res.writeHead(404); res.end('Not found'); }
});
await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
const origin = `http://127.0.0.1:${server.address().port}`;
const index = `${origin}/index.html`;

let browser;
try {
  browser = await chromium.launch();

  // 2. The real app on a Pages-like origin.
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, serviceWorkers: 'allow' });
  await context.grantPermissions(['geolocation'], { origin });
  await context.setGeolocation({ ...spot(0, 0), accuracy: 10 });
  let place = { type: 'node', id: 7001, lat: spot(0).latitude, lon: spot(0).longitude, tags: { name: 'Demo Market', shop: 'supermarket' } };
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort('blockedbyclient'));
  await context.route('https://overpass-api.de/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ elements: [place] }) }));
  const page = await context.newPage();
  const errors = [];
  const feeds = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/rakuten-offers.json') feeds.push({ method: request.method(), headers: request.headers() });
  });
  const lead = () => page.locator('.checkout-rakuten');
  const open = async (name) => {
    const before = feeds.length;
    await page.goto(index);
    await page.getByRole('heading', { name, exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Amex EveryDay', exact: true }).waitFor();
    for (let turn = 0; turn < 100 && feeds.length === before; turn++) await page.waitForTimeout(20);
    await page.waitForTimeout(150);
    return lead().count();
  };

  await page.goto(index);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 15000 });
  await page.getByRole('button', { name: 'Amex EveryDay' }).click();
  await page.getByRole('button', { name: 'Continue with 1 card' }).click();
  await page.getByRole('button', { name: 'Use my location' }).click();
  await page.getByRole('button', { name: 'Look up online' }).click();
  await page.getByRole('heading', { name: 'Demo Market', exact: true }).waitFor();
  await lead().waitFor();
  assert.ok((await lead().textContent()).includes('Rakuten · 3% advertised in store'), 'The demo snapshot reaches the first screen');
  const links = lead().getByRole('link');
  assert.equal(await links.count(), 1, 'One lead carries one link');
  assert.equal(await links.first().getAttribute('href'), 'https://www.rakuten.com/in-store');
  const [request] = feeds;
  assert.equal(feeds.length, 1, 'One request per opening');
  assert.equal(request.method, 'GET');
  assert.equal(request.headers.cookie, undefined, 'No cookie travels with the feed request');
  const cached = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async name => (await (await caches.open(name)).keys()).map(r => r.url)))).flat());
  assert.ok(!cached.some(url => url.endsWith('rakuten-offers.json')), 'The service worker did not store the snapshot');

  if (process.env.TAPWISE_SCREENSHOT) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: process.env.TAPWISE_SCREENSHOT });
  }

  // A changed file is seen on the next opening, with the same build and the same service worker.
  const buildId = manifest.buildId;
  await writeFile(feed, snapshot([{ merchant: 'Demo Market', rate: '4%' }, DEMO[1]], 'synthetic'));
  assert.equal(await open('Demo Market'), 1);
  assert.ok((await lead().textContent()).includes('Rakuten · 4% advertised in store'), 'The new snapshot replaces the old one without a rebuild');
  assert.equal(JSON.parse(await readFile(join(site, 'asset-manifest.json'), 'utf8')).buildId, buildId);

  // Stale, malformed and missing files leave the pick alone.
  const ago = new Date(Date.now() - 27 * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  await writeFile(feed, snapshot(DEMO, 'synthetic', ago));
  assert.equal(await open('Demo Market'), 0, 'A stale snapshot shows nothing');
  await writeFile(feed, snapshot(DEMO, 'partial'));
  assert.equal(await open('Demo Market'), 1, 'Coverage does not change matching; only the names in the file do');
  await writeFile(feed, '{ "version": 1, "coverage": "synthetic", "offers": [');
  assert.equal(await open('Demo Market'), 0, 'A malformed snapshot shows nothing');
  await writeFile(feed, JSON.stringify({ version: 1, coverage: 'synthetic', checkedAt: new Date().toISOString(), offers: [{ merchant: 'Demo Market', rate: '4%' }], account: 'x' }));
  assert.equal(await open('Demo Market'), 0, 'A snapshot with a field outside the documented shape shows nothing');
  await rm(feed);
  assert.equal(await open('Demo Market'), 0, 'A missing snapshot shows nothing');

  // A real merchant never matches the demo offers.
  await writeFile(feed, snapshot(DEMO, 'synthetic'));
  await context.setGeolocation({ ...spot(2000, 0), accuracy: 10 });
  place = { type: 'node', id: 7002, lat: spot(2000).latitude, lon: spot(2000).longitude, tags: { name: 'CVS Pharmacy', brand: 'CVS', amenity: 'pharmacy' } };
  assert.equal(await open('CVS Pharmacy'), 0, 'The demo offers name no real merchant');
  assert.ok(feeds.every(item => item.method === 'GET' && item.headers.cookie === undefined), 'Every opening fetched the feed the same plain way');
  assert.equal(feeds.length, 8);
  assert.deepEqual(errors, [], 'No uncaught errors in the built app');
  await context.close();

  // 3. The daily scanner in a real browser, answered by a synthetic directory page.
  const tile = (n, rate) => `<div data-testid="offer_tile" offerstatus="available"><span>Sample Shop ${n}</span><span>${rate} In-Store</span><span>Details</span></div>`;
  const directoryPage = (working) => `<!doctype html><html data-fixture="tapwise-synthetic-directory"><body><section>${Array.from({ length: 21 }, (_, i) => tile(i + 1, '1%')).join('')}</section>
<div><button type="button">See More</button></div><img src="https://tracker.example/pixel.png" alt="">
<script>
let made = 0, next = 22;
document.querySelector('button').addEventListener('click', () => {
  if (made >= ${working}) return;
  made += 1;
  let html = '';
  for (let i = 0; i < 20; i++) html += '<div data-testid="offer_tile" offerstatus="available"><span>Sample Shop ' + next++ + '</span><span>2.5% In-Store</span><span>Details</span></div>';
  document.querySelector('section').insertAdjacentHTML('beforeend', html);
  if (made >= 3) document.querySelector('button').remove();
});
</script></body></html>`;
  const scanFixture = async (html) => {
    const real = await chromium.launch();
    const seen = [];
    const failed = [];
    const wrapped = {
      newContext: async options => {
        const context = await real.newContext(options);
        const route = context.route.bind(context);
        context.route = async (pattern, handler) => {
          await route(pattern, handler);
          // Registered last, so it runs first: answer the directory from the fixture and let the scanner's own policy decide the rest.
          await route('**/*', async r => {
            seen.push({ method: r.request().method(), url: r.request().url(), cookie: r.request().headers().cookie });
            if (r.request().url() === 'https://www.rakuten.com/in-store' && r.request().method() === 'GET') {
              return r.fulfill({ status: 200, contentType: 'text/html', body: html });
            }
            return r.fallback();
          });
        };
        context.on('requestfailed', r => failed.push(r.url()));
        return context;
      },
      close: () => real.close(),
    };
    return { ...(await scan({ launch: async () => wrapped })), seen, failed };
  };
  const full = await scanFixture(directoryPage(3));
  assert.deepEqual([full.tiles, full.batches, full.paginationFailed], [81, 3, false]);
  assert.ok(full.html.includes('tapwise-synthetic-directory'), 'The scanner read the synthetic page, not a real one');
  assert.deepEqual(full.seen.map(item => `${item.method} ${new URL(item.url).pathname}`), ['GET /in-store', 'GET /pixel.png'], 'One directory request; the page tried one third-party request');
  assert.ok(full.seen.every(item => item.cookie === undefined), 'The session is anonymous');
  assert.deepEqual(full.failed, ['https://tracker.example/pixel.png'], 'The scanner blocked the third-party request');
  const saved = join(work, 'directory.html');
  await writeFile(saved, full.html);
  const parsed = join(work, 'parsed.json');
  const refreshRun = refresh(parsed, '--html-file', saved);
  assert.equal(refreshRun.status, 0, refreshRun.stderr);
  const read = JSON.parse(await readFile(parsed, 'utf8'));
  assert.equal(read.coverage, 'partial');
  assert.equal(read.offers.length, 81, 'Every batch reached the snapshot');
  assert.equal(findRakutenOffer(read, { merchantId: 'sample-shop-1', label: 'Sample Shop 1' }, read.checkedAt)?.rate, '1%');

  // 3b. The cron command line itself: Python starts the Node entry, which starts a real browser.
  // A test-only preload answers the directory from the synthetic page. Production code is unchanged.
  // The process starts with no browser path; the preload restores it. If the preload were not active,
  // no browser could start and nothing could reach Rakuten.
  assert.ok(process.env.PLAYWRIGHT_BROWSERS_PATH, 'Run this check with the Playwright browser path in the environment');
  const cronDir = join(work, 'cron');
  const cronOutput = join(cronDir, 'rakuten-offers.json');
  const fixtureHtml = join(work, 'fixture-directory.html');
  await writeFile(fixtureHtml, directoryPage(3));
  const cronEnv = { ...process.env, NODE_OPTIONS: `--import=${pathToFileURL(join(root, 'tests/T32/directory-fixture.mjs')).href}`,
    TAPWISE_DIRECTORY_FIXTURE_HTML: fixtureHtml, TAPWISE_FIXTURE_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
    PLAYWRIGHT_BROWSERS_PATH: '/nonexistent/tapwise-no-browsers' };
  const cron = (env = cronEnv) => spawnSync('python3', [join(root, 'tools/rakuten_refresh.py'), cronOutput], { encoding: 'utf8', env, timeout: 120000 });
  // Fail closed first: without the preload the command must fail to start a browser.
  const withoutHarness = cron({ ...cronEnv, NODE_OPTIONS: '' });
  assert.equal(withoutHarness.status, 1, 'Without the test harness no browser can start');
  assert.match(withoutHarness.stderr, /Directory could not be read/);
  assert.equal(withoutHarness.stdout, '');
  await rm(join(cronDir, (await readdir(cronDir)).find(name => name.startsWith('.rakuten-offers.json.'))));

  const firstRun = cron();
  assert.equal(firstRun.status, 0, firstRun.stderr);
  assert.match(firstRun.stdout, /Indexed 81 public offers for 81 merchants, coverage partial/);
  const cronSnapshot = JSON.parse(await readFile(cronOutput, 'utf8'));
  assert.equal(cronSnapshot.coverage, 'partial');
  assert.equal(cronSnapshot.offers.length, 81);
  assert.ok(cronSnapshot.offers.every(offer => /^Sample Shop \d+$/.test(offer.merchant)), 'The snapshot came from the synthetic page');
  assert.equal(readSnapshot(cronSnapshot, new Date().toISOString()).reason, null, 'The job wrote a current snapshot');
  assert.ok((await readdir(cronDir)).some(name => name.startsWith('.rakuten-offers.json.')), 'The daily stamp was written');
  const sameDay = cron();
  assert.equal(sameDay.status, 0, sameDay.stderr);
  assert.match(sameDay.stdout, /already requested today/);
  assert.deepEqual(JSON.parse(await readFile(cronOutput, 'utf8')), cronSnapshot, 'A second run the same day changes nothing');
  await rm(join(cronDir, (await readdir(cronDir)).find(name => name.startsWith('.rakuten-offers.json.'))));
  await writeFile(fixtureHtml, '<html>maintenance</html>');
  const emptyPage = cron();
  assert.equal(emptyPage.status, 1, 'An empty page is a failure');
  assert.match(emptyPage.stderr, /Kept the previous snapshot/);
  assert.deepEqual(JSON.parse(await readFile(cronOutput, 'utf8')), cronSnapshot, 'The last good snapshot survived an empty page');
  await rm(join(cronDir, (await readdir(cronDir)).find(name => name.startsWith('.rakuten-offers.json.'))));
  const noBrowser = cron({ ...cronEnv, PLAYWRIGHT_BROWSERS_PATH: '/nonexistent/tapwise-no-browsers' });
  assert.equal(noBrowser.status, 1, 'A browser that cannot start is a failure');
  assert.match(noBrowser.stderr, /Directory could not be read/);
  assert.deepEqual(JSON.parse(await readFile(cronOutput, 'utf8')), cronSnapshot, 'The last good snapshot survived a failed launch');

  const stuck = await scanFixture(directoryPage(1));
  assert.deepEqual([stuck.tiles, stuck.batches, stuck.paginationFailed], [41, 1, true], 'A stalled batch keeps what loaded and is reported');

  // The command-line entry starts a scan, and fails closed without a browser instead of reaching the network.
  const entry = spawnSync('node', [join(root, 'tools/rakuten-page.mjs')], { encoding: 'utf8', timeout: 60000,
    env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: '/nonexistent/tapwise-no-browsers' } });
  assert.notEqual(entry.status, 0, 'Without a browser the entry fails');
  assert.equal(entry.stdout, '', 'No page was read');
  assert.ok(/Executable doesn't exist|browserType.launch/i.test(entry.stderr), entry.stderr.slice(0, 200));

  // 4. The static check refuses a live snapshot placed in the real build.
  await writeFile(feed, snapshot([{ merchant: 'CVS Pharmacy', rate: '5%' }], 'partial'));
  const refused = refresh('--verify-static', site);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /Live offer data must not be published/);
  console.log('Built app passed the offer snapshot path: demo snapshot consumed on the first screen, changed file seen without a rebuild, stale/malformed/missing ignored, real stores unmatched, scanner read 81 synthetic offers in one anonymous session with third-party requests blocked.');
} finally {
  try { await browser?.close(); } finally { await new Promise(ok => server.close(ok)); await rm(work, { recursive: true, force: true }); }
}
