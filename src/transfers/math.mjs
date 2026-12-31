export const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
export const isWhole = value => Number.isSafeInteger(value) && value >= 0;
export const least = (a, b) => a < b ? a : b;
export const safeNumber = value => value <= maxSafe ? Number(value) : null;

function roundCents(microDollars) {
  return safeNumber((microDollars + 5_000n) / 10_000n);
}

function posted(sourcePoints, ratio, bonus) {
  const base = sourcePoints * BigInt(ratio.numerator) / BigInt(ratio.denominator);
  if (!bonus) return { base, extra: 0n, total: base };
  const promotedSource = bonus.capSourcePoints == null ? sourcePoints : least(sourcePoints, BigInt(bonus.capSourcePoints));
  const promotedBase = promotedSource * BigInt(ratio.numerator) / BigInt(ratio.denominator);
  const extraAtRate = promotedBase * BigInt(bonus.rate.numerator) / BigInt(bonus.rate.denominator);
  const extra = bonus.capBonusPoints == null ? extraAtRate : least(extraAtRate, BigInt(bonus.capBonusPoints));
  return { base, extra, total: base + extra };
}

/** First permitted source increment whose separately rounded base and bonus close the gap. */
export function minimumTransfer(gap, terms, bonus, sourceLimit) {
  const step = BigInt(terms.increment);
  const maximum = BigInt(sourceLimit) / step;
  const minimum = (BigInt(terms.minimum) + step - 1n) / step;
  const maxDestination = maximum < minimum ? 0n : posted(maximum * step, terms.ratio, bonus).total;
  if (maxDestination < gap) return { source: null, maxDestination };
  let low = minimum;
  let high = maximum;
  while (low < high) {
    const mid = (low + high) / 2n;
    if (posted(mid * step, terms.ratio, bonus).total < gap) low = mid + 1n;
    else high = mid;
  }
  const source = low * step;
  const previous = low > minimum ? (low - 1n) * step : null;
  return { source, ...posted(source, terms.ratio, bonus), previous,
    previousDestination: previous === null ? null : posted(previous, terms.ratio, bonus).total,
    maxDestination };
}

export function cashCosts({ cash, award, route, source, destinationUsed }) {
  const cashTotal = cash && isWhole(cash.amountCents) && isWhole(cash.taxesFeesCents)
    ? BigInt(cash.amountCents) + BigInt(cash.taxesFeesCents) : null;
  const awardFees = isWhole(award.taxesFeesCents) ? BigInt(award.taxesFeesCents) : null;
  const transferFee = source === 0n ? 0n : isWhole(route?.feeCents) ? BigInt(route.feeCents) : null;
  const sourceValue = source === 0n ? 0n : isWhole(route?.valuePerPointMicros)
    ? source * BigInt(route.valuePerPointMicros) : null;
  const destinationValue = destinationUsed === 0n ? 0n : isWhole(route?.destinationValuePerPointMicros)
    ? destinationUsed * BigInt(route.destinationValuePerPointMicros) : null;
  const pointsCost = sourceValue === null ? null : sourceValue + (destinationValue ?? 0n);
  const cost = awardFees === null || transferFee === null || pointsCost === null
    ? null : (awardFees + transferFee) * 10_000n + pointsCost;
  const net = cashTotal === null || cost === null ? null : cashTotal * 10_000n - cost;
  const knownFeesCostMore = cashTotal !== null && awardFees !== null && awardFees + (transferFee ?? 0n) > cashTotal;
  return {
    comparable: net !== null && safeNumber(cashTotal) !== null && roundCents(cost) !== null,
    cashBetter: (net !== null && net < 0n) || knownFeesCostMore,
    details: {
      basis: destinationValue === null ? 'incremental-transfer' : 'all-priced-points',
      cashTotalCents: cashTotal === null ? null : safeNumber(cashTotal),
      awardFeesCents: awardFees === null ? null : safeNumber(awardFees),
      transferFeeCents: transferFee === null ? null : safeNumber(transferFee),
      pointsCostCents: pointsCost === null ? null : roundCents(pointsCost),
      redemptionCostCents: cost === null ? null : roundCents(cost),
      savingsCents: net === null || net < 0n ? null : roundCents(net),
      moreExpensiveByCents: net !== null && net < 0n ? roundCents(-net) : null,
    },
  };
}
