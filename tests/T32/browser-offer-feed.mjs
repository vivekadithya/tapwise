import { mount } from '../../src/checkout/index.mjs';
import { demoServices } from '../../src/checkout/preview.mjs';
import { directory } from '../../src/checkout/rakuten.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';

// The real checkout screen with a stand-in for the public feed. Every offer is synthetic.
const snapshot = (offers, checkedAt = '2026-12-31T06:00:00Z', coverage = 'partial') => ({ version: 1, coverage, checkedAt, offers });
const CURRENT = snapshot([{ merchant: 'CVS Pharmacy', rate: '5%' }, { merchant: 'Nordstrom Rack', rate: '2%' }]);
const settle = async () => {
  for (let turn = 0; turn < 25; turn++) await new Promise(resolve => setTimeout(resolve, 10));
};
const lead = () => document.querySelector('.checkout-rakuten');
const leadLinks = () => [...document.querySelectorAll('.checkout-rakuten a')];
const pickName = () => document.querySelector('.checkout-pick h2')?.textContent ?? null;
const grocery = fixture('Store', { storeId: 'demo-market', merchantId: 'demo-market', label: 'Grocery store', category: 'grocery',
  acceptedMethods: null, acceptedNetworks: null });
const subStore = fixture('Store', { merchantId: 'cvs', label: 'CVS (inside Target)', nested: true });
const category = fixture('Store', { merchantId: 'category-drugstore', label: 'Drugstore', category: null, confidence: 'unknown',
  acceptedMethods: null, acceptedNetworks: null });

export function run(root) {
  return Promise.all(['/src/shell/shell.css', '/src/checkout/checkout.css'].map(name => new Promise((done, fail) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = name;
    link.addEventListener('error', fail, { once: true });
    link.addEventListener('load', done, { once: true });
    document.head.append(link);
  }))).then(async () => {
    const show = async ({ store, adapters, ...rest }) => {
      // An explicit undefined would override the demo store, so it is passed only when set.
      const dispose = mount(root, { ...demoServices({ ...(store ? { store } : {}), navigate() {} }), adapters, ...rest });
      await settle();
      return dispose;
    };

    // A current positive match adds one lead and one activation link. The pick is the same as without a feed.
    let dispose = await show({ adapters: { loadRakutenOffers: async () => CURRENT } });
    if (!lead()) throw new Error('A current match must add a lead');
    if (!lead().textContent.includes('Rakuten · 5% advertised in store')) throw new Error('Unexpected lead: ' + lead().textContent);
    if (!lead().textContent.includes('Verify this location and activate before paying.')) throw new Error('The lead must ask the shopper to verify');
    if (leadLinks().length !== 1) throw new Error('Exactly one activation link is allowed');
    const [titleBox, messageBox, linkBox] = [...lead().children].map(node => node.getBoundingClientRect());
    if (messageBox.top < titleBox.bottom || linkBox.top < messageBox.bottom || linkBox.right > lead().getBoundingClientRect().right) {
      throw new Error('The lead content must stack without overlap or horizontal overflow');
    }
    const [link] = leadLinks();
    if (link.href !== directory || link.rel !== 'noopener noreferrer' || link.target !== '_blank') throw new Error('The link must open Rakuten\'s directory safely');
    const withLead = pickName();
    if (!withLead) throw new Error('The card pick must remain with a lead');
    dispose();

    dispose = await show({ adapters: { loadRakutenOffers: async () => null } });
    const withoutLead = pickName();
    if (lead()) throw new Error('No feed must mean no lead');
    dispose();
    if (withLead !== withoutLead) throw new Error('The feed must not change the card pick');

    // Every other snapshot leaves the pick alone and adds nothing.
    let loaded = 0;
    const cases = [
      ['an unrelated store', { store: grocery, adapters: { loadRakutenOffers: async () => CURRENT } }],
      ['a stale file', { adapters: { loadRakutenOffers: async () => snapshot(CURRENT.offers, '2026-12-29T06:00:00Z') } }],
      ['a future file', { adapters: { loadRakutenOffers: async () => snapshot(CURRENT.offers, '2027-01-01T06:00:00Z') } }],
      ['a missing file', { adapters: { loadRakutenOffers: async () => null } }],
      ['a malformed file', { adapters: { loadRakutenOffers: async () => ({ ...CURRENT, offers: [{ merchant: 'CVS Pharmacy', rate: '5%', account: 'x' }] }) } }],
      ['an unreadable rate', { adapters: { loadRakutenOffers: async () => snapshot([{ merchant: 'CVS', rate: '5%<img src=x onerror=alert(1)>' }]) } }],
      ['an ambiguous rate', { adapters: { loadRakutenOffers: async () => snapshot([{ merchant: 'CVS Pharmacy', rate: '5%' }, { merchant: 'CVS', rate: '10%' }]) } }],
      ['a wrong merchant variant', { adapters: { loadRakutenOffers: async () => snapshot([{ merchant: 'Nordstrom', rate: '5%' }]) } }],
      ['a sub-store inside another merchant', { store: subStore, adapters: { loadRakutenOffers: async () => CURRENT } }],
      ['a category', { store: category, adapters: { loadRakutenOffers: async () => CURRENT } }],
      ['a failed request', { adapters: { loadRakutenOffers: async () => { throw new TypeError('Failed to fetch'); } } }],
      ['a rejected request', { adapters: { loadRakutenOffers: () => Promise.reject(new Error('offline')) } }],
    ];
    for (const [label, services] of cases) {
      dispose = await show(services);
      if (lead()) throw new Error(`No lead for ${label}`);
      if (!pickName()) throw new Error(`The card pick must remain for ${label}`);
      dispose();
    }

    // Private mode never reads the feed.
    dispose = await show({ privateMode: true, adapters: { loadRakutenOffers: async () => { loaded++; return CURRENT; } } });
    const hidden = root.textContent.includes('Your card pick is ready');
    dispose();
    if (loaded !== 0 || lead()) throw new Error('Private mode must not read or show the public feed');
    if (!hidden) throw new Error('Private mode must still hide the recommendation');

    // A lead that arrives after the screen closed is dropped, and nothing is thrown.
    let release;
    dispose = await show({ adapters: { loadRakutenOffers: () => new Promise(done => { release = () => done(CURRENT); }) } });
    dispose();
    release();
    await settle();
    if (document.querySelector('.checkout-rakuten')) throw new Error('A late lead must not attach to a closed screen');
  });
}
