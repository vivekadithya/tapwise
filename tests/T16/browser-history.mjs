import { fixture } from '../../src/contracts/fixtures.mjs';
import { mount } from '../../src/history/index.mjs';
import { emptyState, openStore } from '../../src/storage/index.mjs';
import { catalog } from '../../src/catalog/index.mjs';

function check(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitFor(predicate) {
  for (let trial = 0; trial < 80; trial++) {
    const result = predicate();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error('Purchase history did not update in time');
}

export async function run(root) {
  const repo = await openStore({ name: `tapwise-t16-${crypto.randomUUID()}` });
  const shopperId = 'shopper-demo';
  const now = '2026-12-30T18:00:00Z';
  const label = '<img src=x onerror=alert(1)>';
  const store = fixture('Store', { label });
  const card = fixture('Card', { productId: 'amex-everyday', counters: [{ type: 'cyclePurchaseCount',
    count: 19, confirmed: true, start: '2026-12-01T08:00:00Z', end: '2027-01-01T08:00:00Z' }] });
  const profile = fixture('Profile', { cards: [card] });
  const lookup = name => [...root.querySelectorAll('button')].find(button => button.textContent === name);
  const initial = { ...emptyState(shopperId), stores: [store], offers: [fixture('Offer')], profile };
  let dispose;
  try {
    await repo.change(shopperId, 0, initial);
    const services = { repository: repo, shopperId, clock: { now: () => now }, calculators: { catalog } };
    dispose = mount(root, services);
    await waitFor(() => lookup('Save pending Apple Pay tap'));
    root.querySelector('[name="store"]').value = store.storeId;
    root.querySelector('[name="card"]').value = card.cardId;
    root.querySelector('[name="amount"]').value = '50.00';
    lookup('Save pending Apple Pay tap').click();
    await waitFor(() => lookup('Confirm tap'));
    let { state } = await repo.read(shopperId);
    check(state.purchases.length === 1 && state.purchases[0].confirmation === 'pending', 'Expected exactly one pending tap');
    check(state.profile.cards[0].counters[0].count === 19, 'Pending tap did not change the count');
    check(state.offers[0].remainingUses === 1, 'Pending tap did not consume the offer');
    lookup('Confirm tap').click();
    root.querySelector('[name="currency"]').value = 'membership-rewards';
    root.querySelector('[name="units"]').value = '60';
    root.querySelector('[name="redeemed-offer-demo"]').click();
    const credit = root.querySelector('[name="credit-offer-demo"]');
    credit.value = '4.00';
    credit.dispatchEvent(new Event('input', { bubbles: true }));
    lookup('Confirm purchase').click();
    await waitFor(() => root.textContent.includes('Reported rewards · 60 membership-rewards'));
    ({ state } = await repo.read(shopperId));
    check(state.purchases.length === 1 && state.profile.cards[0].counters[0].count === 20, 'Manual confirmation updates one record and counter');
    check(state.offers[0].remainingUses === 0 && state.offers[0].maximumBenefitLeftCents === 100,
      'Only explicit redemption and the reported credit change offer balances');
    check(root.textContent.includes(label) && !root.querySelector('img'), 'Store name must render as text');
    check(root.scrollWidth <= innerWidth, 'Purchase history fits the phone viewport');

    dispose();
    const pick = fixture('Pick', { quoteTime: now, method: 'physical', estimatedCents: 90 });
    dispose = mount(root, { ...services, checkout: { pick, cents: 5_000, store } });
    const confirm = await waitFor(() => lookup('Confirm paid as recommended'));
    confirm.click();
    await waitFor(() => root.textContent.includes('Original estimate · $0.90'));
    ({ state } = await repo.read(shopperId));
    check(state.purchases.length === 2 && state.profile.cards[0].counters[0].count === 21, 'Checkout records one additional real purchase');
  } finally {
    dispose?.();
    await repo.deleteAll();
  }
}
