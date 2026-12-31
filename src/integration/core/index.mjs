import { catalog } from '../../catalog/index.mjs';
import { rank } from '../../ranking/index.mjs';
import { openStore } from '../../storage/index.mjs';
import { mount as mountShell } from '../../shell/index.mjs';
import { mount as mountWallet } from '../../wallet/index.mjs';
import { mount as mountPlaces } from '../../places/index.mjs';
import { mount as mountCheckout } from '../../checkout/index.mjs';
import { mount as mountArrival } from '../../snapshot/index.mjs';
import { mountData } from './data.mjs';

const blankRegistry = () => ({ selected: 'shopper-1', ids: ['shopper-1'] });

function readRegistry(storage, key) {
  try {
    const registry = JSON.parse(storage.getItem(key));
    if (registry?.ids?.includes(registry.selected) && registry.ids.every(id => /^shopper-[a-z0-9-]+$/.test(id))) return registry;
  } catch {}
  return blankRegistry();
}

const invalidRoute = {
  cards: ['Add your cards', 'Choose the cards you can pay with and set point values for recommendations.'],
  stores: ['Choose a store', 'Add or select a saved branch to get a card recommendation.'],
};

function node(doc, tag, text, target) {
  const value = doc.createElement(tag);
  if (text) value.textContent = text;
  target?.append(value);
  return value;
}

export function evaluateCheckout(state, store, now, cents, preferences = {}) {
  const data = catalog(now);
  return rank({
    version: 1, storeId: store.storeId, shopperId: state.shopperId,
    channel: 'inStore', eligibleSubtotalCents: cents, now, timezone: preferences.timezone ?? 'UTC',
  }, { ...data, store, profile: state.profile, offers: state.offers,
    tripPreference: preferences.tripPreference, nearTieCents: preferences.nearTieCents });
}

export async function startCore(root, features = [], { clock = { now: () => new Date().toISOString() },
  repo, storage = root.ownerDocument.defaultView.localStorage, key = 'tapwise.household' } = {}) {
  const doc = root.ownerDocument;
  const view = doc.defaultView;
  const timezone = new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const registry = readRegistry(storage, key);
  const repository = repo ?? await openStore();
  const switcher = node(doc, 'section');
  switcher.className = 'tapwise-household';
  const choose = node(doc, 'label', 'Shopper ', switcher);
  const select = node(doc, 'select', '', choose);
  const addShopper = node(doc, 'button', 'Add shopper', switcher);
  addShopper.type = 'button';
  const shell = node(doc, 'div');
  root.replaceChildren(switcher, shell);
  let disposeShell;
  let stopped = false;
  let generation = 0;
  let shopperId = registry.selected;
  let registryBusy = false;

  const saveRegistry = () => storage.setItem(key, JSON.stringify(registry));
  const storeKey = () => `${key}.store.${shopperId}`;
  const showError = () => root.setAttribute('data-storage-error', 'true');

  async function labels() {
    const options = await Promise.all(registry.ids.map(async (id, index) => {
      const { state } = await repository.read(id);
      const option = node(doc, 'option', state.profile?.displayName || `Shopper ${index + 1}`);
      option.value = id;
      return option;
    }));
    if (stopped) return;
    select.replaceChildren(...options);
    select.value = shopperId;
  }

  function attach(initialRoute) {
    disposeShell?.();
    const activeShopper = shopperId;
    const routes = {};
    const services = { shopperId: activeShopper, repository, clock, catalog, adapters: {} };
    const navigation = [['data', 'Local data']];

    function fromState(host, callback) {
      let canceled = false, inner;
      host.replaceChildren(node(doc, 'p', 'Loading local data…'));
      repository.read(activeShopper).then(data => {
        if (!canceled) inner = callback(data.state);
      }).catch(() => {
        if (!canceled) host.replaceChildren(node(doc, 'p', 'Local data could not be loaded. Try reopening this screen.'));
      });
      return () => { canceled = true; inner?.(); };
    }

    function empty(host, route, go) {
      const [title, explanation] = invalidRoute[route];
      const section = node(doc, 'section');
      section.className = 'checkout';
      node(doc, 'h1', title, section);
      node(doc, 'p', explanation, section);
      const action = node(doc, 'button', title, section);
      action.addEventListener('click', () => go(route));
      host.replaceChildren(section);
      return () => section.remove();
    }

    routes.checkout = (host, shellServices) => fromState(host, state => {
      const go = shellServices.navigate;
      if (!state.profile?.cards.some(card => card.enabled && card.methods.length)) return empty(host, 'cards', go);
      const activeStore = storage.getItem(storeKey());
      const store = state.stores.find(branch => branch.storeId === activeStore)
        ?? (state.stores.length === 1 ? state.stores[0] : null);
      if (!store) return empty(host, 'stores', go);
      return mountCheckout(host, {
        store, clock, navigate: route => go(route === 'places' ? 'stores' : route),
        cardLabel(id) {
          const card = state.profile.cards.find(card => card.cardId === id);
          return catalog(clock.now()).products.find(product => product.productId === card?.productId)?.label;
        },
        calculators: {
          pick(cents) {
            return evaluateCheckout(state, store, clock.now(), cents,
              { timezone, ...services.adapters.tripPreferences?.(state) });
          },
        },
        adapters: {
          online: () => view.navigator.onLine,
          record: services.adapters.recordPayment && (result => services.adapters.recordPayment({ ...result, store, shopperId: activeShopper, navigate: go })),
        },
      });
    });
    routes.cards = host => mountWallet(host, { ...services, adapters: { walletSaved: () => labels().catch(showError) } });
    routes.stores = (host, { navigate }) => mountPlaces(host, {
      ...services, adapters: {
        selectStore(branch) {
          storage.setItem(storeKey(), branch.storeId);
          navigate('checkout');
        },
      },
    });
    routes.arrival = host => mountArrival(host, services);
    routes.data = host => mountData(host, services);
    for (const feature of features) feature({ routes, navigation, services, storage, rootKey: key });
    disposeShell = mountShell(shell, { initialRoute, routes, services, navigation });
  }

  async function changeShopper(id, openCards = false) {
    if (registryBusy) return;
    registryBusy = true;
    select.disabled = addShopper.disabled = true;
    const run = ++generation;
    shopperId = id;
    registry.selected = id;
    try {
      saveRegistry();
      await labels();
      if (stopped || run !== generation) return;
      if (openCards) view.history.replaceState(null, '', '#cards');
      attach(openCards ? 'cards' : 'checkout');
    } catch { showError(); }
    finally { select.disabled = addShopper.disabled = false; registryBusy = false; }
  }
  select.addEventListener('change', () => changeShopper(select.value));
  addShopper.addEventListener('click', () => {
    const id = 'shopper-' + view.crypto.randomUUID();
    registry.ids.push(id);
    void changeShopper(id, true);
  });
  await labels();
  attach('checkout');
  return () => { stopped = true; disposeShell?.(); if (!repo) repository.close(); root.replaceChildren(); };
}
