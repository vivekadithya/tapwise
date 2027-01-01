import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from '../../tools/server.mjs';

if (!process.argv[2]) throw new Error('Pass the static build directory.');
const server = await serve(process.argv[2]);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  page.setDefaultTimeout(4500);
  await page.route('**/*', route => route.request().url().startsWith(server.url) ? route.continue() : route.abort());
  const button = name => page.getByRole('button', { name, exact: true });
  const link = name => page.getByRole('link', { name, exact: true });
  const shot = async name => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' fits');
    if (process.env.TAPWISE_PREVIEWS) await page.screenshot({ path: process.env.TAPWISE_PREVIEWS + '/' + name + '.png' });
  };
  await page.goto(server.url);
  await button('Marriott Bonvoy Boundless').click();
  await button('Chase Sapphire Preferred').click();
  await shot('wallet');
  await button('Continue with 2 cards').click();
  await button('Use my location').waitFor();
  await shot('location');
  await button('Dining').click();
  await page.getByRole('heading', { name: 'Chase Sapphire Preferred' }).waitFor();
  assert.match(await page.locator('.pick-rate').textContent(), /3×/);
  await shot('dining');
  await button('Not this store?').click();
  await page.getByLabel('Store, brand or category').fill('marriott');
  await page.locator('[data-kind=brand]').first().click();
  await page.getByRole('heading', { name: 'Marriott Bonvoy Boundless' }).waitFor();
  assert.match(await page.locator('.pick-rate').textContent(), /6×/);
  await shot('hotel');
  await link('Cards').click();
  await button('Save changes').waitFor();
  assert.equal(await page.locator('.product[aria-pressed=true]').count(), 2);
  await shot('cards');
  await page.getByText('Card details & preferences').click();
  await page.locator('summary').filter({ hasText: 'Marriott Bonvoy Boundless' }).first().click();
  await page.getByText('3× dining, supermarkets, gas · first $6,000 combined').waitFor();
  for (const name of ['Travel', 'Offers', 'More']) {
    await link(name).click();
    await page.getByRole('heading', { name: name === 'Travel' ? 'Travel goals' : name, exact: true }).waitFor();
    if (name === 'Travel') await page.getByText('Where to next?').waitFor();
    if (name === 'Offers') await button('Find public offers').waitFor();
    await shot(name);
  }
  console.log('Two cards, no form fields, offline dining and hotel picks, saved card details and secondary tabs passed.');
} finally {
  await browser.close();
  await server.close();
}
