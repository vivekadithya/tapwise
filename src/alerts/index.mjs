import { normalizeFeed } from '../bonus-source/index.mjs';

const DAY = 86400000;

function date(value) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : NaN;
}

function keyFor(goal, feed, bonus) {
  return JSON.stringify([goal.watchId, feed.source.id, bonus.sourcePromotionId, bonus.sourceProgram,
    bonus.destination, bonus.rate.numerator, bonus.rate.denominator, bonus.effectiveFrom,
    bonus.effectiveUntil, [...bonus.eligibleProductIds].sort(), bonus.eligibility, bonus.registration]);
}

/** Watch contains only opaque IDs and information about a supported route. */
export function makeWatchList(goals) {
  return { version: 1, watches: goals.filter(goal => goal.active && goal.eligible).map(goal => ({
    watchId: goal.watchId, sourceProgram: goal.sourceProgram, destination: goal.destination, productId: goal.productId,
  })) };
}

function currentBonus(bonus, at) {
  return date(bonus.checkedAt) <= at && at - date(bonus.checkedAt) <= 2 * DAY
    && at >= date(bonus.effectiveFrom) && bonus.effectiveUntil !== null
    && date(bonus.effectiveUntil) > at && bonus.rate.numerator > 0;
}

/** Public program-level leads are informational and never enter the alert ledger. */
export function informationalLeads(goals, rawFeed, now) {
  const at = date(now);
  if (!Number.isFinite(at)) throw new TypeError('Enter a valid evaluation time.');
  const feed = normalizeFeed(rawFeed);
  const checked = date(feed.source.checkedAt);
  if (feed.source.id !== 'awardclaw' || checked > at || at - checked > 2 * DAY) return [];
  return goals.filter(goal => goal.active && goal.eligible && goal.watchId).flatMap(goal =>
    feed.bonuses.filter(bonus => bonus.eligibleProductIds.length === 0
      && bonus.sourceProgram === goal.sourceProgram && bonus.destination === goal.destination
      && currentBonus(bonus, at)).map(bonus => ({watchId:goal.watchId, bonus})));
}

/** Returns only new candidates. Persist their keys in this channel after actual delivery. */
export function evaluateAlerts(goals, rawFeed, history, now) {
  const at = date(now);
  if (!Number.isFinite(at)) throw new TypeError('Enter a valid evaluation time.');
  if (!rawFeed) return { status: 'unavailable', alerts: [] };
  const feed = normalizeFeed(rawFeed);
  const checked = date(feed.source.checkedAt);
  if (checked > at || at - checked > 2 * DAY) return { status: 'stale', alerts: [] };
  const seen = new Set(history ?? []);
  const alerts = [];
  for (const goal of goals) {
    if (!goal.active || !goal.eligible || !goal.watchId) continue;
    for (const bonus of feed.bonuses) {
      if (bonus.sourceProgram !== goal.sourceProgram || bonus.destination !== goal.destination
        || !bonus.eligibleProductIds.includes(goal.productId) || !currentBonus(bonus, at)) continue;
      const key = keyFor(goal, feed, bonus);
      if (seen.has(key)) continue;
      seen.add(key);
      alerts.push({ key, watchId: goal.watchId, bonus, status: 'verification-required' });
    }
  }
  return { status: 'ready', alerts };
}

