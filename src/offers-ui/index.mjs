import { parseAmount } from '../checkout/amount.mjs';
import { validateRecord } from '../contracts/index.mjs';
import { MERCHANTS } from '../detect/engine/index.mjs';

export const rakutenUrl = 'https://www.rakuten.com/in-store';
const issuers = { amex: 'https://global.americanexpress.com/offers/eligible', chase: 'https://www.chase.com/personal/merchant-offers',
  citi: 'https://www.citi.com/', 'wells-fargo': 'https://www.wellsfargo.com/' };
const wholeNumber = value => {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error('Enter whole uses remaining.');
  return Number(value);
};

const reviewedNames = new Map(MERCHANTS.map(({ id, label, aliases }) => [id, label ?? aliases[0]]));

/** Keep saved names and canonical merchant IDs shared by checkout and history. */
export function merchantOptions(stores, detectedMerchant, existingId) {
  const saved = new Map();
  for (const store of stores) if (!saved.has(store.merchantId)) saved.set(store.merchantId, store.label);
  const detectedId = detectedMerchant?.merchantId;
  const detectedLabel = reviewedNames.get(detectedId);
  const brands = [...reviewedNames].filter(([id]) => !saved.has(id) && id !== detectedId);
  brands.sort(([, a], [, b]) => a.localeCompare(b, 'en'));
  const options = [...saved, ...brands];
  if (detectedLabel && !saved.has(detectedId)) {
    options.push([detectedId, `${detectedMerchant.label || detectedLabel} · Detected at checkout`]);
  }
  if (existingId && !options.some(([id]) => id === existingId)) options.push([existingId, existingId]);
  return options;
}

export function offerRecord(draft, shopperId, now) {
  const value = parseAmount(draft.value);
  if (value == null || value === 0) throw new Error('Enter the offer value.');
  if (draft.kind === 'percent' && value > 10000) throw new Error('Enter a percentage from 0.01 to 100.');
  const minimum = parseAmount(draft.minimum);
  const end = new Date(draft.expiry + 'T00:00:00');
  end.setDate(end.getDate() + 1);
  if (!Number.isFinite(+end) || +end <= Date.parse(now)) throw new Error('Choose an expiry today or later.');
  const expires = end.toISOString();
  const cap = parseAmount(draft.cap);
  if (!draft.cardId || !draft.merchantId) throw new Error('Choose a merchant and an eligible card.');
  return validateRecord('Offer', {
    version: 1, id: draft.id, source: draft.source, sourceOfferId: draft.sourceOfferId ?? draft.id, shopperId,
    eligibleCardIds: [draft.cardId], merchantId: draft.merchantId, channel: draft.channel,
    method: draft.method || null, activation: draft.activated ? 'confirmed' : 'unconfirmed',
    linkedCard: draft.linked ? 'confirmed' : 'unconfirmed', start: draft.start ?? now, end: expires,
    thresholdCents: minimum, fixedCents: draft.kind === 'cash' ? value : null,
    basisPoints: draft.kind === 'percent' ? value : null, extraPoints: null, maximumBenefitLeftCents: cap,
    remainingUses: draft.uses ? wholeNumber(draft.uses) : null, exclusions: [],
    stackRestrictions: draft.exclusive ? ['exclusive'] : [...new Set(draft.compatible)],
    evidence: { kind: 'manual', validUntil: expires, exclusionsCleared: draft.termsChecked },
    checkedAt: now,
  });
}

