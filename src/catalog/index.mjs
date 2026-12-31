import { validateRecord } from '../contracts/index.mjs';
import { cardSeeds } from './issuer-rules.mjs';

const checkedAt = '2026-12-30T00:00:00Z';

function makeRule(card, tier) {
  const {
    category,
    merchantId,
    rate,
    groupId,
    limitCents,
    reset = null,
    condition = null,
    excludedChannels = [],
    excludedMerchantIds = [],
    effectiveFrom = checkedAt,
    effectiveUntil = null,
    sourceUrl = card.sourceUrl,
  } = tier;
  return validateRecord('Rule', {
    version: 1,
    productId: card.id,
    scope: merchantId ? { category, merchantId } : { category },
    currency: card.currency,
    rate: { numerator: rate, denominator: 1 },
    cap: groupId ? { groupId, limitCents } : null,
    reset,
    condition,
    excludedChannels,
    excludedMerchantIds,
    effectiveFrom,
    effectiveUntil,
    sourceUrl,
    checkedAt,
  });
}

function rulesFor(card) {
  const base = { category: 'general', rate: card.base };
  const rules = [base, ...card.tiers].map(tier => makeRule(card, tier));
  if (card.cycleBonus) {
    const { minimum, numerator, denominator, sourceUrl } = card.cycleBonus;
    rules.push(makeRule(card, {
      ...base,
      sourceUrl,
      reset: 'statement-cycle',
      condition: {
        type: 'cyclePurchaseCount',
        minimum,
        multiplier: { numerator, denominator },
      },
    }));
  }
  return rules;
}

const products = cardSeeds.map(card => ({
  productId: card.id,
  label: card.label,
  network: card.network,
  currency: card.currency,
  transferEligible: card.currency !== 'cashback-cents',
  sourceUrl: card.sourceUrl,
}));
const rules = cardSeeds.flatMap(rulesFor);

/** Verified rules published for the supplied UTC instant. */
export function catalog(asOf) {
  const at = typeof asOf === 'string' ? Date.parse(asOf) : NaN;
  if (!Number.isFinite(at) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(asOf)
    || new Date(at).toISOString().slice(0, 19) !== asOf.slice(0, 19)) {
    throw new TypeError('Catalog requires a valid UTC instant.');
  }
  return structuredClone({
    products,
    rules: rules.filter(rule => at >= Date.parse(rule.effectiveFrom)
      && (rule.effectiveUntil === null || at < Date.parse(rule.effectiveUntil))),
  });
}
