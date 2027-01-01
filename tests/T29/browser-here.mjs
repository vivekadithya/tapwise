import { mount } from '../../src/here/index.mjs';
import { createDetection } from '../../src/here/controller.mjs';

// Synthetic positions only, at the empty spot the engine tests use.
const BASE = { latitude: 40, longitude: -100, accuracy: 10 };
const at = (north, east = 0) => ({
  latitude: BASE.latitude + north / 111320, longitude: BASE.longitude + east / (111320 * Math.cos((40 * Math.PI) / 180)),
});
const square = (center, width) => {
  const corner = (north, east) => ({ latitude: center.latitude + north / 111320, longitude: center.longitude + east / (111320 * Math.cos((40 * Math.PI) / 180)) });
  const h = width / 2;
  return [corner(h, h), corner(-h, h), corner(-h, -h), corner(h, -h), corner(h, h)];
};
const raw = (key, name, types, point, extra = {}) => ({ key, name, brand: null, types, point, rings: null, ...extra });
const MARKET = raw('osm-way-1', 'Synthetic Market', { shop: 'supermarket' }, BASE, { rings: [square(BASE, 140)] });
const TARGET = raw('osm-way-2', 'Target', { shop: 'department_store' }, at(20), { rings: [square(at(20), 160)], brand: 'Target' });
const CVS = raw('osm-node-3', 'CVS Pharmacy', { amenity: 'pharmacy' }, at(8), { brand: 'CVS' });

/** A stand-in for the checkout screen: a title, the here panel and one line of pick. */
function renderPick(host, { store, note, tools, heading, changeStore }) {
  const section = document.createElement('section');
  section.className = 'checkout';
  const title = document.createElement('h1');
  title.textContent = store ? store.label : heading;
  section.append(title, tools);
  if (store) {
    const source = document.createElement('p');
    source.textContent = note;
    const card = document.createElement('h2');
    card.className = 'fake-pick';
    card.textContent = `Pick for ${store.merchantId}`;
    const change = document.createElement('button');
    change.type = 'button';
    change.textContent = 'Not this store?';
    change.addEventListener('click', changeStore);
    section.append(source, card, change);
  }
  host.replaceChildren(section);
  return () => section.remove();
}

function detectionFor({ fix = BASE, places = [], allowed = false, hold = false } = {}) {
  const seen = { lookups: 0, allowed, release: null };
  const detection = createDetection({
    provider: { getCurrentPosition(success, failure) { if (fix) success({ coords: fix, timestamp: 0 }); else failure({ code: 1 }); } },
    async lookup() {
      seen.lookups++;
      const answer = { places, coverage: 200, cached: false };
      return hold ? new Promise(done => { seen.release = () => done(answer); }) : answer;
    },
    saved: () => [],
    lookupAllowed: () => seen.allowed,
    allowLookup: () => { seen.allowed = true; },
    remember: async (store, position) => ({ ...store, coordinates: position }),
  });
  return { detection, seen };
}

const until = async message => {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (document.body.textContent.includes(message) && !document.body.textContent.includes('Finding your')) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error('Missing text: ' + message);
};
const settled = async () => {
  for (let attempt = 0; attempt < 50; attempt++) await new Promise(resolve => setTimeout(resolve, 20));
};
const button = (text, within = document) => [...within.querySelectorAll('button')].find(node => node.textContent === text);
const title = () => document.querySelector('h1').textContent;
const click = async (text, within = document) => {
  const target = button(text, within);
  if (!target) throw new Error('Missing button: ' + text);
  target.click();
  await new Promise(resolve => setTimeout(resolve, 40));
};
const clickRow = async selector => {
  const target = document.querySelector(selector);
  if (!target) throw new Error('Missing option: ' + selector);
  target.click();
  await new Promise(resolve => setTimeout(resolve, 40));
};
const fits = () => document.documentElement.scrollWidth <= innerWidth
  && [...document.querySelectorAll('.here-option, .here-panel h2, .here-status')].every(node => node.scrollWidth <= node.clientWidth + 1);

