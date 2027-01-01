/**
 * Public in-store offer leads at checkout.
 *
 * The app reads one same-origin JSON file. It carries merchant names and advertised rates only, and it
 * is never written by the app. A lead may add one line and one link. It never changes the card pick,
 * the confirmed rewards or the selected payment method.
 */

/** Rakuten's public in-store directory, where the shopper verifies a location and activates. */
export const directory = 'https://www.rakuten.com/in-store';
/** A snapshot older than this is stale and shows nothing. The daily job leaves margin for one missed day. */
export const maxAge = 26 * 60 * 60 * 1000;
export const limits = Object.freeze({ bytes: 256 * 1024, offers: 2000, timeoutMs: 6000 });
/** Where the static build serves the snapshot, relative to this module. */
export const feedUrl = new URL('../../rakuten-offers.json', import.meta.url);

const RATE = /^(?:\d{1,3}(?:\.\d{1,2})?%|\$\d{1,4}(?:\.\d{2})?)$/;
const COVERAGE = new Set(['partial', 'synthetic']);
const SNAPSHOT_KEYS = 'checkedAt,coverage,offers,version';
const UNLABELLED_KEYS = 'checkedAt,offers,version';
const OFFER_KEYS = 'merchant,rate';
const fail = reason => ({ ok: false, reason, snapshot: null });

/** One merchant name as a comparable key. Store numbers are dropped, so a branch matches its chain. */
export function merchantKey(name) {
  if (typeof name !== 'string') return '';
  return name.normalize('NFKD')
    .replace(/\b(?:store|branch|location|no\.)\s*#?\s*\d+(?=\s|$)/gi, ' ')
    .replace(/#\s*\d+/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 120);
}

/**
 * Check a public snapshot and return a clean copy with only its permitted fields.
 * `reason` is one of: missing, malformed, unsupported, future, stale. Freshness is checked
 * only when `now` is supplied. Anything outside the documented shape fails the whole file.
 * A missing coverage label counts as partial, which is the cautious reading.
 */
export function readSnapshot(input, now) {
  if (input == null) return fail('missing');
  if (typeof input !== 'object' || Array.isArray(input)) return fail('malformed');
  const shape = Object.keys(input).sort().join();
  if (shape !== SNAPSHOT_KEYS && shape !== UNLABELLED_KEYS) return fail('malformed');
  if (input.version !== 1) return fail('unsupported');
  const coverage = input.coverage === undefined ? 'partial' : input.coverage;
  if (!COVERAGE.has(coverage)) return fail('malformed');
  const checkedAt = Date.parse(input.checkedAt);
  if (!Number.isFinite(checkedAt) || !Array.isArray(input.offers) || input.offers.length > limits.offers) return fail('malformed');
  const offers = [];
  for (const offer of input.offers) {
    if (!offer || typeof offer !== 'object' || Array.isArray(offer) || Object.keys(offer).sort().join() !== OFFER_KEYS) return fail('malformed');
    if (typeof offer.merchant !== 'string' || !offer.merchant.trim() || offer.merchant.length > 120) return fail('malformed');
    if (typeof offer.rate !== 'string' || !RATE.test(offer.rate)) return fail('malformed');
    offers.push({ merchant: offer.merchant.trim(), rate: offer.rate });
  }
  if (now !== undefined) {
    const at = Date.parse(now);
    if (!Number.isFinite(at)) return fail('malformed');
    if (at < checkedAt) return fail('future');
    if (at - checkedAt >= maxAge) return fail('stale');
  }
  return { ok: true, reason: null, snapshot: { version: 1, coverage, checkedAt: input.checkedAt, offers } };
}

/**
 * The one advertised rate that matches this store, or null.
 * A match needs an exact merchant name. A category, a sub-store inside another merchant, two different
 * rates for one merchant, a stale or malformed file, or any doubt gives null, so the card pick stands alone.
 * `demo` is true for a synthetic snapshot, which exists only to test delivery.
 */
export function findRakutenOffer(snapshot, store, now) {
  const read = readSnapshot(snapshot, now);
  if (!read.ok) return null;
  if (typeof store?.merchantId !== 'string' || typeof store?.label !== 'string') return null;
  if (store.merchantId.startsWith('category-') || store.label.includes(' (inside ')) return null;
  const keys = new Set([merchantKey(store.merchantId), merchantKey(store.label)].filter(Boolean));
  if (keys.has('cvs')) keys.add('cvspharmacy');
  if (keys.has('cvspharmacy')) keys.add('cvs');
  const rates = new Set(read.snapshot.offers.filter(offer => keys.has(merchantKey(offer.merchant))).map(offer => offer.rate));
  if (rates.size !== 1) return null;
  return { rate: rates.values().next().value, checkedAt: read.snapshot.checkedAt, coverage: read.snapshot.coverage,
    demo: read.snapshot.coverage === 'synthetic' };
}

/**
 * Fetch the snapshot. A plain same-origin GET with no cookies, no redirect and no caching. Every failure,
 * including a file that is absent, oversized, slow or unreadable, resolves to null.
 */
export async function loadRakutenOffers({ fetcher = globalThis.fetch, url = feedUrl, timeoutMs = limits.timeoutMs } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(url.href, { cache: 'no-store', credentials: 'omit', redirect: 'error', signal: controller.signal });
    if (!response.ok) return null;
    const length = Number(response.headers?.get?.('content-length'));
    if (Number.isFinite(length) && length > limits.bytes) return null;
    const text = await response.text();
    if (text.length > limits.bytes) return null;
    return JSON.parse(text);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
