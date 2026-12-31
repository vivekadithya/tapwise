import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const source=await readFile(new URL('../../public/sw.js',import.meta.url),'utf8');
function worker({assets=['index.html','src/shell/fixture.mjs'],fail=false,buildId='test-1'}={}) {
 const handlers={}, map=new Map([['tapwise-static-%2Fapp%2F-old',new Map([['old','ok']])]]);
 const caches={keys:async()=>[...map.keys()],delete:async k=>map.delete(k),open:async k=>{if(!map.has(k))map.set(k,new Map());const m=map.get(k);return {addAll:async urls=>{if(fail)throw Error('missing');for(const url of urls)m.set(url,{url});},match:async req=>m.get(typeof req==='string'?req:req.url)};}};
 const self={registration:{scope:'https://example.test/app/'},clients:{claim:async()=>{}},skipWaiting:async()=>{},addEventListener:(name,fn)=>handlers[name]=fn};
 const fetch=async url=> url.toString().endsWith('asset-manifest.json')?{ok:true,json:async()=>({version:1,buildId,assets})}:{network:true,url:String(url)};
 vm.runInNewContext(source.replaceAll('__TAPWISE_BUILD_ID__',buildId),{self,caches,fetch,URL,Error});
 const fire=async(name,extra={})=>{let result;handlers[name]({...extra,waitUntil:p=>result=p,respondWith:p=>result=p});return result;};
 return {fire,map};
}
test('successful install and activation replace old cache; unknown requests use network',async()=>{
 const w=worker(); await w.fire('install'); assert.ok(w.map.has('tapwise-static-%2Fapp%2F-old')); await w.fire('activate'); assert.equal(w.map.has('tapwise-static-%2Fapp%2F-old'),false);
 const cached=await w.fire('fetch',{request:{method:'GET',mode:'navigate',url:'https://example.test/app/'}}); assert.equal(cached.url,'https://example.test/app/index.html');
 const live=await w.fire('fetch',{request:{method:'GET',mode:'cors',url:'https://example.test/app/api/private'}}); assert.equal(live.network,true);
});
test('failed install preserves prior cache and rejects traversal',async()=>{
 for(const opts of [{fail:true},{assets:['index.html','../secret']}]) {const w=worker(opts);await assert.rejects(w.fire('install'));assert.ok(w.map.has('tapwise-static-%2Fapp%2F-old'));assert.equal(w.map.has('tapwise-static-%2Fapp%2F-test-1'),false);}
});
