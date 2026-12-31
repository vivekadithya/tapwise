import { parseAmount } from './amount.mjs';

const dollars = cents => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
const payment = method => method === 'applePay' ? 'Apple Pay' : 'Physical card';
const currency = {
  'membership-rewards': 'Membership Rewards', bonvoy: 'Bonvoy points',
  'wells-fargo-rewards': 'Wells Fargo points', 'ultimate-rewards': 'Ultimate Rewards',
};
const cautions = {
  'method-acceptance-unknown': 'Confirm this payment method at the register.',
  'network-acceptance-unknown': 'Confirm the store accepts this card network.',
  'category-unconfirmed': 'Confirm the store category to check for higher earnings.',
  'valuation-unknown': 'A point value is missing. The estimate may be incomplete.',
  'base-rate-unknown': 'Base earnings are unavailable for this card.',
};

function entry(doc, element, text, className) {
  const node = doc.createElement(element);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

/**
 * The host supplies store, clock.now(), calculators.pick(cents), cardLabel(id),
 * navigate('places'), and optional adapters for refresh, record, and connectivity.
 */
export function mount(root, services) {
  const doc = root.ownerDocument;
  const make = (element, text, className) => entry(doc, element, text, className);
  const page = make('section', null, 'checkout');
  const top = make('header', null, 'checkout-header');
  const brand = make('span', 'TapWise', 'checkout-brand');
  top.append(brand);
  if (services.preview) top.append(make('span', 'Demo', 'checkout-tag'));
  const intro = make('div', null, 'checkout-intro');
  const storeRow = make('div', null, 'checkout-store');
  const change = make('button', 'Change store', 'checkout-link');
  change.type = 'button';
  change.addEventListener('click', () => services.navigate('places'));
  storeRow.append(make('h1', services.store.label), change);
  intro.append(make('p', 'AT CHECKOUT', 'checkout-kicker'), storeRow);
  const results = make('div');
  results.setAttribute('aria-live', 'polite');
  const amountForm = make('form', null, 'checkout-form');
  const label = make('label', 'Eligible subtotal');
  const formRow = make('div', null, 'checkout-fields');
  const field = make('input');
  field.type = 'text';
  field.inputMode = 'decimal';
  field.placeholder = 'Optional';
  field.autocomplete = 'off';
  label.append(field);
  const submit = make('button', 'Update');
  const error = make('p', null, 'checkout-error');
  error.setAttribute('role', 'alert');
  formRow.append(label, submit);
  amountForm.append(formRow, error);
  page.append(top, intro, results, amountForm);
  root.replaceChildren(page);

  const cardName = id => services.cardLabel(id) || 'Selected card';
  const refresh = async () => {
    results.replaceChildren(make('p', 'Updating recommendation…', 'checkout-panel'));
    try {
      await services.adapters.refresh();
      render();
    } catch {
      results.replaceChildren(make('p', 'Refresh failed. Try updating the subtotal or choosing another store.', 'checkout-panel'));
    }
  };

  function stateMessage(text, actionLabel, action) {
    const panel = make('section', null, 'checkout-panel');
    panel.append(make('p', text));
    if (action) {
      const button = make('button', actionLabel, 'checkout-link');
      button.type = 'button';
      button.addEventListener('click', action);
      panel.append(button);
    }
    results.append(panel);
  }

  function detail(title, rows) {
    if (!rows.length) return;
    const section = make('details', null, 'checkout-details');
    section.append(make('summary', title));
    const list = make('ul');
    for (const row of rows) list.append(make('li', row));
    section.append(list);
    results.append(section);
  }

  function render() {
    const cents = parseAmount(field.value);
    const pick = services.calculators.pick(cents);
    const offline = services.adapters?.online?.() === false;
    results.replaceChildren();
    if (offline) results.append(make('p', 'Offline · Check offer terms before paying.', 'checkout-notice'));
    if (services.privateMode) {
      stateMessage('Your card pick is ready. Reveal it when you can view the screen privately.',
        'Show card', () => { services = { ...services, privateMode: false }; render(); });
      return;
    }
    if (!pick.cardId) {
      stateMessage(pick.reason + ' ' + (pick.recoveryAction ?? ''), 'Choose store', () => services.navigate('places'));
      return;
    }
    if (Date.parse(pick.validUntil) <= Date.parse(services.clock.now())) {
      stateMessage('This recommendation has expired. Refresh before paying.',
        'Refresh', services.adapters?.refresh ? refresh : undefined);
      return;
    }

    const card = make('section', null, 'checkout-pick');
    const name = make('h2', cardName(pick.cardId));
    const badge = make('p', payment(pick.method), 'checkout-payment');
    const estimate = make('div', null, 'checkout-estimate');
    estimate.append(make('span', pick.perDollar ? 'Estimated per $1' : 'Estimated rewards'),
      make('strong', pick.estimatedCents == null ? 'Unavailable' : dollars(pick.estimatedCents)));
    card.append(make('p', 'RECOMMENDED CARD', 'checkout-kicker'), name, badge, estimate);
    results.append(card, make('p', pick.reason, 'checkout-reason'));
    for (const flag of pick.uncertaintyFlags ?? []) {
      if (cautions[flag]) results.append(make('p', cautions[flag], 'checkout-notice'));
    }
    if ((pick.rewards ?? []).some(reward => reward.source === 'rakuten')) {
      results.append(make('p', 'Use the linked physical card for this Rakuten offer.', 'checkout-notice'));
    }
    if (pick.thresholdFallback) {
      const fallback = pick.thresholdFallback;
      results.append(make('p',
        `Offer minimum ${dollars(fallback.thresholdCents)}. At ${dollars(fallback.thresholdCents - 1)}: ${cardName(fallback.cardId)} · ${payment(fallback.method)}.`,
        'checkout-notice'));
    }
    detail('Rewards breakdown', (pick.rewards ?? []).map(({ units, currency: unit, offerId, source }) => {
      const quantity = units.numerator / units.denominator;
      const description = source === 'rakuten' ? 'Rakuten' : offerId ? 'Offer' : 'Card earnings';
      return `${description} · ${unit === 'cashback-cents' ? dollars(quantity)
        : `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 }).format(quantity)} ${currency[unit] ?? unit}`}`;
    }));
    detail('Other payment options', (pick.alternatives ?? []).map(other =>
      `${cardName(other.cardId)} · ${payment(other.method)} · ${other.estimatedCents == null
        ? 'Value unavailable' : dollars(other.estimatedCents) + (pick.perDollar ? ' per $1' : '')}`));
    detail('Offer conditions', [...new Set([...(pick.conditions ?? []),
      ...(pick.conditionalOffers ?? []).map(offer => offer.thresholdCents
        ? `${cardName(offer.cardId)} · ${dollars(offer.thresholdCents)} minimum · ${offer.reason}`
        : offer.reason)])]);
    if (services.adapters?.record) {
      const button = make('button', 'Record this payment', 'checkout-link');
      button.type = 'button';
      button.addEventListener('click', () => services.adapters.record({ pick, cents }));
      results.append(button);
    }
  }

  function update(event) {
    event.preventDefault();
    try {
      parseAmount(field.value);
      error.textContent = '';
      field.removeAttribute('aria-invalid');
      render();
    } catch (failure) {
      if (!(failure instanceof RangeError)) throw failure;
      error.textContent = 'Enter a dollar amount with up to two decimal places.';
      field.setAttribute('aria-invalid', 'true');
      field.focus();
    }
  }
  amountForm.addEventListener('submit', update);
  if (services.initialCents != null) field.value = (services.initialCents / 100).toFixed(2);
  render();
  return () => page.remove();
}
