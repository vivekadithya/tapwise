import { fixture } from '/src/contracts/fixtures.mjs';
export async function run(root) {
 root.textContent = fixture('Store').label;
 if (root.textContent !== 'CVS') throw new Error('fixture failed');
 let blocked = false;
 try { await fetch('https://example.com/'); } catch { blocked = true; }
 if (!blocked) throw new Error('External request was not blocked');
}
