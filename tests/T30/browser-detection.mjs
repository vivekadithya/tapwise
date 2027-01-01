import { start } from '../../src/main.mjs';
import { registerRewards } from '../../src/integration/rewards/index.mjs';
import { openStore } from '../../src/storage/index.mjs';
import { parsePlaces } from '../../src/detect/osm/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';

// The real app with injected position and lookup adapters. Every position is synthetic.
const BASE = { latitude: 40, longitude: -100, accuracy: 10 };
const at = (north, east = 0) => ({
  latitude: BASE.latitude + north / 111320, longitude: BASE.longitude + east / (111320 * Math.cos((40 * Math.PI) / 180)),
});
const corner = (north, east) => ({ lat: at(north, east).latitude, lon: at(north, east).longitude });
const MARKET = { type: 'way', id: 1, geometry: [corner(-60, -60), corner(60, -60), corner(60, 60), corner(-60, 60), corner(-60, -60)],
  tags: { name: 'Synthetic Market', shop: 'supermarket' } };
// The pharmacy sits 500 m from the remembered market, so it is an unfamiliar position.
const PHARMACY = { type: 'node', id: 3, ...corner(505, 0), tags: { name: 'CVS Pharmacy', brand: 'CVS', amenity: 'pharmacy' } };
const SHOPPER = 'shopper-1';

function memoryStorage() {
  const data = new Map();
  return { getItem: key => (data.has(key) ? data.get(key) : null), setItem: (key, value) => data.set(key, String(value)), data };
}

const pause = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));
async function until(message, label = message) {
  for (let attempt = 0; attempt < 150; attempt++) {
    if (document.body.textContent.includes(message) && !document.body.textContent.includes('Finding your')) return;
    await pause(20);
  }
  throw new Error('Missing text: ' + label + ' · screen shows: ' + (document.querySelector('#screen')?.textContent ?? '').slice(0, 300));
}
const click = async (text, selector = 'button') => {
  const target = [...document.querySelectorAll(selector)].find(node => node.textContent === text);
  if (!target) throw new Error(`Missing ${selector}: ${text}`);
  target.click();
  await pause();
};
const waitFor = async (condition, label) => {
  for (let attempt = 0; attempt < 150; attempt++) {
    if (condition()) return;
    await pause(20);
  }
  throw new Error('Timed out: ' + label);
};
const heading = () => document.querySelector('#screen h1')?.textContent ?? '';
const fits = () => document.documentElement.scrollWidth <= innerWidth;

