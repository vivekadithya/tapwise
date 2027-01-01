import {open, readFile, rename, unlink, realpath} from 'node:fs/promises';
import {dirname, resolve, relative} from 'node:path';
import {randomUUID} from 'node:crypto';
import {emptyState} from './core.mjs';

// Single-process or cooperating-process writers use an exclusive lock and atomic rename.
// The directory must already exist outside the project; stale locks require manual review/removal.
export async function privateFileStore(file, projectRoot) {
  const parent = await realpath(dirname(resolve(file)));
  const root = await realpath(projectRoot);
  const rel = relative(root, parent);
  if (rel === '' || (!rel.startsWith('..' + '/') && rel !== '..')) throw new Error('Private store must be outside project');
  const target = resolve(parent, resolve(file).split('/').pop());
  return {
    async read() { try { return JSON.parse(await readFile(target, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return emptyState(); throw e; } },
    async update(fn) {
      const lock = target + '.lock';
      const handle = await open(lock, 'wx', 0o600);
      let tmp;
      try {
        const state = await this.read();
        const draft = structuredClone(state);
        const outcome = await fn(draft);
        if (outcome.commit) {
          tmp = target + '.' + randomUUID() + '.tmp';
          const out = await open(tmp, 'wx', 0o600);
          try { await out.writeFile(JSON.stringify(draft)); await out.sync(); } finally { await out.close(); }
          await rename(tmp, target); tmp = undefined;
          const directory = await open(parent, 'r');
          try { await directory.sync(); } finally { await directory.close(); }
        }
        return outcome.result;
      } finally { await handle.close(); await unlink(lock); if (tmp) await unlink(tmp).catch(() => {}); }
    }
  };
}
