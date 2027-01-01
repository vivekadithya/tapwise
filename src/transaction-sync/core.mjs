// Browser-safe normalized transaction boundary. All amounts are integer USD cents.
const id = x => typeof x === 'string' && x.length > 0 && x.length <= 256;
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const rowKeys = ['version','transactionId','shopperId','connectionId','accountId','cardId','postedDate','amountCents','currency','merchantName','category','categoryConfirmed'];
const date = x => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x + 'T00:00:00Z')) && new Date(x + 'T00:00:00Z').toISOString().slice(0,10) === x;
export function validateSnapshot(snapshot, shopperId) {
  if (!id(shopperId) || !exact(snapshot, ['version','shopperId','transactions']) || snapshot.version !== 1 || snapshot.shopperId !== shopperId || !Array.isArray(snapshot.transactions) || snapshot.transactions.length > 10000) throw new Error('Invalid snapshot');
  const seen = new Set();
  for (const t of snapshot.transactions) {
    const key = JSON.stringify([t.connectionId,t.transactionId]);
    if (!exact(t, rowKeys) || t.version !== 1 || t.shopperId !== shopperId || !id(t.transactionId) || !id(t.connectionId) || !id(t.accountId) || !(t.cardId === null || id(t.cardId)) || !date(t.postedDate) || !Number.isSafeInteger(t.amountCents) || t.currency !== 'USD' || !(t.merchantName === null || typeof t.merchantName === 'string' && t.merchantName.length <= 500) || t.category !== null || t.categoryConfirmed !== false || seen.has(key)) throw new Error('Invalid transaction');
    seen.add(key);
  }
  return structuredClone(snapshot);
}
export function shopperSnapshot(state, shopperId) {
  if (!id(shopperId) || state?.version !== 1 || !Array.isArray(state.connections)) throw new Error('Invalid state');
  const transactions = state.connections.filter(c => c.shopperId === shopperId).flatMap(c => c.transactions);
  return validateSnapshot({version:1, shopperId, transactions}, shopperId);
}
export function emptyState() { return {version:1, connections:[]}; }
// A provider adapter returns synthetic normalized pages: {added, modified, removed, nextCursor, hasMore}.
// Preserve an entire pagination cycle in memory until one atomic commit succeeds.
export async function syncConnection({store, provider, shopperId, connectionId, mappings = []}) {
  if (!id(shopperId) || !id(connectionId) || !Array.isArray(mappings)) throw new Error('Invalid scope');
  return store.update(async state => {
    if (state.version !== 1 || !Array.isArray(state.connections)) throw new Error('Invalid state');
    let c = state.connections.find(x => x.shopperId === shopperId && x.connectionId === connectionId);
    if (!c) { c = {shopperId, connectionId, cursor:null, status:'ready', transactions:[]}; state.connections.push(c); }
    let cursor = c.cursor, pages = 0;
    const visited = new Set();
    try {
      while (true) {
        if (++pages > 1000 || visited.has(cursor)) throw new Error('Invalid pagination');
        visited.add(cursor);
        const page = await provider.fetchPage(cursor);
        if (!page || !Array.isArray(page.added) || !Array.isArray(page.modified) || !Array.isArray(page.removed) || typeof page.nextCursor !== 'string' || typeof page.hasMore !== 'boolean') throw new Error('Invalid page');
        for (const raw of [...page.added, ...page.modified]) {
          if (!id(raw.transactionId) || !id(raw.accountId) || typeof raw.pending !== 'boolean') throw new Error('Invalid transaction');
          const index = c.transactions.findIndex(t => t.transactionId === raw.transactionId);
          if (raw.pending) { if (index >= 0) c.transactions.splice(index,1); continue; }
          const matches = mappings.filter(m => m.shopperId === shopperId && m.connectionId === connectionId && m.accountId === raw.accountId && id(m.cardId));
          const cardIds = [...new Set(matches.map(m => m.cardId))];
          const t = {version:1, transactionId:raw.transactionId, shopperId, connectionId, accountId:raw.accountId, cardId:cardIds.length === 1 ? cardIds[0] : null, postedDate:raw.postedDate, amountCents:raw.amountCents, currency:raw.currency, merchantName:raw.merchantName ?? null, category:null, categoryConfirmed:false};
          validateSnapshot({version:1, shopperId, transactions:[t]}, shopperId);
          if (index < 0) c.transactions.push(t); else c.transactions[index] = t;
        }
        for (const removed of page.removed) {
          if (!id(removed.transactionId) || !(removed.accountId === null || id(removed.accountId))) throw new Error('Invalid removal');
          c.transactions = c.transactions.filter(t => !(t.transactionId === removed.transactionId && (removed.accountId === null || t.accountId === removed.accountId))); 
        }
        cursor = page.nextCursor;
        if (!page.hasMore) break;
      }
    } catch (e) {
      // The caller gets a generic status; no provider error or financial data is logged.
      return {commit:false, result:{status:e?.code === 'ITEM_LOGIN_REQUIRED' ? 'reconnect' : 'unavailable'}};
    }
    for (const t of c.transactions) {
      const cards = [...new Set(mappings.filter(m => m.shopperId === shopperId && m.connectionId === connectionId && m.accountId === t.accountId && id(m.cardId)).map(m => m.cardId))];
      t.cardId = cards.length === 1 ? cards[0] : null;
    }
    c.cursor = cursor; c.status = 'ready';
    return {commit:true, result:{status:'ready'}};
  });
}
