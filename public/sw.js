/* The build replaces this token with its content-derived ID. */
const BUILD_ID='__TAPWISE_BUILD_ID__';
const scope=new URL(self.registration.scope);
const PREFIX='tapwise-static-'+encodeURIComponent(scope.pathname)+'-';
const CACHE=PREFIX+BUILD_ID;
const manifestUrl=new URL('asset-manifest.json',scope);
function assetUrl(path) {
 if (typeof path!=='string' || !path || path.startsWith('/') || path.includes('\\') || path.split('/').some(part=>!part || part==='.' || part==='..') || /[?#]/.test(path)) throw new Error('Invalid asset path');
 const url=new URL(path,scope);
 if (url.origin!==scope.origin || !url.pathname.startsWith(scope.pathname)) throw new Error('Asset outside scope');
 return url.href;
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 if (BUILD_ID==='__TAPWISE_'+'BUILD_ID__') throw new Error('Service worker must be built before registration');
 const response=await fetch(manifestUrl,{cache:'no-store'});
 if (!response.ok) throw new Error('Missing asset manifest');
 const manifest=await response.json();
 if (manifest.version!==1 || manifest.buildId!==BUILD_ID || !Array.isArray(manifest.assets)) throw new Error('Invalid asset manifest');
 const urls=manifest.assets.map(assetUrl);
 if (!urls.includes(new URL('index.html',scope).href)) throw new Error('Missing app entry');
 const exists=(await caches.keys()).includes(CACHE);
 const cache=await caches.open(CACHE);
 try { await cache.addAll(urls); }
 catch (error) { if (!exists) await caches.delete(CACHE); throw error; }
 await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await self.clients.claim();
 for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name!==CACHE) await caches.delete(name);
})()));
self.addEventListener('fetch',event=>{
 const request=event.request;
 if (request.method!=='GET') return;
 const url=new URL(request.url);
 if (url.origin!==scope.origin || !url.pathname.startsWith(scope.pathname)) return;
 // The daily offer snapshot must never be served from the app's build cache.
 if (url.href===new URL('rakuten-offers.json',scope).href) return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  if (request.mode==='navigate' && (url.pathname===scope.pathname || url.pathname===new URL('index.html',scope).pathname) && !url.search) {
   const app=await cache.match(new URL('index.html',scope).href); if (app) return app;
  }
  const cached=await cache.match(request); if (cached) return cached;
  return fetch(request);
 })());
});
