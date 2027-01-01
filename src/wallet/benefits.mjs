// Keep the short highlights and full earning list tied to the same active rules as checkout.
const categories = {
  restaurant: 'dining', travel: 'travel', gas: 'gas', grocery: 'supermarkets',
  'ev-charging': 'EV charging', transit: 'transit', streaming: 'streaming',
  'phone-plan': 'phone plans', 'vacation-rental': 'vacation rentals',
  warehouse: 'warehouse', general: 'other purchases',
};
const merchants = { costco: 'Costco', marriott: 'Marriott' };
const money = cents => '$' + (cents / 100).toLocaleString('en-US');

export function benefits(rules) {
  const groups = new Map();
  for (const rule of rules) {
    if (rule.condition || rule.excludedChannels.includes('inStore')) continue;
    const { category, merchantId } = rule.scope;
    const name = merchants[merchantId] ?? merchantId;
    const label = name ? name + (category === 'gas' ? ' gas' : '') : categories[category] ?? category;
    const rate = rule.rate.numerator / rule.rate.denominator;
    const key = [rate, rule.cap?.groupId].join('|');
    if (!groups.has(key)) groups.set(key, { rate, cap: rule.cap, labels: [], unit: rule.currency === 'cashback-cents' ? '%' : '×' });
    groups.get(key).labels.push(label);
  }
  const sorted = [...groups.values()].sort((a,b) => b.rate - a.rate);
  const featured = sorted[0];
  const highlight = featured
    ? (featured.cap ? 'Up to ' : '') + featured.rate + featured.unit + ' ' + featured.labels.slice(0, 2).join(' & ')
    : 'No active rates';
  const lines = sorted.map(({rate, unit, labels, cap}) =>
    rate + unit + ' ' + labels.join(', ') + (cap ? ' · first ' + money(cap.limitCents) + (labels.length > 1 ? ' combined' : '') : ''));
  const cycle = rules.find(r => r.condition?.type === 'cyclePurchaseCount')?.condition;
  if (cycle) lines.push('Cycle bonus after ' + cycle.minimum + ' qualifying purchases.');
  if (sorted.some(g => g.cap)) lines.push('Capped bonuses count only when you enter remaining spend below.');
  return { highlight, lines };
}
