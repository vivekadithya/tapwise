import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const builds = process.argv.slice(2);
if (builds.length !== 2) throw new Error('Pass two static build directories with distinct build IDs.');
const manifests = await Promise.all(builds.map(dir => readFile(resolve(dir, 'asset-manifest.json'), 'utf8').then(JSON.parse)));
assert.notEqual(manifests[0].buildId, manifests[1].buildId);
let build = 0;
let broken = false;
const mime = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.json':'application/json', '.webmanifest':'application/manifest+json', '.png':'image/png', '.svg':'image/svg+xml' };
const server = createServer(async (req, res) => {
  try {
    const name = new URL(req.url, 'http://localhost').pathname.replace(/^\/tapwise\//, '');
    const dir = resolve(builds[build]);
    const path = resolve(dir, name || 'index.html');
    if (!path.startsWith(dir + sep) || (broken && name === 'icon.svg')) throw new Error('missing');
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': mime[extname(path)] ?? 'text/plain', 'cache-control': 'no-store' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
let browser;
try {
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const page = await context.newPage();
  const index = `http://127.0.0.1:${server.address().port}/tapwise/index.html`;
  await page.goto(index);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await page.getByRole('button', { name: 'Amex EveryDay' }).click();
  await page.getByText('Card details & preferences').click();
  await page.getByLabel('Shopper label').fill('Demo shopper');
  await page.getByLabel('Hide card details in arrival reminders').uncheck();
  await page.getByText('Point values (cents per point)', { exact: true }).click();
  await page.getByLabel('Membership Rewards').fill('1.8');
  await page.getByRole('button', { name: 'Continue with 1 card' }).click();
  await page.getByRole('button', { name: 'Use my location' }).waitFor();
  await page.getByRole('link', { name: 'More' }).click();
  await page.getByRole('link', { name: 'Saved stores' }).click();
  await page.getByRole('button', { name: 'Add store' }).click();
  await page.getByLabel('Branch name').fill('CVS');
  await page.getByLabel('Merchant name or ID').fill('cvs');
  await page.getByRole('button', { name: 'Save store' }).click();
  await page.getByText('Store saved.').waitFor();
  await page.getByRole('button', { name: 'CVS', exact: true }).click();
  await page.getByRole('heading', { name: 'Amex EveryDay' }).waitFor();
  await page.getByText('Enter purchase amount').click();
  await page.getByLabel('Eligible subtotal').fill('50');
  await page.getByRole('button', { name: 'Update' }).click();
  assert.equal(await page.locator('.checkout-estimate strong').textContent(), '$0.90');
  if (process.env.TAPWISE_SCREENSHOT) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: process.env.TAPWISE_SCREENSHOT });
  }
  await page.getByRole('link', { name: 'More' }).click();
  await page.getByRole('link', { name: 'Arrival alerts' }).click();
  const unloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export arrival file' }).click();
  const download = await unloaded;
  const file = JSON.parse(await readFile(await download.path(), 'utf8'));
  assert.equal(Object.values(file.stores)[0].base.card, 'Amex EveryDay');
  await page.getByRole('button', { name: 'I replaced the file' }).click();
  await page.getByText('File replacement confirmed.').waitFor();
  await context.setOffline(true);
  await page.goto(index + '#checkout');
  await page.reload();
  await page.getByRole('heading', { name: 'Amex EveryDay' }).waitFor();
  await page.getByText('Offline · Check offer terms before paying.').waitFor();
  await context.setOffline(false);

  await page.getByRole('link', { name: 'More' }).click();
  for (const width of [375, 430]) {
    await page.setViewportSize({ width, height: 812 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.getByRole('link', { name: 'Saved stores' }).focus();
    assert.equal(await page.locator(':focus').textContent(), 'Saved stores');
  }

  const cacheId = id => page.evaluate(async id => (await caches.keys()).some(key => key.endsWith(id)), id);
  assert.equal(await cacheId(manifests[0].buildId), true);
  build = 1;
  broken = true;
  const failed = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const outcome = new Promise(resolve => {
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'redundant') resolve(true);
          if (installing.state === 'activated') resolve(false);
        });
      }, { once: true });
      setTimeout(() => resolve(false), 3000);
    });
    await registration.update();
    return outcome;
  });
  assert.equal(failed, true);
  assert.equal(await cacheId(manifests[0].buildId), true);
  assert.equal(await cacheId(manifests[1].buildId), false);
  broken = false;
  await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
  await page.waitForFunction(async id => (await caches.keys()).some(key => key.endsWith(id)), manifests[1].buildId);
  await page.waitForFunction(async id => !(await caches.keys()).some(key => key.endsWith(id)), manifests[0].buildId);
  console.log('Built subpath app passed setup, checkout, export, offline relaunch, large text, focus and service worker recovery.');
} finally { try { await browser?.close(); } finally { await new Promise(ok => server.close(ok)); } }
