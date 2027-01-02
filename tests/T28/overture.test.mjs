import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOvertureLookup} from '../../src/detect/overture/index.mjs';
import {identify} from '../../src/detect/engine/index.mjs';

test('Overture finds a nearby restaurant and falls back when a tile fails or is outside coverage',async()=>{
 const fix={latitude:37.37395,longitude:-122.05356,accuracy:20};
 const key=`${Math.floor(fix.latitude*50)}_${Math.floor(fix.longitude*50)}`;
 let fallbackCalls=0;
 const fallback=async()=>{fallbackCalls++;return {places:[],coverage:200};};
 const fetcher=async url=>({ok:true,json:async()=>String(url).endsWith('manifest.json')?{version:1,tileDegrees:0.02,bounds:[-123.35,36.75,-121.2,38.9],tiles:[key]}:[['fixture','Deccan Morsels','restaurant','indian_restaurant',fix.latitude,fix.longitude]]});
 const lookup=createOvertureLookup({fetcher,fallback,base:new URL('https://example.test/overture/')});
 const answer=await lookup(fix);
 assert.equal(identify(answer.places[0]).category,'restaurant');
 assert.equal(answer.places[0].name,'Deccan Morsels');
 assert.equal(fallbackCalls,0);
 await lookup({latitude:40,longitude:-120,accuracy:20});
 assert.equal(fallbackCalls,1);
 const broken=createOvertureLookup({fetcher:async()=>({ok:false}),fallback,base:new URL('https://example.test/')});
 await broken(fix); assert.equal(fallbackCalls,2);
});
