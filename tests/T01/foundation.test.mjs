import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRecord, recordTypes} from '../../src/contracts/index.mjs';
import {fixture} from '../../src/contracts/fixtures.mjs';
import {makeClock, makeOfflineAdapter} from '../support/harness.mjs';

test('every declared boundary has an independent synthetic valid fixture',()=>{
 for (const type of recordTypes) { const a=fixture(type); assert.equal(validateRecord(type,a),a); assert.notEqual(fixture(type),a); }
});
test('example snapshot survives JSON round trip and rejects private fields',()=>{
 const s=fixture('Snapshot'); assert.deepEqual(validateRecord('Snapshot',JSON.parse(JSON.stringify(s))),s);
 s.stores['demo-cvs'].coordinates={lat:1}; assert.throws(()=>validateRecord('Snapshot',s));
});
test('reject malformed ids, versions, money, dates and ratios at boundaries',()=>{
 for (const [type,field,value] of [['Visit','storeId','bad id'],['Visit','version',2],['Visit','eligibleSubtotalCents',1.5],['Visit','now','2026-02-30T00:00:00Z'],['Visit','timezone','Not/Real'],['Partner','ratio',{numerator:4,denominator:0}],['Rule','rate',{}],['Card','enabled',null]]) {
  const v=fixture(type); v[field]=value; assert.throws(()=>validateRecord(type,v),undefined,`${type}.${field}`);
 }
});
test('fixed clock and offline adapter are deterministic',async()=>{
 const clock=makeClock(); clock.advance(1000); assert.equal(clock.now(),'2026-12-01T08:00:01.000Z'); await assert.rejects(makeOfflineAdapter().fetch('https://example.com'));
});
