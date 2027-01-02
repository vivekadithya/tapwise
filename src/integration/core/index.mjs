import { catalog } from '../../catalog/index.mjs';
import { rank } from '../../ranking/index.mjs';
import { openStore } from '../../storage/index.mjs';
import { mount as mountShell } from '../../shell/index.mjs';
import { mount as mountWallet } from '../../wallet/index.mjs';
import { mount as mountPlaces } from '../../places/index.mjs';
import { mount as mountCheckout } from '../../checkout/index.mjs';
import { mount as mountArrival } from '../../snapshot/index.mjs';
import { nearbyPlaces } from '../../detect/overture/index.mjs';
import { validateRecord } from '../../contracts/index.mjs';
import { createDetection } from '../../here/controller.mjs';
import { mount as mountHere } from '../../here/index.mjs';
import { fallbackStore, readLookup, withSavedStore, withoutLocation, writeLookup } from './detection.mjs';
import { mountData } from './data.mjs';

const blankRegistry = () => ({ selected: 'shopper-1', ids: ['shopper-1'] });

function readRegistry(storage, key) {
  try {
    const registry = JSON.parse(storage.getItem(key));
    if (registry?.ids?.includes(registry.selected) && registry.ids.every(id => /^shopper-[a-z0-9-]+$/.test(id))) return registry;
  } catch {}
  return blankRegistry();
}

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
  repo, storage = root.ownerDocument.defaultView.localStorage, key = 'tapwise.household',
  geolocation, lookup, online: connectivity,
} = {}) {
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
  root.replaceChildren(shell);
  let disposeShell;
  let stopped = false;
  let generation = 0;
  let shopperId = registry.selected;
  let registryBusy = false;
  // A store the shopper just picked on the Saved stores screen. It is shown as chosen, not detected.
  let pendingSelection = null;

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
    const services = { switcher, shopperId: activeShopper, repository, clock, catalog, adapters: { geolocation, lookup, online: connectivity } };
    let detectedMerchant = null;
    services.adapters.detectedMerchant = () => detectedMerchant;
    const navigation = [['data', 'Local data']];
    const online = () => services.adapters.online?.() ?? view.navigator.onLine;

    function fromState(host, callback) {
      let canceled = false, inner;
      host.replaceChildren(node(doc, 'p', 'Loading local data…'));
      repository.read(activeShopper).then(data => {
        if (!canceled) inner = callback(data.state, data.revision);
      }).catch(() => {
        if (!canceled) host.replaceChildren(node(doc, 'p', 'Local data could not be loaded. Try reopening this screen.'));
      });
      return () => { canceled = true; inner?.(); };
    }

    routes.checkout = (host, shellServices) => fromState(host, (state, revision) => {
      const go = shellServices.navigate;
      if (!state.profile?.cards.some(card => card.enabled && card.methods.length)) {
        go('cards');
        return;
      }
      let current = { state, revision };
      // Save shopper data from this screen and keep the route's view of it current.
      const save = async change => {
        const next = change(current.state);
        current = { state: next, revision: await repository.change(activeShopper, current.revision, next) };
        return next;
      };
      // A store picked on the Saved stores screen is shown as chosen, so no detection starts.
      const explicit = pendingSelection;
      pendingSelection = null;
      const detection = createDetection({
        provider: services.adapters.geolocation,
        lookup: position => (services.adapters.lookup ?? nearbyPlaces)(position),
        remembered: () => current.state.stores,
        saved: () => current.state.stores,
        lookupAllowed: () => readLookup(storage, key),
        allowLookup: () => writeLookup(storage, key, true),
        online,
        initialStore: explicit ?? fallbackStore(state, storage.getItem(storeKey())),
        initialReason: explicit ? 'manual' : null,
        // The fix reaches shopper data only here, when the shopper asks to remember a place.
        remember: async (store, fix) => {
          const record = validateRecord('Store', { ...withoutLocation(store),
            coordinates: fix ? { latitude: fix.latitude, longitude: fix.longitude } : null });
          await save(whole => withSavedStore(whole, record));
          return record;
        },
      });
      // A payment is recorded against a saved store, so history can show it and list its offers.
      const record = async (result, store) => {
        try {
          if (!current.state.stores.some(item => item.storeId === store.storeId)) {
            await save(whole => withSavedStore(whole, withoutLocation(store)));
          }
        } catch { /* History still receives the store and the pick. */ }
        await services.adapters.recordPayment({ ...result, store, shopperId: activeShopper, navigate: go });
      };
      const locationKey = key + '.location';
      const requested = storage.getItem(locationKey) === 'requested' || readLookup(storage, key);
      const disposeHere = mountHere(host, {
        detection, autoStart: !explicit && requested, navigate: go,
        askLocation: !explicit && !requested,
        requestLocation: () => storage.setItem(locationKey, 'requested'),
        renderPick(host, { store, note, tools, heading, changeStore }) {
          detectedMerchant = store && detection.state.source === 'lookup' ? { merchantId: store.merchantId, label: store.label } : null;
          return mountCheckout(host, {
            store, note, tools, heading, changeStore, clock, changeLabel: 'Not this store?',
            navigate: route => go(route === 'places' ? 'stores' : route),
            productId: id => current.state.profile.cards.find(card => card.cardId === id)?.productId,
            cardLabel(id) {
              const card = current.state.profile.cards.find(card => card.cardId === id);
              return catalog(clock.now()).products.find(product => product.productId === card?.productId)?.label;
            },
            calculators: {
              pick(cents) {
                return evaluateCheckout(current.state, store, clock.now(), cents,
                  { timezone, ...services.adapters.tripPreferences?.(current.state) });
              },
            },
            adapters: { online, record: services.adapters.recordPayment && (result => record(result, store)) },
          });
        },
      });
      return () => { disposeHere(); detection.dispose(); };
    });
    routes.cards = (host, { navigate }) => mountWallet(host, { ...services, adapters: {
      defaultLabel: registry.ids.length === 1 ? 'Me' : 'Shopper ' + (registry.ids.indexOf(activeShopper) + 1),
      walletSaved(profile) {
        labels().catch(showError);
        if (profile.cards.some(card => card.enabled && card.methods.length)) navigate('checkout');
      },
    } });
    routes.stores = (host, { navigate }) => mountPlaces(host, {
      ...services, adapters: {
        selectStore(branch) {
          pendingSelection = branch;
          storage.setItem(storeKey(), branch.storeId);
          navigate('checkout');
        },
      },
    });
    routes.arrival = host => mountArrival(host, services);
    routes.data = host => mountData(host, { shopperId, repository,
      adapters: { getLookup: () => readLookup(storage, key), setLookup: value => writeLookup(storage, key, value) } });
    for (const feature of features) feature({ routes, navigation, services, storage, rootKey: key });
    disposeShell = mountShell(shell, { initialRoute, routes, services, navigation });
  }

  async function changeShopper(id, openCards = false) {
    if (registryBusy) return;
    registryBusy = true;
    select.disabled = addShopper.disabled = true;
    const run = ++generation;
    pendingSelection = null;
    shopperId = id;
    registry.selected = id;
    try {
      saveRegistry();
      await labels();
      if (stopped || run !== generation) return;
      view.history.replaceState(null, '', openCards ? '#cards' : '#checkout');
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
