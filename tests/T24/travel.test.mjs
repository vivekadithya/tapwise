import assert from 'node:assert/strict';
import test from 'node:test';
import { routeFor } from '../../src/integration/travel/route.mjs';
import { matchProperty } from '../../src/resorts/index.mjs';
import { makeGoal } from '../../src/travel-ui/index.mjs';

test('Cancun maps to Hyatt with a selected, separate funding account and directed ratio', () => {
  const now = '2027-01-01T00:00:00Z';
  const found = matchProperty({ name:'Hyatt Ziva Cancun', destination:'Cancun, Mexico', asOf:now.slice(0,10) }).matches[0];
  const account = { cardId: 'card-sapphire', currency: 'ultimate-rewards', productId: 'chase-sapphire-preferred', transferEligible: true };
  const goal = makeGoal({ id:'goal-one', property:found.property, program:found.participation.program,
    startDate:'2027-06-05', endDate:'2027-06-08', guests:2, room:'Standard', awards:'60000', cash:'1700', fees:'',
    account, sourcePoints:'80000', destinationPoints:'0', eligible:true, available:true, watch:true,
  }, now);
  const state = { shopperId:'shopper-one', profile:{ valuations:{ 'ultimate-rewards':14000 } } };
  const route = routeFor(goal, account, state, now);
  assert.equal(route.destination, 'world-of-hyatt');
  assert.deepEqual(route.ratio, { numerator:3, denominator:4 });
  assert.equal(route.sourcePoints, 80000);
  assert.equal(routeFor(goal, { ...account, cardId:'someone-else' }, state, now), null);
});

test('verified trip preferences change only a tie for that shopper', async () => {
  const { fixture } = await import('../../src/contracts/fixtures.mjs');
  const { evaluateCheckout } = await import('../../src/integration/core/index.mjs');
  const { registerTravel } = await import('../../src/integration/travel/index.mjs');
  const shopperId = 'shopper-demo';
  const now = '2027-01-01T10:00:00Z';
  const { catalog } = await import('../../src/catalog/index.mjs');
  const services = { clock:{ now:() => now }, catalog, adapters:{} };
  registerTravel({ routes:{}, navigation:[], services });
  const amex = fixture('Card', { cardId:'a', productId:'amex-everyday' });
  const sapphire = fixture('Card', { cardId:'c', productId:'chase-sapphire-preferred' });
  const profile = fixture('Profile', { cards:[amex,sapphire], valuations:{
    'membership-rewards':15000, 'ultimate-rewards':15000,
  } });
  const account = { cardId:sapphire.cardId, currency:'ultimate-rewards' };
  const goal = makeGoal({ id:'goal-cancun', property:{ id:'hyatt-ziva-cancun', name:'Hyatt Ziva Cancun' }, program:'world-of-hyatt',
    startDate:'2027-06-01', endDate:'2027-06-04', guests:2, room:'Standard',
    awards:'60000', cash:'2000', fees:'0', available:true, eligible:true, account, sourcePoints:'81000', destinationPoints:'0',
    watch:true, preferTrip:true, transferTerms:{ minTransfer:1000, increment:1000, feeCents:0, estimatedDelayHours:24 },
  },now);
  const store = fixture('Store');
  const state = { shopperId, profile, stores:[store], goals:[goal], offers:[] };
  assert.equal(evaluateCheckout(state,store,now,5000).cardId,'a');
  const preference = services.adapters.tripPreferences(state);
  assert.equal(preference.tripPreference.shopperId, shopperId);
  assert.equal(evaluateCheckout(state,store,now,5000,preference).cardId,'c');
  assert.deepEqual(services.adapters.tripPreferences({ ...state, goals:[{ ...goal, awardQuote:{ ...goal.awardQuote, verified:false } }] }),{});
});
