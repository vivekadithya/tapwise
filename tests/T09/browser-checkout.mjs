import { mount } from '../../src/checkout/index.mjs';
import { demoServices } from '../../src/checkout/preview.mjs';

function expect(condition, message) { if (!condition) throw new Error(message); }

export function run(root) {
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = '/src/checkout/checkout.css';
  document.head.append(style);
  return new Promise((resolve, reject) => {
    style.addEventListener('error', reject, { once: true });
    style.addEventListener('load', () => {
      check(root).then(resolve, reject);
    }, { once: true });
  });
}

async function check(root) {
  const base = demoServices();
  const confirm = text => expect(root.textContent.includes(text), `Expected "${text}"`);
  const dispose = mount(root, { ...base, navigate() {}, adapters: { ...base.adapters,
    loadRakutenOffers: async () => ({ version: 1, checkedAt: base.clock.now(), offers: [{ merchant: 'CVS Pharmacy', rate: '5%' }] }),
  } });
  confirm('Amex EveryDay'); confirm('Physical card'); confirm('$8.40');
  await new Promise(resolve => setTimeout(resolve, 0));
  const rakuten = root.querySelector('.checkout-rakuten a');
  expect(rakuten?.getAttribute('href') === 'https://www.rakuten.com/in-store',
    'Rakuten shortcut must open the official directory without any account or store parameters');
  expect(rakuten.target === '_blank' && rakuten.relList.contains('noopener') && rakuten.relList.contains('noreferrer'),
    'The directory must open separately without a referrer');
  expect(root.querySelector('.checkout-payment').getBoundingClientRect().bottom < innerHeight,
    'Recommendation must fit above the fold');
  const field = root.querySelector('input');
  field.value = '49.99';
  root.querySelector('form').requestSubmit();
  confirm('$3.40');
  field.value = '1.234';
  root.querySelector('form').requestSubmit();
  expect(field.getAttribute('aria-invalid') === 'true', 'Invalid amount needs an accessible error');
  field.value = '';
  root.querySelector('form').requestSubmit();
  confirm('Estimated per $1');
  dispose();

  const label = '<img src=x onerror=alert(1)>';
  mount(root, { ...base, store: { ...base.store, label }, navigate() {}, privateMode: true });
  confirm(label);
  expect(!root.querySelector('img'), 'Merchant names are plain text');
  expect(!root.textContent.includes('Amex EveryDay'), 'Private mode must hide the recommendation');
  root.querySelector('.checkout-panel button').click();
  confirm('Amex EveryDay');
  mount(root, { ...base, navigate() {}, adapters: { online: () => false } });
  confirm('Offline');
  mount(root, { ...base, navigate() {}, clock: { now: () => '2030-01-01T00:00:00Z' } });
  confirm('expired');
  mount(root, { ...base, navigate() {}, calculators: { pick: () => ({
    cardId: null, reason: 'No usable card.', recoveryAction: 'Check these payment methods.',
  }) } });
  confirm('No usable card.');
}
