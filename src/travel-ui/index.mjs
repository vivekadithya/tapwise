import { parseAmount } from '../checkout/amount.mjs';
import { validateRecord } from '../contracts/index.mjs';

export const programLabel = {
  'world-of-hyatt': 'World of Hyatt', bonvoy: 'Marriott Bonvoy', 'ultimate-rewards': 'Chase Ultimate Rewards',
  'membership-rewards': 'Amex Membership Rewards', 'wells-fargo-rewards': 'Wells Fargo Rewards',
  'cashback-cents': 'Cash back', 'choice-privileges': 'Choice Privileges', wyndham: 'Wyndham Rewards',
  ihg: 'IHG One Rewards', 'hilton-honors': 'Hilton Honors', 'leaders-club': 'Leaders Club',
};
const fmt = new Intl.NumberFormat('en-US');
const dollars = value => new Intl.NumberFormat('en-US', { style:'currency', currency:'USD' }).format(value / 100);
const count = text => {
  if (text === '') return null;
  const number = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(number)) throw new Error('Enter a whole number of points.');
  return number;
};

export function makeGoal(fields, now) {
  const { id, property, program, startDate, endDate, guests, room, awards, cash, fees,
    account, sourcePoints, destinationPoints, available, eligible, watch, propertyUrl, transferTerms = {}, preferTrip = false, nearTieCents = 0 } = fields;
  if (!property?.id || !property.name) throw new Error('Confirm the property before saving.');
  if (!startDate || !endDate || startDate >= endDate || !Number.isSafeInteger(guests) || guests < 1 || !room) throw new Error('Enter valid dates, party size and room type.');
  const awardPoints = count(awards);
  const cashCents = parseAmount(cash);
  const feeCents = parseAmount(fees) ?? 0;
  return validateRecord('Goal', {
    version: 1, id, resortId: property.id, propertyName: property.name, propertyUrl: property.officialUrl ?? propertyUrl ?? null,
    program, startDate, endDate, guests, room, watch,
    awardQuote: awardPoints == null ? null : { points: awardPoints, taxesFeesCents: feeCents, checkedAt: now, verified: available },
    cashQuote: cashCents == null ? null : { amountCents: cashCents, taxesFeesCents: 0, checkedAt: now },
    balances: account ? [{ accountId: account.cardId, sourceProgram: account.currency,
      sourcePoints: count(sourcePoints), destinationPoints: count(destinationPoints), checkedAt: now }] : [],
    fundingAccountId: account?.cardId ?? null, issuerConfirmed: Boolean(account && eligible),
    transferTerms, preferTrip, nearTieCents,
    quotedAt: awardPoints == null && cashCents == null ? null : now,
  });
}

