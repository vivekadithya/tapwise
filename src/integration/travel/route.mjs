import { partners } from '../../partners/index.mjs';

/** Build a directed, single-account route using only local and dated shopper evidence. */
export function routeFor(goal, account, state, now) {
  if (!account?.transferEligible || !goal?.fundingAccountId || goal.fundingAccountId !== account.cardId) return null;
  const known = partners(account.currency, account.productId, now).find(row => row.destination === goal.program);
  const balance = goal.balances.find(row => row.accountId === account.cardId);
  if (!known || !balance) return null;
  return { ...known, accountId: account.cardId, shopperId: state.shopperId, eligible: account.enabled !== false,
    sourcePoints: balance.sourcePoints, destinationPoints: balance.destinationPoints,
    checkedAt: known.checkedAt, balanceCheckedAt: balance.checkedAt,
    issuerConfirmed: goal.issuerConfirmed,
    issuerCheckedAt: goal.issuerConfirmed ? balance.checkedAt : null,
    minTransfer: goal.transferTerms?.minTransfer ?? known.increment,
    increment: goal.transferTerms?.increment ?? known.increment,
    estimatedDelayHours: goal.transferTerms?.estimatedDelayHours ?? null,
    feeCents: goal.transferTerms?.feeCents ?? null,
    valuePerPointMicros: account.valuations?.[account.currency] ?? state.profile?.valuations[account.currency] ?? null,
  };
}
