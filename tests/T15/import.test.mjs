import test from 'node:test';
import assert from 'node:assert/strict';
import {importPersonal,confirmPersonal} from '../../src/import/index.mjs';
import {fixture} from '../../src/contracts/fixtures.mjs';
const shopper='shopper-demo', clock={now:()=> '2026-12-01T09:00:00Z'};
function repository(offers=[]) {let state={version:1,shopperId:shopper,profile:null,stores:[],offers:structuredClone(offers),purchases:[],goals:[]},revision=0,writes=0;return {read:async()=>({state:structuredClone(state),revision}),change:async(id,r,s)=>{assert.equal(r,revision);state=structuredClone(s);revision++;writes++;},get writes(){return writes;}};}
const envelope=(...offers)=>({version:1,offers});
test('pasted text retains only extracted unverified fields and flags ambiguous dates',()=>{
 const p=importPersonal('Merchant: CVS\nSave $5 off when you spend $50\nEnds 12/01/26\nphysical card only',shopper); const c=p.candidates[0];assert.equal(c.ready,false);assert.equal(c.draft.fixedCents,500);assert.equal(c.draft.thresholdCents,5000);assert.equal(c.draft.method,'physical');assert.equal(c.draft.end,null);assert.ok(c.issues.some(i=>i.includes('ambiguous')));assert.equal(JSON.stringify(p).includes('Ends 12/01/26'),false);
});
test('malformed input, wrong shopper, duplicates and credentials rejected before write',()=>{
 assert.throws(()=>importPersonal('{broken',shopper)); assert.throws(()=>importPersonal({version:2,offers:[]},shopper));const a=fixture('Offer');assert.throws(()=>importPersonal(envelope(a,a),shopper));assert.throws(()=>importPersonal(envelope({...a,shopperId:'other'}),shopper));assert.throws(()=>importPersonal(envelope({...a,token:'secret'}),shopper));
});
test('explicit confirmation merges, retains duplicates and redeemed records, and supports partial refresh',async()=>{
 const a=fixture('Offer',{eligibleCardIds:['card-demo','card-second']}); const repo=repository();const p=importPersonal(envelope(a),shopper);assert.equal(repo.writes,0);assert.deepEqual(p.candidates[0].draft.eligibleCardIds,['card-demo','card-second']);assert.equal(p.candidates[0].draft.activation,'unknown');
 assert.equal((await confirmPersonal(p,{shopperId:shopper,repository:repo,clock})).changed,1);assert.equal((await confirmPersonal(p,{shopperId:shopper,repository:repo,clock})).changed,0);
 const changed=importPersonal(envelope({...a,fixedCents:600}),shopper);assert.equal((await confirmPersonal(changed,{shopperId:shopper,repository:repo,clock})).changed,1);
 const b=fixture('Offer',{id:'second-offer',sourceOfferId:'second',remainingUses:0}); const redeemed=repository([b,a]);const refresh=importPersonal(envelope({...b,fixedCents:900}),shopper);const outcome=await confirmPersonal(refresh,{shopperId:shopper,repository:redeemed,clock});assert.equal(outcome.changed,0);const state=(await redeemed.read(shopper)).state;assert.equal(state.offers.length,2);assert.equal(state.offers[0].fixedCents,b.fixedCents);
});
test('incomplete drafts cannot be confirmed',async()=>{const repo=repository();await assert.rejects(confirmPersonal(importPersonal('A local offer',shopper),{shopperId:shopper,repository:repo,clock}));assert.equal(repo.writes,0);});

test('unchanged refresh preserves manual confirmation; changed terms clear it',async()=>{
 const original=fixture('Offer');const repo=repository([original]);
 const same=importPersonal(envelope(original),shopper);assert.equal((await confirmPersonal(same,{shopperId:shopper,repository:repo,clock})).changed,0);assert.equal((await repo.read(shopper)).state.offers[0].activation,'confirmed');
 const revised=importPersonal(envelope({...original,fixedCents:900}),shopper);assert.equal((await confirmPersonal(revised,{shopperId:shopper,repository:repo,clock})).changed,1);assert.equal((await repo.read(shopper)).state.offers[0].activation,'unknown');
});