export function mount(root, { repository, shopperId, clock, catalog, adapters }) {
  const doc = root.ownerDocument;
  const view = doc.defaultView;
  const make = (tag, text, target) => {
    const element = doc.createElement(tag);
    if (text != null) element.textContent = text;
    target?.append(element);
    return element;
  };
  const section = make('section');
  section.className = 'checkout places wallet';
  make('h1', 'Transfer alerts', section);
  make('p', 'Manual checks are available. Scheduled monitoring needs a permitted feed and an iPhone Shortcut.', section);
  const how = make('a', 'Daily Shortcut setup', section);
  how.href = new URL('../../bonus-setup.md', import.meta.url).href;
  const label = make('label', 'Public bonus feed JSON', section);
  const field = make('textarea', null, label);
  field.rows = 7;
  field.style.width = '100%';
  const check = make('button', 'Check feed', section);
  const download = make('button', 'Export watch list', section);
  const status = make('p', null, section);
  status.setAttribute('role', 'status');
  const list = make('div', null, section);
  root.replaceChildren(section);
  const channelKey = 'tapwise.transfer-alert.web.' + shopperId;

  function getSeen() {
    try {
      const stored = JSON.parse(view.localStorage.getItem(channelKey));
      return Array.isArray(stored) ? stored.filter(item => typeof item === 'string') : [];
    } catch { return []; }
  }
  async function activeGoals() {
    const { state } = await repository.read(shopperId);
    const { products } = catalog(clock.now());
    return state.goals.flatMap(goal => {
      const card = state.profile?.cards.find(card => card.cardId === goal.fundingAccountId && card.enabled);
      const product = products.find(item => item.productId === card?.productId && item.transferEligible);
      if (!product || !goal.watch) return [];
      const routes = adapters.partners(product.currency, product.productId, clock.now());
      if (!routes.some(route => route.destination === goal.program)) return [];
      return [{ watchId: goal.id, active: true, eligible: true, sourceProgram: product.currency,
        destination: goal.program, productId: product.productId, goal, account: { ...card, ...product }, state }];
    });
  }

  check.addEventListener('click', async () => {
    check.disabled = true;
    list.replaceChildren();
    try {
      const watches = await activeGoals();
      const feed = normalizeFeed(field.value);
      const seen = getSeen();
      const result = evaluateAlerts(watches, feed, seen, clock.now());
      const informational = informationalLeads(watches, feed, clock.now());
      status.textContent = result.status === 'ready' ? `${result.alerts.length} new matching leads · ${informational.length} informational program leads · Feed checked ${feed.source.checkedAt}`
        : 'This feed is stale. Check the issuer or import a newer feed.';
      for (const alert of result.alerts) {
        const watch = watches.find(item => item.watchId === alert.watchId);
        const line = make('div', null, list);
        line.className = 'checkout-panel';
        const percent = 100 * alert.bonus.rate.numerator / alert.bonus.rate.denominator;
        make('h2', watch.goal.propertyName, line);
        make('p', `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(percent)}% transfer bonus lead · Verify issuer terms and live award availability.`, line);
        make('p', `Ends ${alert.bonus.effectiveUntil}`, line);
        const source = make('a', 'Check source', line);
        source.href = alert.bonus.sourceUrl;
        source.rel = 'noopener noreferrer';
        source.target = '_blank';
        adapters.showBonus?.(line, watch.goal, alert.bonus, watch.account, watch.state);
      }
      for (const lead of informational) {
        const watch = watches.find(item => item.watchId === lead.watchId);
        const line = make('div', null, list);
        line.className = 'checkout-panel';
        const percent = 100 * lead.bonus.rate.numerator / lead.bonus.rate.denominator;
        make('h2', watch.goal.propertyName, line);
        make('p', `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(percent)}% program-level lead · Product eligibility unknown. Verify issuer terms.`, line);
        make('p', `Ends before ${lead.bonus.effectiveUntil}`, line);
        const source = make('a', 'AwardClaw source', line);
        source.href = lead.bonus.sourceUrl;
        source.rel = 'noopener noreferrer';
        source.target = '_blank';
      }
      if (result.alerts.length) view.localStorage.setItem(channelKey, JSON.stringify([...seen, ...result.alerts.map(alert => alert.key)].slice(-500)));
    } catch (error) { status.textContent = 'Could not check the feed. ' + error.message; }
    finally { check.disabled = false; }
  });

  download.addEventListener('click', async () => {
    try {
      const watchList = makeWatchList(await activeGoals());
      if (!watchList.watches.length) {
        status.textContent = 'Add a watched trip with a supported funding account first.';
        return;
      }
      const file = new view.File([JSON.stringify(watchList, null, 2)], 'tapwise-watches.json', { type: 'application/json' });
      if (view.navigator.canShare?.({ files: [file] })) await view.navigator.share({ files: [file] });
      else {
        const link = make('a');
        link.href = view.URL.createObjectURL(file);
        link.download = file.name;
        link.click();
        view.setTimeout(() => view.URL.revokeObjectURL(link.href), 1000);
      }
      status.textContent = 'Watch list exported. Replace the Shortcut file after any trip or account change.';
    } catch (error) { status.textContent = error.name === 'AbortError' ? 'Export canceled.' : 'Could not export watches.'; }
  });
  return () => section.remove();
}
