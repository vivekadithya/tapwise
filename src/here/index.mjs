/**
 * The automatic checkout screen. It owns the panel above the card pick: location onboarding, the
 * online lookup consent, a one-tap chooser, manual search, category confirmation and remembering a place.
 * The pick itself is rendered by an injected
 * `renderPick(root, {store, note, tools, heading, changeStore})`, which must return a dispose function.
 */
import { CATEGORIES, placeLabel } from '../detect/engine/index.mjs';
import { canConfirmCategory, createDetection, sourceNote } from './controller.mjs';

const COPY = Object.freeze({
  permission: {
    title: 'Find your store',
    body: 'When you open TapWise, we’ll check where you are and suggest a card. We only save places you ask us to remember.',
    action: 'Use my location',
    denied: 'Location is off for TapWise. Turn it on in Settings, then tap Use my location.',
  },
  consent: {
    title: 'Look up nearby stores online?',
    body: 'For unfamiliar stores, TapWise loads nearby Overture Maps data from this site. If needed, it sends rounded coordinates to OpenStreetMap (overpass-api.de). The requested map tile also indicates your approximate area to this site. Turn this off in More → Local data.',
    action: 'Look up online',
  },
});

const HEADING = Object.freeze({
  idle: 'Which store are you in?', locating: 'Finding your store', looking: 'Finding your store',
  permission: 'Find your store', consent: 'Look up nearby stores online?',
  choice: 'Which store are you in?', none: 'Which store are you in?', failed: 'Which store are you in?',
  unavailable: 'Which store are you in?',
});

const STATUS = Object.freeze({
  locating: 'Finding your location…', looking: 'Looking up nearby stores…',
  none: 'No stores were found nearby.',
});

/** Title shown in place of a store name. */
export function headingFor(state) {
  if (state.searching) return 'Choose a store';
  return HEADING[state.phase] ?? HEADING.idle;
}

function distanceText(place) {
  if (!place || !Number.isFinite(place.distance)) return '';
  return place.contains || place.distance < 1 ? 'here' : `${Math.max(1, Math.round(place.distance))} m`;
}

