import {validateRecord} from '../contracts/index.mjs';
const ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const bonusKeys=['version','id','sourcePromotionId','sourceProgram','destination','rate','effectiveFrom','effectiveUntil','eligibility','registration','sourceUrl','checkedAt','eligibleProductIds'];
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
function https(value) { try {const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash;} catch{return false;} }
function instant(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(s))return false;const d=new Date(s);return Number.isFinite(d.getTime())&&d.toISOString().slice(0,19)===s.slice(0,19);}
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
/** Validate complete public, version-1 JSON and collapse exact duplicate promotions. */
export function normalizeFeed(input) {
 let feed=input;
 if(typeof input==='string') {try{feed=JSON.parse(input);}catch{throw new TypeError('Invalid JSON');}}
 if(!exact(feed,['version','source','complete','bonuses'])||feed.version!==1||feed.complete!==true||!Array.isArray(feed.bonuses))throw new TypeError('Invalid or incomplete feed');
 if(!exact(feed.source,['id','url','checkedAt'])||(typeof feed.source.id!=='string'||!ID.test(feed.source.id))||!https(feed.source.url)||!instant(feed.source.checkedAt))throw new TypeError('Invalid source provenance');
 const seen=new Map();
 for(const raw of feed.bonuses) {
  if(!exact(raw,bonusKeys)||(typeof raw.sourcePromotionId!=='string'||!ID.test(raw.sourcePromotionId))||!Array.isArray(raw.eligibleProductIds)||raw.eligibleProductIds.some(x=>typeof x!=='string'||!ID.test(x))||new Set(raw.eligibleProductIds).size!==raw.eligibleProductIds.length)throw new TypeError('Invalid bonus fields');
  if(!exact(raw.rate,['numerator','denominator'])||!https(raw.sourceUrl)||!instant(raw.checkedAt)||!instant(raw.effectiveFrom)||(raw.effectiveUntil!==null&&(!instant(raw.effectiveUntil)||raw.effectiveUntil<=raw.effectiveFrom)))throw new TypeError('Invalid bonus terms');
  if((raw.eligibility!==null&&typeof raw.eligibility!=='string')||(raw.registration!==null&&typeof raw.registration!=='string'))throw new TypeError('Invalid conditions');
  validateRecord('Bonus',raw);
  const key=raw.sourcePromotionId;const content=JSON.stringify(canonical(raw));
  if(seen.has(key)&&seen.get(key).content!==content)throw new TypeError('Conflicting duplicate promotion');
  seen.set(key,{content,bonus:structuredClone(raw)});
 }
 const bonuses=[...seen.values()].map(x=>x.bonus).sort((a,b)=>a.sourcePromotionId.localeCompare(b.sourcePromotionId));
 return {version:1,source:structuredClone(feed.source),complete:true,bonuses};
}
/** Manual offline reader; accepts JSON text/object and honors an AbortSignal. */
export function readBonuses(source,signal) {
 if(signal?.aborted) throw signal.reason || new DOMException('Aborted','AbortError');
 const feed=normalizeFeed(source);return {feed,status:{mode:'manual',coverage:'only included source',checkedAt:feed.source.checkedAt}};
}
