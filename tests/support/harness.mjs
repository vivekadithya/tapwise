/** Deterministic clock; no implicit system clock in calculations. */
export function makeClock(initial = '2026-12-01T08:00:00Z') {
 let ms = Date.parse(initial); if (!Number.isFinite(ms)) throw new TypeError('Invalid clock instant');
 return { now: () => new Date(ms).toISOString(), set: value => { const next = Date.parse(value); if (!Number.isFinite(next)) throw new TypeError('Invalid clock instant'); ms = next; }, advance: amount => { if (!Number.isFinite(amount)) throw new TypeError('Invalid duration'); ms += amount; } };
}
/** A deterministic adapter that makes accidental network access fail. */
export function makeOfflineAdapter() { return { online: false, fetch: async () => { throw new TypeError('Offline'); } }; }
/** Mount a screen in a fresh element and dispose it without touching other screens. */
export function mountScreen(document, mount, services = {}) {
 const root = document.createElement('div'); document.body.append(root);
 const dispose = mount(root, services);
 if (typeof dispose !== 'function') { root.remove(); throw new TypeError('mount must return dispose'); }
 return { root, dispose() { try { dispose(); } finally { root.remove(); } } };
}
