import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { serve } from '../../tools/server.mjs';

if (!process.argv[2]) throw new Error('Pass the static build directory.');
const manifest = JSON.parse(await readFile(join(process.argv[2], 'asset-manifest.json'), 'utf8'));
assert.deepEqual(manifest.assets.filter(path => path.startsWith('src/transaction-sync/')),
  ['src/transaction-sync/core.mjs'], 'The browser bundle contains no private store or provider adapter');
const site = await serve(process.argv[2]);
let browser;
let exportDir;
try {
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await context.route('**/*', route => new URL(route.request().url()).origin === site.url
    ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto(site.url);
  await page.getByRole('button', { name: 'Marriott Bonvoy Boundless' }).click();
  await page.getByRole('button', { name: 'Continue with 1 card' }).click();
  await page.getByRole('link', { name: 'More' }).click();
  await page.getByRole('link', { name: 'Monthly rewards' }).click();
  await page.getByRole('heading', { name: 'Monthly rewards', exact: true }).waitFor();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const cardId = await page.evaluate(async () => {
    const { openStore } = await import('/src/storage/index.mjs');
    const store = await openStore();
    try {
      return (await store.read('shopper-1')).state.profile.cards[0].cardId;
    } finally {
      store.close();
    }
  });
  exportDir = await mkdtemp(join(tmpdir(), 'tapwise-monthly-smoke-'));
  const file = join(exportDir, 'synthetic-transactions.json');
  execFileSync(process.execPath, [
    'jobs/transactions/demo.mjs', join(exportDir, 'state.json'), file,
    'shopper-1', cardId, '2026-12-31',
  ]);
  await context.setOffline(true);
  await page.locator('.monthly-rewards input[type="file"]').setInputFiles(file);
  await page.getByText('Snapshot loaded locally.', { exact: true }).waitFor();
  await page.getByLabel('Month', { exact: true }).fill('2026-12');
  await page.getByRole('button', { name: 'Calculate', exact: true }).click();
  await page.getByRole('heading', { name: 'Estimated base earnings', exact: true }).waitFor();
  assert.match(await page.locator('.monthly-rewards').innerText(), /50(?:\/1)? points/i);
  await page.getByRole('button', { name: 'Try synthetic demo', exact: true }).click();
  await page.getByRole('heading', { name: 'Synthetic demo: estimated base earnings', exact: true }).waitFor();
  assert.match(await page.locator('.monthly-rewards').innerText(), /200 points/i);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (process.env.TAPWISE_MONTHLY_SCREENSHOT) {
    await page.screenshot({ path: process.env.TAPWISE_MONTHLY_SCREENSHOT, fullPage: true });
  }
  console.log('Built app opened Monthly rewards through More and calculated both a local import and the synthetic demo offline.');
} finally {
  await browser?.close();
  await site.close();
  if (exportDir) await rm(exportDir, { recursive: true, force: true });
}
