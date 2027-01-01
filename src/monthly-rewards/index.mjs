import { validateSnapshot } from '../transaction-sync/core.mjs';

const isoDate = x => /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x + 'T00:00:00Z')) && new Date(x + 'T00:00:00Z').toISOString().slice(0, 10) === x;
const money = n => { const value = BigInt(n), sign = value < 0n ? '-' : '', abs = value < 0n ? -value : value; return sign + (abs / 100n) + '.' + String(abs % 100n).padStart(2, '0'); };
const labels = { 'membership-rewards': 'Membership Rewards', 'wells-fargo-rewards': 'Wells Fargo Rewards', bonvoy: 'Marriott Bonvoy', 'cashback-cents': 'Cash back', 'ultimate-rewards': 'Ultimate Rewards' };
const unitsText = ({numerator, denominator}) => { const neg = numerator < 0n, n = neg ? -numerator : numerator, rounded = (n * 10000n + denominator / 2n) / denominator, whole = rounded / 10000n, fraction = String(rounded % 10000n).padStart(4, '0').replace(/0+$/, ''); return (n * 10000n % denominator ? '≈' : '') + (neg ? '-' : '') + whole + (fraction ? '.' + fraction : ''); };

/** Use today for the current month, or the final day of another selected month. */
export function demoPostedDate(period, now) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || typeof now !== 'string' || !isoDate(now.slice(0, 10))) throw new Error('Choose a valid month and clock.');
  if (now.slice(0, 7) === period) return now.slice(0, 10);
  const [year, month] = period.split('-').map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return period + '-' + String(last).padStart(2, '0');
}

/** A manually reported issuer credit, independent of any estimated earnings. */
export function reportedCredit({ program, amount, postedDate, source }) {
  if (!Object.hasOwn(labels, program)) throw new Error('Choose a rewards program.');
  if (!/^\d+$/.test(String(amount)) || !Number.isSafeInteger(Number(amount)) || Number(amount) <= 0) throw new Error('Enter a positive whole number of points or cents.');
  if (!isoDate(postedDate)) throw new Error('Choose a valid posting date.');
  if (typeof source !== 'string' || !source.trim() || source.trim().length > 160) throw new Error('Enter a short issuer source (up to 160 characters).');
  return { program, amount: Number(amount), postedDate, source: source.trim() };
}

/** Estimate only uncapped, unconditional general earnings at the posted date. Units are rational. */
export function monthlyRewards({ snapshot, shopperId, cards, catalog, period, welcome = null, evidence = [] }) {
  const clean = validateSnapshot(snapshot, shopperId);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error('Choose a valid month.');
  const byId = new Map();
  for (const card of cards) {
    if (card.shopperId !== shopperId) continue;
    if (byId.has(card.cardId)) byId.set(card.cardId, null); else byId.set(card.cardId, card);
  }
  const totals = new Map(); let unknown = 0;
  for (const t of clean.transactions.filter(t => t.postedDate.startsWith(period))) {
    const card = byId.get(t.cardId);
    if (!card) { unknown++; continue; }
    const data = catalog(t.postedDate + 'T12:00:00Z');
    const rules = data.rules.filter(r => r.productId === card.productId && r.scope.category === 'general' && !r.scope.merchantId && !r.cap && !r.condition);
    if (rules.length !== 1 || !Number.isSafeInteger(rules[0].rate.numerator) || !Number.isSafeInteger(rules[0].rate.denominator) || rules[0].rate.denominator <= 0) { unknown++; continue; }
    const r = rules[0], key = r.currency, denominator = 100n * BigInt(r.rate.denominator);
    const prev = totals.get(key) ?? { numerator: 0n, denominator: 1n };
    const numerator = prev.numerator * denominator + BigInt(t.amountCents) * BigInt(r.rate.numerator) * prev.denominator;
    const combined = prev.denominator * denominator;
    const gcd = (a,b) => b ? gcd(b,a % b) : (a < 0n ? -a : a);
    const d = gcd(numerator, combined); totals.set(key, { numerator: numerator / d, denominator: combined / d });
  }
  let progress = null;
  if (welcome) {
    const { cardId, start, end, thresholdCents } = welcome;
    if (!byId.get(cardId) || !isoDate(start) || !isoDate(end) || start > end || !Number.isSafeInteger(thresholdCents) || thresholdCents <= 0) throw new Error('Enter a card, valid dates and positive threshold.');
    const netCents = clean.transactions.filter(t => t.cardId === cardId && t.postedDate >= start && t.postedDate <= end).reduce((sum, t) => sum + BigInt(t.amountCents), 0n);
    progress = { netCents, thresholdCents, reached: netCents >= BigInt(thresholdCents), credited: evidence.some(e => e.shopperId === shopperId && e.cardId === cardId && e.start === start && e.end === end && e.kind === 'welcome-credit' && typeof e.source === 'string' && e.source.trim()) };
  }
  return { totals: [...totals].map(([currency, units]) => ({ currency, units })), unknown, progress,
    evidence: evidence.filter(e => e.shopperId === shopperId && typeof e.source === 'string' && e.source.trim()) };
}

