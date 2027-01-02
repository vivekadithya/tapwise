import { artwork } from '../shell/art.mjs';
import { benefits } from './benefits.mjs';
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
  screen.className = 'checkout places wallet card-picker';
  const title = add('h1', '', screen);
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
    if (type === 'checkbox') { label.classList.add('wallet-check'); field.checked = value; }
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
  cardList.className = 'product-list';
  const settings = add('details');
  const customization = add('div');
  const methods = add('div');
  methods.className = 'method-choice';
  methods.setAttribute('role', 'group');
  methods.setAttribute('aria-label', 'How you pay with new cards');
  let method = 'applePay', save, onboarding, sheet, sheetBody, sheetTitle, sheetStatus, redraw;

  function refresh() {
    const count = rows.filter(row => row.selected).length;
    save.disabled = onboarding && !count;
    save.textContent = !onboarding ? 'Save changes' : count
      ? 'Continue with ' + count + (count === 1 ? ' card' : ' cards') : 'Select your cards';
    for (const row of rows) {
      if (onboarding) row.toggle.setAttribute('aria-pressed', String(row.selected));
      else { row.toggle.removeAttribute('aria-pressed'); row.toggle.setAttribute('aria-haspopup', 'dialog'); }
      row.box.hidden = !row.selected;
      row.toggle.hidden = !onboarding && !row.selected;
    }
    customization.hidden = !onboarding || !count;
  }

  function cancelSheet() {
    if (sheet?.open) sheet.close();
    sheetBody?.replaceChildren();
    if (sheetStatus) sheetStatus.textContent = '';
    redraw?.(snapshot.state.profile?.cards ?? []);
  }

  function openEditor(row) {
    sheetTitle.textContent = row.product.label;
    sheetStatus.textContent = '';
    sheetBody.replaceChildren(row.box);
    row.box.hidden = false;
    row.box.open = true;
    const actions = add('div', '', sheetBody);
    actions.className = 'wallet-sheet-actions';
    button('Save card', actions, 'submit');
    if (row.existing) {
      const remove = button('Remove card', actions);
      remove.className = 'wallet-remove-button';
      remove.addEventListener('click', () => {
        if (!doc.defaultView.confirm('Remove this card from your wallet?')) return;
        row.selected = false;
        row.preferred.checked = false;
        form.requestSubmit();
      });
    }
    if (!sheet.open) sheet.showModal();
  }

  function openCatalog() {
    sheetTitle.textContent = 'Add a card';
    sheetStatus.textContent = '';
    sheetBody.replaceChildren();
    const search = input(sheetBody, 'Search cards', '', 'search');
    search.className = 'wallet-catalog-search';
    search.placeholder = 'Card name or issuer';
    add('p', 'Search supported cards. Rewards for other cards are not yet available.', sheetBody);
    const list = add('div', '', sheetBody);
    list.className = 'wallet-catalog-list';
    function renderCatalog() {
      list.replaceChildren();
      const query = search.value.trim().toLocaleLowerCase();
      const matches = products.filter(product => product.label.toLocaleLowerCase().includes(query));
      if (!matches.length) add('p', 'No supported cards found.', list);
      for (const product of matches) {
        const choice = button(product.label, list);
        choice.className = 'wallet-catalog-option';
        choice.addEventListener('click', () => {
          const row = rows.find(item => item.product.productId === product.productId && !item.selected) ?? cardEditor(product);
          row.selected = true;
          refresh();
          openEditor(row);
        });
      }
    }
    search.addEventListener('input', renderCatalog);
    search.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); list.querySelector('button')?.click(); }
    });
    renderCatalog();
    sheet.showModal();
    search.focus();
  }

  function cardEditor(product, card = {}) {
    const selected = rules.filter(rule => rule.productId === product.productId);
    const info = benefits(selected);
    const toggle = button('', cardList);
    toggle.className = 'product wallet-card-row';
    toggle.dataset.product = product.productId;
    toggle.setAttribute('aria-label', product.label);
    toggle.append(artwork(doc, product.productId, true));
    const copy = add('span', '', toggle);
    add('strong', product.label, copy);
    const summary = add('small', info.highlight, copy);
    const marker = add('span', onboarding ? '' : '›', toggle);
    marker.className = onboarding ? 'tick' : 'wallet-row-arrow';
    marker.setAttribute('aria-hidden', 'true');
    const box = add('details', '', customization);
    add('summary', product.label, box);
    const terms = onboarding ? box : add('details', '', box);
    if (!onboarding) add('summary', 'Rewards & issuer terms', terms);
    for (const line of info.lines) add('p', line, terms);
    if (product.sourceUrl) {
      const source = add('a', 'Issuer terms ↗', terms);
      source.href = product.sourceUrl;
      source.target = '_blank';
      source.rel = 'noopener noreferrer';
    }
    const ownership = select(box, 'Ownership', [['owner', 'My card'], ['authorized', 'I am an authorized user'], ['shared', 'My partner’s card (I can use it)']], card.ownership ?? 'owner');
    add('p', 'Only add a shared card if you are permitted to use it.', box).className = 'wallet-owner-hint';
    const enabled = input(box, 'Available for recommendations ', card.enabled ?? true, 'checkbox');
    const applePay = input(box, 'Available in Apple Pay ', card.methods?.includes('applePay') ?? method !== 'physical', 'checkbox');
    const physical = input(box, 'Carry the physical card ', card.methods?.includes('physical') ?? method !== 'applePay', 'checkbox');
    const preferred = input(box, 'My Apple Pay default ', card.default ?? false, 'checkbox');
    const facts = add('details', '', box);
    add('summary', 'Reward counters and caps', facts);
    add('p', 'Enter only confirmed values. The end date is the first day outside the period.', facts);
    const capData = add('div', '', facts);
    let readers;
    let editedPeriods = false;
    facts.addEventListener('input', () => { editedPeriods = true; });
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
      const cycle = selected.some(rule => rule.condition?.type === 'cyclePurchaseCount');
      const groups = [...new Set(selected.flatMap(rule => rule.cap ? [rule.cap.groupId] : []))];
      readers = {
        counters: cycle ? [counterFields(capData, 'Billing cycle', card.counters?.[0],
          'count', { type: 'cyclePurchaseCount' })] : [],
        caps: groups.map(groupId => counterFields(capData, 'Spending cap',
          card.caps?.find(cap => cap.groupId === groupId), 'remainingCents', { groupId }, 100)),
      };
      facts.hidden = !cycle && !groups.length;
    }
    dates();
    const record = () => ({
      cardId: card.cardId ?? 'card-' + doc.defaultView.crypto.randomUUID(), productId: product.productId,
      ownership: ownership.value, enabled: enabled.checked, default: preferred.checked,
      methods: [...applePay.checked ? ['applePay'] : [], ...physical.checked ? ['physical'] : []],
      counters: editedPeriods ? readers.counters.map(read => read()).filter(Boolean) : card.counters ?? [],
      caps: editedPeriods ? readers.caps.map(read => read()).filter(Boolean) : card.caps ?? [],
    });
    const row = { toggle, box, record, product, existing: Boolean(card.cardId), selected: Boolean(card.cardId), preferred,
      setMethod(value) {
        if (card.cardId) return;
        applePay.checked = value !== 'physical';
        physical.checked = value !== 'applePay';
        updateMethod();
      },
    };
    function updateMethod() {
      if (!applePay.checked || !enabled.checked) preferred.checked = false;
      preferred.disabled = !applePay.checked || !enabled.checked;
      if (!onboarding && row.selected) {
        const available = [applePay.checked && 'Apple Pay', physical.checked && 'Physical'].filter(Boolean);
        const owner = ownership.value === 'shared' ? 'Partner’s card · ' : ownership.value === 'authorized' ? 'Authorized user · ' : '';
        summary.textContent = enabled.checked && available.length ? owner + available.join(' + ') + ' · ' + info.highlight : owner + 'Paused';
      } else summary.textContent = info.highlight;
    }
    for (const field of [applePay, physical, enabled, ownership]) field.addEventListener('change', updateMethod);
    preferred.addEventListener('change', () => {
      if (preferred.checked) for (const other of rows) if (other !== row) other.preferred.checked = false;
    });
    rows.push(row);
    updateMethod();
    toggle.addEventListener('click', () => {
      if (!onboarding) { openEditor(row); return; }
      row.selected = !row.selected;
      if (!row.selected) preferred.checked = false;
      updateMethod();
      refresh();
    });
    const addCopy = button('Add another copy', box);
    addCopy.hidden = !onboarding;
    addCopy.addEventListener('click', () => {
      const copy = cardEditor(product);
      copy.toggle.click();
      copy.box.open = true;
      copy.box.querySelector('summary').focus();
    });
    return row;
  }

  repository.read(shopperId).then(value => {
    if (removed) return;
    snapshot = value;
    status.textContent = '';
    const profile = snapshot.state.profile;
    onboarding = !profile?.cards.length;
    title.textContent = onboarding ? 'Choose your cards' : 'Your cards';
    add('p', onboarding ? 'Tap the cards you use. We’ll fill in the rewards.' : 'Tap a card to edit its payment methods and details.', form).className = 'wallet-intro';
    for (const [key,label] of [['applePay','Apple Pay'],['physical','Physical'],['both','Both']]) {
      const option = button(label, methods);
      option.setAttribute('aria-pressed', String(key === method));
      option.addEventListener('click', () => {
        method = key;
        for (const control of methods.children) control.setAttribute('aria-pressed', String(control === option));
        for (const row of rows) row.setMethod(key);
      });
    }
    if (onboarding) {
      add('p', 'Choose how you usually pay with these cards. You can change each card later.', form).className = 'wallet-intro';
      form.append(methods);
    }
    form.append(cardList);
    if (!onboarding) {
      cardList.classList.add('wallet-list');
      const addCard = button('+ Add card', form);
      addCard.className = 'wallet-add-button';
      addCard.addEventListener('click', openCatalog);
    }
    add('summary', 'Card details & preferences', settings);
    settings.append(customization);
    const values = add('details', '', settings);
    add('summary', 'Point values (cents per point)', values);
    add('p', 'These starting estimates are editable. Use your own travel values to compare cards.', values);
    const estimates = { 'membership-rewards': '1.5', 'ultimate-rewards': '1.5', 'wells-fargo-rewards': '1', bonvoy: '0.7' };
    for (const [key, label] of Object.entries(currencyNames)) {
      const value = profile?.valuations[key];
      const existing = profile?.cards.some(card => products.some(p => p.productId === card.productId && p.currency === key));
      const field = input(values, label, value == null ? (existing ? '' : estimates[key]) : String(value / 10000));
      field.inputMode = 'decimal';
      valuationInputs.set(key, field);
    }
    name = input(settings, 'Shopper label', profile?.displayName ?? adapters.defaultLabel ?? 'Me');
    privacy = input(settings, 'Hide card details in arrival reminders ', profile?.reminderPrivate ?? true, 'checkbox');
    if (!onboarding) {
      // Card-specific controls live in the sheet. Global preferences remain available here.
      customization.hidden = true;
      settings.querySelector('summary').textContent = 'Wallet preferences';
    }
    form.append(settings);
    const footer = add('div', '', form);
    footer.className = 'wallet-footer';
    footer.append(status);
    save = button('', footer, 'submit');
    add('small', 'On this device · Editable point estimates', footer);
    if (!onboarding) {
      sheet = add('dialog', '', form);
      sheet.className = 'wallet-sheet';
      const head = add('div', '', sheet);
      head.className = 'wallet-sheet-header';
      sheetTitle = add('h2', '', head);
      sheetTitle.id = 'wallet-sheet-title';
      sheet.setAttribute('aria-labelledby', sheetTitle.id);
      const close = button('Close', head);
      close.addEventListener('click', cancelSheet);
      sheetBody = add('div', '', sheet);
      sheetBody.className = 'wallet-sheet-body';
      sheetStatus = add('p', '', sheet);
      sheetStatus.setAttribute('role', 'status');
      sheet.addEventListener('cancel', event => { event.preventDefault(); cancelSheet(); });
    }
    function draw(cards) {
      rows.length = 0;
      cardList.replaceChildren();
      customization.replaceChildren();
      for (const card of cards) cardEditor(products.find(p => p.productId === card.productId)
        ?? { productId: card.productId, label: card.productId }, card);
      for (const product of products) {
        if (!cards.some(c => c.productId === product.productId)) cardEditor(product);
      }
      refresh();
    }
    redraw = draw;
    draw(profile?.cards ?? []);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      save.disabled = true;
      try {
        const valuations = Object.fromEntries([...valuationInputs].map(([key, field]) => [key, field.value]));
        const profile = normalizeProfile(shopperId, name.value, privacy.checked, valuations, rows.filter(row => row.selected).map(row => row.record()));
        for (const card of profile.cards) {
          const original = snapshot.state.profile?.cards.find(c => c.cardId === card.cardId);
          if (original) card.valuations = original.valuations;
        }
        for (const [key, value] of Object.entries(snapshot.state.profile?.valuations ?? {})) {
          if (!valuationInputs.has(key)) profile.valuations[key] = value;
        }
        const state = { ...snapshot.state, profile };
        const revision = await repository.change(shopperId, snapshot.revision, state);
        snapshot = { state, revision };
        // Reload on save to use the newly allocated card IDs on later edits.
        if (removed) return;
        if (sheet?.open) sheet.close();
        sheetBody?.replaceChildren();
        draw(profile.cards);
        status.textContent = 'Cards saved.';
        adapters.walletSaved?.(profile);
      } catch (error) {
        settings.open = true;
        status.textContent = error.code === 'CONFLICT'
          ? 'Another tab changed this wallet. Reopen Cards to reload it.' : error.message;
        if (sheetStatus) sheetStatus.textContent = status.textContent;
      } finally { refresh(); }
    });
    screen.append(form);
  }).catch(() => { status.textContent = 'Cards could not be loaded. Reopen Cards to try again.'; });

  return () => { removed = true; screen.remove(); };
}
