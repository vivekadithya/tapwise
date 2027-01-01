import { CATEGORIES } from '../detect/engine/categories.mjs';
import { validateRecord } from '../contracts/index.mjs';
import { resolveStore } from './resolve.mjs';

export { resolveStore } from './resolve.mjs';

// The same categories automatic detection uses, so a saved store and a detected store rank alike.
const categories = Object.fromEntries(CATEGORIES.map(category => [category.id, category.label]));

const methods = { applePay: 'Apple Pay', physical: 'Physical card' };
const networks = { visa: 'Visa', amex: 'American Express', mastercard: 'Mastercard', discover: 'Discover' };
const merchantId = label => {
  const id = label.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 128);
  if (!id) throw new RangeError('Enter a merchant name with a letter or number.');
  return id;
};

/** Use the injected location provider only from an explicit shopper action. */
export function currentPosition(provider = globalThis.navigator?.geolocation) {
  if (!provider) return Promise.reject(new Error('Location is unavailable.'));
  return new Promise((resolve, reject) => provider.getCurrentPosition(
    ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }),
    () => reject(new Error('Location is unavailable. Search by store name or category.')),
    { timeout: 8000, maximumAge: 15_000 },
  ));
}

/** The host supplies shopperId, repository, and adapters.selectStore(branch). */
export function mount(root, { shopperId, repository, adapters }) {
  const doc = root.ownerDocument;
  const make = (tag, text) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (text, act) => {
    const node = make('button', text);
    node.type = 'button';
    node.addEventListener('click', act);
    return node;
  };
  const page = make('section');
  page.className = 'checkout places';
  const search = make('input');
  search.type = 'search';
  search.placeholder = 'Store, address, or alias';
  search.setAttribute('aria-label', 'Search stores');
  const category = make('select');
  category.setAttribute('aria-label', 'Filter by category');
  category.append(new doc.defaultView.Option('All categories', ''));
  for (const [key, label] of Object.entries(categories)) category.append(new doc.defaultView.Option(label, key));
  const items = make('div');
  const editor = make('div');
  const message = make('p');
  message.setAttribute('role', 'status');
  let position;
  let snapshot;

  function render() {
    if (!snapshot) return;
    const result = resolveStore({ text: search.value, category: category.value, position }, snapshot.state.stores);
    items.replaceChildren();
    if (result.status === 'none') {
      items.append(make('p', position ? 'No saved store nearby. Clear location to search all stores.'
        : 'No saved store matches. Change the search or add a store.'));
    }
    if (result.status === 'choice' && position) items.append(make('p', 'Choose the exact branch before checkout.'));
    for (const branch of result.branches) {
      const row = make('p');
      row.className = 'places-row';
      const title = branch.address ? `${branch.label} · ${branch.address}` : branch.label;
      row.append(button(title, () => adapters.selectStore(branch)), ' ',
        button('Edit', () => edit(branch)));
      items.append(row);
    }
  }

  async function load() {
    snapshot = await repository.read(shopperId);
    render();
  }

  function edit(branch) {
    const form = make('form');
    form.className = 'places-edit';
    const field = (label, value, required = false) => {
      const wrap = make('label', label);
      const input = make('input');
      input.required = required;
      input.value = value ?? '';
      wrap.append(input);
      form.append(wrap);
      return input;
    };
    const title = field('Branch name', branch?.label, true);
    const merchant = field('Merchant name or ID', branch?.merchantId, true);
    const address = field('Address', branch?.address);
    const aliases = field('Aliases, separated by commas', branch?.aliases?.join(', '));
    const latitude = field('Latitude (optional)', branch?.coordinates?.latitude);
    const longitude = field('Longitude (optional)', branch?.coordinates?.longitude);
    latitude.inputMode = longitude.inputMode = 'decimal';
    const categoryLabel = make('label', 'Category');
    const select = category.cloneNode(true);
    select.options[0].text = 'Unconfirmed';
    select.value = branch?.category ?? '';
    categoryLabel.append(select);
    form.append(categoryLabel);
    const nested = make('input');
    nested.type = 'checkbox';
    nested.checked = Boolean(branch?.nested);
    const nestedLabel = make('label', 'Inside another business ');
    nestedLabel.append(nested);
    form.append(nestedLabel);

    function checkedGroup(label, choices, checked) {
      const group = make('fieldset');
      group.append(make('legend', label));
      const entries = Object.entries(choices).map(([key, name]) => {
        const wrap = make('label', name + ' ');
        const box = make('input');
        box.type = 'checkbox';
        box.checked = checked?.includes(key) ?? false;
        wrap.append(box);
        group.append(wrap);
        return [key, box];
      });
      form.append(group);
      return () => {
        const selected = entries.filter(([, box]) => box.checked).map(([key]) => key);
        return selected.length ? selected : null;
      };
    }
    const acceptedMethods = checkedGroup('Accepted methods (leave blank if unknown)', methods, branch?.acceptedMethods);
    const acceptedNetworks = checkedGroup('Accepted networks (leave blank if unknown)', networks, branch?.acceptedNetworks);
    const submit = make('button', 'Save store');
    submit.type = 'submit';
    form.append(submit, ' ', button('Cancel', () => editor.replaceChildren()));
    editor.replaceChildren(form);
    title.focus();

    form.addEventListener('submit', async event => {
      event.preventDefault();
      submit.disabled = true;
      try {
        if (!title.value.trim()) throw new RangeError('Enter a branch name.');
        const lat = latitude.value.trim();
        const lon = longitude.value.trim();
        let coordinates = null;
        if (lat || lon) {
          if (!lat || !lon || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))
              || Math.abs(Number(lat)) > 90 || Math.abs(Number(lon)) > 180) {
            throw new RangeError('Enter both valid latitude and longitude values.');
          }
          coordinates = { latitude: Number(lat), longitude: Number(lon) };
        }
        const store = validateRecord('Store', {
          version: 1, storeId: branch?.storeId ?? 'store-' + doc.defaultView.crypto.randomUUID(),
          label: title.value.trim(), merchantId: merchantId(merchant.value),
          address: address.value.trim() || null, aliases: aliases.value.split(',').map(s => s.trim()).filter(Boolean),
          category: select.value || null, confidence: select.value ? 'confirmed' : 'unknown',
          coordinates, nested: nested.checked, acceptedMethods: acceptedMethods(), acceptedNetworks: acceptedNetworks(),
        });
        const { state, revision } = snapshot;
        const stores = branch ? state.stores.map(item => item.storeId === store.storeId ? store : item)
          : [...state.stores, store];
        await repository.change(shopperId, revision, { ...state, stores });
        await load();
        editor.replaceChildren();
        message.textContent = 'Store saved.';
      } catch (error) {
        if (error.code === 'CONFLICT') {
          message.textContent = 'Stores changed in another tab. Reopen the editor and retry.';
          editor.replaceChildren();
          await load().catch(() => {});
        } else {
          message.textContent = error instanceof RangeError ? error.message : 'Could not save the store. Try again.';
        }
      } finally { submit.disabled = false; }
    });
  }

  const nearby = button('Find nearby', async () => {
    nearby.disabled = true;
    try {
      position = await currentPosition(adapters.geolocation);
      message.textContent = 'Showing saved stores near your location.';
    } catch {
      position = undefined;
      message.textContent = 'Location is unavailable. Search by store name or category.';
    } finally { nearby.disabled = false; render(); }
  });
  const tools = make('div');
  tools.className = 'places-tools';
  const add = button('Add store', () => edit());
  add.disabled = true;
  tools.append(add, nearby, button('Clear location', () => {
    position = undefined;
    message.textContent = 'Showing all saved stores.';
    render();
  }));
  page.append(make('h1', 'Saved stores'),
    make('p', 'A store remembered with its location is found automatically when you open TapWise. Use “Remember this store here” on the checkout screen, or add one by hand.'),
    search, category, tools, message, items, editor);
  root.replaceChildren(page);
  search.addEventListener('input', render);
  category.addEventListener('change', render);
  load().then(() => { add.disabled = false; }).catch(() => { message.textContent = 'Saved stores are unavailable. Reopen to try again.'; });
  return () => page.remove();
}
