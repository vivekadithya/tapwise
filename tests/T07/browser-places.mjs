import { mount } from '../../src/places/index.mjs';
import { openStore } from '../../src/storage/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';

const until = async message => {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (document.body.textContent.includes(message)) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error('Missing text: ' + message);
};

export async function run(root) {
  const repo = await openStore({ name: 'places-fixture' });
  const shopperId = 'demo-shopper';
  try {
    const { state, revision } = await repo.read(shopperId);
    state.stores.push(fixture('Store', { storeId: 'cvs-main', merchantId: 'cvs', label: 'CVS Main' }),
      fixture('Store', { storeId: 'cvs-target', merchantId: 'cvs', label: 'CVS inside Target', nested: true }));
    await repo.change(shopperId, revision, state);
    let chosen;
    mount(root, { shopperId, repository: repo, adapters: {
      geolocation: { getCurrentPosition(success, deny) { deny(); } },
      selectStore: store => { chosen = store.storeId; },
    } });
    await until('CVS inside Target');
    const click = text => [...root.querySelectorAll('button')].find(node => node.textContent === text).click();
    click('Find nearby');
    await until('Location is unavailable');
    click('CVS inside Target');
    if (chosen !== 'cvs-target') throw new Error('Explicit branch selection failed');

    root.querySelector('.places-row').querySelectorAll('button')[1].click();
    root.querySelector('form input').value = 'CVS updated';
    root.querySelector('form').requestSubmit();
    await until('Store saved.');
    const saved = (await repo.read(shopperId)).state.stores;
    if (saved.find(store => store.storeId === 'cvs-target').label !== 'CVS updated'
        || saved.find(store => store.storeId === 'cvs-main').label !== 'CVS Main') {
      throw new Error('A branch correction must preserve the other branch and stable IDs');
    }
  } finally { await repo.deleteAll(); }
}
