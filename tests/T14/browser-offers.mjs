import { mount } from '../../src/offers-ui/index.mjs';
import { catalog } from '../../src/catalog/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';
import { openStore } from '../../src/storage/index.mjs';

function click(root, name) {
  const result = [...root.querySelectorAll('button')].find(node => node.textContent === name);
  if (!result) throw new Error('Missing button: ' + name);
  result.click();
}

async function waitText(root, value) {
  for (let n = 0; n < 100; n++) {
    if (root.textContent.includes(value)) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('Missing text: ' + value);
}

export async function run(root) {
  const repository = await openStore({ name: 'offer-ui' });
  const shopperId = 'shopper-demo';
  try {
    const { state, revision } = await repository.read(shopperId);
    state.profile = fixture('Profile', { cards: [fixture('Card', { productId: 'amex-everyday' })] });
    state.stores.push(fixture('Store', { label: 'CVS', merchantId: 'cvs' }));
    await repository.change(shopperId, revision, state);
    const dispose = mount(root, { repository, shopperId, catalog,
      clock: { now: () => '2026-12-31T08:00:00Z' },
      adapters: { discover: async () => ({ status: 'ready', candidates: [
        { issuer: 'Amex', title: 'Synthetic public lead' },
      ], fallback: 'https://offer.love/', partial: true }) },
    });
    await waitText(root, 'No saved offers.');
    const fields = name => [...root.querySelectorAll('label')].find(node => node.textContent.startsWith(name)).querySelector('input,select');
    click(root, 'Add offer');
    fields('Source').value = 'rakuten';
    fields('Source').dispatchEvent(new Event('change'));
    if (!root.querySelector('a[href="https://www.rakuten.com/in-store"]')) throw new Error('Missing Rakuten checklist link.');
    fields('Reward value').value = '5';
    fields('Last eligible calendar day').value = '2027-01-03';
    fields('Minimum spend').value = '0';
    fields('Remaining uses').value = '1';
    fields('Purchase channel').value = 'inStore';
    fields('Payment method').value = 'physical';
    root.querySelector('form').requestSubmit();
    await waitText(root, 'Offer saved.');
    let stored = (await repository.read(shopperId)).state.offers[0];
    if (stored.activation !== 'unconfirmed') throw new Error('Offer should require activation.');
    click(root, 'Edit');
    fields('I activated').checked = true;
    fields('This card is linked').checked = true;
    fields('I checked eligibility').checked = true;
    root.querySelector('form').requestSubmit();
    await waitText(root, 'Offer saved.');
    for (let tries = 0; tries < 100; tries++) {
      stored = (await repository.read(shopperId)).state.offers[0];
      if (stored.activation === 'confirmed') break;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    if (stored.linkedCard !== 'confirmed') throw new Error('Local confirmation failed.');
    click(root, 'Find public offers');
    await waitText(root, 'Synthetic public lead');
    if ((await repository.read(shopperId)).state.offers.length !== 1) throw new Error('Public lookup must not save an offer.');
    dispose();
  } finally { await repository.deleteAll(); }
}
