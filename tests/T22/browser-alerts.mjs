import { mount } from '../../src/alerts/index.mjs';
import { partners } from '../../src/partners/index.mjs';
import { catalog } from '../../src/catalog/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';
import { openStore } from '../../src/storage/index.mjs';
const now = '2027-01-12T08:00:00Z';
export async function run(root) {
  const repository = await openStore({ name:'alerts-fixture' });
  const shopperId = 'shopper-demo';
  try {
    const { state, revision } = await repository.read(shopperId);
    state.profile = fixture('Profile', { cards: [fixture('Card', {
      cardId:'sapphire', productId:'chase-sapphire-preferred',
    })] });
    state.goals.push(fixture('Goal', { propertyName:'Hyatt Ziva Cancun', program:'world-of-hyatt',
      watch:true, fundingAccountId:'sapphire' }));
    await repository.change(shopperId, revision, state);
    const dispose = mount(root, { repository, shopperId, clock:{now:() => now}, catalog, adapters:{ partners } });
    const source = { id:'demo', url:'https://example.com/bonuses', checkedAt:now };
    root.querySelector('textarea').value = JSON.stringify({ version:1, source, complete:true, bonuses: [
      { version:1, id:'demo-promotion', sourcePromotionId:'demo-promotion', sourceProgram:'ultimate-rewards', destination:'world-of-hyatt',
        rate:{ numerator:1, denominator:4 }, effectiveFrom:'2027-01-12T00:00:00Z', effectiveUntil:'2027-01-13T00:00:00Z',
        eligibility:null, registration:null, sourceUrl:source.url, checkedAt:now, eligibleProductIds:['chase-sapphire-preferred'] },
    ] });
    async function click(number) {
      root.querySelector('button').click();
      for (let i = 0; i < 100; i++) {
        if (root.querySelector('[role=status]').textContent.includes(number + ' new matching')) return;
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      throw new Error('Unexpected dedupe result');
    }
    await click(1);
    if (!root.textContent.includes('Verify issuer terms and live award availability')) throw new Error('Public promotion must be a lead.');
    await click(0);
    dispose();
  } finally { await repository.deleteAll(); }
}
