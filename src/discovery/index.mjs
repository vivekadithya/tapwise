const endpoint = 'https://data.offer.love/v1/search';
const issuerPattern = /^(amex|american express|chase|citi|wells fargo)(\b|$)/i;
const ttl = 6 * 60 * 60 * 1000;
const cache = new Map();
const slug = value => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');

function normalize(payload, merchant) {
  if (!payload || !Array.isArray(payload.results)) throw new TypeError('Invalid offers response');
  const results = new Map();
  for (const row of payload.results) {
    if (typeof row?.offerId !== 'string' || typeof row.merchantName !== 'string'
      || typeof row.bank !== 'string' || typeof row.title !== 'string' || !issuerPattern.test(row.bank)) continue;
    if (slug(row.merchantName) !== slug(merchant) && (typeof row.domainSld !== 'string' || slug(row.domainSld) !== slug(merchant))) continue;
    results.set(row.offerId, {
      sourceOfferId: row.offerId, merchant: row.merchantName,
      issuer: row.bank, title: row.title, expiresAt: typeof row.expiresAt === 'string' ? row.expiresAt : null,
      evidence: { kind: 'public' },
    });
  }
  return { candidates: [...results.values()], partial: payload.results.length >= (payload.per_page || 10)
    || Number(payload.total) > payload.results.length };
}

/** Read public leads only. Browser-blocked or stale results retain an issuer-confirmation path. */
export async function discover(merchant, signal, { fetcher = globalThis.fetch, clock = Date.now, memory = cache } = {}) {
  const name = String(merchant ?? '').trim();
  if (name.length < 2 || name.length > 100) throw new RangeError('Enter a public merchant name.');
  const key = slug(name);
  if (!key) throw new RangeError('Enter a public merchant name.');
  const fallback = 'https://offer.love/?search=' + encodeURIComponent(name);
  const now = clock();
  const existing = memory.get(key);
  if (signal?.aborted) throw signal.reason;
  if (existing && now - existing.time < ttl) return structuredClone(existing.value);

  const bounded = AbortSignal.timeout(6000);
  const requestSignal = signal ? AbortSignal.any([signal, bounded]) : bounded;
  try {
    const response = await fetcher(endpoint + '?q=' + encodeURIComponent(name), {
      credentials: 'omit', signal: requestSignal, referrerPolicy: 'no-referrer',
    });
    if (!response.ok) {
      const reason = response.status === 429 ? 'rate-limited' : 'unavailable';
      return existing ? { ...structuredClone(existing.value), status: 'stale', reason }
        : { candidates: [], status: reason, partial: true, checkedAt: null, fallback };
    }
    const data = normalize(await response.json(), name);
    const value = { ...data, status: 'ready', checkedAt: new Date(now).toISOString(), fallback };
    if (memory.size >= 50) memory.delete(memory.keys().next().value);
    memory.set(key, { value, time: now });
    return structuredClone(value);
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? error;
    const reason = bounded.aborted ? 'timeout' : 'unavailable';
    return existing ? { ...structuredClone(existing.value), status: 'stale', reason }
      : { candidates: [], status: reason, partial: true, checkedAt: null, fallback };
  }
}
