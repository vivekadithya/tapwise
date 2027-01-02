/** Version 1 boundary records are JSON objects. Unknown values are explicit nulls.
 * @typedef {{version:1, shopperId:string, cards:Card[], valuations:object}} Profile
 * @typedef {{version:1, shopperId:string, cardId:string, productId:string, ownership:string, enabled:boolean, methods:string[], default:boolean, valuations:object, counters:object[], caps:object[]}} Card
 * @typedef {{version:1, productId:string, scope:object, currency:string, rate:Ratio, cap:object|null, reset:string|null, condition:object|null, excludedChannels:string[], effectiveFrom:string, effectiveUntil:string|null, sourceUrl:string, checkedAt:string}} Rule
 * @typedef {{numerator:number, denominator:number}} Ratio
 * @typedef {{version:1, storeId:string, merchantId:string, label:string, category:string|null, confidence:string, acceptedMethods:string[]|null, acceptedNetworks:string[]|null, address:string|null, coordinates:object|null}} Store
 * @typedef {{version:1, storeId:string, shopperId:string, channel:string, eligibleSubtotalCents:number|null, now:string, timezone:string}} Visit
 * @typedef {{version:1, id:string, source:string, sourceOfferId:string, shopperId:string, eligibleCardIds:string[], merchantId:string, channel:string, method:string|null, activation:string, linkedCard:string, start:string, end:string, thresholdCents:number|null, fixedCents:number|null, basisPoints:number|null, extraPoints:number|null, maximumBenefitLeftCents:number|null, remainingUses:number|null, exclusions:string[], stackRestrictions:string[], evidence:object|null, checkedAt:string}} Offer
 * @typedef {{version:1, storeId:string, cardId:string|null, method:string|null, reason:string, rewards:object[], conditions:string[], alternatives:object[], uncertaintyFlags:string[], quoteTime:string, validUntil:string, recoveryAction:string|null}} Pick
 * @typedef {{version:1, id:string, shopperId:string, storeId:string, amountCents:number|null, recommendedCardId:string|null, actualCardId:string|null, method:string|null, occurredAt:string, confirmation:string, refundId:string|null, observedRewards:object|null}} Purchase
 * @typedef {{version:1, sourceProgram:string, productId:string, destination:string, ratio:Ratio, increment:number|null, limits:object|null, estimatedDelay:string|null, effectiveFrom:string, effectiveUntil:string|null, eligibility:string|null, registration:string|null, sourceUrl:string, checkedAt:string}} Partner
 * @typedef {{version:1, id:string, sourceProgram:string, destination:string, rate:Ratio, effectiveFrom:string, effectiveUntil:string|null, eligibility:string|null, registration:string|null, sourceUrl:string, checkedAt:string}} Bonus
 * @typedef {{version:1, id:string, resortId:string, program:string, startDate:string, endDate:string, guests:number, room:string, awardQuote:object|null, cashQuote:object|null, balances:object[], quotedAt:string|null}} Goal
 * @typedef {{version:1, goalId:string, remainingGap:number|null, transferSteps:object[], savingsCents:number|null, verificationFlags:string[], quotedAt:string}} Quote
 * @typedef {{version:1, revision:number, generatedAt:string, stores:Object<string,{label:string,pick:object|null,base:object|null}>}} Snapshot
 */
