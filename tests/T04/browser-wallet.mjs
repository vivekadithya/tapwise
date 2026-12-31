import { mount } from '../../src/wallet/index.mjs';
import { openStore } from '../../src/storage/index.mjs';
import { catalog } from '../../src/catalog/index.mjs';

async function find(root, predicate) {
  for (let n = 0; n < 80; n++) {
    const node = [...root.querySelectorAll('button,label')].find(predicate);
    if (node) return node;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('Wallet control was not displayed.');
}

export async function run(root) {
  const repository = await openStore({ name: 'wallet-fixture' });
  const clock = { now: () => '2026-12-31T08:00:00Z' };
  const label = name => find(root, node => node.matches('label') && node.textContent.startsWith(name));
  const button = text => find(root, node => node.matches('button') && node.textContent === text);
  async function enter(shopperId, methodLabel) {
    let saved;
    const savedSignal = new Promise(resolve => { saved = resolve; });
    const dispose = mount(root, { repository, shopperId, clock, catalog, adapters: { walletSaved: saved } });
    (await label('Shopper label')).querySelector('input').value = shopperId;
    (await button('Add card')).click();
    const product = (await label('Card product')).querySelector('select');
    product.value = 'amex-everyday';
    product.dispatchEvent(new Event('change'));
    (await label(methodLabel)).querySelector('input').checked = true;
    (await button('Save cards')).click();
    await savedSignal;
    return dispose;
  }
  try {
    (await enter('one', 'Carry the physical card'))();
    (await enter('two', 'Available in Apple Pay'))();
    const dispose = mount(root, { repository, shopperId: 'one', clock, catalog });
    if (!(await label('Carry the physical card')).querySelector('input').checked) throw new Error('Physical mode did not persist.');
    if ((await label('Available in Apple Pay')).querySelector('input').checked) throw new Error('Shopper payment settings leaked.');
    if ((await repository.read('two')).state.profile.cards[0].methods[0] !== 'applePay') throw new Error('Second shopper save failed.');
    dispose();
  } finally { await repository.deleteAll(); }
}
