import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fixture} from '../../src/contracts/fixtures.mjs';
import {normalizeFeed,readBonuses} from '../../src/bonus-source/index.mjs';
import {refresh} from '../../jobs/bonuses/refresh.mjs';
const url='https://example.com/bonus.json';
const bonus=()=>({...fixture('Bonus'),sourcePromotionId:'promo-1',eligibleProductIds:['product-demo']});
const feed=(bonuses=[bonus()])=>({version:1,source:{id:'demo',url,checkedAt:'2026-12-01T08:00:00Z'},complete:true,bonuses});
const response=(body,status=200,headers={})=>new Response(body===null?null:JSON.stringify(body),{status,headers:{'content-type':'application/json',...headers}});
test('manual normalized feed collapses exact duplicates and retains ended promotions',()=>{const item=bonus();const x=readBonuses(feed([item,item])).feed;assert.equal(x.bonuses.length,1);assert.equal(x.bonuses[0].effectiveUntil,null);const ended={...item,effectiveUntil:'2026-12-02T08:00:00Z'};assert.equal(normalizeFeed(feed([ended])).bonuses[0].effectiveUntil,ended.effectiveUntil);});
test('partial feeds, changed duplicate, malformed versions and private fields fail closed',()=>{
 const item=bonus();for(const bad of [{...feed(),complete:false},{...feed(),version:2},feed([item,{...item,rate:{numerator:2,denominator:5}}]),feed([{...item,shopperId:'private'}]),feed([{...item,rate:{numerator:1,denominator:0}}])])assert.throws(()=>normalizeFeed(bad));
});
test('refresh updates, conditionally revalidates and preserves last good through failures',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'tapwise-bonus-'));try{
  const now=()=> '2026-12-01T09:00:00Z';let sent;
  const opts={url,outputDir:dir,now};
  assert.equal((await refresh({...opts,fetchImpl:async()=>response(feed(),200,{etag:'"v1"'})})).status,'updated');const original=await readFile(join(dir,'feed.json'),'utf8');
  assert.equal((await refresh({...opts,fetchImpl:async(u,init)=>{sent=init.headers;return response(null,304);}})).status,'not-modified');assert.equal(sent['if-none-match'],'"v1"');
  for(const bad of [async()=>response(null,500),async()=>response({...feed(),complete:false}),async()=>response({...feed(),version:9}),async()=>{throw Error('offline');}]) {const result=await refresh({...opts,fetchImpl:bad});assert.equal(result.stale,true);assert.equal(await readFile(join(dir,'feed.json'),'utf8'),original);}
  const revised=feed([{...bonus(),rate:{numerator:1,denominator:3}}]);assert.equal((await refresh({...opts,fetchImpl:async()=>response(revised)})).status,'updated');assert.equal(JSON.parse(await readFile(join(dir,'feed.json'),'utf8')).bonuses[0].rate.denominator,3);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('reject insecure URLs before fetching',async()=>{await assert.rejects(refresh({url:'http://example.com/feed',outputDir:'/tmp/unused',fetchImpl:async()=>{throw Error('called');}}));});
