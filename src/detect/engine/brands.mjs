/**
 * Reviewed brand directory, checked 2026-12-31.
 *
 * `id` is the merchant ID that rules, offers and history share. It must stay identical to the
 * catalog's excluded merchant IDs, or a grocery exclusion will not apply to a detected store.
 * A brand fixes the category of a place unless the place is a fuel desk, a charging desk or lodging.
 * `uncertain` marks a brand whose map type does not predict how an issuer codes the purchase.
 * `applies` limits an alias to one kind of place: 'fuel', 'ev', 'lodging' or 'shop'. Without it any kind matches.
 * Only reviewed restrictions on payment (methods, networks) may remove a card from consideration.
 */

const COSTCO_PAYMENTS = 'https://customerservice.costco.com/app/answers/answer_view/a_id/719/~/what-payment-methods-are-accepted-at-costco%3F';
const MARRIOTT_BRANDS = 'https://www.marriott.com/brands.mi';

/** Lowercase key for matching: marks and apostrophes dropped, other punctuation as single spaces. */
export function textKey(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{Mark}+/gu, '').toLowerCase()
    .replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

const LODGING = new Set(['hotel', 'motel', 'guest_house', 'hostel', 'apartment', 'camp_site', 'caravan_site', 'chalet', 'aparthotel']);

/** Which alias family a place may use, judged from its map type. */
export function scopeOf(types = {}) {
  if (types.amenity === 'fuel') return 'fuel';
  if (types.amenity === 'charging_station') return 'ev';
  if (LODGING.has(types.tourism)) return 'lodging';
  return 'shop';
}

const defaultLabel = aliases => aliases[0].replace(/\b\w/g, char => char.toUpperCase());
const grocery = (id, aliases, extra = {}) => ({ id, label: defaultLabel(aliases), category: 'grocery', aliases, ...extra });
const dining = (id, aliases) => ({ id, label: defaultLabel(aliases), category: 'restaurant', aliases });
const fuel = (id, aliases) => ({ id, label: defaultLabel(aliases), category: 'gas', aliases, applies: 'fuel' });
const bonvoy = aliases => ({ id: 'marriott', label: 'Marriott Bonvoy', category: 'travel', aliases, applies: 'lodging', sourceUrl: MARRIOTT_BRANDS });

