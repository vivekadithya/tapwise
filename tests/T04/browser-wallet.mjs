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
    if (methodLabel.startsWith('Carry')) (await button('Physical')).click();
    root.querySelector('[data-product="amex-everyday"]').click();
    (await button('Continue with 1 card')).click();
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

    // Editing an existing card must preserve Apple Pay when physical availability changes.
    const third = await enter('three', 'Available in Apple Pay');
    third();
    let signal;
    const savedAgain = new Promise(resolve => { signal = resolve; });
    const edit = mount(root, { repository, shopperId: 'three', clock, catalog, adapters: { walletSaved: signal } });
    const apple = (await label('Available in Apple Pay')).querySelector('input');
    const physical = (await label('Carry the physical card')).querySelector('input');
    if (!root.textContent.includes('This is a starting setting for cards you add. It does not filter or change cards already saved.')) throw new Error('New card setting needs a clear explanation.');
    (await button('Physical')).click();
    if (!apple.checked || physical.checked) throw new Error('New card settings changed an existing card.');
    physical.click();
    if (!apple.checked || !physical.checked) throw new Error('Adding physical availability changed Apple Pay.');
    physical.click();
    if (!apple.checked || physical.checked) throw new Error('Removing physical availability changed Apple Pay.');
    (await button('Save changes')).click();
    await savedAgain;
    const methods = (await repository.read('three')).state.profile.cards[0].methods;
    if (methods.length !== 1 || methods[0] !== 'applePay') throw new Error('Apple Pay-only card did not persist.');
    edit();
  } finally { await repository.deleteAll(); }
}
