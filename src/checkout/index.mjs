import { directory, findRakutenOffer, loadRakutenOffers } from './rakuten.mjs';
import { artwork, icon } from '../shell/art.mjs';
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
 *
 * For automatic detection the host may also pass:
 * - store: null, with `heading`, while the store is still unknown. No pick is rendered then.
 * - note: a short line under the store name, such as its source and distance.
 * - tools: a node to show between the store name and the pick, such as a chooser or category control.
 * - changeStore: called instead of navigating when the shopper corrects the store; changeLabel names the button.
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
  const hasStore = Boolean(services.store);
  const kicker = make('p', hasStore ? 'At checkout' : 'Nearby', 'checkout-kicker');
  const chooser = () => (typeof services.changeStore === 'function' ? services.changeStore() : services.navigate('places'));
  if (hasStore) {
    const change = make('button', services.changeLabel ?? 'Change store', 'checkout-link');
    change.type = 'button';
    change.addEventListener('click', chooser);
    storeRow.append(make('h1', services.store.label));
    kicker.append(change);
  } else {
    storeRow.append(make('h1', services.heading ?? 'Choose a store'));
  }
  kicker.prepend(icon(doc, 'pin'));
  intro.append(kicker, storeRow);
  if (hasStore && services.note) intro.append(make('p', services.note, 'checkout-note'));
  const storeOptions = make('details', null, 'checkout-details store-options');
  storeOptions.append(make('summary', 'Store options'));
  const optionsOnly = hasStore && services.tools?.querySelector('.here-tools') && !services.tools.querySelector('.here-panel');
  if (services.tools) (optionsOnly ? storeOptions : intro).append(services.tools);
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
  amountForm.append(formRow);
  amountForm.hidden = !hasStore;
  const amount = make('details', null, 'checkout-details');
  amount.append(make('summary', 'Enter purchase amount'), amountForm);
  amount.hidden = !hasStore;
  page.append(top, intro, results, amount, error, storeOptions);
  if (hasStore && !services.privateMode) {
    const load = services.adapters?.loadRakutenOffers ?? loadRakutenOffers;
    Promise.resolve().then(load).then(snapshot => {
      if (!page.isConnected) return;
      const offer = findRakutenOffer(snapshot, services.store, services.clock.now());
      if (!offer) return;
      const lead = make('aside', null, 'checkout-rakuten checkout-panel');
      lead.append(make('strong', 'Rakuten · ' + offer.rate + ' advertised in store'));
      lead.append(make('p', 'Verify this location and activate before paying.'));
      const action = make('a', 'Open Rakuten to activate ↗', 'checkout-link');
      action.href = directory;
      action.target = '_blank';
      action.rel = 'noopener noreferrer';
      lead.append(action);
      results.after(lead);
    }).catch(() => { /* An unavailable directory never changes the card recommendation. */ });
  }
  storeOptions.hidden = !optionsOnly;
  if (optionsOnly && services.store.confidence !== 'confirmed') {
    storeOptions.open = true;
  }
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

  const explanation = make('details', null, 'checkout-details breakdown');
  function detail(title, rows) {
    if (!rows.length) return;
    const section = make('section');
    section.append(make('strong', title));
    const list = make('ul');
    for (const row of rows) list.append(make('li', row));
    section.append(list);
    explanation.append(section);
  }

  function render() {
    if (!services.store) {
      results.replaceChildren();
      return;
    }
    const cents = parseAmount(field.value);
    const pick = services.calculators.pick(cents);
    const offline = services.adapters?.online?.() === false;
    if (results.contains(storeOptions)) results.after(storeOptions);
    results.replaceChildren();
    if (offline) results.append(make('p', 'Offline · Check offer terms before paying.', 'checkout-notice'));
    if (services.privateMode) {
      stateMessage('Your card pick is ready. Reveal it when you can view the screen privately.',
        'Show card', () => { services = { ...services, privateMode: false }; render(); });
      return;
    }
    if (!pick.cardId) {
      stateMessage(pick.reason + ' ' + (pick.recoveryAction ?? ''), 'Choose store', chooser);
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
    const art = artwork(doc, services.productId?.(pick.cardId));
    const head = make('div', null, 'pick-head');
    head.append(make('p', 'Best card', 'checkout-kicker'), badge);
    const base = pick.rewards?.find(reward => !reward.offerId && reward.source !== 'rakuten');
    const rate = make('div', null, 'pick-rate');
    if (base && pick.perDollar) {
      const units = base.units.numerator / base.units.denominator;
      const cash = base.currency === 'cashback-cents';
      rate.append(make('strong', Number(units.toFixed(3)) + (cash ? '%' : '×')),
        make('span', cash ? 'cash back' : (currency[base.currency] ?? 'points')));
    }
    card.append(art, head, name, rate);
    if (!pick.perDollar || !base) card.append(estimate);
    explanation.replaceChildren(make('summary', 'Why this card?'));
    if (pick.perDollar && base) explanation.append(estimate);
    const cap = pick.conditions?.find(note => note.includes('capped earn rate'));
    const reason = cap && pick.reason === 'Highest confirmed reward value.'
      ? (cap.startsWith('Enter') ? 'Enter the purchase amount to check the bonus rate.'
        : 'Using the base rate until you confirm remaining spend in Cards.')
      : pick.reason;
    results.append(card, make('p', reason, 'checkout-reason'));
    const flags = new Set(pick.uncertaintyFlags ?? []);
    // A detected store knows neither its payment methods nor its networks. One line covers both.
    if (flags.has('method-acceptance-unknown') && flags.has('network-acceptance-unknown')) {
      results.append(make('p', 'Check that the store takes this card and payment method before you pay.', 'checkout-notice'));
      flags.delete('method-acceptance-unknown');
      flags.delete('network-acceptance-unknown');
    }
    for (const flag of flags) {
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
    if (optionsOnly && services.store.confidence !== 'confirmed') {
      results.append(storeOptions);
    }
    results.append(explanation);
    if (services.adapters?.record) {
      const button = make('button', 'Record this payment', 'checkout-link');
      button.type = 'button';
      button.addEventListener('click', () => {
        // The host may save the store first. A failure there is shown, not thrown, from this click.
        Promise.resolve(services.adapters.record({ pick, cents })).catch(() => {
          error.textContent = 'The payment was not recorded. Try again.';
        });
      });
      button.classList.add('record-payment');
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
