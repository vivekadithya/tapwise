/**
 * Place categories and how map types map to them.
 *
 * A category ID is what the card catalog's rules use. A category with no rule behaves as general spend.
 * `true` means the map type alone confirms the category. `false` means the type is known but how an
 * issuer codes the purchase is not, so only base and merchant rates apply until the shopper confirms it.
 */

export const CATEGORIES = Object.freeze([
  { id: 'grocery', label: 'Grocery' },
  { id: 'restaurant', label: 'Dining' },
  { id: 'gas', label: 'Gas' },
  { id: 'ev-charging', label: 'EV charging' },
  { id: 'drugstore', label: 'Drugstore' },
  { id: 'warehouse', label: 'Warehouse club' },
  { id: 'travel', label: 'Travel' },
  { id: 'transit', label: 'Transit' },
  { id: 'phone-plan', label: 'Phone plan' },
  { id: 'convenience', label: 'Convenience store' },
  { id: 'general', label: 'General' },
]);

const LABELS = new Map(CATEGORIES.map(category => [category.id, category.label]));

export const categoryLabel = id => LABELS.get(id) ?? null;

const TYPES = Object.freeze({
  // Parking is left out on purpose: its outlines surround stores and it is not a merchant.
  shop: Object.freeze({
    supermarket: ['grocery', true], greengrocer: ['grocery', true], farm: ['grocery', true], frozen_food: ['grocery', true],
    health_food: ['grocery', true], seafood: ['grocery', true], butcher: ['grocery', true], cheese: ['grocery', true],
    dairy: ['grocery', true], bakery: ['grocery', false], deli: ['grocery', false],
    convenience: ['convenience', true], wholesale: ['warehouse', true], chemist: ['drugstore', true],
    mobile_phone: ['phone-plan', false],
    // Not a single merchant: a mall contains them.
    mall: 'container', vacant: 'skip', no: 'skip', closed: 'skip',
  }),
  amenity: Object.freeze({
    restaurant: ['restaurant', true], fast_food: ['restaurant', true], cafe: ['restaurant', true], bar: ['restaurant', true],
    pub: ['restaurant', true], biergarten: ['restaurant', true], food_court: ['restaurant', true], ice_cream: ['restaurant', true],
    fuel: ['gas', true], charging_station: ['ev-charging', true], pharmacy: ['drugstore', true],
    car_rental: ['travel', true], bus_station: ['transit', true], train_station: ['transit', true], taxi: ['transit', true],
    ferry_terminal: ['transit', true],
    car_wash: ['general', true], car_repair: ['general', true], cinema: ['general', true], theatre: ['general', true],
    nightclub: ['general', true], casino: ['general', true], post_office: ['general', true], clinic: ['general', true],
    dentist: ['general', true], doctors: ['general', true], hospital: ['general', true], veterinary: ['general', true],
    marketplace: ['general', true],
  }),
  tourism: Object.freeze({
    hotel: ['travel', true], motel: ['travel', true], guest_house: ['travel', true], hostel: ['travel', true],
    apartment: ['travel', true], camp_site: ['travel', true], caravan_site: ['travel', true], chalet: ['travel', true],
    aparthotel: ['travel', true],
  }),
  office: Object.freeze({ travel_agent: ['travel', true] }),
  leisure: Object.freeze({
    fitness_centre: ['general', true], sports_centre: ['general', true], amusement_park: ['general', true],
    water_park: ['general', true], bowling_alley: ['general', true], golf_course: ['general', true],
    miniature_golf: ['general', true], escape_game: ['general', true], ice_rink: ['general', true], stadium: ['general', true],
  }),
});

/** Human labels for a place that has a type but no name. */
const TYPE_LABELS = Object.freeze({
  supermarket: 'Supermarket', convenience: 'Convenience store', wholesale: 'Wholesale club', chemist: 'Pharmacy',
  restaurant: 'Restaurant', fast_food: 'Fast food', cafe: 'Café', bar: 'Bar', pub: 'Pub', food_court: 'Food court',
  ice_cream: 'Ice cream shop', fuel: 'Gas station', charging_station: 'EV charging', pharmacy: 'Pharmacy',
  car_rental: 'Car rental', bus_station: 'Bus station', train_station: 'Train station', taxi: 'Taxi stand',
  ferry_terminal: 'Ferry terminal', hotel: 'Hotel', motel: 'Motel', hostel: 'Hostel',
  camp_site: 'Campground', apartment: 'Vacation rental', mobile_phone: 'Phone store', bakery: 'Bakery', deli: 'Deli',
});

/**
 * Category for a map type: {id, confirmed}, 'container' for a mall, 'skip' for a place that is not a merchant,
 * or null when the type is not one this app recognizes.
 */
export function categoryForTypes(types = {}) {
  for (const [group, values] of Object.entries(TYPES)) {
    const hit = values[types[group]];
    if (!hit) continue;
    if (typeof hit === 'string') return hit;
    return { id: hit[0], confirmed: hit[1] };
  }
  // Any other shop is ordinary retail.
  if (types.shop) return { id: 'general', confirmed: true };
  return null;
}

export function typeLabel(types = {}) {
  for (const [group, values] of Object.entries(TYPES)) if (TYPE_LABELS[types[group]]) return TYPE_LABELS[types[group]];
  if (types.shop) return 'Store';
  return null;
}

/** The map values this app recognizes, per key. A lookup asks for exactly these, and no others. */
export const TYPE_KEYS = Object.freeze(Object.fromEntries(
  Object.entries(TYPES).map(([group, values]) => [group, Object.freeze(Object.keys(values))])));

/** Values of `shop` that are never a single open merchant. */
export const NON_MERCHANT_SHOPS = Object.freeze(['mall', 'vacant', 'no', 'closed']);