const required = {
 Profile:['shopperId','cards','valuations'], Card:['shopperId','cardId','productId','ownership','enabled','methods','default','valuations','counters','caps'],
 Rule:['productId','scope','currency','rate','cap','reset','condition','excludedChannels','effectiveFrom','effectiveUntil','sourceUrl','checkedAt'],
 Store:['storeId','merchantId','label','category','confidence','acceptedMethods','acceptedNetworks','address','coordinates'], Visit:['storeId','shopperId','channel','eligibleSubtotalCents','now','timezone'],
 Offer:['id','source','sourceOfferId','shopperId','eligibleCardIds','merchantId','channel','method','activation','linkedCard','start','end','thresholdCents','fixedCents','basisPoints','extraPoints','maximumBenefitLeftCents','remainingUses','exclusions','stackRestrictions','evidence','checkedAt'],
 Pick:['storeId','cardId','method','reason','rewards','conditions','alternatives','uncertaintyFlags','quoteTime','validUntil','recoveryAction'], Purchase:['id','shopperId','storeId','amountCents','recommendedCardId','actualCardId','method','occurredAt','confirmation','refundId','observedRewards'],
 Partner:['sourceProgram','productId','destination','ratio','increment','limits','estimatedDelay','effectiveFrom','effectiveUntil','eligibility','registration','sourceUrl','checkedAt'], Bonus:['id','sourceProgram','destination','rate','effectiveFrom','effectiveUntil','eligibility','registration','sourceUrl','checkedAt'], Goal:['id','resortId','program','startDate','endDate','guests','room','awardQuote','cashQuote','balances','quotedAt'], Quote:['goalId','remainingGap','transferSteps','savingsCents','verificationFlags','quotedAt'], Snapshot:['revision','generatedAt','stores']
};
const idPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const dates = new Set(['now','start','end','effectiveFrom','effectiveUntil','checkedAt','occurredAt','quoteTime','validUntil','quotedAt','generatedAt','startDate','endDate']);
function validDate(value, dateOnly) {
 if (typeof value !== 'string') return false;
 if (dateOnly) { if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const d = new Date(value+'T00:00:00Z'); return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === value; }
 if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) return false;
 const d = new Date(value); return Number.isFinite(d.getTime()) && d.toISOString().slice(0,19) === value.slice(0,19);
}
function inspect(value, path = 'record') {
 if (Array.isArray(value)) { value.forEach((v,i)=>inspect(v, `${path}[${i}]`)); return; }
 if (!value || typeof value !== 'object') return;
 for (const [key,v] of Object.entries(value)) {
  const p = `${path}.${key}`;
  if (key === 'version' && v !== 1) throw new TypeError(`${p}: unsupported version`);
  if ((key === 'id' || /Id$/.test(key)) && v !== null && (typeof v !== 'string' || !idPattern.test(v))) throw new TypeError(`${p}: invalid ID`);
  if (/Ids$/.test(key) && (!Array.isArray(v) || v.some(x=>typeof x !== 'string' || !idPattern.test(x)))) throw new TypeError(`${p}: invalid IDs`);
  if (dates.has(key) && v !== null && !validDate(v, key === 'startDate' || key === 'endDate')) throw new TypeError(`${p}: invalid UTC date`);
  if ((/Cents$/.test(key) || ['numerator','denominator','increment','basisPoints','extraPoints','remainingUses','remainingGap','guests','revision'].includes(key)) && v !== null && (!Number.isSafeInteger(v) || v < 0)) throw new TypeError(`${p}: expected nonnegative safe integer`);
  if ((key === 'rate' || key === 'ratio') && (!v || typeof v !== 'object' || Array.isArray(v) || !Number.isSafeInteger(v.numerator) || v.numerator < 0 || !Number.isSafeInteger(v.denominator) || v.denominator <= 0)) throw new TypeError(`${p}: invalid rational`);
  if (key === 'denominator' && v === 0) throw new TypeError(`${p}: denominator must be positive`);
  if (key === 'timezone' && v !== null) { try { new Intl.DateTimeFormat('en-US',{timeZone:v}); } catch { throw new TypeError(`${p}: invalid timezone`); } }
  inspect(v,p);
 }
}
/** Validate untrusted JSON before feature code consumes it; returns the same record. */
export function validateRecord(type, record) {
 if (!Object.hasOwn(required,type)) throw new TypeError(`Unknown record type: ${type}`);
 if (!record || typeof record !== 'object' || Array.isArray(record)) throw new TypeError(`${type}: expected object`);
 if (record.version !== 1) throw new TypeError(`${type}: unsupported version`);
 for (const field of required[type]) if (!Object.hasOwn(record,field)) throw new TypeError(`${type}.${field}: required`);
 const nullable = new Set(['remainingGap','increment','cap','reset','condition','effectiveUntil','category','acceptedMethods','acceptedNetworks','address','coordinates','eligibleSubtotalCents','method','thresholdCents','fixedCents','basisPoints','extraPoints','maximumBenefitLeftCents','remainingUses','evidence','cardId','recoveryAction','amountCents','recommendedCardId','actualCardId','refundId','observedRewards','limits','estimatedDelay','eligibility','registration','awardQuote','cashQuote','quotedAt','savingsCents']);
 for (const field of required[type]) if (record[field] === null && !nullable.has(field)) throw new TypeError(`${type}.${field}: cannot be null`);
 const arrays = ['cards','methods','counters','caps','excludedChannels','eligibleCardIds','exclusions','stackRestrictions','rewards','conditions','alternatives','uncertaintyFlags','balances','transferSteps','verificationFlags'];
 for (const field of arrays) if (Object.hasOwn(record,field) && !Array.isArray(record[field])) throw new TypeError(`${type}.${field}: expected array`);
 const strings = ['shopperId','cardId','productId','ownership','storeId','merchantId','label','confidence','channel','timezone','id','source','sourceOfferId','activation','linkedCard','reason','confirmation','sourceProgram','destination','resortId','program','room','goalId','currency','sourceUrl'];
 for (const field of strings) if (Object.hasOwn(record,field) && record[field] !== null && (typeof record[field] !== 'string' || !record[field].trim())) throw new TypeError(`${type}.${field}: expected nonempty string`);
 const instants = ['now','start','end','effectiveFrom','effectiveUntil','checkedAt','occurredAt','quoteTime','validUntil','quotedAt','generatedAt','startDate','endDate'];
 for (const field of instants) if (Object.hasOwn(record,field) && record[field] !== null && !validDate(record[field],field === 'startDate' || field === 'endDate')) throw new TypeError(`${type}.${field}: invalid date`);
 if (type === 'Profile') for (const card of record.cards) validateRecord('Card',card);
 if (type === 'Card') {
  if (!['owner','authorized','shared'].includes(record.ownership)) throw new TypeError('Card.ownership: invalid');
  if (record.methods.some(m=>!['applePay','physical'].includes(m))) throw new TypeError('Card.methods: invalid');
  if (Object.values(record.valuations).some(v=>!Number.isSafeInteger(v) || v < 0)) throw new TypeError('Card.valuations: expected integer millionths');
 }
 if (type === 'Rule' && (typeof record.scope !== 'object' || record.scope === null || Array.isArray(record.scope) || !((typeof record.scope.category === 'string' && record.scope.category.length) || (typeof record.scope.merchantId === 'string' && idPattern.test(record.scope.merchantId))))) throw new TypeError('Rule.scope: invalid');
 for (const field of ['enabled','default']) if (Object.hasOwn(record,field) && typeof record[field] !== 'boolean') throw new TypeError(`${type}.${field}: expected boolean`);
 for (const field of ['scope','valuations']) if (Object.hasOwn(record,field) && (!record[field] || typeof record[field] !== 'object' || Array.isArray(record[field]))) throw new TypeError(`${type}.${field}: expected object`);
 inspect(record);
 if (type === 'Snapshot') validateSnapshotFields(record);
 return record;
}
function validateSnapshotFields(snapshot) {
 if (!snapshot.stores || typeof snapshot.stores !== 'object' || Array.isArray(snapshot.stores)) throw new TypeError('Snapshot.stores: expected object');
 for (const [id, store] of Object.entries(snapshot.stores)) {
  if (!idPattern.test(id) || !store || typeof store !== 'object' || Array.isArray(store)) throw new TypeError('Snapshot: invalid store');
  if (Object.keys(store).some(k=>!['label','pick','base'].includes(k)) || typeof store.label !== 'string' || !Object.hasOwn(store,'pick') || !Object.hasOwn(store,'base')) throw new TypeError('Snapshot: invalid store fields');
  for (const entry of [store.pick,store.base]) if (entry !== null && (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).some(k=>!['card','method','reason','validUntil'].includes(k)) || !['card','method','reason','validUntil'].every(k=>typeof entry[k] === 'string'))) throw new TypeError('Snapshot: invalid pick');
 }
 if (Object.keys(snapshot).some(k=>!['version','revision','generatedAt','stores'].includes(k))) throw new TypeError('Snapshot: unexpected field');
}
export const recordTypes = Object.freeze(Object.keys(required));
