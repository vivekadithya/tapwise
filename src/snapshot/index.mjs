import { rank } from '../ranking/index.mjs';
import { validateRecord } from '../contracts/index.mjs';

const DAY = 86400000;
const instant = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) throw new TypeError('Invalid UTC instant');
  const date = new Date(value);
  if (!Number.isFinite(+date) || date.toISOString().slice(0,19) !== value.slice(0,19)) throw new TypeError('Invalid UTC instant');
  return +date;
};

/**
 * Pure export. Input: {state, revision, products, rules, privateMode?, timezone?}.
 * State is the repository shopper document; products and rules come from catalog(now).
 * Private mode retains only branch labels and null picks for a generic reminder.
 */
export function makeSnapshot(input, now) {
  const t = instant(now);
  const {state, revision, products, rules, privateMode = false, timezone = 'UTC', tripPreference = null} = input;
  if (state?.version !== 1 || !Number.isSafeInteger(revision) || revision < 0 || !Array.isArray(state.stores) || !Array.isArray(state.offers) || !Array.isArray(products) || !Array.isArray(rules)) throw new TypeError('Invalid snapshot input');
  const stores = Object.create(null);
  for (const store of state.stores) {
    validateRecord('Store', store);
    if (Object.hasOwn(stores, store.storeId)) throw new TypeError('Duplicate store');
    let pick = null, base = null;
    if (!privateMode && state.profile) {
      const visit = {version:1, storeId:store.storeId, shopperId:state.shopperId, channel:'inStore', eligibleSubtotalCents:null, now, timezone};
      const common = {store, profile:state.profile, products, rules, tripPreference, nearTieCents:0};
      const project = (result, maxAge) => {
        if (result.cardId === null) return null;
        const card = state.profile.cards.find(c => c.cardId === result.cardId);
        const product = products.find(p => p.productId === card?.productId);
        if (!product || typeof product.label !== 'string') return null;
        const cutoff = Math.min(instant(result.validUntil), t + maxAge);
        if (cutoff <= t) return null;
        return {card:product.label, method:result.method, reason:result.reason, validUntil:new Date(cutoff).toISOString()};
      };
      pick = project(rank(visit, {...common, offers:state.offers}), DAY);
      base = project(rank(visit, {...common, offers:[]}), 7 * DAY);
    }
    stores[store.storeId] = {label:store.label, pick, base};
  }
  return validateRecord('Snapshot', {version:1, revision, generatedAt:new Date(t).toISOString(), stores});
}

/** Screen services: repository.read, clock.now, catalog(now), optional adapters.
 * adapters: {share(file), download(file), getExport(shopperId), setExport(shopperId, marker)}.
 * Marker persistence defaults to localStorage. Share cancellation never records a marker.
 * The shopper must separately confirm replacement; pending revision is rechecked on confirmation.
 */
