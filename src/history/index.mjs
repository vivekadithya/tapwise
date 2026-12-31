import { commitPurchase, recordPurchase } from './record.mjs';
import { parseAmount } from '../checkout/amount.mjs';

export { commitPurchase, recordPurchase };

const submitText = { confirm: 'Confirm purchase', correct: 'Save corrections', refund: 'Confirm refund', reverse: 'Confirm reversal' };

function money(cents) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

function picker(document, name, choices, value) {
  const select = document.createElement('select');
  select.name = name;
  for (const [key, text] of choices) {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = text;
    select.append(option);
  }
  if (value != null && choices.some(([key]) => key === value)) select.value = value;
  return select;
}

function input(document, name, value = '', type = 'text') {
  const control = document.createElement('input');
  control.name = name;
  control.value = value;
  control.type = type;
  return control;
}

function labeled(document, text, control) {
  const label = document.createElement('label');
  label.append(text, control);
  return label;
}

function button(document, text, type = 'button') {
  const control = document.createElement('button');
  control.type = type;
  control.textContent = text;
  return control;
}

function paragraph(document, text) {
  const line = document.createElement('p');
  line.textContent = text;
  return line;
}

function amountText(cents) {
  return cents == null ? '' : (cents / 100).toFixed(2);
}

function amountValue(control) {
  try { return parseAmount(control.value); }
  catch { throw new TypeError('Enter a dollar amount with up to two decimal places.'); }
}

function reportValue(currency, units) {
  if (!currency.value.trim() && !units.value.trim()) return null;
  if (!currency.value.trim() || !/^\d+$/.test(units.value) || !Number.isSafeInteger(Number(units.value))) {
    throw new TypeError('Enter a reward currency and a whole number of reported units.');
  }
  return { items: [{ currency: currency.value.trim(), units: { numerator: Number(units.value), denominator: 1 } }] };
}