export function run(root) {
  const styles = ['checkout.css', '../here/here.css'].map(name => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `/src/checkout/${name}`;
    document.head.append(link);
    return new Promise((done, fail) => { link.addEventListener('error', fail, { once: true }); link.addEventListener('load', done, { once: true }); });
  });
  return Promise.all(styles).then(async () => {
    // Consent, then a match without a tap, then a correction by category, then remembering.
    let { detection, seen } = detectionFor({ places: [MARKET] });
    let dispose = mount(root, { renderPick, detection });
    await until('Look up nearby stores online?');
    if (seen.lookups !== 0) throw new Error('A lookup ran before consent');
    if (!document.body.textContent.includes('OpenStreetMap (overpass-api.de)')) throw new Error('Consent must name the provider');
    if (title() !== 'Look up nearby stores online?' || root.querySelector('.fake-pick')) throw new Error('No pick may show before a store is known');
    if (!fits()) throw new Error('Consent panel overflows at 375px');
    await click('Look up online');
    await until('Pick for synthetic-market');
    if (title() !== 'Synthetic Market' || seen.lookups !== 1) throw new Error('A match must show the pick without a tap');
    if (!document.body.textContent.includes('You are here · OpenStreetMap')) throw new Error('The source must be shown');
    if (document.querySelector('.here-panel')) throw new Error('Nothing is asked once the store is known');
    await click('Not this store?');
    await until('Choose a store');
    const input = root.querySelector('.here-search input');
    input.value = 'dining';
    input.dispatchEvent(new Event('input'));
    await clickRow('[data-kind="category"]');
    await until('Pick for category-restaurant');
    if (title() !== 'Dining') throw new Error('A category must become a store');
    if (root.querySelector('.here-panel')) throw new Error('Choosing must close the chooser');
    await click('Not this store?');
    await click('Use my location');
    if (root.querySelector('.here-panel')) throw new Error('Reading the position must close the chooser');
    await until('Pick for synthetic-market');
    await click('Not this store?');
    await click('Close');
    await click('Remember this store here');
    await settled();
    if (document.body.textContent.includes('Remember this store here')) throw new Error('A remembered place must not be offered twice');
    if (!document.body.textContent.includes('Remembered place')) throw new Error('The remembered source must be shown');
    dispose();
    detection.dispose();

    // An ambiguous fix asks first; Enter on a focused option chooses it; the category can be confirmed.
    ({ detection, seen } = detectionFor({ places: [TARGET, CVS], allowed: true }));
    dispose = mount(root, { renderPick, detection });
    await until('Which store are you in?');
    if (root.querySelector('.fake-pick')) throw new Error('An ambiguous fix must not show a pick');
    const options = [...root.querySelectorAll('.here-option')];
    if (options.map(node => node.textContent).join('|') !== 'Targethere|CVS Pharmacy (inside Target)8 m') throw new Error('Unexpected options: ' + options.map(node => node.textContent).join('|'));
    if (!fits()) throw new Error('Chooser overflows at 375px');
    document.documentElement.style.fontSize = '125%';
    if (!fits()) throw new Error('Chooser overflows with large text');
    document.documentElement.style.fontSize = '';
    options[0].focus();
    options[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    options[0].click();
    await until('Pick for target');
    if (title() !== 'Target') throw new Error('Choosing an option must show its pick');
    const select = root.querySelector('.here-tools select');
    if (!select || select.value !== '') throw new Error('An unconfirmed category must offer a choice');
    select.value = 'grocery';
    select.dispatchEvent(new Event('change'));
    await until('Pick for target');
    if (select.value !== 'grocery') throw new Error('The confirmed category must be selected');
    dispose();
    detection.dispose();

    // A denied permission keeps manual search, with focus in the search field.
    ({ detection, seen } = detectionFor({ fix: null, allowed: true }));
    dispose = mount(root, { renderPick, detection });
    await until('Use my location');
    if (!document.body.textContent.includes('Location is off for TapWise')) throw new Error('A denial must explain how to recover');
    if (seen.lookups !== 0) throw new Error('No lookup may run without a fix');
    await click('Choose a store');
    const search = root.querySelector('.here-search input');
    if (document.activeElement !== search) throw new Error('Opening the search must focus it');
    search.value = 'cost';
    search.dispatchEvent(new Event('input'));
    await clickRow('[data-kind="brand"]');
    await until('Pick for costco');
    if (title() !== 'Costco') throw new Error('A brand must become a store without location');
    dispose();
    detection.dispose();

    // An untrusted name is text, never markup.
    const hostile = raw('osm-node-9', '<img src=x onerror=alert(1)>', { amenity: 'cafe' }, at(6));
    ({ detection } = detectionFor({ places: [hostile], allowed: true }));
    dispose = mount(root, { renderPick, detection });
    await until('Pick for img-src-x-onerror-alert-1');
    if (title() !== '<img src=x onerror=alert(1)>' || document.querySelector('img')) throw new Error('Merchant names must render as text');
    dispose();
    detection.dispose();

    // The status line announces each step.
    ({ detection, seen } = detectionFor({ places: [MARKET], allowed: true, hold: true }));
    dispose = mount(root, { renderPick, detection });
    for (let attempt = 0; attempt < 100 && root.querySelector('.here-status').textContent !== 'Looking up nearby stores…'; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    if (root.querySelector('.here-status').textContent !== 'Looking up nearby stores…' || root.querySelector('.here-status').getAttribute('role') !== 'status') {
      throw new Error('The lookup step must be announced');
    }
    seen.release();
    await until('Pick for synthetic-market');
    if (root.querySelector('.here-status').textContent !== '') throw new Error('Nothing is announced once the store is known');
    dispose();
    detection.dispose();
  });
}
