import {openStore} from '/src/storage/index.mjs';
try {
 const name=new URL(location.href).searchParams.get('name');
 const repo=await openStore({name}); const data=await repo.read('shopper-demo'); repo.close();
 parent.postMessage({type:'storage-reloaded',revision:data.revision,label:data.state.stores[0]?.label},location.origin);
} catch (error) { parent.postMessage({type:'storage-reloaded',error:String(error)},location.origin); }