/** Mount history for `services.shopperId` with repository, clock and optional checkout context. */
export function mount(root, services) {
  const document = root.ownerDocument;
  const { repository, clock, shopperId, checkout } = services;
  const issueId = services.idFactory ?? (() => globalThis.crypto.randomUUID());
  const section = document.createElement('section');
  section.className = 'checkout purchase-history';
  const title = document.createElement('h1');
  title.textContent = 'Purchase history';
  const status = paragraph(document, 'Loading purchase history…');
  status.setAttribute('role', 'status');
  const content = document.createElement('div');
  section.append(title, status, content);
  root.replaceChildren(section);
  let disposed = false;
  let busy = false;
  let revision;
  let state;
  let selection = null;
  let capture = checkout;

  function uniqueStores() {
    const stores = new Map(state.stores.map(store => [store.storeId, store.label]));
    if (capture?.store?.storeId) stores.set(capture.store.storeId, capture.store.label);
    return [...stores];
  }

  function cardOptions() {
    const catalog = services.calculators?.catalog?.(clock.now());
    const names = new Map((catalog?.products ?? []).map(product => [product.productId, product.label]));
    return (state.profile?.cards ?? []).map(card => [card.cardId, card.label ?? names.get(card.productId) ?? card.productId]);
  }

  function eventFields(details) {
    return { version: 1, id: issueId(), shopperId, occurredAt: clock.now(), ...details };
  }

  async function save(makeEvent) {
    if (busy || disposed) return;
    busy = true;
    try {
      const event = makeEvent();
      const result = await commitPurchase(repository, event, { expectedRevision: revision });
      if (disposed) return;
      ({ state, revision } = result);
      selection = null;
      capture = null;
      status.textContent = event.type === 'tap' ? 'Wallet tap saved for confirmation.' : 'Purchase history saved.';
      render();
      services.adapters?.onSaved?.(result);
    } catch (error) {
      if (disposed) return;
      status.textContent = error.code === 'CONFLICT' ? 'Purchase history changed. Reloaded the latest entries.' : error.message;
      if (error.code === 'CONFLICT') {
        selection = null;
        try { await load(false); } catch { status.textContent = 'Purchase history could not be reloaded.'; }
      }
    } finally {
      busy = false;
    }
  }

  function purchaseForm(stores, cards) {
    const form = document.createElement('form');
    const row = selection?.row;
    const type = selection?.type ?? 'confirm';
    const store = picker(document, 'store', [['', 'Select a store'], ...stores], row?.storeId ?? capture?.store?.storeId);
    const card = picker(document, 'card', [['', 'Select a card'], ...cards], row?.actualCardId ?? capture?.pick?.cardId);
    const method = picker(document, 'method', [['physical', 'Physical card'], ['applePay', 'Apple Pay']], row?.method ?? capture?.pick?.method);
    const amount = input(document, 'amount', amountText(type === 'refund' ? null : row?.amountCents ?? capture?.cents));
    amount.inputMode = 'decimal';
    const counts = input(document, 'counts', '', 'checkbox');
    counts.checked = row?.confirmation === 'confirmed' ? row.countsForCycle === true : true;
    const full = input(document, 'full', '', 'checkbox');
    const seen = type === 'correct' ? row.observedRewards?.items : null;
    const editableReward = seen?.length === 1 && seen[0].units.denominator === 1 ? seen[0] : null;
    const currency = input(document, 'currency', editableReward?.currency ?? '');
    const units = input(document, 'units', editableReward?.units.numerator ?? '');
    units.inputMode = 'numeric';
    const claims = document.createElement('fieldset');
    const claimTitle = document.createElement('legend');
    claimTitle.textContent = 'Confirmed offer redemptions';
    const reported = new Map((row?.redeemedOffers ?? []).map(claim => [claim.offerId, amountText(claim.cents)]));
    let available = [];
    function showClaims() {
      const merchantId = state.stores.find(item => item.storeId === store.value)?.merchantId;
      available = state.offers.filter(item => item.merchantId === merchantId && item.eligibleCardIds.includes(card.value)
        && (item.method === null || item.method === method.value) && item.evidence?.kind !== 'public'
        && item.evidence?.publicLead !== true && (item.remainingUses !== 0 || reported.has(item.id)));
      claims.hidden = !available.length;
      claims.replaceChildren(claimTitle);
      for (const offer of available) {
        const redeemed = input(document, `redeemed-${offer.id}`, '', 'checkbox');
        redeemed.checked = reported.has(offer.id);
        const credit = input(document, `credit-${offer.id}`, reported.get(offer.id) ?? '');
        credit.inputMode = 'decimal';
        credit.disabled = !redeemed.checked;
        const description = offer.label ?? `${offer.source} offer ${offer.sourceOfferId}`;
        redeemed.addEventListener('change', () => {
          credit.disabled = !redeemed.checked;
          if (redeemed.checked) reported.set(offer.id, credit.value);
          else reported.delete(offer.id);
        });
        credit.addEventListener('input', () => reported.set(offer.id, credit.value));
        claims.append(labeled(document, `Confirm redemption · ${description}`, redeemed),
          labeled(document, 'Reported credit (optional)', credit));
      }
    }

    if (type === 'reverse') form.append(paragraph(document, 'Reverse this entry and adjust its tracked balances. The original record stays in history.'));
    else if (type === 'refund') form.append(labeled(document, 'Refund amount', amount), labeled(document, 'Refund the remaining purchase', full));
    else form.append(labeled(document, 'Store', store), labeled(document, 'Actual card', card),
      labeled(document, 'Actual payment method', method), labeled(document, 'Purchase amount (optional)', amount),
      labeled(document, 'Count this as a qualifying purchase', counts));
    if (type === 'confirm' || type === 'correct') {
      showClaims();
      for (const control of [store, card, method]) control.addEventListener('change', showClaims);
      form.append(claims);
    }
    if (type !== 'reverse' && (!seen?.length || editableReward)) {
      form.append(labeled(document, 'Reported reward currency (optional)', currency), labeled(document, 'Reported reward units', units));
    }

    function makeEvent(requestedType) {
      if (requestedType === 'reverse') return eventFields({ type: requestedType, purchaseId: row.id });
      if (requestedType === 'refund') return eventFields({ type: requestedType, purchaseId: row.id, full: full.checked,
        amountCents: amountValue(amount), observedRewards: reportValue(currency, units) });
      return eventFields({
        type: requestedType, ...(row ? { purchaseId: row.id } : {}), storeId: store.value,
        actualCardId: card.value || null, method: method.value, amountCents: amountValue(amount), countsForCycle: counts.checked,
        ...(requestedType === 'tap' ? {} : { redeemedOffers: [
          ...available.filter(item => reported.has(item.id))
            .map(item => ({ offerId: item.id, cents: amountValue({ value: reported.get(item.id) }) })),
          ...(row?.storeId === store.value && row.actualCardId === card.value && row.method === method.value
            ? (row.redeemedOffers ?? []).filter(item => !state.offers.some(offer => offer.id === item.offerId)) : []),
        ] }),
        ...(requestedType === 'tap' || (seen?.length && !editableReward) ? {} : { observedRewards: reportValue(currency, units) }),
        ...(capture?.pick && capture.store?.storeId === store.value && (!row || row.confirmation === 'pending')
          ? { pick: capture.pick, quotedSubtotalCents: capture.cents } : {}),
      });
    }

    form.append(button(document, submitText[type], 'submit'));
    form.addEventListener('submit', submit => { submit.preventDefault(); void save(() => makeEvent(type)); });
    if (!row) {
      const pending = button(document, 'Save pending Apple Pay tap');
      pending.addEventListener('click', () => void save(() => makeEvent('tap')));
      form.append(pending);
    } else {
      const cancel = button(document, 'Cancel');
      cancel.addEventListener('click', () => { selection = null; render(); });
      form.append(cancel);
    }
    return form;
  }

  function cycleForm(cards) {
    const details = document.createElement('details');
    const heading = document.createElement('summary');
    heading.textContent = 'Correct a billing-cycle count';
    const form = document.createElement('form');
    const card = picker(document, 'cycle-card', [['', 'Select a card'], ...cards]);
    const start = input(document, 'start');
    const end = input(document, 'end');
    const count = input(document, 'count');
    count.inputMode = 'numeric';
    form.append(paragraph(document, 'Use the start and exclusive end supplied by your issuer, in UTC ISO format.'),
      labeled(document, 'Card', card), labeled(document, 'Cycle start (UTC)', start), labeled(document, 'Cycle end (UTC)', end),
      labeled(document, 'Reported purchase count', count), button(document, 'Save billing count', 'submit'));
    form.addEventListener('submit', submit => {
      submit.preventDefault();
      void save(() => eventFields({ type: 'cycleCount', cardId: card.value, start: start.value.trim(), end: end.value.trim(),
        count: /^\d+$/.test(count.value) ? Number(count.value) : null }));
    });
    details.append(heading, form);
    return details;
  }

  function history(stores, cards) {
    const list = document.createElement('ul');
    const storeNames = new Map(stores);
    const cardNames = new Map(cards);
    for (const row of state.purchases.toSorted((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))) {
      const line = document.createElement('li');
      const status = { pending: 'Pending tap', confirmed: 'Confirmed purchase', refunded: 'Refund', reversed: 'Reversed' }[row.confirmation] ?? row.confirmation;
      line.append(paragraph(document, `${status} · ${storeNames.get(row.storeId) ?? 'Recorded store'} · ${row.amountCents === null ? 'Amount unavailable' : money(row.amountCents)}`));
      if (row.actualCardId) line.append(paragraph(document, `Paid with ${cardNames.get(row.actualCardId) ?? 'Recorded card'} · ${row.method === 'applePay' ? 'Apple Pay' : 'Physical card'}`));
      line.append(paragraph(document, row.occurredAt));
      if (row.recommendation) {
        const estimate = row.recommendation.estimatedCents === null ? 'Value unavailable' : money(row.recommendation.estimatedCents);
        line.append(paragraph(document, `Original estimate · ${estimate}${row.recommendation.perDollar ? ' per $1' : ''} · ${row.recommendation.quoteTime}`));
      }
      for (const reward of row.observedRewards?.items ?? []) {
        const { numerator, denominator } = reward.units;
        line.append(paragraph(document, `Reported rewards · ${denominator === 1 ? numerator : `${numerator}/${denominator}`} ${reward.currency}`));
      }
      const actions = row.confirmation === 'pending' ? [['confirm', 'Confirm tap'], ['reverse', 'Discard tap']]
        : row.confirmation === 'confirmed' ? [['correct', 'Correct'], ['refund', 'Record refund'], ['reverse', 'Reverse entry']]
          : row.confirmation === 'refunded' ? [['reverse', 'Reverse refund']] : [];
      for (const [type, label] of actions) {
        const action = button(document, label);
        action.addEventListener('click', () => { selection = { type, row }; render(); content.querySelector('form :is(input, select, button)')?.focus(); });
        line.append(action);
      }
      list.append(line);
    }
    return list;
  }

  function render() {
    if (disposed) return;
    const stores = uniqueStores();
    const cards = cardOptions();
    content.replaceChildren();
    const matchingTap = state.purchases.some(row => row.confirmation === 'pending' && row.storeId === capture?.store?.storeId);
    if (!selection && capture?.pick?.cardId && capture.store?.storeId && matchingTap) {
      content.append(paragraph(document, 'If this is a pending tap, choose Confirm tap in the list below. Use the form for a separate purchase.'));
    } else if (!selection && capture?.pick?.cardId && capture.store?.storeId) {
      const confirm = button(document, 'Confirm paid as recommended');
      confirm.addEventListener('click', () => void save(() => eventFields({ type: 'confirm', pick: capture.pick,
        storeId: capture.store.storeId, actualCardId: capture.pick.cardId, method: capture.pick.method,
        amountCents: capture.cents ?? null, quotedSubtotalCents: capture.cents ?? null })));
      content.append(confirm);
    }
    content.append(purchaseForm(stores, cards), cycleForm(cards), history(stores, cards));
  }

  async function load(clearStatus = true) {
    ({ state, revision } = await repository.read(shopperId));
    if (disposed) return;
    if (clearStatus) status.textContent = '';
    render();
  }

  void load().catch(() => { if (!disposed) status.textContent = 'Purchase history could not be loaded.'; });
  return () => { disposed = true; section.remove(); };
}
