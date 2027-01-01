import {test} from 'node:test';
import assert from 'node:assert/strict';
import {plaidSandboxAdapter} from '../../src/transaction-sync/plaid-sandbox.mjs';
import {syncConnection,emptyState} from '../../src/transaction-sync/core.mjs';
const tx={transaction_id:'t',account_id:'a',pending:false,date:'2027-01-01',amount:12.34,iso_currency_code:'USD',merchant_name:'Synthetic'};
const payload=(more={})=>({added:[tx],modified:[],removed:[],next_cursor:'next',has_more:false,...more});
const opts={clientId:'synthetic-client',secret:'synthetic-secret',accessToken:'synthetic-token'};
const response=(data,status=200)=>({ok:status===200,json:async()=>data});
test('sandbox request and Plaid-shaped pages normalize precise amounts and removals',async()=>{
 let seen;
 const adapter=plaidSandboxAdapter({...opts,fetchImpl:async(url,options)=>{seen={url,options};return response(payload({removed:[{transaction_id:'old'}]}));}});
 const page=await adapter.fetchPage(null);
 assert.equal(seen.url,'https://sandbox.plaid.com/transactions/sync'); assert.equal(JSON.parse(seen.options.body).cursor,undefined);
 assert.equal(page.added[0].amountCents,1234); assert.deepEqual(page.removed,[{transactionId:'old',accountId:null}]);
 const refund=plaidSandboxAdapter({...opts,fetchImpl:async()=>response(payload({added:[{...tx,amount:-0.01,pending:true}]}))});
 assert.equal((await refund.fetchPage('cursor')).added[0].amountCents,-1);
 const bad=plaidSandboxAdapter({...opts,fetchImpl:async()=>response(payload({added:[{...tx,amount:1.001}]}))});
 await assert.rejects(bad.fetchPage(null));
});
test('mutation and reconnect do not advance cursor or retain partial pages',async()=>{
 for (const code of ['ITEM_LOGIN_REQUIRED','TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION']) {
  let state=emptyState(), count=0;
  const store={update:async fn=>{const copy=structuredClone(state), result=await fn(copy);if(result.commit)state=copy;return result.result;}};
  const provider=plaidSandboxAdapter({...opts,fetchImpl:async()=>++count===1?response(payload({has_more:true})):response({error_code:code},400)});
  const result=await syncConnection({store,provider,shopperId:'s',connectionId:'c'});
  assert.equal(result.status,code==='ITEM_LOGIN_REQUIRED'?'reconnect':'unavailable'); assert.deepEqual(state,emptyState());
 }
});
test('removal without account ID deletes only scoped connection row',async()=>{
 let state={version:1,connections:[{shopperId:'s',connectionId:'c',cursor:'old',status:'ready',transactions:[{transactionId:'t',accountId:'a'}]},{shopperId:'other',connectionId:'c',cursor:null,status:'ready',transactions:[{transactionId:'t',accountId:'a'}]}]};
 const store={update:async fn=>{const copy=structuredClone(state),r=await fn(copy);if(r.commit)state=copy;return r.result;}};
 const provider=plaidSandboxAdapter({...opts,fetchImpl:async()=>response(payload({added:[],removed:[{transaction_id:'t'}]}))});
 assert.equal((await syncConnection({store,provider,shopperId:'s',connectionId:'c'})).status,'ready');
 assert.equal(state.connections[0].transactions.length,0); assert.equal(state.connections[1].transactions.length,1);
});
