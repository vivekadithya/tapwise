import { icon } from './art.mjs';

const NAV = [['checkout','Checkout'],['cards','Cards'],['stores','Saved stores'],['arrival','Arrival alerts']];
export function mount(root, { initialRoute='checkout', routes={}, services={}, navigation=[], navigate:observe=()=>{} } = {}) {
  const doc = root.ownerDocument, win = doc.defaultView;
  root.replaceChildren();
  root.classList.add('tapwise-shell');
  function add(parent, tag, text) {
    const child = doc.createElement(tag);
    if (text) child.textContent = text;
    parent.append(child);
    return child;
  }
  const header = add(root, 'header');
  header.className = 'shell-header';
  header.append(icon(doc, 'mark'));
  add(header, 'strong', 'TapWise');
  const main = add(root, 'main');
  main.id = 'screen';
  main.tabIndex = -1;
  const nav = add(root, 'nav');
  nav.setAttribute('aria-label','Main navigation');
  const list = add(nav, 'ul');
  const items = [...NAV, ...navigation, ['more', 'More']];
  const links = new Map();
  for (const [id,label] of items) {
    if (!['checkout','cards','offers','travel','more'].includes(id)) continue;
    const link = add(add(list, 'li'), 'a', label);
    link.href = '#' + id;
    link.prepend(icon(doc, id));
    links.set(id, link);
  }
  function more(host) {
    const section = add(host, 'section');
    section.className = 'checkout more';
    add(section, 'h1', 'More');
    if (services.switcher) section.append(services.switcher);
    for (const [id,label] of items) {
      if (!links.has(id)) add(section, 'a', label).href = '#' + id;
    }
    return () => section.remove();
  }
  let screenDispose = () => {}, stopped = false, current;
  const known = id => items.some(([key]) => key === id);
  function show(id) {
    if (stopped) return;
    id = known(id) ? id : (known(initialRoute) ? initialRoute : 'checkout');
    if (id === current) return;
    try { screenDispose(); } catch {}
    screenDispose = () => {};
    main.replaceChildren();
    current = id;
    win.scrollTo(0, 0);
    for (const [key,link] of links) {
      if (key === (links.has(id) ? id : 'more')) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    try {
      const render = id === 'more' ? more : routes[id];
      if (typeof render !== 'function') {
        add(main, 'h1', items.find(([key]) => key === id)[1]);
        add(main, 'p', 'This section is not connected yet.');
      } else {
        const dispose = render(main,{ ...services, navigate:go });
        if (typeof dispose !== 'function') throw new TypeError('Screen must return a dispose function');
        screenDispose = dispose;
      }
    } catch {
      main.replaceChildren();
      add(main, 'h1', 'This screen could not open');
      add(main, 'p', 'Try another section, then return here.');
    }
    observe(id);
  }
  function go(id) {
    if (!known(id)) return;
    if (win.location.hash !== '#' + id) win.location.hash = id;
    else show(id);
  }
  function changed() { show(decodeURIComponent(win.location.hash.slice(1))); }
  win.addEventListener('hashchange', changed);
  try { changed(); } catch { show(initialRoute); }
  return () => {
    if (stopped) return;
    stopped = true;
    win.removeEventListener('hashchange', changed);
    try { screenDispose(); } finally { root.replaceChildren(); root.classList.remove('tapwise-shell'); }
  };
}
