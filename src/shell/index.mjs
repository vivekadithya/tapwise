const NAV = [['checkout','Checkout'],['cards','Cards'],['stores','Saved stores'],['arrival','Arrival alerts']];
/** Mount the shell. routes maps route names to (root, services) => dispose;
 * services are injected into screens, including shell navigate(route).
 * initialRoute defaults to checkout; the hash takes precedence when recognized.
 * The optional navigate callback observes route changes. Returns a dispose function. */
export function mount(root, {initialRoute='checkout', routes={}, services={}, navigation=[], navigate:observe=()=>{}} = {}) {
 const doc=root.ownerDocument, win=doc.defaultView;
 root.replaceChildren(); root.classList.add('tapwise-shell');
 const header=doc.createElement('header'); header.className='shell-header';
 const brand=doc.createElement('strong'); brand.textContent='TapWise';
 const tagline=doc.createElement('span'); tagline.textContent='A better card for the moment'; header.append(brand,tagline);
 const main=doc.createElement('main'); main.id='screen'; main.tabIndex=-1;
 const nav=doc.createElement('nav'); nav.setAttribute('aria-label','Main navigation');
 const list=doc.createElement('ul'); nav.append(list);
 const items=[...NAV,...navigation];
 const links=new Map();
 for (const [id,label] of items) { const li=doc.createElement('li'), a=doc.createElement('a'); a.href=`#${id}`; a.textContent=label; li.append(a); list.append(li); links.set(id,a); }
 root.append(header,main,nav);
 let screenDispose=()=>{}, stopped=false, current;
 const known=id=>items.some(([key])=>key===id);
 function show(id) {
  if (stopped) return;
  id=known(id)?id:(known(initialRoute)?initialRoute:'checkout');
  if (id===current) return;
  try { screenDispose(); } catch {} screenDispose=()=>{}; main.replaceChildren(); current=id;
  for (const [key,link] of links) { if (key===id) link.setAttribute('aria-current','page'); else link.removeAttribute('aria-current'); }
  try {
   const render=routes[id];
   if (typeof render !== 'function') { const h=doc.createElement('h1'); h.textContent=items.find(([key])=>key===id)[1]; const p=doc.createElement('p'); p.textContent='This section is not connected yet.'; main.append(h,p); }
   else { const dispose=render(main,{...services,navigate:go}); if (typeof dispose!=='function') throw new TypeError('Screen must return a dispose function'); screenDispose=dispose; }
  } catch { main.replaceChildren(); const h=doc.createElement('h1'); h.textContent='This screen could not open'; const p=doc.createElement('p'); p.textContent='Try another section, then return here.'; main.append(h,p); }
  observe(id);
 }
 function go(id) { if (!known(id)) return; if (win.location.hash!==`#${id}`) win.location.hash=id; else show(id); }
 function changed() { show(decodeURIComponent(win.location.hash.slice(1))); }
 win.addEventListener('hashchange',changed);
 try { changed(); } catch { show(initialRoute); }
 return ()=>{ if(stopped)return; stopped=true; win.removeEventListener('hashchange',changed); try {screenDispose();} finally {root.replaceChildren(); root.classList.remove('tapwise-shell');} };
}