/** Manual confirmation, makes one revision-checked edit and never activates an offer externally. */
export function mount(root, { repository, shopperId, clock, catalog, detectedMerchant, adapters = {} }) {
  const doc = root.ownerDocument;
  const make = (tag, text, target) => {
    const node = doc.createElement(tag);
    if (text != null) node.textContent = text;
    target?.append(node);
    return node;
  };
  const status = make('p', 'Loading offers…');
  status.setAttribute('role', 'status');
  const screen = make('section');
  screen.className = 'checkout places wallet offers';
  make('h1', 'Offers', screen);
  const list = make('div', null, screen);
  const filter = make('input');
  filter.type = 'search';
  filter.setAttribute('aria-label', 'Filter offers');
  filter.placeholder = 'Store, issuer or card';
  list.before(filter);
  const tools = make('div', null, screen);
  tools.className = 'offer-tools';
  const edit = make('div', null, screen);
  const publicResults = make('div', null, screen);
  screen.append(status);
  root.replaceChildren(screen);
  let snapshot;
  let request;
  const sourceLabel = source => source === 'rakuten' ? 'Rakuten' : source;
  function button(text, target, action) {
    const el = make('button', text, target);
    el.type = 'button';
    el.addEventListener('click', action);
    return el;
  }
  function external(text, url, target) {
    const link = make('a', text, target);
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }
  function render() {
    if (!snapshot) return;
    const { state } = snapshot;
    const { products } = catalog(clock.now());
    const label = id => products.find(product => product.productId === state.profile?.cards.find(card => card.cardId === id)?.productId)?.label ?? 'Card';
    const storeName = id => state.stores.find(store => store.merchantId === id)?.label ?? reviewedNames.get(id) ?? id;
    list.replaceChildren();
    filter.hidden = state.offers.length === 0;
    if (!state.offers.length) {
      const empty = make('section', null, list);
      empty.className = 'offer-empty';
      make('h2', 'No saved offers.', empty);
      make('p', 'Add an activated offer so it counts when we compare your cards at checkout.', empty);
    }
    const query = filter.value.toLowerCase();
    for (const offer of [...state.offers].sort((a, b) => a.end.localeCompare(b.end))) {
      const text = `${storeName(offer.merchantId)} · ${sourceLabel(offer.source)} · ${offer.eligibleCardIds.map(label).join(', ')}`;
      if (!text.toLowerCase().includes(query)) continue;
      const item = make('p', text + ` · ${offer.end.slice(0, 10)} cutoff · ${offer.activation}`, list);
      button('Edit', item, () => editor(offer));
    }
    function editor(existing) {
      const merchants = merchantOptions(state.stores, detectedMerchant, existing?.merchantId);
      const form = make('form');
      function field(text, type, value) {
        const wrap = make('label', text, form);
        const element = make('input', null, wrap);
        element.type = type;
        if (type === 'checkbox') element.checked = value;
        else element.value = value ?? '';
        return element;
      }
      function select(text, values, value) {
        const wrap = make('label', text, form);
        const element = make('select', null, wrap);
        for (const [key, name] of values) make('option', name, element).value = key;
        if (value != null) element.value = value;
        return element;
      }
      const detectedId = detectedMerchant?.merchantId;
      const currentId = merchants.some(([id]) => id === detectedId) ? detectedId : null;
      const merchant = select('Merchant', [['', 'Choose a merchant'], ...merchants],
        existing?.merchantId ?? currentId ?? state.stores[0]?.merchantId);
      if (detectedId && !currentId) make('p', 'Remember this store at checkout before attaching an offer to it.', form);
      const card = select('Eligible card', (state.profile?.cards ?? []).map(card => [card.cardId, label(card.cardId)]), existing?.eligibleCardIds[0]);
      const source = select('Source', [['amex','Amex'], ['chase','Chase'], ['citi','Citi'], ['wells-fargo','Wells Fargo'], ['rakuten','Rakuten'], ['manual','Other']], existing?.source);
      if (existing && !source.value) {
        make('option', sourceLabel(existing.source), source).value = existing.source;
        source.value = existing.source;
      }
      const kind = select('Reward type', [['cash','Cash back amount'], ['percent','Cash back percentage']], existing?.basisPoints != null ? 'percent' : 'cash');
      const original = existing?.fixedCents ?? existing?.basisPoints;
      const amount = field('Reward value', 'text', original == null ? '' : String(original / 100));
      const minimum = field('Minimum spend (enter 0 if none)', 'text', existing?.thresholdCents == null ? '' : String(existing.thresholdCents / 100));
      const cap = field('Remaining cash back cap (blank for uncapped)', 'text', existing?.maximumBenefitLeftCents == null ? '' : String(existing.maximumBenefitLeftCents / 100));
      function dateForEdit(iso) {
        if (!iso) return '';
        const date = new Date(Date.parse(iso) - 1);
        return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      }
      const expiry = field('Last eligible calendar day', 'date', dateForEdit(existing?.end));
      const uses = field('Remaining uses', 'text', existing?.remainingUses ?? '');
      const channel = select('Purchase channel', [['unknown','Confirm first'], ['inStore','In-store'], ['online','Online'], ['any','Both']], existing?.channel);
      const method = select('Payment method', [['unknown','Confirm first'], ['','Any eligible method'], ['physical','Physical card'], ['applePay','Apple Pay']], existing ? (existing.method ?? '') : 'unknown');
      const activated = field('I activated this offer at the issuer or Rakuten ', 'checkbox', existing?.activation === 'confirmed');
      const linked = field('This card is linked in Rakuten ', 'checkbox', existing?.linkedCard === 'confirmed');
      const terms = field('I checked eligibility, exclusions and remaining benefits ', 'checkbox', existing?.evidence?.exclusionsCleared === true);
      const exclusive = field('This offer cannot be combined ', 'checkbox', existing?.stackRestrictions.includes('exclusive') ?? false);
      const compatible = [];
      for (const other of state.offers.filter(offer => offer.id !== existing?.id)) {
        const token = `allow:${other.source}:${other.sourceOfferId}`;
        const confirmed = field(`I verified this stacks with ${storeName(other.merchantId)} · ${sourceLabel(other.source)} `, 'checkbox',
          existing?.stackRestrictions.includes(token) ?? false);
        compatible.push({ other, token, confirmed });
      }
      const links = make('p', null, form);
      function linksForSource() {
        links.replaceChildren();
        linked.parentElement.hidden = source.value !== 'rakuten';
        if (source.value === 'rakuten') external('Open Rakuten In-Store to find, link and activate the offer', rakutenUrl, links);
        else if (issuers[source.value]) external('Open issuer site to check and activate this offer', issuers[source.value], links);
      }
      source.addEventListener('change', linksForSource);
      linksForSource();
      const save = make('button', 'Save offer', form);
      save.type = 'submit';
      button('Cancel', form, () => edit.replaceChildren());
      edit.replaceChildren(form);
      merchant.focus();
      form.addEventListener('submit', async event => {
        event.preventDefault();
        save.disabled = true;
        try {
          const id = existing?.id ?? 'offer-' + doc.defaultView.crypto.randomUUID();
          const selected = compatible.filter(info => info.confirmed.checked && !exclusive.checked);
          const offer = offerRecord({ id, sourceOfferId: existing?.sourceOfferId, start: existing?.start,
            source: source.value, merchantId: merchant.value, cardId: card.value, kind: kind.value,
            value: amount.value, minimum: minimum.value, cap: cap.value, expiry: expiry.value, uses: uses.value,
            channel: channel.value, method: method.value, activated: activated.checked, linked: linked.checked,
            termsChecked: terms.checked, exclusive: exclusive.checked, compatible: selected.map(info => info.token),
          }, shopperId, clock.now());
          const previous = existing && `allow:${existing.source}:${existing.sourceOfferId}`;
          const current = `allow:${offer.source}:${offer.sourceOfferId}`;
          const offers = state.offers.filter(item => item.id !== id).map(item => ({
            ...item, stackRestrictions: [
              ...item.stackRestrictions.filter(token => token !== previous && token !== current),
              ...selected.some(({ other }) => item.id === other.id) ? [current] : [],
            ],
          }));
          offers.push(offer);
          await repository.change(shopperId, snapshot.revision, { ...state, offers });
          snapshot = await repository.read(shopperId);
          edit.replaceChildren();
          status.textContent = 'Offer saved.';
          render();
        } catch (err) {
          status.textContent = err.code === 'CONFLICT' ? 'Offers changed elsewhere. Reopen Offers and retry.' : err.message;
        } finally { save.disabled = false; }
      });
    }
    tools.replaceChildren();
    button('Add offer', tools, () => editor()).className = 'primary-action';
    make('a', 'Import offers', tools).href = '#offer-import';
    if (adapters.discover) {
      const discovery = make('section', null, tools);
      make('h2', 'Search by store', discovery);
      make('p', 'Check public offers on Offer.love. Confirm eligibility with your issuer.', discovery);
      const search = make('input', null, discovery);
      search.value = reviewedNames.get(detectedMerchant?.merchantId) ?? '';
      search.setAttribute('aria-label', 'Public merchant name');
      search.placeholder = 'Store name';
      button('Find public offers', discovery, async () => {
        request?.abort();
        const controller = new AbortController();
        request = controller;
        publicResults.replaceChildren(make('p', 'Looking for public leads…'));
        try {
          const result = await adapters.discover(search.value, controller.signal);
          if (controller.signal.aborted) return;
          publicResults.replaceChildren();
          make('p', result.status === 'ready'
            ? 'Public leads only. Verify eligibility at the issuer.' + (result.partial ? ' Results may be incomplete.' : '')
            : 'The offer lookup is unavailable or stale. Verify any lead at the issuer.', publicResults);
          if (result.checkedAt) make('p', 'Last successful check: ' + result.checkedAt, publicResults);
          for (const lead of result.candidates) make('p', `${lead.issuer} · ${lead.title}`, publicResults);
          external('Open public search', result.fallback, publicResults);
        } catch (error) { if (!controller.signal.aborted) publicResults.replaceChildren(make('p', error.message)); }
      });
    }
  }
  filter.addEventListener('input', render);
  repository.read(shopperId).then(data => { snapshot = data; status.textContent = ''; render(); })
    .catch(() => { status.textContent = 'Local offers could not be loaded.'; });
  return () => { request?.abort(); screen.remove(); };
}