export function mount(root, { repository, shopperId, clock, catalog }) {
  const doc = root.ownerDocument; let disposed = false, cards = [], snapshot = null, importVersion = 0, synthetic = false;
  const add = (parent, tag, text) => { const el = doc.createElement(tag); if (text != null) el.textContent = text; parent.append(el); return el; };
  const page = add(root, 'section'); page.className = 'checkout monthly-rewards';
  add(page, 'h1', 'Monthly rewards');
  add(page, 'p', 'Import a private sync snapshot on this device. Data stays in this screen and is cleared when you leave.');
  const status = add(page, 'p', 'Loading cards…'); status.setAttribute('role', 'status');
  const label = (name, type, value = '', parent = page) => { const l = add(parent, 'label', name + ' '); const i = add(l, 'input'); i.type = type; i.value = value; return i; };
  const period = label('Month', 'month', clock.now().slice(0, 7));
  const actions = add(page, 'div'); actions.className = 'monthly-actions';
  const demo = add(actions, 'button', 'Try synthetic demo'); demo.type = 'button'; demo.disabled = true; demo.className = 'monthly-primary';
  const file = label('Choose a local JSON file', 'file'); file.accept = '.json,application/json';
  const paste = add(page, 'details'); add(paste, 'summary', 'Paste snapshot JSON');
  const textLabel = add(paste, 'label', 'Snapshot JSON '); const input = add(textLabel, 'textarea'); input.rows = 5;
  const load = add(paste, 'button', 'Load snapshot'); load.type = 'button';
  const show = add(page, 'button', 'Calculate'); show.type = 'button';
  const result = add(page, 'div'); result.className = 'monthly-result'; result.setAttribute('aria-live', 'polite');
  const welcome = add(page, 'details'); add(welcome, 'summary', 'Welcome bonus estimate (optional)');
  add(welcome, 'p', 'Enter your terms. Eligible spend and credited status require checking the issuer.');
  const cardLabel = add(welcome, 'label', 'Card '); const card = add(cardLabel, 'select');
  const start = label('Start date', 'date', '', welcome); const end = label('End date', 'date', '', welcome);
  const threshold = label('Threshold in dollars', 'number', '', welcome); threshold.min = '0.01'; threshold.step = '0.01';
  const credit = label('Issuer evidence that the welcome bonus was credited (optional)', 'text', '', welcome);
  const disclosure = add(page, 'details');
  add(disclosure, 'summary', 'Record user-reported monthly credit (optional)');
  add(disclosure, 'p', 'Enter credit shown by your issuer. This stays on this screen and is not verified by TapWise.');
  const creditLabel = (text, type) => { const l = add(disclosure, 'label', text + ' '); const field = add(l, 'input'); field.type = type; return field; };
  const programLabel = add(disclosure, 'label', 'Rewards program ');
  const program = add(programLabel, 'select'); const selectProgram = add(program, 'option', 'Select program'); selectProgram.value = '';
  for (const [value, name] of Object.entries(labels)) { const option = add(program, 'option', name); option.value = value; }
  const creditAmount = creditLabel('Credited whole points or cash cents', 'number'); creditAmount.min = '1'; creditAmount.step = '1';
  const postedDate = creditLabel('Posting date', 'date');
  const source = creditLabel('Issuer source', 'text'); source.maxLength = 160;
  const record = add(disclosure, 'button', 'Show reported credit'); record.type = 'button';
  const reported = add(disclosure, 'div'); reported.setAttribute('aria-live', 'polite');
  record.addEventListener('click', () => { reported.replaceChildren(); try {
    const entry = reportedCredit({ program: program.value, amount: creditAmount.value, postedDate: postedDate.value, source: source.value });
    add(reported, 'p', `User-reported credit for ${entry.postedDate.slice(0, 7)}: ${labels[entry.program]} · ${entry.amount} ${entry.program === 'cashback-cents' ? 'cents' : 'points'} · posted ${entry.postedDate}. Source: ${entry.source}. Not verified by TapWise.`);
  } catch (e) { add(reported, 'p', e.message); } });
  function loadText(value) { result.replaceChildren(); try { if (new TextEncoder().encode(value).length > 2_000_000) throw new Error('large'); const data = JSON.parse(value); if (data?.shopperId !== shopperId) throw new Error('Snapshot belongs to a different shopper.'); snapshot = validateSnapshot(data, shopperId); synthetic = false; input.value = ''; file.value = ''; status.textContent = 'Snapshot loaded locally.'; result.replaceChildren(); } catch (e) { snapshot = null; status.textContent = e.message === 'Snapshot belongs to a different shopper.' ? e.message : e.message === 'large' ? 'Snapshot exceeds the 2 MB limit.' : 'Invalid sync snapshot.'; } }
  load.addEventListener('click', () => { importVersion++; loadText(input.value); });
  demo.addEventListener('click', () => {
    importVersion++; const first = cards.find(c => c.shopperId === shopperId);
    if (!first || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period.value)) { status.textContent = 'Choose a valid month and configure a card first.'; return; }
    snapshot = validateSnapshot({ version: 1, shopperId, transactions: [{ version: 1, transactionId: 'synthetic-demo', shopperId, connectionId: 'synthetic-demo', accountId: 'synthetic-demo', cardId: first.cardId, postedDate: demoPostedDate(period.value, clock.now()), amountCents: 10000, currency: 'USD', merchantName: 'Synthetic demo store', category: null, categoryConfirmed: false }] }, shopperId);
    synthetic = true; input.value = ''; file.value = ''; start.value = ''; end.value = ''; threshold.value = ''; credit.value = ''; reported.replaceChildren(); program.value = ''; creditAmount.value = ''; postedDate.value = ''; source.value = ''; result.replaceChildren();
    status.textContent = 'Synthetic demo loaded: this is not your transaction data.'; show.click();
  });
  file.addEventListener('change', async () => { const version = ++importVersion, selected = file.files[0]; snapshot = null; result.replaceChildren(); if (!selected) return; if (selected.size > 2_000_000) { status.textContent = 'Snapshot exceeds the 2 MB limit.'; return; } try { const value = await selected.text(); if (!disposed && version === importVersion) loadText(value); } catch { if (!disposed && version === importVersion) status.textContent = 'Could not read that local file.'; } });
  show.addEventListener('click', () => { try {
    if (!snapshot) throw new Error('Load a snapshot first.');
    let welcome = null; if (start.value || end.value || threshold.value || credit.value) {
      if (!/^\d+(?:\.\d{1,2})?$/.test(threshold.value)) throw new Error('Enter a valid dollar threshold.');
      const [d,c = ''] = threshold.value.split('.'); const cents = Number(d) * 100 + Number(c.padEnd(2, '0'));
      welcome = { cardId: card.value, start: start.value, end: end.value, thresholdCents: cents };
    }
    const evidence = credit.value.trim() ? [{ shopperId, cardId: card.value, start: start.value, end: end.value, kind: 'welcome-credit', source: credit.value.trim() }] : [];
    const report = monthlyRewards({ snapshot, shopperId, cards, catalog, period: period.value, welcome, evidence });
    result.replaceChildren(); add(result, 'h2', synthetic ? 'Synthetic demo: estimated base earnings' : 'Estimated base earnings');
    if (!report.totals.length) add(result, 'p', 'No mapped transactions for this month.');
    for (const row of report.totals) add(result, 'p', `${labels[row.currency] ?? row.currency}: ${unitsText(row.units)} ${row.currency === 'cashback-cents' ? 'cents' : 'points'}`);
    add(result, 'p', `Unmapped or unavailable: ${report.unknown} transaction(s). Category bonuses, caps, cycle bonuses, merchant exclusions and actual posting are unknown.`);
    if (report.progress) { const p = report.progress; add(result, 'p', `Estimated net spend: $${money(p.netCents)} of $${money(p.thresholdCents)}. ${p.reached ? 'Threshold estimated reached.' : 'Threshold not yet reached.'} Eligibility is unconfirmed.`); add(result, 'p', p.credited ? 'User-reported bonus credit; the app has not verified this with the issuer.' : 'Bonus credit not confirmed.'); }
    if (report.evidence.length) add(result, 'p', 'User-reported issuer evidence: ' + report.evidence.map(e => e.source).join('; '));
  } catch (e) { result.replaceChildren(); add(result, 'p', e.message); } });
  repository.read(shopperId).then(({state}) => { if (disposed) return; cards = state.profile?.cards ?? []; const empty = add(card, 'option', 'Select card'); empty.value = ''; for (const c of cards.filter(c => c.shopperId === shopperId)) { const opt = add(card, 'option', c.productId); opt.value = c.cardId; } demo.disabled = !cards.some(c => c.shopperId === shopperId); status.textContent = 'Choose or paste a snapshot.'; }).catch(() => { if (!disposed) status.textContent = 'Cards could not be loaded.'; });
  return () => { disposed = true; importVersion++; root.replaceChildren(); };
}

export function registerMonthlyRewards({ routes, navigation }) {
  navigation.push(['monthly-rewards', 'Monthly rewards']);
  routes['monthly-rewards'] = (host, services) => mount(host, services);
}
