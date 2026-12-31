import {validateRecord} from '../contracts/index.mjs';
const keys=['version','id','source','sourceOfferId','shopperId','eligibleCardIds','merchantId','channel','method','activation','linkedCard','start','end','thresholdCents','fixedCents','basisPoints','extraPoints','maximumBenefitLeftCents','remainingUses','exclusions','stackRestrictions','evidence','checkedAt'];
const forbidden=/^(?:password|passcode|credentials?|secret|token|accessToken|refreshToken|session|sessionId|cardNumber|accountNumber|cvv|cvc|pan)$/i;
function rejectSecrets(value) {
 if (!value || typeof value!=='object') return;
 for (const [key,v] of Object.entries(value)) { if(forbidden.test(key)) throw new TypeError('Input contains a prohibited credential field'); rejectSecrets(v); }
}
function cents(text) { if(!text)return null; const m=/^(\d+)(?:\.(\d{1,2}))?$/.exec(text); if(!m)return null; const n=Number(m[1])*100+Number((m[2]||'').padEnd(2,'0')); return Number.isSafeInteger(n)?n:null; }
function textDraft(text,shopperId) {
 const get=label=>text.match(new RegExp('^'+label+'\\s*:\\s*(.+)$','im'))?.[1]?.trim() || null;
 const fixed=text.match(/\$\s*(\d+(?:\.\d{1,2})?)\s+(?:off|back)\b/i);
 const threshold=text.match(/(?:spend|purchase(?: of)?)\s*\$\s*(\d+(?:\.\d{1,2})?)/i);
 const percent=text.match(/\b(\d+(?:\.\d{1,2})?)\s*%\s*(?:back|off)\b/i);
 const rawStart=get('Start'),rawEnd=get('End');
 const utc=v=>v && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v) ? v : null;
 const method=/\bphysical(?: card)?\s+only\b/i.test(text)?'physical':/\b(?:apple pay|wallet)\s+only\b/i.test(text)?'applePay':null;
 const channel=/\bin[- ]store\s+only\b/i.test(text)?'inStore':/\bonline\s+only\b/i.test(text)?'online':null;
 const draft={shopperId,merchantLabel:get('Merchant'),sourceOfferId:get('Offer ID'),fixedCents:cents(fixed?.[1]),thresholdCents:cents(threshold?.[1]),basisPoints:percent?cents(percent[1]):null,start:utc(rawStart),end:utc(rawEnd),method,channel};
 const issues=['Pasted text is unverified. Review merchant, card eligibility, activation, exclusions, stacking and dates.','Provide a normalized merchant ID, eligible card IDs, source, offer ID and unambiguous UTC start and exclusive end.'];
 if ((rawStart&&!draft.start)||(rawEnd&&!draft.end)||/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/.test(text)) issues.push('Date is ambiguous; enter an explicit UTC instant and exclusive end.');
 return {draft,issues,verified:false,ready:false};
}
/** Offline preview only. Accepts pasted text or a versioned {version:1, offers:[Offer]} JSON envelope. */
export function importPersonal(input,shopperId) {
 if (typeof shopperId!=='string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(shopperId)) throw new TypeError('Invalid shopper ID');
 let parsed=input;
 if(typeof input==='string') {
  const text=input.trim(); if(!text) throw new TypeError('Enter offer text or JSON');
  if(!text.startsWith('{')&&!text.startsWith('[')) return {candidates:[textDraft(text,shopperId)],status:{kind:'manual-text',complete:false}};
  try {parsed=JSON.parse(text);} catch {throw new TypeError('Malformed JSON file');}
 }
 if(!parsed || typeof parsed!=='object' || Array.isArray(parsed) || parsed.version!==1 || !Array.isArray(parsed.offers) || Object.keys(parsed).some(k=>!['version','offers'].includes(k))) throw new TypeError('Expected a version 1 offer envelope');
 rejectSecrets(parsed);
 const seen=new Set();
 const candidates=parsed.offers.map(raw=>{
  if(!raw || typeof raw!=='object' || Array.isArray(raw) || Object.keys(raw).some(k=>!keys.includes(k))) throw new TypeError('Unsupported offer field');
  if(raw.shopperId!==shopperId) throw new TypeError('Shopper mismatch');
  const draft=structuredClone(raw);
  // Imported activation and stacking evidence are never established by importing.
  draft.activation='unknown'; draft.linkedCard='unknown'; draft.evidence={kind:'personal-import',exclusionsCleared:false};
  validateRecord('Offer',draft);
  const key=JSON.stringify([draft.source,draft.sourceOfferId]); if(seen.has(key))throw new TypeError('Duplicate source offer ID'); seen.add(key);
  return {draft,issues:['Review eligibility, activation, exclusions, stackability and dates before using.'],verified:false,ready:true};
 });
 return {candidates,status:{kind:'structured',complete:false}};
}
/** Explicit confirmation merges a validated preview by source and stable source ID.
 * Absence from a partial import never deletes an offer. Redeemed entries are retained.
 * Writes once through repository.change; duplicate refresh is a no-op. */
export async function confirmPersonal(preview,{shopperId,repository,clock}) {
 if(!preview || !Array.isArray(preview.candidates) || !preview.candidates.length || preview.candidates.some(c=>!c.ready)) throw new TypeError('Correct and preview complete offers before confirming');
 const candidates=preview.candidates.map(c=>structuredClone(c.draft));
 // Revalidate after preview, without trusting callers to preserve preview objects.
 for(const offer of candidates) {validateRecord('Offer',offer); if(offer.shopperId!==shopperId || offer.activation!=='unknown' || offer.linkedCard!=='unknown' || offer.evidence?.kind!=='personal-import' || offer.evidence?.exclusionsCleared!==false || Object.keys(offer.evidence).some(k=>!['kind','exclusionsCleared'].includes(k)) || Object.keys(offer).some(k=>!keys.includes(k))) throw new TypeError('Invalid unverified import'); rejectSecrets(offer);}
 const unique=new Set(candidates.map(o=>JSON.stringify([o.source,o.sourceOfferId]))); if(unique.size!==candidates.length)throw new TypeError('Duplicate source offer ID');
 const {state,revision}=await repository.read(shopperId); const next=structuredClone(state); let changed=0,retained=0;
 const now=clock.now(); if(typeof now!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(now)||!Number.isFinite(Date.parse(now))) throw new TypeError('Invalid clock');
 for(const offer of candidates) {
  const i=next.offers.findIndex(o=>o.source===offer.source&&o.sourceOfferId===offer.sourceOfferId);
  if(i>=0 && next.offers[i].remainingUses===0){retained++;continue;}
  if(i>=0) offer.id=next.offers[i].id;
  if(next.offers.some((o,j)=>j!==i&&o.id===offer.id)) throw new TypeError('Offer ID conflicts with existing record');
  const canonical=v=>Array.isArray(v)?v.map(canonical):v && typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
  const comparison=o=>{const x=structuredClone(o); for(const key of ['id','activation','linkedCard','evidence','checkedAt']) delete x[key]; return JSON.stringify(canonical(x));};
  if(i>=0 && comparison(next.offers[i])===comparison(offer)){retained++;continue;}
  offer.evidence.importedAt=now; validateRecord('Offer',offer);
  if(i<0)next.offers.push(offer);else next.offers[i]=offer; changed++;
 }
 if(changed) await repository.change(shopperId,revision,next);
 return {changed,retained,revision:revision+(changed?1:0),lastSuccess:changed?now:null};
}
