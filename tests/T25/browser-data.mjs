import { mountData } from '../../src/integration/core/data.mjs';
import { openStore } from '../../src/storage/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';

export async function run(root) {
  const shopperId = 'release-demo';
  const repository = await openStore({ name: 'release-data' });
  const confirm = window.confirm;
  try {
    const { state, revision } = await repository.read(shopperId);
    state.stores.push(fixture('Store'));
    await repository.change(shopperId, revision, state);
    const original = await repository.backup(shopperId);
    window.confirm = () => true;
    mountData(root, { repository, shopperId });
    const button = text => [...root.querySelectorAll('button')].find(el => el.textContent === text);
    const input = root.querySelector('input[type=file]');
    const drop = new DataTransfer();
    drop.items.add(new File([JSON.stringify(original)], 'synthetic.json', { type: 'application/json' }));
    input.files = drop.files;
    input.dispatchEvent(new Event('change'));
    async function status(expected) {
      for (let i = 0; i < 80; i++) {
        if (root.querySelector('[role=status]').textContent.includes(expected)) return;
        await new Promise(resolve => setTimeout(resolve, 15));
      }
      throw new Error('Expected local data state ' + expected);
    }
    await status('Backup preview');
    if ((await repository.read(shopperId)).revision !== original.revision) throw new Error('Preview wrote data');
    button('Replace this shopper’s data').click();
    await status('Backup restored');
    button('Erase this shopper’s data').click();
    await status('Shopper data erased');
    if ((await repository.read(shopperId)).state.stores.length) throw new Error('Erase left stores');
  } finally {
    window.confirm = confirm;
    await repository.deleteAll();
  }
}
