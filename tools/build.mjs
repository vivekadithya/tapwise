import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, sep } from 'node:path';

const out = process.env.TAPWISE_BUILD_DIR ? resolve(process.env.TAPWISE_BUILD_DIR) : await mkdtemp(join(tmpdir(), 'tapwise-build-'));
await mkdir(out, { recursive: true });
if ((await readdir(out)).length) throw new Error(`Build directory must be empty: ${out}`);

const syncDir = resolve('src/transaction-sync');
const browserSyncModule = join(syncDir, 'core.mjs');
for (const dir of ['public', 'src']) {
  try {
    await cp(dir, join(out, dir === 'public' ? '' : dir), {
      recursive: true,
      errorOnExist: false,
      // Only the shared snapshot validator belongs in the browser bundle.
      filter: path => !resolve(path).startsWith(syncDir + sep) || resolve(path) === browserSyncModule,
    });
  }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
for (const [from, to] of [['arrival','arrival-setup.md'], ['bonuses','bonus-setup.md']]) {
  const source = `shortcuts/${from}/README.md`;
  try { await stat(source); await cp(source, join(out, to)); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function walk(dir, prefix = '') {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) files.push(...await walk(join(dir, entry.name), name + '/'));
    else if (entry.isFile()) files.push(name);
  }
  return files;
}

const files = (await walk(out)).sort();
const digest = createHash('sha256');
for (const file of files) {
  const contents = await readFile(join(out, file));
  digest.update(`${file.length}:${file}:${contents.length}:`).update(contents);
}
const buildId = digest.digest('hex').slice(0, 24);
if (files.includes('sw.js')) {
  const path = join(out, 'sw.js');
  const worker = await readFile(path, 'utf8');
  if (!worker.includes('__TAPWISE_BUILD_ID__')) throw new Error('Missing service worker build marker');
  await writeFile(path, worker.replaceAll('__TAPWISE_BUILD_ID__', buildId));
}
const assets = files.filter(name => name !== 'sw.js');
await writeFile(join(out, 'asset-manifest.json'), JSON.stringify({ version: 1, buildId, assets }, null, 2) + '\n');
console.log(`Static build: ${out}`);