export function mount(root, services) {
  const doc = root.ownerDocument;
  if (typeof services?.renderPick !== 'function') throw new TypeError('The here screen requires a renderPick function.');
  const detection = services.detection ?? createDetection(services.detectionOptions);
  const tools = doc.createElement('div');
  tools.className = 'here';

  const make = (tag, text, className) => {
    const node = doc.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const button = (text, act, className) => {
    const node = make('button', text, className);
    node.type = 'button';
    node.addEventListener('click', act);
    return node;
  };
  function startLocation() {
    services.requestLocation?.();
    return detection.start();
  }
  let disposePick = null;
  let pickKey = Symbol('none');
  let remembering = false;

  function pick(view) {
    const store = view.searching ? null : view.store ?? null;
    const note = store ? sourceNote(view) : null;
    const key = `${JSON.stringify(store)}|${note}|${view.phase}|${headingFor(view)}`;
    if (key === pickKey) return;
    pickKey = key;
    disposePick?.();
    disposePick = services.renderPick(root, { store, note, tools, heading: headingFor(view), changeStore: () => detection.openSearch() });
  }

  function optionList(list, label) {
    const wrap = make('div', null, 'here-options');
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', label);
    for (const option of list) {
      const row = button('', () => detection.choose(option), 'here-option');
      row.append(make('span', placeLabel(option)), make('small', distanceText(option)));
      wrap.append(row);
    }
    return wrap;
  }

  function searchForm() {
    const form = make('form', null, 'here-search');
    const label = make('label', 'Store, brand or category');
    const input = make('input');
    input.type = 'search';
    input.placeholder = 'Type a store or pick a category';
    input.autocomplete = 'off';
    const results = make('div', null, 'here-results');
    results.setAttribute('role', 'group');
    results.setAttribute('aria-label', 'Matching stores');
    const draw = () => {
      results.replaceChildren();
      for (const item of detection.search(input.value)) {
        const row = button('', () => detection.select(item), 'here-option');
        row.dataset.kind = item.kind;
        row.append(make('span', item.label), make('small', item.detail ?? ''));
        results.append(row);
      }
      if (!results.childElementCount) results.append(make('p', 'No match. Try another name or category.', 'here-empty'));
    };
    input.addEventListener('input', draw);
    form.addEventListener('submit', event => event.preventDefault());
    label.append(input);
    form.append(label, results);
    draw();
    return { form, input };
  }

  /** The prompt, chooser or search shown above the pick. Returns null when there is nothing to ask. */
  function panel(view) {
    const box = make('div', null, 'here-panel');
    const actions = make('div', null, 'here-actions');
    const title = text => box.append(make('h2', text));
    const paragraph = text => box.append(make('p', text));
    const link = (text, act) => actions.append(button(text, act, 'checkout-link'));
    const chooseInstead = () => link('Choose a store', () => detection.openSearch());
    const useLocation = () => link(COPY.permission.action, startLocation);

    if (view.searching) {
      if (view.options.length) box.append(optionList(view.options, 'Nearby stores'));
      const search = searchForm();
      box.append(search.form);
      if (['permission', 'unavailable'].includes(view.phase) || view.error?.code === 'offline') useLocation();
      else if (['idle', 'ready', 'none', 'failed'].includes(view.phase)) link('Use my location', startLocation);
      link('Close', () => detection.closeSearch());
      box.append(actions);
      return box;
    }

    switch (view.phase) {
      case 'permission':
      case 'consent': {
        const copy = COPY[view.phase];
        if (view.store) title(copy.title);
        if (!view.store && !view.error) box.classList.add('here-permission');
        paragraph(copy.body);
        actions.append(button(copy.action, () => (view.phase === 'consent' ? detection.allowLookup() : startLocation()), 'here-primary'));
        chooseInstead();
        if (view.phase === 'permission' && view.error?.code === 'denied') {
          box.querySelector('p').textContent = COPY.permission.denied;
        }
        break;
      }
      case 'choice':
        // The page title already asks the question, so the panel holds only the options.
        box.append(optionList(view.options, 'Nearby stores'));
        link('Search instead', () => detection.openSearch());
        break;
      case 'failed':
        if (view.error?.code !== 'offline') link('Try again', () => detection.retryLookup());
        chooseInstead();
        break;
      case 'unavailable':
        useLocation();
        chooseInstead();
        break;
      case 'ready':
        // idle means the host chose a store for this opening, so nothing is asked either.
      case 'idle':
        return null;
      default:
        link('Choose a store instead', () => detection.openSearch());
    }
    box.append(actions);
    if (!view.store && ['permission','consent','unavailable','none','failed'].includes(view.phase)) {
      const quick = make('div', null, 'quick-picks');
      quick.append(make('p', 'Or pick a category'));
      for (const id of ['restaurant','grocery','gas','drugstore']) {
        const item = detection.search(id).find(match => match.kind === 'category' && match.id === id);
        if (item) quick.append(button(item.label, () => detection.select(item)));
      }
      box.append(quick);
    }
    return box;
  }

  /** Small controls for a store that is showing: confirm its category, or remember it. */
  function controls(view) {
    const store = view.store;
    if (!store) return null;
    const row = make('div', null, 'here-tools');
    if (canConfirmCategory(view)) {
      const label = make('label', 'Category');
      const select = make('select');
      select.setAttribute('aria-label', 'Store category');
      const keep = make('option', store.confidence === 'confirmed' ? 'Keep as is' : 'Not confirmed');
      keep.value = '';
      select.append(keep);
      for (const category of CATEGORIES) {
        const option = make('option', category.label);
        option.value = category.id;
        option.selected = store.confidence === 'confirmed' && store.category === category.id;
        select.append(option);
      }
      select.addEventListener('change', () => { if (select.value) detection.confirmCategory(select.value); });
      label.append(select);
      row.append(label);
    } else if (store.confidence !== 'confirmed' && typeof services.navigate === 'function') {
      row.append(button('Confirm its category in Saved stores', () => services.navigate('stores'), 'checkout-link'));
    }
    if (view.source !== 'remembered' && !view.remembered) {
      row.append(button('Remember this store here', async () => {
        if (remembering) return;
        remembering = true;
        try { await detection.rememberPlace(); } finally { remembering = false; }
      }, 'checkout-link'));
    }
    return row.childElementCount ? row : null;
  }

  function render(view) {
    if (services.askLocation && view.phase === 'idle') view = { ...view, phase: 'permission' };
    tools.replaceChildren();
    const text = STATUS[view.phase] ?? (view.phase === 'failed' ? view.error?.message : '');
    const status = make('p', text, 'here-status');
    status.setAttribute('role', 'status');
    tools.append(status);
    const box = panel(view);
    if (box) tools.append(box);
    const row = view.searching ? null : controls(view);
    if (row) tools.append(row);
    pick(view);
    // Focus the search only when the panel is in the document and there is no nearby option to pick first.
    if (view.searching && !view.options.length) tools.querySelector('.here-search input')?.focus();
  }

  render(detection.state);
  const unsubscribe = detection.subscribe(render);
  if (services.autoStart !== false) void detection.start();
  return () => {
    unsubscribe();
    disposePick?.();
    if (!services.detection) detection.dispose();
    tools.remove();
  };
}