export async function run(root) {
  await Promise.all(['/src/shell/shell.css', '/src/checkout/checkout.css', '/src/places/places.css', '/src/wallet/wallet.css', '/src/here/here.css']
    .map(name => new Promise((done, fail) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = name;
      link.addEventListener('error', fail, { once: true });
      link.addEventListener('load', done, { once: true });
      document.head.append(link);
    })));
  const repo = await openStore({ name: 'detection-fixture' });
  const storage = memoryStorage();
  const world = { fix: BASE, places: [MARKET], lookups: 0, reads: 0, offline: false, sent: null };
  const options = {
    root, repo, storage, online: () => !world.offline,
    geolocation: { getCurrentPosition(success, failure) { world.reads++; if (world.fix) success({ coords: world.fix, timestamp: 0 }); else failure({ code: 1 }); } },
    // Stands in for the network: the real parser turns synthetic map elements into raw places.
    lookup: async position => { world.lookups++; world.sent = position; return { places: parsePlaces(world.places), coverage: 200, cached: false }; },
  };
  const card = fixture('Card', { shopperId: SHOPPER, cardId: 'amex-one', productId: 'amex-everyday', valuations: { 'membership-rewards': 18000 } });
  await repo.change(SHOPPER, 0, { version: 1, shopperId: SHOPPER, profile: fixture('Profile', { shopperId: SHOPPER, cards: [card] }),
    stores: [], offers: [], purchases: [], goals: [] });
  try {
    let dispose = await start([registerRewards], options);
    // Nothing leaves the device before consent, and no pick shows without a store.
    await until('Use my location');
    if (world.reads !== 0) throw new Error('The first position must follow a user action');
    await click('Use my location');
    await until('Look up nearby stores online?');
    if (world.lookups !== 0) throw new Error('A lookup ran before consent');
    if (!document.body.textContent.includes('OpenStreetMap (overpass-api.de)')) throw new Error('Consent must name the provider');
    if (document.querySelector('.checkout-pick')) throw new Error('A pick showed without a store');
    if (document.querySelector('#screen form.checkout-form') && !document.querySelector('#screen form.checkout-form').hidden) throw new Error('The amount form must hide without a store');
    // Consent, then the right pick without selecting a store.
    await click('Look up online');
    await until('Synthetic Market');
    for (let attempt = 0; attempt < 60 && !document.querySelector('.checkout-pick h2'); attempt++) await pause(20);
    if (document.querySelector('.checkout-pick h2')?.textContent !== 'Amex EveryDay') throw new Error('The pick did not follow the detected store');
    if (world.lookups !== 1 || world.sent?.accuracy !== 10) throw new Error('Exactly one lookup must carry the fix');
    if (storage.data.get('tapwise.household.lookup') !== 'allowed') throw new Error('Consent was not remembered for this installation');
    if (!document.body.textContent.includes('You are here · OpenStreetMap')) throw new Error('The source must be shown under the store');
    if (!document.querySelector('.checkout-estimate')?.textContent.includes('Estimated per $1')) throw new Error('An unknown amount must give a per-dollar estimate');
    if (!document.body.textContent.includes('Check that the store takes this card and payment method')) throw new Error('Unknown acceptance needs one caution');
    if ((document.body.textContent.match(/Confirm this payment method/g) ?? []).length) throw new Error('The two old acceptance cautions must be merged');
    if (!fits()) throw new Error('The detected checkout overflows at 375px');
    // Remembering is the only path by which a location reaches shopper data.
    let stores = (await repo.read(SHOPPER)).state.stores;
    if (stores.length !== 0) throw new Error('Detection must not save a store');
    await click('Remember this store here');
    await until('Remembered place');
    stores = (await repo.read(SHOPPER)).state.stores;
    if (stores.length !== 1 || stores[0].storeId !== 'osm-way-1' || stores[0].coordinates?.latitude !== BASE.latitude) {
      throw new Error('Remembering must save the store with its place');
    }
    if (!JSON.stringify(stores[0]).includes('"confidence":"confirmed"')) throw new Error('A supermarket is a confirmed grocery store');
    // Offline, a remembered place answers with no lookup at all.
    dispose();
    world.offline = true;
    dispose = await start([registerRewards], options);
    await until('Synthetic Market');
    await until('Offline · Check offer terms before paying.');
    await until('Remembered place');
    if (world.lookups !== 1) throw new Error('An offline opening must not look anything up');
    // A denied permission keeps the remembered store and offers manual search.
    dispose();
    world.offline = false;
    world.fix = null;
    dispose = await start([registerRewards], options);
    await until('Use my location');
    if (heading() !== 'Synthetic Market' || !document.body.textContent.includes('Last used')) throw new Error('The last store must remain available');
    if (world.lookups !== 1) throw new Error('No lookup may run without a fix');
    // Picking a saved store by hand shows it as chosen and starts no detection.
    const reads = world.reads;
    location.hash = '#stores';
    await waitFor(() => document.querySelector('#screen h1')?.textContent === 'Saved stores', 'the Saved stores screen');
    await waitFor(() => [...document.querySelectorAll('.places-row button')].some(node => node.textContent === 'Synthetic Market'), 'the saved store row');
    await click('Synthetic Market');
    await until('Chosen by you');
    if (heading() !== 'Synthetic Market') throw new Error('The chosen saved store must show');
    if (document.querySelector('.here-panel')) throw new Error('Nothing is asked after an explicit choice');
    if (world.reads !== reads) throw new Error('An explicit choice must not read the position');
    // A payment at a detected, unsaved store saves that store without a location.
    dispose();
    world.fix = { ...at(500), accuracy: 10 };
    world.places = [PHARMACY];
    dispose = await start([registerRewards], options);
    await until('CVS Pharmacy');
    await waitFor(() => heading() === 'CVS Pharmacy', 'the pharmacy title');
    if (world.lookups !== 2) throw new Error('An unfamiliar position needs one lookup');
    if (!document.body.textContent.includes('You are here · OpenStreetMap') && !document.body.textContent.includes('m away · OpenStreetMap')) {
      throw new Error('The pharmacy must be shown as detected, not remembered');
    }
    await click('Record this payment');
    for (let attempt = 0; attempt < 100 && location.hash !== '#history'; attempt++) await pause(20);
    for (let attempt = 0; attempt < 100 && !document.querySelector('#screen select'); attempt++) await pause(20);
    const state = (await repo.read(SHOPPER)).state;
    const pharmacy = state.stores.find(store => store.storeId === 'osm-node-3');
    if (!pharmacy) throw new Error('Recording a payment must save the detected store for history');
    if (pharmacy.coordinates !== null || pharmacy.address !== null) throw new Error('A recorded store must not keep a location');
    if (state.stores.find(store => store.storeId === 'osm-way-1').coordinates?.latitude !== BASE.latitude) throw new Error('Remembering must survive');
    // The lookup setting is on Local data and can be withdrawn.
    location.hash = '#data';
    for (let attempt = 0; attempt < 60 && !document.body.textContent.includes('Online store lookup'); attempt++) await pause(20);
    const box = [...document.querySelectorAll('#screen input[type=checkbox]')].find(input => input.parentElement.textContent.includes('Online store lookup'));
    if (!box || box.checked !== true) throw new Error('The lookup setting must show as on');
    box.click();
    if (storage.data.get('tapwise.household.lookup') !== 'off') throw new Error('Withdrawing the lookup must be stored');
    box.click();
    if (storage.data.get('tapwise.household.lookup') !== 'allowed') throw new Error('Re-enabling the lookup must be stored');
    dispose();
  } finally {
    await repo.deleteAll();
  }
}