export const BRANDS = Object.freeze([
  // The catalog earns differently at Costco and excludes these merchants from grocery bonuses.
  { id: 'costco', label: 'Costco', category: 'warehouse', aliases: ['costco'],
    methods: ['applePay', 'physical'], networks: ['visa'], sourceUrl: COSTCO_PAYMENTS },
  { id: 'sams-club', label: "Sam's Club", category: 'warehouse', aliases: ["sams club", 'sams'] },
  { id: 'bjs', label: "BJ's Wholesale", category: 'warehouse', aliases: ['bjs wholesale', 'bjs club', 'bjs gas', 'bjs fuel', 'bjs tire'] },
  { id: 'target', label: 'Target', category: 'grocery', uncertain: true, aliases: ['target'], applies: 'shop' },
  { id: 'walmart', label: 'Walmart', category: 'grocery', aliases: ['walmart neighborhood market', 'walmart market', 'walmart express', 'walmart supercenter market'] },
  { id: 'walmart', label: 'Walmart', category: 'grocery', uncertain: true, aliases: ['walmart'], applies: 'shop' },
  { id: 'walmart', label: 'Walmart Fuel', category: 'gas', aliases: ['walmart'], applies: 'fuel' },

  // Drugstores
  { id: 'cvs', label: 'CVS Pharmacy', category: 'drugstore', aliases: ['cvs'] },
  { id: 'walgreens', label: 'Walgreens', category: 'drugstore', aliases: ['walgreens'] },
  { id: 'rite-aid', label: 'Rite Aid', category: 'drugstore', aliases: ['rite aid'] },

  // Grocery chains. A supermarket is a supermarket, so the map type already gives the category;
  // these entries supply the merchant ID that a saved offer or history entry expects.
  grocery('kroger', ['kroger']), grocery('safeway', ['safeway']), grocery('albertsons', ['albertsons']),
  grocery('vons', ['vons']), grocery('pavilions', ['pavilions']), grocery('carrs', ['carrs']), grocery('randalls', ['randalls']),
  grocery('jewel-osco', ['jewel osco']), grocery('shaws', ['shaws']), grocery('star-market', ['star market']),
  grocery('whole-foods', ['whole foods']), grocery('trader-joes', ['trader joes']), grocery('sprouts', ['sprouts farmers market', 'sprouts']),
  grocery('heb', ['h-e-b', 'heb']), grocery('publix', ['publix']), grocery('wegmans', ['wegmans']), grocery('aldi', ['aldi']),
  grocery('lidl', ['lidl']), grocery('meijer', ['meijer']), grocery('food-lion', ['food lion']), grocery('giant-eagle', ['giant eagle']),
  grocery('stop-shop', ['stop shop']), grocery('shoprite', ['shoprite']), grocery('king-soopers', ['king soopers']),
  grocery('frys', ['frys']), grocery('fred-meyer', ['fred meyer']), grocery('ralphs', ['ralphs']), grocery('smiths', ['smiths']),
  grocery('harris-teeter', ['harris teeter']), grocery('winco', ['winco']), grocery('food-4-less', ['food 4 less']),
  grocery('cub-foods', ['cub foods']), grocery('hy-vee', ['hy vee']), grocery('hannaford', ['hannaford']),
  grocery('market-basket', ['market basket']), grocery('dillons', ['dillons']), grocery('bakers', ['bakers']), grocery('gerbes', ['gerbes']),
  grocery('jay-c', ['jay c']), grocery('city-market', ['city market']), grocery('marianos', ['marianos']), grocery('qfc', ['qfc']),
  grocery('natural-grocers', ['natural grocers']), grocery('stater-bros', ['stater bros']), grocery('price-chopper', ['price chopper']),
  grocery('bashas', ['bashas']),
  // "Giant" is also a common word, so it only matches as a whole name.
  { id: 'giant', label: 'Giant', category: 'grocery', aliases: ['giant'], exact: true },

  // Convenience stores that also sell fuel
  { id: '7-eleven', label: '7-Eleven', category: 'convenience', aliases: ['7 eleven'] },
  { id: 'circle-k', label: 'Circle K', category: 'convenience', aliases: ['circle k'] },
  { id: 'wawa', label: 'Wawa', category: 'convenience', aliases: ['wawa'] },
  { id: 'sheetz', label: 'Sheetz', category: 'convenience', aliases: ['sheetz'] },
  { id: 'quiktrip', label: 'QuikTrip', category: 'convenience', aliases: ['quiktrip'] },
  { id: 'kwik-trip', label: 'Kwik Trip', category: 'convenience', aliases: ['kwik trip', 'kwik star'] },
  { id: 'caseys', label: "Casey's", category: 'convenience', aliases: ['caseys'] },
  { id: 'buc-ees', label: "Buc-ee's", category: 'convenience', aliases: ['buc ees'] },

  // Fuel brands. These names are matched only at fuel desks.
  fuel('shell', ['shell']), fuel('chevron', ['chevron']), fuel('exxon', ['exxon', 'exxonmobil', 'exxon mobil']),
  fuel('mobil', ['mobil', 'exxon mobil', 'exxonmobil']), fuel('bp', ['bp']), fuel('arco', ['arco']), fuel('76', ['76']),
  fuel('phillips-66', ['phillips 66']), fuel('conoco', ['conoco']), fuel('valero', ['valero']), fuel('texaco', ['texaco']),
  fuel('raceway', ['raceway']), fuel('speedway', ['speedway']), fuel('marathon', ['marathon']), fuel('sunoco', ['sunoco']),
  fuel('citgo', ['citgo']), fuel('hess', ['hess']), fuel('murphy-usa', ['murphy usa']), fuel('murphy-express', ['murphy express']),
  fuel('pilot', ['pilot flying j', 'pilot']), fuel('loves', ['loves']), fuel('holiday', ['holiday stationstores']),
  fuel('kum-go', ['kum go']),

  // EV charging
  { id: 'tesla', label: 'Tesla Supercharger', category: 'ev-charging', aliases: ['tesla supercharger', 'tesla charging', 'tesla'], applies: 'ev' },
  { id: 'electrify-america', label: 'Electrify America', category: 'ev-charging', aliases: ['electrify america'], applies: 'ev' },
  { id: 'evgo', label: 'EVgo', category: 'ev-charging', aliases: ['evgo'], applies: 'ev' },
  { id: 'chargepoint', label: 'ChargePoint', category: 'ev-charging', aliases: ['chargepoint'], applies: 'ev' },
  { id: 'rivian', label: 'Rivian Adventure Network', category: 'ev-charging', aliases: ['rivian adventure network', 'rivian charging'], applies: 'ev' },

  // Dining chains, for stable merchant IDs on saved offers. The map type already gives the category.
  dining('starbucks', ['starbucks']), dining('chipotle', ['chipotle mexican grill', 'chipotle']),
  dining('mcdonalds', ['mcdonalds', 'mccafe']), dining('chick-fil-a', ['chick fil a']), dining('taco-bell', ['taco bell']),
  dining('panera', ['panera bread', 'panera']), dining('subway', ['subway']), dining('wendys', ['wendys']),
  dining('burger-king', ['burger king']), dining('dunkin', ['dunkin donuts', 'dunkin']), dining('dominos', ['dominos pizza', 'dominos']),
  dining('pizza-hut', ['pizza hut']), dining('panda-express', ['panda express']), dining('jersey-mikes', ['jersey mikes']),
  dining('jimmy-johns', ['jimmy johns']), dining('sweetgreen', ['sweetgreen']), dining('shake-shack', ['shake shack']),
  dining('in-n-out', ['in n out']), dining('whataburger', ['whataburger']), dining('culvers', ['culvers']),
  dining('wingstop', ['wingstop']), dining('dutch-bros', ['dutch bros']), dining('peets', ['peets coffee', 'peets']),
  dining('caribou-coffee', ['caribou coffee']), dining('cheesecake-factory', ['the cheesecake factory', 'cheesecake factory']),
  dining('outback', ['outback steakhouse']), dining('olive-garden', ['olive garden']), dining('texas-roadhouse', ['texas roadhouse']),
  dining('applebees', ['applebees']), dining('chilis', ['chilis']), dining('red-lobster', ['red lobster']),
  dining('cracker-barrel', ['cracker barrel']), dining('buffalo-wild-wings', ['buffalo wild wings']), dining('five-guys', ['five guys']),
  { id: 'cava', label: 'CAVA', category: 'restaurant', aliases: ['cava'], exact: true },

  // Marriott Bonvoy hotel brands, from the brand list Marriott publishes. The catalog's Marriott rule needs this merchant ID.
  // Newer or non-hotel listings (citizenM, MGM Collection, homes, apartments, vacation clubs) are left out on purpose,
  // because this directory has not verified that they earn the Marriott rate. Their map type still gives Travel.
  bonvoy(['the ritz carlton', 'ritz carlton']), bonvoy(['the st regis', 'st regis']), bonvoy(['jw marriott']),
  bonvoy(['the luxury collection', 'luxury collection']), bonvoy(['marriott']), bonvoy(['sheraton']),
  bonvoy(['delta hotels']), bonvoy(['westin']), bonvoy(['le meridien']), bonvoy(['renaissance']), bonvoy(['gaylord']),
  bonvoy(['courtyard']), bonvoy(['four points']), bonvoy(['springhill suites']), bonvoy(['fairfield']),
  bonvoy(['ac hotel', 'ac hotels']), bonvoy(['aloft']), bonvoy(['moxy']), bonvoy(['protea']), bonvoy(['city express']),
  bonvoy(['residence inn']), bonvoy(['towneplace suites']), bonvoy(['element hotel', 'element by westin']),
  bonvoy(['autograph collection']), bonvoy(['design hotels']), bonvoy(['tribute portfolio']), bonvoy(['studiores']),
]);

