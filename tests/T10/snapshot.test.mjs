import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from '../../src/contracts/fixtures.mjs';
import { validateRecord } from '../../src/contracts/index.mjs';
import { catalog } from '../../src/catalog/index.mjs';
import { makeSnapshot } from '../../src/snapshot/index.mjs';
const now='2026-12-30T18:00:00Z';
const store=fixture('Store',{merchantId:'cvs',address:'private address',coordinates:{latitude:1,longitude:2}});
const card=fixture('Card',{cardId:'a',productId:'amex-everyday',valuations:{}});
const profile=fixture('Profile',{cards:[card],valuations:{'membership-rewards':18000}});
const offer=fixture('Offer',{id:'deal',sourceOfferId:'deal',merchantId:'cvs',eligibleCardIds:['a'],start:'2026-12-30T00:00:00Z',end:'2026-12-31T03:00:00Z',thresholdCents:0,fixedCents:null,basisPoints:500,maximumBenefitLeftCents:null,evidence:{exclusionsCleared:true,validUntil:'2026-12-31T03:00:00Z'}});
const state={version:1,shopperId:'shopper-demo',profile,stores:[store],offers:[offer],purchases:[],goals:[]};
const input={state,revision:7,...catalog(now)};
test('round trip is whitelisted, amount-free, and promotional expiry preserves independent base',()=>{
 const snapshot=makeSnapshot(input,now); const parsed=JSON.parse(JSON.stringify(snapshot)); validateRecord('Snapshot',parsed);
 const entry=parsed.stores['demo-cvs']; assert.equal(entry.pick.validUntil,'2026-12-31T03:00:00.000Z');
 assert.ok(Date.parse(entry.base.validUntil)>Date.parse(entry.pick.validUntil));
 assert.doesNotMatch(JSON.stringify(parsed),/private address|latitude|shopper-demo|sourceOfferId|balances/);
 assert.equal(entry.pick.card,'Amex EveryDay');
});
test('private and no-card states contain null picks and retain branch label',()=>{
 const p=makeSnapshot({...input,privateMode:true},now).stores['demo-cvs'];
 assert.deepEqual(p,{label:'CVS',pick:null,base:null});
 assert.equal(makeSnapshot({...input,state:{...state,profile:null}},now).stores['demo-cvs'].pick,null);
});
test('rejects unsupported versions and invalid dates, and refresh rolls forward',()=>{
 assert.throws(()=>makeSnapshot({...input,state:{...state,version:0}},now));
 assert.throws(()=>makeSnapshot(input,'2026-02-30T00:00:00Z'));
 const later='2026-12-31T18:00:00Z';
 const pick=makeSnapshot({...input,...catalog(later)},later).stores['demo-cvs'].pick;
 assert.equal(pick.validUntil,'2027-01-01T18:00:00.000Z');
});
