import { startCore } from '../../src/integration/core/index.mjs';
import { registerTravel } from '../../src/integration/travel/index.mjs';
import { openStore } from '../../src/storage/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';
import { makeGoal } from '../../src/travel-ui/index.mjs';

const now = '2027-01-01T10:00:00Z';
const clock = { now:() => now };
const shopperId = 'shopper-1';
async function until(root, text) {
  for (let i = 0; i < 100; i++) {
    if (root.textContent.includes(text)) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('Expected ' + text);
}

export async function run(root) {
  const repo = await openStore({ name: 'core-travel-test' });
  let dispose;
  try {
    const { state, revision } = await repo.read(shopperId);
    const card = fixture('Card', { shopperId, cardId: 'sapphire', productId: 'chase-sapphire-preferred',
      valuations: { 'ultimate-rewards': 14000 }, ownership: 'owner' });
    state.profile = fixture('Profile', { shopperId, cards:[card], valuations:{ 'ultimate-rewards':14000 } });
    state.goals.push(makeGoal({ id:'goal-cancun', property:{ id:'hyatt-ziva-cancun', name:'Hyatt Ziva Cancun' },
      program:'world-of-hyatt', startDate:'2027-06-01', endDate:'2027-06-04', guests:2, room:'Standard',
      awards:'60000', cash:'1800', fees:'0', account:{ cardId:card.cardId, currency:'ultimate-rewards' },
      sourcePoints:'81000', destinationPoints:'0', available:true, eligible:true, watch:true, preferTrip:true,
      transferTerms:{ minTransfer:1000, increment:1000, feeCents:0, estimatedDelayHours:24 },
    }, now));
    await repo.change(shopperId, revision, state);
    dispose = await startCore(root, [registerTravel], { repo, clock, key:'tapwise-integrated-travel-fixture' });
    root.querySelector('a[href="#travel"]').click();
    await until(root, '80,000 source points');
    root.querySelector('a[href="#transfer-alerts"]').click();
    await until(root, 'Manual checks are available');
    const source = { id:'demo', url:'https://example.com/bonus', checkedAt:now };
    const promo = { version:1, complete:true, source, bonuses:[{
      version:1,id:'promo',sourcePromotionId:'promo',sourceProgram:'ultimate-rewards',destination:'world-of-hyatt',
      rate:{numerator:1,denominator:4},effectiveFrom:'2027-01-01T00:00:00Z',effectiveUntil:'2027-01-10T00:00:00Z',
      eligibility:'Verify in dashboard',registration:null,sourceUrl:source.url,checkedAt:now,eligibleProductIds:['chase-sapphire-preferred'],
    }] };
    root.querySelector('textarea').value = JSON.stringify(promo);
    const button = [...root.querySelectorAll('button')].find(el => el.textContent === 'Check feed');
    button.click();
    await until(root, 'If eligible: 64,000 source points instead of 80,000.');
    button.click();
    await until(root, '0 new matching leads');
  } finally { dispose?.(); await repo.deleteAll(); }
}
