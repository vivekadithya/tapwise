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
    (await button('+ Add card')); // Wait for the existing-wallet view.
    root.querySelector('[data-product="amex-everyday"]').click();
    const dialog = root.querySelector('dialog');
    if (!dialog.open) throw new Error('A saved card must open its editor.');
    const field = text => [...dialog.querySelectorAll('label')].find(node => node.textContent.startsWith(text))?.querySelector('input');
    const apple = field('Available in Apple Pay');
    const physical = field('Carry the physical card');
    physical.click();
    if (!apple.checked || !physical.checked) throw new Error('Adding physical availability changed Apple Pay.');
    physical.click();
    if (!apple.checked || physical.checked) throw new Error('Removing physical availability changed Apple Pay.');
    (await button('Save card')).click();
    await savedAgain;
    const methods = (await repository.read('three')).state.profile.cards[0].methods;
    if (methods.length !== 1 || methods[0] !== 'applePay') throw new Error('Apple Pay-only card did not persist.');
    edit();

    let savedShared;
    const sharedSignal = new Promise(resolve => { savedShared = resolve; });
    const wallet = mount(root, { repository, shopperId: 'three', clock, catalog, adapters: { walletSaved: savedShared } });
    (await button('+ Add card')).click();
    const picker = root.querySelector('dialog');
    const search = picker.querySelector('input[type=search]');
    search.value = 'Sapphire';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    const choices = [...picker.querySelectorAll('.wallet-catalog-option')];
    if (choices.length !== 1 || choices[0].textContent !== 'Chase Sapphire Preferred') throw new Error('Card search did not filter supported products.');
    choices[0].click();
    const owner = [...picker.querySelectorAll('label')].find(node => node.textContent.startsWith('Ownership')).querySelector('select');
    owner.value = 'shared';
    const selectedApple = [...picker.querySelectorAll('label')].find(node => node.textContent.startsWith('Available in Apple Pay')).querySelector('input');
    const selectedPhysical = [...picker.querySelectorAll('label')].find(node => node.textContent.startsWith('Carry the physical card')).querySelector('input');
    if (!selectedApple.checked || selectedPhysical.checked) throw new Error('New card should start with Apple Pay only.');
    (await button('Save card')).click();
    await sharedSignal;
    const cards = (await repository.read('three')).state.profile.cards;
    if (!cards.some(card => card.productId === 'chase-sapphire-preferred' && card.ownership === 'shared' && card.methods.join() === 'applePay')) throw new Error('Shared Apple Pay-only card did not persist.');
    wallet();
  } finally { await repository.deleteAll(); }
}