export function mount(root, {repository, shopperId, clock, catalog, adapters = {}}) {
  const doc = root.ownerDocument, view = doc.defaultView;
  const key = `tapwise.export.${shopperId}`;
  const getMarker = adapters.getExport ?? (() => { try { return JSON.parse(view.localStorage.getItem(key)); } catch { return null; } });
  const setMarker = adapters.setExport ?? ((_id, marker) => view.localStorage.setItem(key, JSON.stringify(marker)));
  const section = doc.createElement('section');
  const heading = doc.createElement('h1'); heading.textContent = 'Arrival file';
  const status = doc.createElement('p'); status.setAttribute('role', 'status');
  const instructions = doc.createElement('p'); instructions.textContent = 'Save this file to Files and replace the file used by your arrival Shortcut. After replacing it, confirm below. Refresh after changes and at least daily for offer picks.';
  const privateLabel = doc.createElement('label');
  const privateBox = doc.createElement('input'); privateBox.type = 'checkbox';
  privateLabel.append(privateBox, ' Private reminders (no card details)');
  const setup = doc.createElement('a'); setup.href = 'arrival-setup.md'; setup.textContent = 'Arrival Shortcut setup';
  const branches = doc.createElement('ul'); branches.setAttribute('aria-label', 'Saved branches and store IDs');
  const exportButton = doc.createElement('button'); exportButton.type = 'button'; exportButton.textContent = 'Export arrival file'; exportButton.disabled = true;
  const confirmButton = doc.createElement('button'); confirmButton.type = 'button'; confirmButton.textContent = 'I replaced the file'; confirmButton.hidden = true;
  section.append(heading, status, instructions, setup, branches, privateLabel, exportButton, confirmButton); root.replaceChildren(section);
  let pending = null, disposed = false, initialized = false;
  async function refresh(message = '') {
    const {state, revision} = await repository.read(shopperId);
    if (!initialized) { privateBox.checked = state.profile?.reminderPrivate !== false; initialized = true; exportButton.disabled = false; }
    branches.replaceChildren(...state.stores.map(store => { const item = doc.createElement('li'); item.textContent = `${store.label} — ${store.storeId}`; return item; }));
    const marker = await getMarker(shopperId);
    if (disposed) return;
    const age = marker ? Math.max(0, Math.floor((instant(clock.now()) - instant(marker.generatedAt)) / 3600000)) : 0;
    const dirty = marker && (marker.revision !== revision || marker.privateMode !== privateBox.checked || age >= 24);
    status.textContent = message || (marker ? `Last confirmed export: revision ${marker.revision}, ${marker.generatedAt} (${age} hours old). ${dirty ? 'Outdated: export and replace the file.' : 'Current revision.'}` : 'No confirmed export. Export and replace the Shortcut file.');
  }
  exportButton.addEventListener('click', async () => {
    pending = null; confirmButton.hidden = true;
    try {
      const {state, revision} = await repository.read(shopperId);
      const now = clock.now(), data = catalog(now);
      const tripPreference = adapters.tripPreferences?.(state)?.tripPreference ?? null;
      const snapshot = makeSnapshot({state, revision, ...data, privateMode:privateBox.checked, tripPreference}, now);
      const file = new view.File([JSON.stringify(snapshot, null, 2)], 'tapwise-arrival.json', {type:'application/json'});
      if (adapters.share) await adapters.share(file);
      else if (view.navigator.share && (!view.navigator.canShare || view.navigator.canShare({files:[file]}))) await view.navigator.share({files:[file], title:'TapWise arrival picks'});
      else if (adapters.download) await adapters.download(file);
      else {
        const url = view.URL.createObjectURL(file), link = doc.createElement('a');
        link.href = url; link.download = file.name; link.click(); view.setTimeout(() => view.URL.revokeObjectURL(url), 1000);
      }
      pending = {revision, generatedAt:snapshot.generatedAt, privateMode:privateBox.checked}; confirmButton.hidden = false;
      await refresh('Export prepared. Replace the Shortcut file, then confirm below.');
    } catch (error) {
      await refresh(error?.name === 'AbortError' ? 'Export canceled. The previous file remains unchanged.' : 'Export failed. Try again or use a supported file download.');
    }
  });
  confirmButton.addEventListener('click', async () => {
    try {
      if (!pending) return;
      const {revision} = await repository.read(shopperId);
      await setMarker(shopperId, pending);
      const stale = revision !== pending.revision;
      pending = null; confirmButton.hidden = true;
      await refresh(stale ? 'File confirmed, but data changed since export. Export and replace it again.' : 'File replacement confirmed.');
    } catch { await refresh('Could not save confirmation. Try again.'); }
  });
  const onFocus = () => { refresh().catch(() => { status.textContent = 'Could not read local data.'; }); };
  privateBox.addEventListener('change', onFocus);
  view.addEventListener('focus', onFocus);
  onFocus();
  return () => { disposed = true; view.removeEventListener('focus', onFocus); root.replaceChildren(); };
}
