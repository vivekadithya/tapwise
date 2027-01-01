import { mount as mountHistory } from '../../src/history/index.mjs';
import { catalog } from '../../src/catalog/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';
import { toStore, identify } from '../../src/detect/engine/index.mjs';
import { evaluateCheckout, startCore } from '../../src/integration/core/index.mjs';
import { registerRewards } from '../../src/integration/rewards/index.mjs';
import { openStore } from '../../src/storage/index.mjs';

function check(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitFor(find) {
  for (let i = 0; i < 100; i++) {
    const result = find();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('Expected browser state was not reached.');
}

export async function run(root) {
  const repository = await openStore({ name: 'detected-merchant-offer' });
  const shopperId = 'shopper-1';
  const clock = { now: () => '2026-12-31T08:00:00Z' };
  const place = { key: 'node-9', name: 'CVS Pharmacy',
    point: { latitude: 0, longitude: 0 }, types: { amenity: 'pharmacy' } };
  const store = toStore(identify(place));
  let dispose;
  try {
    const { state, revision } = await repository.read(shopperId);
    state.profile = fixture('Profile', { shopperId, cards: [fixture('Card', { shopperId, productId: 'amex-everyday',
      methods: ['physical'], valuations: { 'membership-rewards': 18000 } })] });
    const originalPick = evaluateCheckout(state, store, clock.now(), 5000);
    await repository.change(shopperId, revision, state);
    const preferences = new Map([['offer-fixture.lookup', 'allowed']]);
    dispose = await startCore(root, [registerRewards], { repo: repository, clock, key: 'offer-fixture',
      storage: { getItem: key => preferences.get(key) ?? null, setItem: (key, value) => preferences.set(key, value) },
      geolocation: { getCurrentPosition(resolve) { resolve({ coords: { ...place.point, accuracy: 10 }, timestamp: 0 }); } },
      lookup: async () => ({ places: [place], coverage: 300 }), online: () => true,
    });
    await waitFor(() => root.querySelector('#screen h1')?.textContent.includes('CVS Pharmacy'));
    root.querySelector('a[href="#offers"]').click();
    const field = name => [...root.querySelectorAll('label')].find(node => node.textContent.startsWith(name))?.querySelector('input,select');
    const add = await waitFor(() => [...root.querySelectorAll('button')].find(node => node.textContent === 'Add offer'));
    add.click();
    check(field('Merchant').value === 'cvs', 'Preselect the detected merchant using the checkout ID.');
    check(field('Merchant').selectedOptions[0].textContent.includes('Detected at checkout'), 'Explain why the merchant is selected.');
    check(!field('I activated').checked, 'Detection must never activate an offer.');
    field('Reward value').value = '5';
    field('Minimum spend').value = '0';
    field('Remaining uses').value = '1';
    field('Last eligible calendar day').value = '2027-01-03';
    field('Purchase channel').value = 'inStore';
    field('Payment method').value = 'physical';
    field('I activated').checked = true;
    field('I checked eligibility').checked = true;
    root.querySelector('form').requestSubmit();
    await waitFor(() => root.textContent.includes('Offer saved.'));
    const updated = await repository.read(shopperId);
    const [offer] = updated.state.offers;
    check(offer.merchantId === store.merchantId && updated.state.stores.length === 0, 'Save the offer without saving the branch.');
    const pick = evaluateCheckout(updated.state, store, clock.now(), 5000);
    check(pick.estimatedCents === originalPick.estimatedCents + 500, 'Apply the offer to the detected store pick.');
    dispose();
    // Checkout adds a store reference when the shopper starts recording payment.
    await repository.change(shopperId, updated.revision, { ...updated.state, stores: [store] });
    dispose = mountHistory(root, { repository, shopperId, clock, checkout: { store, pick, cents: 5000 }, calculators: { catalog } });
    const redemption = await waitFor(() => root.querySelector(`input[name="redeemed-${offer.id}"]`));
    check(!redemption.checked, 'The offer appears in the redemption checklist and still requires confirmation.');
  } finally {
    dispose?.();
    await repository.deleteAll();
  }
}
