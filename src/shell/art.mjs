// Original card illustrations. Product IDs select artwork, never earning rules.
const designs = {
  'chase-sapphire-preferred': ['#1654a0', '#061a44', '#47cef6', 'CHASE', 'facets'],
  'marriott-bonvoy-boundless': ['#544b69', '#151226', '#f6b99e', 'BONVOY', 'orbit'],
  'amex-everyday': ['#99c8db', '#284664', '#e0fcff', 'AMEX', 'seal'],
  'costco-anywhere-visa': ['#667b92', '#13213a', '#ff645e', 'citi', 'horizon'],
  'wells-fargo-autograph': ['#b72a42', '#451329', '#ffbc56', 'WELLS FARGO', 'wave'],
};
const paths = {
  checkout: 'M12 2v3m0 14v3M2 12h3m14 0h3M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  cards: 'M4 8h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2v-9q0-2 2-2ZM3 12h18M5 5l13-3',
  offers: 'M3 4v8l9 9 9-9-9-9H4q-1 0-1 1ZM9.5 8A1.5 1.5 0 1 1 6.5 8a1.5 1.5 0 1 1 3 0',
  travel: 'M3 15l7-4V5q0-3 2-3t2 3v6l7 4v2l-7-2v4l2 2v1l-4-1-4 1v-1l2-2v-4l-7 2Z',
  more: 'M4 12h.1m7.9 0h.1m7.9 0h.1',
  mark: 'M3 16L10 4h5L8 16Zm7 4 7-12h5l-7 12Z',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
};
export function icon(doc, key) {
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<path d="${paths[key]}" fill="${key === 'mark' ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${key === 'more' ? 4 : 1.8}" stroke-linecap="round" stroke-linejoin="round"/>`;
  return svg;
}

export function artwork(doc, id, mini = false) {
  const [light, dark, accent, issuer, style] = designs[id] ?? ['#457578','#112939','#a8f4e6','','wave'];
  const el = doc.createElement('span');
  el.className = mini ? 'card-art miniature' : 'card-art';
  el.setAttribute('aria-hidden', 'true');
  el.style.background = `linear-gradient(125deg,${light},${dark} 85%)`;
  const repeat = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('');
  const texture = {
    facets: '<path d="M85 0h132l-47 104Z M170 104l141-80 29 182Z M217 0h123l-29 24Z" fill-opacity=".32"/><path d="M170 104 340 0v45L90 211Z" fill-opacity=".3"/><path d="M200 210 340 47v126Z" fill-opacity=".2"/>',
    orbit: repeat(21, i => `<ellipse cx="278" cy="128" rx="${64+i*4}" ry="124" transform="rotate(${i*4} 278 128)"/>`),
    seal: repeat(24, i => `<ellipse cx="223" cy="99" rx="57" ry="105" transform="rotate(${i*7.5} 223 99)"/>`),
    horizon: '<path d="M-10 191 Q129 177 350 64V28Q235 124-10 191" fill-opacity=".85"/><path d="M-10 196 Q180 172 350 81" stroke="white" stroke-width="6"/>',
    wave: repeat(18, i => `<path d="M-20 ${190+i*4}C140 ${130-i*5} 176 ${240-i*5} 360 ${30-i*3}"/>`),
  };
  const solid = ['facets','horizon'].includes(style);
  el.innerHTML = `<svg viewBox="0 0 340 210" preserveAspectRatio="xMidYMid slice"><g fill="${solid ? accent : 'none'}" stroke="${accent}" stroke-width="${mini ? 1.6 : .85}" opacity="${mini ? .85 : .53}">${texture[style]}</g>
    ${mini ? `<text x="23" y="53" fill="white" font-size="${issuer.length > 7 ? 25 : 34}" font-weight="800">${issuer}</text>
    <rect x="24" y="86" width="56" height="42" rx="8" fill="#f5d59f"/><path d="M42 86v42m19-42v42m-37-21h18m19 0h19" stroke="#907854" stroke-width="3"/>
    <text x="315" text-anchor="end" y="188" fill="white" font-size="27" font-style="italic" font-weight="900">${issuer === 'AMEX' ? 'AMEX' : 'VISA'}</text>` : ''}</svg>`;
  return el;
}
