import { mount } from './index.mjs';
import { catalog } from '../catalog/index.mjs';
import { rank } from '../ranking/index.mjs';
import { fixture } from '../contracts/fixtures.mjs';

const now = '2026-12-31T08:00:00Z';
const start = '2026-12-30T00:00:00Z';
const end = '2027-01-03T08:00:00Z';
const { products, rules } = catalog(now);
const makeCard = productId => fixture('Card', { cardId: productId, productId, valuations: {} });
const profile = fixture('Profile', {
  cards: [makeCard('amex-everyday'), makeCard('marriott-bonvoy-boundless')],
  valuations: { 'membership-rewards': 18_000, bonvoy: 7_000 },
});
const stores = [
  fixture('Store', { label: 'CVS', merchantId: 'cvs', acceptedMethods: ['physical', 'applePay'], acceptedNetworks: ['amex', 'visa'] }),
  fixture('Store', { storeId: 'demo-market', label: 'Grocery store', merchantId: 'demo-market', category: 'grocery' }),
];
const offer = (id, terms) => fixture('Offer', {
  id, sourceOfferId: id, source: 'issuer', merchantId: 'cvs',
  eligibleCardIds: ['amex-everyday'], start, end, checkedAt: start, maximumBenefitLeftCents: null,
  evidence: { exclusionsCleared: true, validUntil: end }, ...terms,
});
const offers = [
  offer('issuer', { stackRestrictions: ['allow:rakuten:linked'] }),
  offer('linked', { source: 'rakuten', method: 'physical', fixedCents: null, basisPoints: 500,
    thresholdCents: 0, stackRestrictions: ['allow:issuer:issuer'] }),
];

export function demoServices(overrides = {}) {
  const store = overrides.store ?? stores[0];
  return {
    preview: true, store, initialCents: 5000, clock: { now: () => now },
    cardLabel: id => products.find(product => product.productId === id)?.label,
    calculators: {
      pick: cents => rank(fixture('Visit', { storeId: store.storeId, now, eligibleSubtotalCents: cents }),
        { products, rules, profile, store, offers }),
    },
    ...overrides,
  };
}

export function run(root) {
  let dispose;
  const show = store => {
    dispose?.();
    dispose = mount(root, demoServices({ store, navigate: editStores }));
  };
  function editStores() {
    const pane = document.createElement('section');
    pane.className = 'checkout';
    const heading = document.createElement('h1');
    heading.textContent = 'Choose a store';
    pane.append(heading);
    for (const store of stores) {
      const choice = document.createElement('button');
      choice.className = 'checkout-link';
      choice.textContent = store.label;
      choice.style.display = 'block';
      choice.addEventListener('click', () => show(store));
      pane.append(choice);
    }
    root.replaceChildren(pane);
  }
  show(stores[0]);
}

if (location.pathname.endsWith('/checkout/preview.html')) run(document.querySelector('#app'));
