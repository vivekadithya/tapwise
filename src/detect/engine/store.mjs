import { validateRecord } from '../../contracts/index.mjs';

/** Display name for a candidate: its own name, plus its host when it sits inside another merchant. */
export function placeLabel(candidate) {
  if (!candidate) return '';
  if (candidate.kind === 'remembered') return candidate.store.label;
  return candidate.nestedIn ? `${candidate.label} (inside ${candidate.nestedIn.label})` : candidate.label;
}

/**
 * The Store record a candidate stands for. A remembered place is its saved record.
 * A detected place becomes a transient record with a stable ID, no address and no coordinates.
 * A sub-store inside another merchant uses the host's merchant, payment limits and category,
 * because the host processes the payment.
 */
export function toStore(candidate) {
  if (!candidate) throw new TypeError('A candidate is required.');
  if (candidate.kind === 'remembered') return candidate.store;
  const source = candidate.nestedIn ?? candidate;
  return validateRecord('Store', {
    version: 1,
    storeId: candidate.key,
    merchantId: source.merchantId,
    label: placeLabel(candidate),
    category: source.category ?? null,
    confidence: source.categoryConfirmed === true ? 'confirmed' : 'unknown',
    acceptedMethods: source.methods ?? null,
    acceptedNetworks: source.networks ?? null,
    address: null,
    coordinates: null,
    nested: Boolean(candidate.nestedIn),
  });
}
