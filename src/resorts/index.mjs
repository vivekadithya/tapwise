/** Small, sourced directory. Participation is a dated observation, not award availability. */
export const properties=Object.freeze([
 {id:'hyatt-ziva-cancun',name:'Hyatt Ziva Cancun',aliases:['Hyatt Ziva Cancún'],destination:'Cancun, Mexico',officialUrl:'https://www.hyatt.com/ziva/en-US/canif-hyatt-ziva-cancun',participation:[{program:'world-of-hyatt',status:'confirmed',from:'2026-12-31',until:null,checkedAt:'2026-12-31',sourceUrl:'https://www.hyatt.com/ziva/en-US/canif-hyatt-ziva-cancun/offers/8d44wvb5dnh6awhde9gq8t9dcxp6yrk1dgpq6ttdenr68rbmcm'}]},
 {id:'hyatt-zilara-cancun',name:'Hyatt Zilara Cancun',aliases:['Hyatt Zilara Cancún'],destination:'Cancun, Mexico',officialUrl:'https://www.hyatt.com/zilara/en-US/cunia-hyatt-zilara-cancun',participation:[{program:'world-of-hyatt',status:'confirmed',from:'2026-12-31',until:null,checkedAt:'2026-12-31',sourceUrl:'https://www.hyatt.com/help/terms/world-of-hyatt'}]},
 {id:'casa-tortugas-cancun',name:'Casa Tortugas Boutique Hotel Cancun',aliases:['Casa Tortugas Cancun'],destination:'Cancun, Mexico',officialUrl:'https://www.casatortugas.com/casa-tortugas-cancun.html',participation:[]}
]);
const norm=s=>typeof s==='string'?s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim():'';
function canonical(input) {
 try {const u=new URL(input); if(u.protocol!=='https:'||u.username||u.password||u.port) return null;return `${u.origin.toLowerCase()}${u.pathname.replace(/\/+$/,'')||'/'}`;} catch {return null;}
}
function dateOK(s) {if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;const d=new Date(`${s}T00:00:00Z`);return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s;}
function affiliation(property,asOf) {
 if(!dateOK(asOf)) return {program:null,status:'unknown',sourceUrl:null,checkedAt:null};
 const matches=(property.participation||[]).filter(p=>dateOK(p.from)&&dateOK(p.checkedAt)&&p.from<=asOf&&p.checkedAt<=asOf&&(p.until===null||(dateOK(p.until)&&asOf<p.until)));
 if(matches.length!==1)return {program:null,status:'unknown',sourceUrl:null,checkedAt:null};
 const p=matches[0];
 if(!['confirmed','not-participating'].includes(p.status)||!canonical(p.sourceUrl))return {program:null,status:'unknown',sourceUrl:null,checkedAt:null};
 return {program:p.status==='confirmed'?p.program:null,status:p.status,sourceUrl:p.sourceUrl,checkedAt:p.checkedAt};
}
/** Match official canonical URL first, then exact normalized name and destination.
 * input: {url?,name?,destination?,asOf?,startDate?,endDate?,guests?,room?,manualPropertyId?,manualConfirmed?}.
 * Result: {status,matches,requiresConfirmation,reason,trip}; each match is
 * {property,participation}. Keep manualPropertyId + manualConfirmed with the saved
 * goal to preserve a shopper correction. This never produces an award quote. */
export function matchProperty(input,directory=properties) {
 if(!input || typeof input!=='object' || Array.isArray(input) || !Array.isArray(directory)) throw new TypeError('Invalid match input');
 const trip={startDate:input.startDate??null,endDate:input.endDate??null,guests:input.guests??null,room:input.room??null};
 if(trip.startDate!==null&&!dateOK(trip.startDate) || trip.endDate!==null&&!dateOK(trip.endDate) || trip.startDate!==null&&trip.endDate!==null&&trip.startDate>=trip.endDate || trip.guests!==null&&(!Number.isSafeInteger(trip.guests)||trip.guests<1) || trip.room!==null&&(typeof trip.room!=='string'||!trip.room.trim())) throw new TypeError('Invalid trip details');
 const format=list=>list.map(p=>({property:structuredClone(p),participation:affiliation(p,input.asOf)}));
 const finish=(status,list,confirmation,reason)=>({status,matches:format(list),requiresConfirmation:confirmation,reason,trip});
 if(input.manualPropertyId) {
  const found=directory.filter(p=>p.id===input.manualPropertyId);
  if(found.length!==1)return finish('unknown',[],true,'Saved correction is not in the directory.');
  const part=affiliation(found[0],input.asOf);
  return finish('manual',found,input.manualConfirmed!==true||part.status!=='confirmed',part.status==='confirmed'?'Shopper-selected property; recheck availability and eligibility.':'Shopper-selected property; participation requires verification.');
 }
 const name=norm(input.name), destination=norm(input.destination);
 const byName=name&&destination?directory.filter(p=>norm(p.destination)===destination && [p.name,...(p.aliases||[])].some(n=>norm(n)===name)):[];
 if(input.url) {
  const url=canonical(input.url); if(!url)return finish('unsupported-url',byName,true,'Enter a supported official HTTPS property URL.');
  const byUrl=directory.filter(p=>canonical(p.officialUrl)===url);
  if(!byUrl.length)return finish('unsupported-url',byName,true,'This URL is not in the local directory; verify or add the property manually.');
  const conflict=byUrl.length!==1 || (name&&!byUrl.some(p=>[p.name,...(p.aliases||[])].some(n=>norm(n)===name))) || (destination&&!byUrl.some(p=>norm(p.destination)===destination));
  const confirmed=byUrl.length===1&&affiliation(byUrl[0],input.asOf).status==='confirmed';
  return finish(conflict?'conflict':'match',byUrl,conflict||!confirmed,conflict?'The URL conflicts with the supplied name or destination.':confirmed?'Official property URL matched; verify award availability and eligibility.':'Property matched; program participation requires verification.');
 }
 if(!name||!destination)return finish('incomplete',[],true,'Enter both property name and destination, or an official URL.');
 if(!byName.length)return finish('unknown',[],true,'No exact local match; verify or add the property manually.');
 const confirmed=byName.length===1&&affiliation(byName[0],input.asOf).status==='confirmed';
 return finish(byName.length===1?'match':'ambiguous',byName,byName.length!==1||!confirmed,byName.length!==1?'Multiple properties match; choose and confirm one.':confirmed?'Exact property name and destination matched; verify award availability and eligibility.':'Property matched; program participation requires verification.');
}
