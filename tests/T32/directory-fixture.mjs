/**
 * Test preload for tests/T32/app.mjs. It is loaded with `--import` only by that check.
 * Inside the real scanner entry it answers Rakuten's directory from a synthetic page, so the cron command
 * line can be exercised in a real browser. Production code has no test hook.
 *
 * The directory URL can never reach the network from inside this harness:
 * 1. Every route handler the scanner registers is wrapped. The directory URL is answered from the fixture
 *    before the scanner's own policy can continue it.
 * 2. A handler of our own answers the same URL first in the chain.
 * 3. The check starts the process with no browser path. It is restored here, before Playwright is loaded,
 *    so a harness that is not active cannot launch a browser at all.
 * The check then requires the fixture's content in the result, so a real page would fail the check.
 */
import { readFileSync } from 'node:fs';

process.env.PLAYWRIGHT_BROWSERS_PATH = process.env.TAPWISE_FIXTURE_BROWSERS_PATH;
const { chromium } = await import('playwright');

const DIRECTORY = 'https://www.rakuten.com/in-store';
const html = readFileSync(process.env.TAPWISE_DIRECTORY_FIXTURE_HTML, 'utf8');
const answer = route => route.fulfill({ status: 200, contentType: 'text/html', body: html });
const launch = chromium.launch.bind(chromium);
chromium.launch = async options => {
  const browser = await launch(options);
  return {
    async newContext(contextOptions) {
      const context = await browser.newContext(contextOptions);
      const route = context.route.bind(context);
      context.route = (pattern, handler) => route(pattern, routeRequest => (routeRequest.request().url() === DIRECTORY
        ? answer(routeRequest)
        : handler(routeRequest)));
      await route('**/*', routeRequest => (routeRequest.request().url() === DIRECTORY ? answer(routeRequest) : routeRequest.fallback()));
      return context;
    },
    close: () => browser.close(),
  };
};
