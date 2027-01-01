/**
 * Built-app check for automatic store detection.
 * Usage: node tests/T30/app.mjs <build-directory>
 * Serves a static build at a subpath, emulates the browser's real Geolocation with synthetic positions,
 * and answers the OpenStreetMap request with synthetic map data. Nothing reaches the network.
 * Set TAPWISE_SCREENSHOT to write a picture of the detected checkout.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const build = resolve(process.argv[2] ?? 'dist');
await readFile(resolve(build, 'asset-manifest.json')).catch(() => { throw new Error(`No static build found at ${build}. Run npm run build first.`); });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.md': 'text/plain' };
const server = createServer(async (req, res) => {
  try {
    const name = new URL(req.url, 'http://localhost').pathname.replace(/^\/tapwise\//, '');
    const path = resolve(build, name || 'index.html');
    if (!path.startsWith(build + sep)) throw new Error('outside build');
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': mime[extname(path)] ?? 'text/plain', 'cache-control': 'no-store' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
const origin = `http://127.0.0.1:${server.address().port}`;
const index = `${origin}/tapwise/index.html`;

// Synthetic positions only, at the empty spot the engine tests use.
const spot = (north, east = 0) => ({ latitude: 40 + north / 111320, longitude: -100 + east / (111320 * Math.cos((40 * Math.PI) / 180)) });
const corner = (north, east) => ({ lat: spot(north, east).latitude, lon: spot(north, east).longitude });
const MARKET = { type: 'way', id: 9001, geometry: [corner(-60, -60), corner(60, -60), corner(60, 60), corner(-60, 60), corner(-60, -60)],
  tags: { name: 'Synthetic Market', shop: 'supermarket' } };
// A second position, 2 km away, where a pharmacy sits inside a department store.
const HOST = { type: 'way', id: 9002, geometry: [corner(1980, -80), corner(2120, -80), corner(2120, 80), corner(1980, 80), corner(1980, -80)],
  tags: { name: 'Target', brand: 'Target', shop: 'department_store' } };
const PHARMACY = { type: 'node', id: 9003, ...corner(2008, 0), tags: { name: 'CVS Pharmacy', brand: 'CVS', amenity: 'pharmacy' } };

const requests = [];
let answer = [MARKET];
let browser;
try {
  browser = await chromium.launch();
  const newContext = async (located, width = 375) => {
    const context = await browser.newContext({ viewport: { width, height: 812 }, serviceWorkers: 'allow' });
    if (located) {
      await context.grantPermissions(['geolocation'], { origin });
      await context.setGeolocation({ ...spot(0, 0), accuracy: 10 });
    }
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort('blockedbyclient'));
    await context.route('https://overpass-api.de/**', route => {
      requests.push({ url: route.request().url(), method: route.request().method(), data: route.request().postData() });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ elements: answer }) });
    });
    return context;
  };
  const setup = async page => {
    await page.goto(index);
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await page.getByRole('button', { name: 'Add your cards' }).click();
    await page.getByLabel('Shopper label').fill('Demo shopper');
    await page.getByRole('button', { name: 'Add card' }).click();
    await page.getByLabel('Card product').selectOption('amex-everyday');
    await page.getByLabel('Available in Apple Pay').check();
    await page.getByRole('button', { name: 'Add card' }).click();
    await page.getByLabel('Card product').nth(1).selectOption('marriott-bonvoy-boundless');
    await page.getByLabel('Carry the physical card ').nth(1).check();
    await page.getByText('Point values (cents per point)', { exact: true }).click();
    await page.getByLabel('Membership Rewards').fill('1.8');
    await page.getByRole('textbox', { name: 'Marriott Bonvoy' }).fill('0.7');
    await page.getByRole('button', { name: 'Save cards' }).click();
    await page.getByText('Cards saved.').waitFor();
  };

  // Located: consent, then the right pick with no store selected.
  const context = await newContext(true);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await setup(page);
  await page.getByRole('link', { name: 'Checkout' }).click();
  await page.getByRole('button', { name: 'Look up online' }).waitFor();
  assert.equal(requests.length, 0, 'Nothing may be sent before consent');
  assert.equal(await page.locator('.checkout-pick').count(), 0, 'No pick before a store is known');
  if (process.env.TAPWISE_SCREENSHOT) {
    await mkdir(dirname(process.env.TAPWISE_SCREENSHOT), { recursive: true });
    await page.screenshot({ path: process.env.TAPWISE_SCREENSHOT.replace('.png', '-consent.png') });
  }
  await page.getByRole('button', { name: 'Look up online' }).click();
  await page.getByRole('heading', { name: 'Synthetic Market', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Amex EveryDay', exact: true }).waitFor();
  assert.equal(requests.length, 1, 'One request identifies the store');
  const [request] = requests;
  assert.equal(request.method, 'POST');
  assert.ok(request.url.startsWith('https://overpass-api.de/api/interpreter'), 'The request goes to the one named provider');
  const sent = new URLSearchParams(request.data);
  assert.deepEqual([...sent.keys()], ['data'], 'Only the query travels with the request');
  assert.ok(sent.get('data').includes('around:200,40.00000,-100.00000'), 'Coordinates are rounded to about one meter');
  assert.ok(!request.url.includes('-100'), 'The position is not in the URL');
  await page.getByText('You are here · OpenStreetMap').waitFor();
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('40.0')), false, 'No position is written to local storage');

  for (const width of [375, 430]) {
    await page.setViewportSize({ width, height: 812 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Fits at ${width}px with large text`);
    await page.getByRole('button', { name: 'Not this store?' }).focus();
    assert.equal(await page.locator(':focus').textContent(), 'Not this store?', `Focus reaches the correction at ${width}px`);
  }
  if (process.env.TAPWISE_SCREENSHOT) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; window.scrollTo(0, 0); });
    await page.screenshot({ path: process.env.TAPWISE_SCREENSHOT });
  }

  // Remembering is the only way a location reaches shopper data, and it answers offline afterwards.
  await page.getByRole('button', { name: 'Remember this store here' }).click();
  await page.getByText('Remembered place').waitFor();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  await context.setOffline(true);
  await page.goto(`${index}#checkout`);
  await page.reload();
  await page.getByRole('heading', { name: 'Amex EveryDay', exact: true }).waitFor();
  await page.getByText('Offline · Check offer terms before paying.').waitFor();
  assert.equal(requests.length, 1, 'A remembered place needs no lookup');
  await context.setOffline(false);

  // An unfamiliar, ambiguous position asks first.
  await context.setGeolocation({ ...spot(2000, 0), accuracy: 10 });
  answer = [HOST, PHARMACY];
  await page.goto(`${index}#checkout`);
  await page.reload();
  await page.getByRole('heading', { name: 'Which store are you in?' }).waitFor();
  assert.equal(await page.locator('.checkout-pick').count(), 0, 'No pick while the store is ambiguous');
  await page.getByRole('button', { name: /CVS Pharmacy/ }).click();
  await page.getByRole('heading', { name: 'CVS Pharmacy (inside Target)', exact: true }).waitFor();
  assert.equal(requests.length, 2);
  const category = page.getByLabel('Store category');
  assert.equal(await category.inputValue(), '', 'A sub-store keeps its category unconfirmed');
  if (process.env.TAPWISE_SCREENSHOT) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: process.env.TAPWISE_SCREENSHOT.replace('.png', '-chosen.png') });
  }
  await category.selectOption('grocery');
  await page.getByRole('heading', { name: 'Amex EveryDay', exact: true }).waitFor();
  assert.equal(await page.getByText('Confirm the store category to check for higher earnings.').count(), 0, 'A confirmed category clears the caution');
  assert.deepEqual(errors, [], 'No uncaught errors in the built app');
  await context.close();

  // Not located: a denied permission leaves manual search and sends nothing.
  const denied = await newContext(false, 430);
  const other = await denied.newPage();
  const before = requests.length;
  await setup(other);
  await other.getByRole('link', { name: 'Checkout' }).click();
  await other.getByRole('button', { name: 'Use my location' }).waitFor();
  await other.getByText('Location is off for TapWise').waitFor();
  await other.getByRole('button', { name: 'Choose a store' }).click();
  await other.getByLabel('Store, brand or category').fill('dining');
  await other.getByRole('button', { name: /^Dining/ }).click();
  await other.getByRole('heading', { name: 'Amex EveryDay', exact: true }).waitFor();
  await other.getByText('Chosen by you').waitFor();
  assert.equal(requests.length, before, 'Manual search needs no lookup');
  assert.equal(await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'Fits at 430px');
  await denied.close();
  console.log('Built app passed automatic detection: consent, one lookup, match, correction, category confirmation, remembered offline, ambiguity, denied permission.');
} finally {
  try { await browser?.close(); } finally { await new Promise(ok => server.close(ok)); }
}
