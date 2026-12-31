import {openStore,emptyState} from '/src/storage/index.mjs';
import {fixture} from '/src/contracts/fixtures.mjs';
const check=(condition,message)=>{if (!condition) throw new Error(message);};
const rejects=async(fn,code)=>{try { await fn(); } catch(e) { if (code && e.code!==code) throw e; return; } throw new Error('Expected rejection');};
export async function run(root) {
 const name='tapwise-test-'+crypto.randomUUID();
 const a=await openStore({name}), b=await openStore({name}); let deleted=false;
 try {
  const state=emptyState('shopper-demo'); state.profile=fixture('Profile'); state.stores.push(fixture('Store'));
  check(await a.change('shopper-demo',0,state)===1,'initial commit');
  const copy=await b.read('shopper-demo'); check(copy.revision===1 && copy.state.stores[0].label==='CVS','cross connection read');
  const other=emptyState('other'); await a.change('other',0,other); check((await a.read('other')).state.stores.length===0,'profile isolation');
  const concurrent=await Promise.allSettled([a.change('shopper-demo',1,state),b.change('shopper-demo',1,state)]);
  check(concurrent.filter(x=>x.status==='fulfilled').length===1 && concurrent.filter(x=>x.status==='rejected' && x.reason.code==='CONFLICT').length===1,'atomic concurrent conflict');
  const revision=await a.revision('shopper-demo');
  const exported=await a.backup('shopper-demo'); const preview=a.preview(JSON.stringify(exported));
  check(preview.state.stores[0].label==='CVS' && (await a.revision('shopper-demo'))===revision,'preview does not write');
  const invalid=structuredClone(exported); invalid.state.stores[0].version=2;
  await rejects(()=>a.restore('shopper-demo',revision,invalid));
  check((await a.revision('shopper-demo'))===revision,'malformed restore rollback');
  check(await a.restore('shopper-demo',revision,exported)===revision+1,'valid restore');
  const afterRestore=await a.read('shopper-demo'); check(afterRestore.state.stores[0].label==='CVS','restore content');
  const raw=await new Promise((resolve,reject)=>{const r=indexedDB.open(name,1); r.onsuccess=()=>resolve(r.result); r.onerror=()=>reject(r.error);});
  await new Promise((resolve,reject)=>{const tx=raw.transaction('shoppers','readwrite'); tx.objectStore('shoppers').put({shopperId:'shopper-demo',revision:999,state:null}); tx.onabort=()=>resolve(); tx.oncomplete=()=>reject(new Error('abort committed')); tx.abort();}); raw.close();
  check((await a.revision('shopper-demo'))===revision+1,'aborted transaction rollback');
  const frame=document.createElement('iframe'); frame.hidden=true; root.append(frame);
  const loaded=()=>new Promise((resolve,reject)=>{ const timeout=setTimeout(()=>reject(new Error('reload timeout')),4000); const listener=event=>{ if(event.source===frame.contentWindow && event.data?.type==='storage-reloaded') { clearTimeout(timeout); window.removeEventListener('message',listener); resolve(event.data); } }; window.addEventListener('message',listener); });
  let wait=loaded(); frame.src=`/tests/T03/reload.html?name=${encodeURIComponent(name)}`; let result=await wait; check(result.revision===revision+1 && result.label==='CVS','initial iframe read');
  wait=loaded(); frame.contentWindow.location.reload(); result=await wait; check(result.revision===revision+1 && result.label==='CVS','actual reload persistence'); frame.remove();
  check(await a.erase('shopper-demo',revision+1)===revision+2,'erase revision');
  check((await a.read('shopper-demo')).state.stores.length===0,'erase data');
  await rejects(()=>b.change('shopper-demo',revision+1,state),'CONFLICT');
  check((await a.read('other')).revision===1,'erase isolation');
  const corrupt=await new Promise((resolve,reject)=>{const r=indexedDB.open(name,1); r.onsuccess=()=>resolve(r.result); r.onerror=()=>reject(r.error);});
  await new Promise((resolve,reject)=>{const tx=corrupt.transaction('shoppers','readwrite'); tx.objectStore('shoppers').put({shopperId:'bad',revision:'invalid',state:null}); tx.oncomplete=resolve; tx.onabort=()=>reject(tx.error);});
  await rejects(()=>a.read('bad'),'CORRUPT'); await rejects(()=>a.change('bad',0,emptyState('bad')),'CORRUPT');
  b.close();
  let blockedResolve; const blocked=new Promise(resolve=>{blockedResolve=resolve;});
  const deleting=a.deleteAll({onBlocked:blockedResolve}); await blocked; corrupt.close(); await deleting; deleted=true;
  await rejects(()=>b.read('other'),'STORAGE');
  await rejects(()=>a.read('other'),'STORAGE');
  const fresh=await openStore({name}); check((await fresh.read('other')).revision===0,'whole database erased'); await fresh.deleteAll();
  root.textContent='Storage tests passed';
 } finally { a.close(); b.close(); if (!deleted) await a.deleteAll().catch(()=>{}); }
}
