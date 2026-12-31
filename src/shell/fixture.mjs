import { mount } from './index.mjs';
const routes = Object.fromEntries([['checkout','Your card pick'],['cards','Your cards'],['stores','Saved stores'],['arrival','Arrival alerts']].map(([id,title])=>[id,root=>{ const h=document.createElement('h1'); h.textContent=title; const p=document.createElement('p'); p.textContent='Connect this section to get started.'; root.append(h,p); return ()=>{}; }]));
mount(document.querySelector('#app'),{routes});
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register(new URL('../../sw.js',import.meta.url),{scope:new URL('../../',import.meta.url).pathname}).catch(()=>{});
