import {distanceM, validPoint} from '../engine/index.mjs';
import {nearbyPlaces as osm, radiusFor} from '../osm/index.mjs';

// Each file is an immutable geographic tile, never a server query containing coordinates.
const types = {
  restaurant:{amenity:'restaurant'}, casual_eatery:{amenity:'restaurant'}, fast_food_restaurant:{amenity:'fast_food'}, cafe:{amenity:'cafe'}, coffee_shop:{amenity:'cafe'},
  grocery_store:{shop:'supermarket'}, supermarket:{shop:'supermarket'}, convenience_store:{shop:'convenience'},
  pharmacy:{amenity:'pharmacy'}, pharmacy_and_drug_store:{amenity:'pharmacy'}, gas_station:{amenity:'fuel'}, hotel:{tourism:'hotel'},
  shopping:{shop:'retail'}, fashion_and_apparel_store:{shop:'clothes'}, electronics_store:{shop:'electronics'},
  hardware_home_and_garden_store:{shop:'hardware'}, food_and_beverage_store:{shop:'food'}
};
export function createOvertureLookup({fetcher=globalThis.fetch, fallback=osm, base=new URL('../../../overture/', import.meta.url)}={}) {
  return async (fix, options={}) => {
    if (!validPoint(fix)) return fallback(fix, options);
    try {
      const response=await fetcher(new URL('manifest.json',base),{signal:options.signal});
      if(!response.ok) throw Error('No index');
      const manifest=await response.json();
      if(manifest.version!==1 || manifest.tileDegrees!==0.02 || !Array.isArray(manifest.tiles) || !Array.isArray(manifest.bounds)) throw Error('Invalid index');
      const radius=radiusFor(fix.accuracy), latDelta=radius/110000, lonDelta=radius/(110000*Math.max(0.1,Math.cos(fix.latitude*Math.PI/180)));
      const [west,south,east,north]=manifest.bounds;
      if(fix.longitude-lonDelta<west || fix.longitude+lonDelta>east || fix.latitude-latDelta<south || fix.latitude+latDelta>north) throw Error('Outside index');
      const known=new Set(manifest.tiles), keys=[];
      for(let y=Math.floor((fix.latitude-latDelta)*50);y<=Math.floor((fix.latitude+latDelta)*50);y++) for(let x=Math.floor((fix.longitude-lonDelta)*50);x<=Math.floor((fix.longitude+lonDelta)*50);x++) {const k=`${y}_${x}`;if(known.has(k)) keys.push(k);}
      const pages=await Promise.all(keys.map(async k=>{const r=await fetcher(new URL(`${k}.json`,base),{signal:options.signal});if(!r.ok)throw Error('Missing tile');return r.json();}));
      const places=[];
      for(const page of pages) {if(!Array.isArray(page))throw Error('Invalid tile');for(const row of page) {
        if(!Array.isArray(row)||row.length!==6)throw Error('Invalid place');
        const [id,name,basic,category,latitude,longitude]=row, point={latitude,longitude};
        const mapped=types[category] ?? types[basic];
        if(!mapped || typeof id!=='string' || typeof name!=='string' || !validPoint(point) || distanceM(point,fix)>radius) continue;
        places.push({key:`overture-${id}`,name,brand:null,types:mapped,point,rings:[]});
      }}
      if(!places.length) throw Error('No mapped places');
      return {places,coverage:radius,cached:false,provider:'Overture Maps'};
    } catch(error) { if(options.signal?.aborted) throw error; return fallback(fix,options); }
  };
}
export const nearbyPlaces=createOvertureLookup();
