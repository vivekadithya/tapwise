// No production endpoint, enrollment, credential persistence, logging, or default transport.
const SANDBOX_URL = 'https://sandbox.plaid.com/transactions/sync';
const string = x => typeof x === 'string' && x.length > 0 && x.length <= 256;
function cents(value) {
  // Reject fractional cents and exponent notation rather than silently rounding money.
  if (typeof value !== 'number' || !Number.isFinite(value)) throw Error('Invalid amount');
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) throw Error('Invalid amount');
  const amount = BigInt(match[2]) * 100n + BigInt((match[3] ?? '').padEnd(2, '0'));
  const signed = match[1] ? -amount : amount;
  if (signed > BigInt(Number.MAX_SAFE_INTEGER) || signed < BigInt(Number.MIN_SAFE_INTEGER)) throw Error('Invalid amount');
  return Number(signed);
}
function transaction(t) {
  if (!t || !string(t.transaction_id) || !string(t.account_id) || typeof t.pending !== 'boolean' || t.iso_currency_code !== 'USD' || typeof t.date !== 'string' || !(t.merchant_name == null || typeof t.merchant_name === 'string')) throw Error('Invalid transaction');
  return {transactionId:t.transaction_id, accountId:t.account_id, pending:t.pending, postedDate:t.date, amountCents:cents(t.amount), currency:'USD', merchantName:t.merchant_name ?? null};
}
/** Sandbox-only transport; callers must explicitly inject fetch and provide in-memory test credentials. */
export function plaidSandboxAdapter({clientId, secret, accessToken, fetchImpl}) {
  if (![clientId,secret,accessToken].every(string) || typeof fetchImpl !== 'function') throw Error('Invalid sandbox options');
  return {async fetchPage(cursor) {
    if (!(cursor === null || typeof cursor === 'string')) throw Error('Invalid cursor');
    const body={client_id:clientId,secret,access_token:accessToken};
    if (cursor !== null) body.cursor=cursor;
    const response=await fetchImpl(SANDBOX_URL,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),redirect:'error'});
    let data;
    try { data=await response.json(); } catch { throw Error('Sandbox response invalid'); }
    if (!response.ok) {
      const error=Error('Sandbox request failed');
      if (data?.error_code === 'ITEM_LOGIN_REQUIRED' || data?.error_code === 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION') error.code=data.error_code;
      throw error;
    }
    if (!data || !Array.isArray(data.added) || !Array.isArray(data.modified) || !Array.isArray(data.removed) || typeof data.next_cursor !== 'string' || typeof data.has_more !== 'boolean') throw Error('Sandbox response invalid');
    const removed=data.removed.map(r=>{
      if (!r || !string(r.transaction_id) || !(r.account_id == null || string(r.account_id))) throw Error('Invalid removal');
      return {transactionId:r.transaction_id,accountId:r.account_id ?? null};
    });
    return {added:data.added.map(transaction),modified:data.modified.map(transaction),removed,nextCursor:data.next_cursor,hasMore:data.has_more};
  }};
}
