import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {syncConnection, shopperSnapshot, validateSnapshot} from '../../src/transaction-sync/core.mjs';
import {privateFileStore} from '../../src/transaction-sync/private-store.mjs';
const tx = (id, amount=100) => ({transactionId:id, accountId:'a', pending:false, postedDate:'2026-01-01',amountCents:amount,currency:'USD',merchantName:'Synthetic'});
const page = (added=[], modified=[], removed=[], nextCursor='end', hasMore=false) => ({added,modified,removed,nextCursor,hasMore});
const map = (shopperId, cardId) => ({shopperId, connectionId:'c',accountId:'a',cardId});
test('atomic pages, retry, corrections, removals, shopper isolation and mapping', async t => {
 const dir = await mkdtemp(join(tmpdir(),'tapwise-t33-')); t.after(() => rm(dir,{recursive:true,force:true}));
 const store = await privateFileStore(join(dir,'state.json'),process.cwd());
 const run = (shopperId, provider, mappings=[map(shopperId,'card')]) => syncConnection({store,provider,shopperId,connectionId:'c',mappings});
 let calls=0;
 assert.deepEqual(await run('one',{fetchPage:async cursor => { calls++; if(cursor===null) return page([tx('t')],[],[],'p',true); throw Error('outage'); }}),{status:'unavailable'});
 assert.equal((await store.read()).connections.length,0);
 const provider = {fetchPage:async cursor => cursor===null ? page([tx('t'),tx('t')],[],[],'p',true) : page([tx('refund',-50)],[],[],'end')};
 assert.equal((await run('one',provider)).status,'ready');
 let snap=shopperSnapshot(await store.read(),'one'); assert.equal(snap.transactions.length,2); assert.equal(snap.transactions[1].amountCents,-50);
 assert.equal((await run('two',{fetchPage:async()=>page([tx('t',700)])})).status,'ready');
 assert.equal(shopperSnapshot(await store.read(),'two').transactions[0].amountCents,700);
 const before=await readFile(join(dir,'state.json'),'utf8');
 assert.equal((await run('one',{fetchPage:async()=>{const e=Error();e.code='ITEM_LOGIN_REQUIRED';throw e;}})).status,'reconnect');
 assert.equal(await readFile(join(dir,'state.json'),'utf8'),before);
 await run('one',{fetchPage:async cursor=>{assert.equal(cursor,'end');return page([], [tx('t',150)], [{transactionId:'refund',accountId:'a'}],'next');}},[map('one','card'),map('one','other')]);
 snap=shopperSnapshot(await store.read(),'one'); assert.equal(snap.transactions.length,1); assert.equal(snap.transactions[0].amountCents,150); assert.equal(snap.transactions[0].cardId,null); assert.equal(snap.transactions[0].categoryConfirmed,false);
 assert.throws(()=>validateSnapshot(snap,'two'));
 await run('one',{fetchPage:async()=>page([tx('t',150)],[],[],'next')},[map('one','card')]);
 assert.equal(shopperSnapshot(await store.read(),'one').transactions.length,1);
 assert.equal(shopperSnapshot(await store.read(),'one').transactions[0].cardId,'card');
});
test('rejects invalid private directory, malformed pages and inferred categories', async t => {
 await assert.rejects(privateFileStore(join(process.cwd(),'bad.json'),process.cwd()));
 const dir=await mkdtemp(join(tmpdir(),'tapwise-t33-')); t.after(()=>rm(dir,{recursive:true,force:true}));
 const store=await privateFileStore(join(dir,'state'),process.cwd());
 assert.equal((await syncConnection({store,shopperId:'s',connectionId:'c',provider:{fetchPage:async()=>page([tx('x',1.5)])}})).status,'unavailable');
 assert.equal((await store.read()).connections.length,0);
 assert.throws(()=>validateSnapshot({version:1,shopperId:'s',transactions:[{...tx('x'),version:1,shopperId:'s',connectionId:'c',cardId:null,category:'dining',categoryConfirmed:true}]},'s'));
});

test('snapshot rejects unrecognized fields and oversized input',()=>{
 const row={version:1,transactionId:'t',shopperId:'s',connectionId:'c',accountId:'a',cardId:null,postedDate:'2026-01-01',amountCents:100,currency:'USD',merchantName:'Synthetic',category:null,categoryConfirmed:false};
 assert.throws(()=>validateSnapshot({version:1,shopperId:'s',transactions:[{...row,secret:'not allowed'}]},'s'));
 assert.throws(()=>validateSnapshot({version:1,shopperId:'s',transactions:[],secret:'not allowed'},'s'));
 assert.throws(()=>validateSnapshot({version:1,shopperId:'s',transactions:Array(10001).fill(row)},'s'));
});

test('synthetic CLI exports a private shopper snapshot',async t=>{
 const {execFile}=await import('node:child_process'); const {promisify}=await import('node:util'); const {stat}=await import('node:fs/promises');
 const dir=await mkdtemp(join(tmpdir(),'tapwise-demo-')); t.after(()=>rm(dir,{recursive:true,force:true}));
 const dest=join(dir,'snapshot.json');
 await promisify(execFile)(process.execPath,['jobs/transactions/demo.mjs',join(dir,'state.json'),dest,'shopper-demo','card-demo','2027-01-01']);
 const snapshot=validateSnapshot(JSON.parse(await readFile(dest,'utf8')),'shopper-demo');
 assert.equal(snapshot.transactions[0].cardId,'card-demo'); assert.equal(snapshot.transactions[0].postedDate,'2027-01-01');
 assert.equal((await stat(dest)).mode & 0o777,0o600);
 await assert.rejects(promisify(execFile)(process.execPath,['jobs/transactions/demo.mjs',join(dir,'state.json'),dest,'shopper-demo','card-demo','2027-01-01']));
});
