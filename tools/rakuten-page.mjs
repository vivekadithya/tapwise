/**
 * Read Rakuten's public in-store directory in one fresh, anonymous browser session.
 *
 * This is the local Firebat experiment. Rakuten's terms restrict automated access, so it runs at most
 * once a day from this host and its output never enters source control or the public build. It sends no
 * login information, uses no stored state, and allows only plain GET requests to Rakuten's own origins.
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

export const directory = 'https://www.rakuten.com/in-store';
const origins = new Set(['https://www.rakuten.com', 'https://static.rakuten.com']);
/** The page adds one batch of offers per click. Fifteen is far beyond today's three. */
export const maxBatches = 15;
const TILE = '[data-testid="offer_tile"]';
const MORE = 'section:has([data-testid="offer_tile"]) + div';

/** True only for a plain GET to Rakuten's own origins. Nothing else leaves the browser. */
export function allowed(request) {
  try {
    return request.method() === 'GET' && origins.has(new URL(request.url()).origin);
  } catch {
    return false;
  }
}

/**
 * Load the first batch of offer tiles, then each further batch behind See More.
 * Returns {html, tiles, batches, paginationFailed}. When a batch fails to load, the scan stops and
 * keeps what it has, so a slow or changed page yields partial coverage instead of an error.
 */
export async function readDirectory(page) {
  await page.goto(directory, { waitUntil: 'load', timeout: 35000 });
  const tiles = page.locator(TILE);
  await tiles.first().waitFor({ timeout: 10000 });
  const more = page.locator(MORE).getByRole('button', { name: 'See More', exact: true });
  let batches = 0;
  let paginationFailed = false;
  for (let attempt = 0; attempt < maxBatches; attempt++) {
    if (!await more.isVisible()) break;
    const previous = await tiles.count();
    try {
      await more.click({ timeout: 8000 });
      await page.waitForFunction(count => document.querySelectorAll('[data-testid="offer_tile"]').length > count, previous, { timeout: 8000 });
      batches += 1;
    } catch (error) {
      console.error('Could not load another offer batch:', error.name);
      paginationFailed = true;
      break;
    }
  }
  return { html: await page.content(), tiles: await tiles.count(), batches, paginationFailed };
}

/** One browser, one context and one page per scan. The context is discarded afterwards. */
export async function scan({ launch = () => chromium.launch() } = {}) {
  const browser = await launch();
  try {
    const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false });
    await context.route('**/*', route => (allowed(route.request()) ? route.continue() : route.abort()));
    return await readDirectory(await context.newPage());
  } finally {
    await browser.close();
  }
}

// Runs only when started as a command, as the daily job does. Importing the module for tests starts nothing.
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const result = await scan();
  console.error(`Public catalogue tiles: ${result.tiles} after ${result.batches} further batch(es)` +
    (result.paginationFailed ? '. Pagination stopped early.' : '.'));
  process.stdout.write(result.html);
  if (result.tiles === 0) process.exitCode = 1;
}
