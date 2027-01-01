import {createHash, randomUUID} from 'node:crypto';
import {readFile, writeFile, rename, rm} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {normalizeFeed} from '../../src/bonus-source/index.mjs';
const ENDPOINT='https://www.awardclaw.com/api/public/v1/transfer-bonuses';
const issuers = {'Chase':'ultimate-rewards','Amex':'membership-rewards','Wells Fargo':'wells-fargo-rewards'};
const destinations = {'Air France/KLM':'flying-blue','World of Hyatt':'world-of-hyatt','Marriott Bonvoy':'bonvoy','Virgin Atlantic':'virgin-atlantic','Air Canada':'aeroplan'};
const asDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s+'T00:00:00Z')) && new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const checkedInstant = s => typeof s==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(s) && Number.isFinite(Date.parse(s));
export function normalizeAwardClaw(raw, now) {
 if (!checkedInstant(now) || !raw || !asDate(raw.as_of) || raw.as_of > now.slice(0,10) || !Array.isArray(raw.bonuses) || raw.count !== raw.bonuses.length || raw.source?.publisher !== 'AwardClaw') throw Error('Unrecognized response');
 let sourceUrl; try { const u=new URL(raw.source.url); if(u.protocol!=='https:' || u.hostname!=='www.awardclaw.com' || u.username || u.password || u.search || u.hash) throw Error(); sourceUrl=u.href; } catch {throw Error('Unrecognized attribution');}
 // Source date is day precision: use the start of that day, never the fetch time.
 const checkedAt=raw.as_of+'T00:00:00Z';
 const bonuses=raw.bonuses.map(row=>{
  const program=issuers[row.issuer], destination=destinations[row.partner];
  if (!program || !destination || !Number.isSafeInteger(row.bonus_pct) || row.bonus_pct <= 0 || row.bonus_pct > 1000 || !asDate(row.start) || !asDate(row.end) || row.end <= row.start || row.bonus !== `${row.bonus_pct}%`) throw Error('Unrecognized promotion');
  // The public example offers no product eligibility or deadline timezone. End at
  // the beginning of the named day, deliberately conservative, pending verification.
  const id='awardclaw-'+createHash('sha256').update(JSON.stringify([program,destination,row.start])).digest('hex').slice(0,24);
  return {version:1,id,sourcePromotionId:id,sourceProgram:program,destination,rate:{numerator:row.bonus_pct,denominator:100},effectiveFrom:row.start+'T00:00:00Z',effectiveUntil:row.end+'T00:00:00Z',eligibility:'Program-level public lead only. Verify issuer and product eligibility.',registration:null,sourceUrl,checkedAt,eligibleProductIds:[]};
 });
 return normalizeFeed({version:1,source:{id:'awardclaw',url:sourceUrl,checkedAt},complete:true,bonuses});
}
export async function refreshAwardClaw({outputDir, fetchImpl=fetch, now=()=>new Date().toISOString(), timeoutMs=10000}) {
 if (!outputDir || !Number.isSafeInteger(timeoutMs) || timeoutMs<1 || timeoutMs>60000) throw Error('Invalid options');
 const dir=resolve(outputDir), target=join(dir,'awardclaw-feed.json');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
 let tmp;
 try {
  const response=await fetchImpl(ENDPOINT,{headers:{accept:'application/json'},redirect:'error',signal:controller.signal});
  if(!response.ok || !response.body || Number(response.headers.get('content-length'))>2_000_000) throw Error('Unavailable');
  const parts=[];let size=0;for await(const part of response.body){size+=part.byteLength;if(size>2_000_000)throw Error('Too large');parts.push(part);}
  const feed=normalizeAwardClaw(JSON.parse(Buffer.concat(parts).toString('utf8')),now());
  tmp=target+'.'+randomUUID()+'.tmp'; await writeFile(tmp,JSON.stringify(feed,null,2)+'\n',{flag:'wx',mode:0o600}); normalizeFeed(await readFile(tmp,'utf8')); await rename(tmp,target); tmp=undefined;
  return {status:'updated',count:feed.bonuses.length,checkedAt:feed.source.checkedAt};
 } catch {return {status:'failed'};} finally {clearTimeout(timer);if(tmp)await rm(tmp,{force:true});}
}
if(process.argv[1] && resolve(process.argv[1])===resolve(new URL(import.meta.url).pathname)) {
 const outputDir=process.argv[2]; if(!outputDir){console.error('Supply an existing local output directory.');process.exitCode=2;}
 else {const result=await refreshAwardClaw({outputDir});console.log(JSON.stringify(result));if(result.status!=='updated')process.exitCode=1;}
}