/** Travel goal editor. Actual partner, property, quote and alert logic are injected. */
export function mount(root, { repository, shopperId, clock, catalog, adapters }) {
  const doc = root.ownerDocument;
  const make = (tag, text, parent) => {
    const node = doc.createElement(tag);
    if (text != null) node.textContent = text;
    parent?.append(node);
    return node;
  };
  const page = make('section');
  page.className = 'checkout places wallet trips';
  make('h1', 'Travel goals', page);
  const status = make('p', 'Loading…', page);
  status.setAttribute('role', 'status');
  const tripList = make('div', null, page);
  const add = make('button', 'Add resort', page);
  add.type = 'button';
  add.className = 'primary-action';
  const editor = make('div', null, page);
  const directory = make('details', null, page);
  make('summary', 'Browse transfer partners', directory);
  make('a', 'Transfer bonuses', page).href = '#transfer-alerts';
  const label = make('label', 'Filter destinations', directory);
  const query = make('input', null, label);
  const results = make('div', null, directory);
  root.replaceChildren(page);
  let snapshot;
  let disposed = false;

  function bindButton(text, target, action) {
    const el = make('button', text, target);
    el.type = 'button';
    el.addEventListener('click', action);
    return el;
  }
  function link(text, url, target) {
    if (!url?.startsWith('https://')) return;
    const el = make('a', text, target);
    el.href = url;
    el.target = '_blank';
    el.rel = 'noopener noreferrer';
  }
  function cards() {
    const { products } = catalog(clock.now());
    return (snapshot.state.profile?.cards ?? []).filter(card => card.enabled).flatMap(card => {
      const product = products.find(item => item.productId === card.productId);
      return product ? [{ ...product, cardId: card.cardId, ownership: card.ownership }] : [];
    });
  }
  function renderDirectory() {
    results.replaceChildren();
    const now = clock.now();
    const categories = adapters.coverage ?? cards().map(card => ({ program: card.currency, product: card.productId }));
    const filter = query.value.trim().toLowerCase();
    for (const item of categories) {
      const entries = adapters.partners(item.program, item.product, now)
        .filter(entry => !filter || `${entry.label} ${entry.destination} ${item.program}`.toLowerCase().includes(filter));
      if (!entries.length && filter) continue;
      const group = make('details', null, results);
      if (filter) group.open = true;
      make('summary', `${programLabel[item.program] ?? item.program} · ${entries.length}`, group);
      if (!entries.length) make('p', item.note ?? 'No routes checked for this product.', group);
      for (const entry of entries) {
        const ratio = `${entry.ratio.denominator} source → ${entry.ratio.numerator} partner`;
        const line = make('p', `${entry.label} · ${ratio} · Checked ${entry.checkedAt.slice(0,10)}`, group);
        if (entry.needsVerification) make('span', ' · Verify current terms', line);
        line.append(' · ');
        link('Issuer', entry.sourceUrl, line);
      }
    }
  }

  async function commit(goals) {
    const { state, revision } = snapshot;
    await repository.change(shopperId, revision, { ...state, goals });
    snapshot = await repository.read(shopperId);
    if (disposed) return;
    render();
  }

  function render() {
    tripList.replaceChildren();
    if (!snapshot.state.goals.length) {
      const empty = make('section', null, tripList);
      empty.className = 'trip-empty';
      make('h2', 'Where to next?', empty);
      make('p', 'Pick a resort to find its loyalty program and see how your points could get you there.', empty);
    }
    for (const goal of snapshot.state.goals) {
      const item = make('section', null, tripList);
      item.className = 'checkout-panel';
      make('h2', goal.propertyName, item);
      make('p', `${programLabel[goal.program] ?? goal.program} · ${goal.startDate} to ${goal.endDate} · ${goal.guests} guests`, item);
      const account = cards().find(card => card.cardId === goal.fundingAccountId);
      make('p', account ? `Funding account: ${account.label} (${account.ownership === 'owner' ? 'owned' : account.ownership === 'shared' ? 'shared card' : 'authorized user'})` : 'Choose a funding account.', item);
      if (goal.awardQuote) {
        make('p', `${fmt.format(goal.awardQuote.points)} award points · ${dollars(goal.awardQuote.taxesFeesCents)} fees · Checked ${goal.awardQuote.checkedAt.slice(0,10)}`, item);
        const balance = goal.balances.find(row => row.accountId === goal.fundingAccountId);
        if (Number.isSafeInteger(balance?.destinationPoints)) make('p',
          `${fmt.format(Math.max(0, goal.awardQuote.points - balance.destinationPoints))} partner points short`, item);
      } else make('p', 'Add a price and check award availability for your dates.', item);
      if (goal.cashQuote) make('p', `Cash alternative: ${dollars(goal.cashQuote.amountCents)}`, item);
      adapters.showQuote?.(item, goal, account, snapshot.state);
      make('p', goal.watch ? 'Watching this trip' : 'Watch paused', item);
      bindButton('Edit trip', item, () => showEditor(goal));
      bindButton(goal.watch ? 'Pause watch' : 'Watch trip', item, () => {
        commit(snapshot.state.goals.map(other => other.id === goal.id ? { ...goal, watch: !goal.watch } : other))
          .catch(() => { status.textContent = 'Could not update the watch. Reopen Travel and retry.'; });
      });
      bindButton('Delete trip', item, () => {
        if (!doc.defaultView.confirm('Delete this trip and its watch?')) return;
        commit(snapshot.state.goals.filter(other => other.id !== goal.id))
          .catch(() => { status.textContent = 'Could not delete the trip. Reopen Travel and retry.'; });
      });
    }
    renderDirectory();
  }

  function showEditor(goal) {
    const form = make('form');
    const cardOptions = cards();
    let group = form;
    function optional(title, open = false) {
      group = make('details', null, form);
      group.open = open;
      make('summary', title, group);
    }
    const field = (text, type, value) => {
      const label = make('label', text, group);
      const input = make('input', null, label);
      input.type = type;
      if (type === 'checkbox') input.checked = value;
      else input.value = value ?? '';
      return input;
    };
    const name = field('Resort name', 'text', goal?.propertyName);
    const area = field('Destination', 'text', goal?.destination);
    optional('Official resort URL', Boolean(goal?.propertyUrl));
    const url = field('Official resort URL', 'url', goal?.propertyUrl);
    group = form;
    const messages = make('p', null, form);
    messages.setAttribute('role', 'status');
    const options = make('div', null, form);
    let selected = goal ? { property: { id: goal.resortId, name: goal.propertyName, officialUrl: goal.propertyUrl },
      participation: { program: goal.program } } : null;
    bindButton('Find resort', options, () => {});
    const find = options.querySelector('button');
    const matches = make('div', null, options);
    for (const input of [name, area, url]) input.addEventListener('input', () => {
      selected = null;
      matches.replaceChildren();
      messages.textContent = '';
    });
    find.addEventListener('click', () => {
      const result = adapters.matchProperty({ name: name.value, url: url.value, destination: area.value, asOf: clock.now().slice(0, 10) });
      messages.textContent = result.reason;
      matches.replaceChildren();
      for (const current of result.matches) bindButton('Use ' + current.property.name, matches, () => {
        selected = current;
        messages.textContent = 'Selected ' + current.property.name + ' · ' + (programLabel[current.participation.program] ?? 'Program needs confirmation');
      });
      if (!result.matches.length && name.value.trim()) bindButton('Save resort with program unknown', matches, () => {
        selected = { property: { id: 'manual-' + doc.defaultView.crypto.randomUUID(), name: name.value.trim(), officialUrl: url.value || null },
          participation: { program: 'unknown' } };
        messages.textContent = 'Resort selected. Its program still needs confirmation.';
      });
    });
    const start = field('Check-in', 'date', goal?.startDate);
    const end = field('Check-out', 'date', goal?.endDate);
    optional('Guests & room', Boolean(goal));
    const guests = field('Guests', 'number', goal?.guests ?? 2);
    const room = field('Room type', 'text', goal?.room ?? 'Standard');
    optional('Compare points & cash', Boolean(goal?.awardQuote || goal?.cashQuote));
    const awards = field('Total award points', 'text', goal?.awardQuote?.points);
    const fees = field('Award fees in USD', 'text', goal?.awardQuote ? String(goal.awardQuote.taxesFeesCents / 100) : '');
    const cash = field('Total cash price in USD', 'text', goal?.cashQuote ? String(goal.cashQuote.amountCents / 100) : '');
    // A fresh explicit confirmation is required after reopening the editor.
    const available = field('I checked availability today for these exact dates and party ', 'checkbox', false);
    for (const input of [start, end, guests, room]) input.addEventListener('change', () => {
      available.checked = false;
      awards.value = fees.value = cash.value = '';
    });
    optional('Balances & transfer terms', Boolean(goal?.fundingAccountId));
    const funding = make('select', null, make('label', 'Funding account for this shopper', group));
    make('option', 'Select an account', funding).value = '';
    for (const card of cardOptions) make('option', card.label + (card.ownership === 'authorized' ? ' (authorized user)' : card.ownership === 'shared' ? ' (shared card)' : ''), funding).value = card.cardId;
    funding.value = goal?.fundingAccountId ?? '';
    const balance = goal?.balances.find(row => row.accountId === funding.value);
    const sourcePoints = field('Source points available', 'text', balance?.sourcePoints);
    const destinationPoints = field('Existing partner points', 'text', balance?.destinationPoints);
    const issuer = field('I checked transfer eligibility and terms in this account ', 'checkbox', false);
    funding.addEventListener('change', () => { sourcePoints.value = destinationPoints.value = ''; issuer.checked = false; });
    const min = field('Issuer minimum transfer points', 'text', goal?.transferTerms?.minTransfer);
    const increment = field('Issuer transfer increment', 'text', goal?.transferTerms?.increment);
    const delay = field('Estimated transfer time (hours)', 'text', goal?.transferTerms?.estimatedDelayHours);
    const transferFee = field('Transfer fee in USD (enter 0 if none)', 'text', goal?.transferTerms?.feeCents == null ? '' : String(goal.transferTerms.feeCents / 100));
    optional('Checkout preferences', Boolean(goal?.preferTrip));
    const preferred = field('Favor this trip when checkout rewards are tied ', 'checkbox', goal?.preferTrip ?? false);
    const nearTie = field('Maximum checkout tradeoff in USD (optional)', 'text', goal?.nearTieCents ? String(goal.nearTieCents / 100) : '');
    group = form;
    const watching = field('Watch for transfer bonuses ', 'checkbox', goal?.watch ?? true);
    const save = make('button', 'Save trip', form);
    save.type = 'submit';
    bindButton('Cancel', form, () => editor.replaceChildren());
    editor.replaceChildren(form);
    name.focus();
    form.addEventListener('submit', async event => {
      event.preventDefault();
      save.disabled = true;
      try {
        const now = clock.now();
        const record = makeGoal({ id: goal?.id ?? 'goal-' + doc.defaultView.crypto.randomUUID(),
          property: selected?.property, program: selected?.participation.program ?? 'unknown',
          startDate: start.value, endDate: end.value, guests: count(guests.value), room: room.value.trim(),
          awards: awards.value, fees: fees.value, cash: cash.value, account: cardOptions.find(card => card.cardId === funding.value),
          sourcePoints: sourcePoints.value, destinationPoints: destinationPoints.value,
          available: available.checked, eligible: issuer.checked, watch: watching.checked, propertyUrl: url.value,
          transferTerms: { minTransfer: count(min.value), increment: count(increment.value),
            estimatedDelayHours: count(delay.value), feeCents: parseAmount(transferFee.value) },
          preferTrip: preferred.checked, nearTieCents: parseAmount(nearTie.value) ?? 0,
        }, now);
        record.destination = area.value.trim();
        await commit([...snapshot.state.goals.filter(item => item.id !== record.id), record]);
        status.textContent = 'Trip saved.';
        editor.replaceChildren();
      } catch (error) { messages.textContent = error.message; }
      finally { save.disabled = false; }
    });
  }

  add.disabled = true;
  add.addEventListener('click', () => showEditor());
  query.addEventListener('input', renderDirectory);
  repository.read(shopperId).then(data => {
    if (disposed) return;
    snapshot = data;
    status.textContent = '';
    render();
    add.disabled = false;
  }).catch(() => { status.textContent = 'Travel data could not be loaded.'; });
  return () => { disposed = true; page.remove(); };
}
