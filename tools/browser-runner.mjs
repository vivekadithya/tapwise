import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { serve } from './server.mjs';

async function browserTests() {
  const modules = [];
  for (const task of (await readdir('tests', { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!task.isDirectory() || !/^T\d{2}$/.test(task.name)) continue;
    const path = `tests/${task.name}`;
    for (const name of (await readdir(path)).sort()) {
      if (/^browser-[a-z0-9-]+\.mjs$/.test(name)) modules.push(`/${path}/${name}`);
    }
  }
  return modules;
}

async function runFixture(browser, origin, module) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  try {
    await context.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort('blockedbyclient'));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${origin}/tools/fixture-host.html?module=${encodeURIComponent(module)}`);
    await page.waitForFunction(() => window.fixtureResult !== undefined, null, { timeout: 10000 });
    const result = await page.evaluate(() => window.fixtureResult);
    if (errors.length || result !== 'ok') throw new Error(`${module}: ${JSON.stringify({ result, errors })}`);
    console.log(`Browser module passed: ${module} at 375px; external requests blocked`);
  } finally {
    await context.close();
  }
}

const modules = process.argv.length > 2 ? process.argv.slice(2) : await browserTests();
if (modules.length === 0) throw new Error('No browser test modules found');
const server = await serve(resolve('.'));
let browser;
try {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  browser = await chromium.launch({ headless: true, executablePath });
  for (const module of modules) await runFixture(browser, server.url, module);
} finally {
  try {
    await browser?.close();
  } finally {
    await server.close();
  }
}
