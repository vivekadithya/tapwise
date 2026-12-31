import { normalizeProfile } from './profile.mjs';

const currencyNames = {
  'membership-rewards': 'Membership Rewards', 'wells-fargo-rewards': 'Wells Fargo Rewards',
  bonvoy: 'Marriott Bonvoy', 'ultimate-rewards': 'Ultimate Rewards',
};

function integer(value) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error('Enter a whole, nonnegative amount.');
  return Number(value);
}

function timedEntry(type, quantity, start, end) {
  if (!quantity && !start && !end) return null;
  if (!quantity || !start || !end || start >= end) throw new Error('Enter the amount and a valid date range.');
  const before = new Date(start + 'T00:00:00');
  const after = new Date(end + 'T00:00:00');
  return { ...type, confirmed: true, start: before.toISOString(), end: after.toISOString() };
}

/** One local shopper wallet. The host supplies repository, shopperId, clock and catalog. */
export function mount(root, { repository, shopperId, clock, catalog, adapters = {} }) {
  const doc = root.ownerDocument;
  const add = (tag, text, parent) => {
    const node = doc.createElement(tag);
    if (text) node.textContent = text;
    parent?.append(node);
    return node;
  };
  const screen = add('section');
  screen.className = 'checkout places wallet';
  add('h1', 'Cards and rewards', screen);
  const status = add('p', 'Loading cards…', screen);
  status.setAttribute('role', 'status');
  root.replaceChildren(screen);
  const { products, rules } = catalog(clock.now());
  const form = add('form');
  const rows = [];

  function input(parent, labelText, value = '', type = 'text') {
    const label = add('label', labelText, parent);
    const field = add('input', '', label);
    field.type = type;
    if (type === 'checkbox') field.checked = value;
    else field.value = value;
    return field;
  }
  function select(parent, labelText, options, selected) {
    const label = add('label', labelText, parent);
    const field = add('select', '', label);
    for (const [value, text] of options) {
      const option = add('option', text, field);
      option.value = value;
    }
    field.value = selected;
    return field;
  }
  function button(text, target, type = 'button') {
    const control = add('button', text, target);
    control.type = type;
    return control;
  }

  let snapshot;
  let removed = false;
  let name, privacy;
  const valuationInputs = new Map();
  const cardList = add('div');
  function cardEditor(card = {}, target = cardList) {
    const box = add('fieldset', '', target);
    add('legend', 'Card', box);
    const product = select(box, 'Card product', [['', 'Choose a card'], ...products.map(p => [p.productId, p.label])], card.productId ?? '');
    const ownership = select(box, 'Ownership', [['owner', 'My card'], ['authorized', 'Authorized user']], card.ownership ?? 'owner');
    const enabled = input(box, 'Available for recommendations ', card.enabled ?? true, 'checkbox');
    const applePay = input(box, 'Available in Apple Pay ', card.methods?.includes('applePay') ?? false, 'checkbox');
    const physical = input(box, 'Carry the physical card ', card.methods?.includes('physical') ?? false, 'checkbox');
    const preferred = input(box, 'My Apple Pay default ', card.default ?? false, 'checkbox');
    const facts = add('details', '', box);
    add('summary', 'Reward counters and caps', facts);
    add('p', 'Enter only confirmed values. The end date is the first day outside the period.', facts);
    const capData = add('div', '', facts);
    let readers;
    const localDate = value => {
      if (!value) return '';
      const d = new Date(value);
      return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    };
    function counterFields(container, label, prior, key, filter, multiplier = 1) {
      add('p', label, container);
      const count = input(container, key === 'count' ? 'Posted qualifying purchases' : 'Remaining eligible spend (whole USD)',
        prior ? String(prior[key] / multiplier) : '');
      count.inputMode = 'numeric';
      const start = input(container, 'Period start', localDate(prior?.start), 'date');
      const end = input(container, 'Period end (exclusive)', localDate(prior?.end), 'date');
      return () => timedEntry({ ...filter, [key]: count.value ? integer(count.value) * multiplier : 0 },
        count.value, start.value, end.value);
    }
    function dates() {
      capData.replaceChildren();
      const sameProduct = product.value === card.productId;
      const selected = rules.filter(rule => rule.productId === product.value);
      const cycle = selected.some(rule => rule.condition?.type === 'cyclePurchaseCount');
      const groups = [...new Set(selected.flatMap(rule => rule.cap ? [rule.cap.groupId] : []))];
      readers = {
        counters: cycle ? [counterFields(capData, 'Billing cycle', sameProduct ? card.counters?.[0] : null,
          'count', { type: 'cyclePurchaseCount' })] : [],
        caps: groups.map(groupId => counterFields(capData, `Spending cap · ${groupId}`,
          sameProduct ? card.caps?.find(cap => cap.groupId === groupId) : null, 'remainingCents', { groupId }, 100)),
      };
      if (!cycle && !groups.length) add('p', 'No spending cap or billing cycle counter for this card.', capData);
    }
    product.addEventListener('change', dates);
    dates();
    const record = () => ({
      cardId: card.cardId ?? 'card-' + doc.defaultView.crypto.randomUUID(), productId: product.value,
      ownership: ownership.value, enabled: enabled.checked, default: preferred.checked,
      methods: [...applePay.checked ? ['applePay'] : [], ...physical.checked ? ['physical'] : []],
      counters: readers.counters.map(read => read()).filter(Boolean),
      caps: readers.caps.map(read => read()).filter(Boolean),
    });
    rows.push(record);
    button('Remove card', box).addEventListener('click', () => {
      rows.splice(rows.indexOf(record), 1);
      box.remove();
    });
  }

  repository.read(shopperId).then(value => {
    if (removed) return;
    snapshot = value;
    status.textContent = '';
    const profile = snapshot.state.profile;
    name = input(form, 'Shopper label', profile?.displayName ?? '');
    name.required = true;
    privacy = input(form, 'Hide card details in arrival reminders ', profile?.reminderPrivate ?? true, 'checkbox');
    const values = add('details', '', form);
    add('summary', 'Point values (cents per point)', values);
    for (const [key, label] of Object.entries(currencyNames)) {
      const value = profile?.valuations[key];
      const field = input(values, label, value == null ? '' : String(value / 10000));
      field.inputMode = 'decimal';
      valuationInputs.set(key, field);
    }
    form.append(cardList);
    for (const card of profile?.cards ?? []) cardEditor(card);
    button('Add card', form).addEventListener('click', () => cardEditor());
    const save = button('Save cards', form, 'submit');
    form.addEventListener('submit', async event => {
      event.preventDefault();
      save.disabled = true;
      try {
        const valuations = Object.fromEntries([...valuationInputs].map(([key, field]) => [key, field.value]));
        const profile = normalizeProfile(shopperId, name.value, privacy.checked, valuations, rows.map(read => read()));
        const state = { ...snapshot.state, profile };
        const revision = await repository.change(shopperId, snapshot.revision, state);
        snapshot = { state, revision };
        // Reload on save to use the newly allocated card IDs on later edits.
        rows.length = 0;
        cardList.replaceChildren();
        for (const card of profile.cards) cardEditor(card);
        status.textContent = 'Cards saved.';
        adapters.walletSaved?.(profile);
      } catch (error) {
        status.textContent = error.code === 'CONFLICT'
          ? 'Another tab changed this wallet. Reopen Cards to reload it.' : error.message;
      } finally { save.disabled = false; }
    });
    screen.append(form);
  }).catch(() => { status.textContent = 'Cards could not be loaded. Reopen Cards to try again.'; });

  return () => { removed = true; screen.remove(); };
}
