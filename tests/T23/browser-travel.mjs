import { mount } from '../../src/travel-ui/index.mjs';
import { partners, coverage } from '../../src/partners/index.mjs';
import { catalog } from '../../src/catalog/index.mjs';
import { matchProperty } from '../../src/resorts/index.mjs';
import { openStore } from '../../src/storage/index.mjs';

async function until(root, text) {
  for (let i = 0; i < 100; i++) {
    if (root.textContent.includes(text)) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('Expected ' + text);
}

export async function run(root) {
  const repository = await openStore({ name: 'travel-ui-test' });
  const shopperId = 'demo-shopper';
  const now = '2027-01-01T00:00:00Z';
  try {
    const dispose = mount(root, { repository, shopperId, clock: { now: () => now }, catalog,
      adapters: { partners, coverage, matchProperty } });
    const button = text => [...root.querySelectorAll('button')].find(button => button.textContent === text);
    const fill = (label, val) => {
      const input = [...root.querySelectorAll('label')].find(el => el.textContent.startsWith(label)).querySelector('input');
      input.value = val;
      input.dispatchEvent(new Event('change'));
    };
    await until(root, 'Where to next?');
    button('Add resort').click();
    const resort = [...root.querySelectorAll('label')].find(el => el.textContent.startsWith('Resort name')).querySelector('input');
    resort.value = 'Hyatt Ziva Cancun';
    resort.dispatchEvent(new Event('input'));
    fill('Destination', 'Cancun, Mexico');
    button('Find resort').click();
    button('Use Hyatt Ziva Cancun').click();
    fill('Check-in', '2027-06-01');
    fill('Check-out', '2027-06-04');
    fill('Total award points', '60000');
    root.querySelector('form').requestSubmit();
    await until(root, 'Trip saved.');
    const first = (await repository.read(shopperId)).state.goals[0];
    if (first.program !== 'world-of-hyatt' || first.awardQuote.points !== 60000) throw new Error('Invalid saved resort.');
    button('Edit trip').click();
    fill('Check-out', '2027-06-05');
    root.querySelector('form').requestSubmit();
    for (let tries = 0; tries < 100; tries++) {
      if ((await repository.read(shopperId)).state.goals[0].awardQuote === null) { dispose(); return; }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('A changed date left the old award quote.');
  } finally { await repository.deleteAll(); }
}
