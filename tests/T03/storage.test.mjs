import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState, validateState, previewBackup, migrateBackup, openStore} from '../../src/storage/index.mjs';
import {fixture} from '../../src/contracts/fixtures.mjs';
const initial = () => { const state=emptyState('shopper-demo'); state.profile=fixture('Profile'); return state; };
const backup = () => ({version:1,shopperId:'shopper-demo',revision:2,state:initial()});

test('backup preview and version migration are deterministic and detached',()=>{
 const original=backup(); const preview=previewBackup(JSON.stringify(original)); assert.deepEqual(preview,original); preview.state.profile.cards.push(fixture('Card')); assert.equal(original.state.profile.cards.length,0);
 const legacy={...original,version:0}; assert.deepEqual(migrateBackup(migrateBackup(legacy)),original); assert.deepEqual(previewBackup(legacy),original); assert.equal(legacy.version,0);
});
test('invalid versions, data, sensitive fields and cross-shopper records are rejected',()=>{
 for (const mutate of [b=>b.version=2,b=>b.state.profile.shopperId='other',b=>b.state.stores.push({...fixture('Store'),cardNumber:'synthetic'}),b=>b.state.profile.cards.push({...fixture('Card'),shopperId:'other'}),b=>b.state.profile.session={token:'synthetic'},b=>b.state.stores.push({...fixture('Store'),currentLocation:{}}),b=>b.state.offers.push({...fixture('Offer'),thresholdCents:0.1}),b=>b.state.goals.push({...fixture('Goal'),version:2})]) {
  const b=backup(); mutate(b); assert.throws(()=>previewBackup(b));
 }
 assert.throws(()=>previewBackup('{broken')); assert.throws(()=>validateState({...initial(),unexpected:true}));
});
test('missing IndexedDB reports a recoverable error',async()=>{ await assert.rejects(openStore({indexedDB:null}),e=>e.code==='UNAVAILABLE'); });