/** One entry per merchant ID, for search and labels. */
export const MERCHANTS = Object.freeze([...new Map(BRANDS.map(entry => [entry.id, entry])).values()]
  .map(entry => Object.freeze(entry)));

const MERCHANT_LABELS = new Map(MERCHANTS.map(entry => [entry.id, entry.label]));

export const merchantLabel = id => MERCHANT_LABELS.get(id) ?? null;

/**
 * The most specific brand a place belongs to, or null. A brand tag on the map data and the place's own
 * name are both considered; a longer alias wins, so "Walmart Neighborhood Market" beats "Walmart".
 */
export function matchBrand({ name, brand, types } = {}) {
  const scope = scopeOf(types);
  const text = textKey(name);
  const tag = textKey(brand);
  let best = null;
  let bestScore = 0;
  for (const entry of BRANDS) {
    if (entry.applies && entry.applies !== scope) continue;
    for (const alias of entry.aliases) {
      const key = textKey(alias);
      if (!key) continue;
      let byName = 0;
      let byTag = 0;
      if (text === key) byName = key.length + 50;
      else if (!entry.exact && text.startsWith(key + ' ')) byName = key.length;
      else if (entry.suffix && text.endsWith(' ' + key)) byName = key.length - 1;
      if (tag && (tag === key || tag.startsWith(key + ' '))) byTag = key.length + 100;
      const score = byName * 1000 + byTag;
      if (score > bestScore) {
        best = entry;
        bestScore = score;
      }
    }
  }
  return best;
}

/** Merchants whose name starts with the shopper's typed text, whole-name matches first. At most eight results. */
export function searchBrands(query) {
  const key = textKey(query);
  if (key.length < 2) return [];
  const found = [];
  for (const entry of MERCHANTS) {
    const names = [entry.label, ...entry.aliases].map(textKey);
    if (names.some(name => name === key)) found.unshift(entry);
    else if (names.some(name => name.startsWith(key))) found.push(entry);
    if (found.length >= 16) break;
  }
  return found.slice(0, 8);
}
