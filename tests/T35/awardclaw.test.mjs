import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {normalizeAwardClaw,refreshAwardClaw} from '../../jobs/bonuses/awardclaw.mjs';
import {evaluateAlerts} from '../../src/alerts/index.mjs';
const now='2027-01-01T12:00:00Z';
const row={issuer:'Chase',partner:'Air France/KLM',bonus:'20%',bonus_pct:20,start:'2026-12-01',end:'2027-01-31'};
const raw=bonuses=>({as_of:'2027-01-01',count:bonuses.length,bonuses,source:{publisher:'AwardClaw',url:'https://www.awardclaw.com/transfer-bonuses'}});
const goal={active:true,eligible:true,watchId:'watch',sourceProgram:'ultimate-rewards',destination:'flying-blue',productId:'chase-sapphire-preferred'};
test('public leads cannot produce product alerts; malformed rows fail closed',()=>{
 const feed=normalizeAwardClaw(raw([row]),now); assert.deepEqual(feed.bonuses[0].eligibleProductIds,[]);
 assert.deepEqual(evaluateAlerts([goal],feed,[],now).alerts,[]);
 assert.throws(()=>normalizeAwardClaw(raw([{...row,issuer:'unknown'}]),now));
 assert.throws(()=>normalizeAwardClaw({...raw([]),count:1},now));
 assert.throws(()=>normalizeAwardClaw({...raw([]),as_of:'2027-01-02'},now));
 assert.equal(normalizeAwardClaw(raw([]),now).bonuses.length,0);
});
test('qualified manual source alerts once, changes alert, stale and expiry do not',()=>{
 const feed=normalizeAwardClaw(raw([row]),now); feed.bonuses[0].eligibleProductIds=['chase-sapphire-preferred'];
 const first=evaluateAlerts([goal],feed,[],now); assert.equal(first.alerts.length,1);
 assert.equal(evaluateAlerts([goal],feed,[first.alerts[0].key],now).alerts.length,0);
 const amended=structuredClone(feed); amended.bonuses[0].rate.numerator=30;
 assert.equal(evaluateAlerts([goal],amended,[first.alerts[0].key],now).alerts.length,1);
 assert.equal(evaluateAlerts([goal],feed,[],'2027-01-04T00:00:01Z').alerts.length,0);
 const expired=structuredClone(feed); expired.bonuses[0].effectiveUntil='2027-01-01T11:00:00Z';
 assert.equal(evaluateAlerts([goal],expired,[],now).alerts.length,0);
});
test('refresh preserves last good data on invalid response',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'tapwise-t35-')); t.after(()=>rm(dir,{recursive:true,force:true}));
 const options={outputDir:dir,now:()=>now,fetchImpl:async()=>new Response(JSON.stringify(raw([row])),{status:200})};
 assert.equal((await refreshAwardClaw(options)).status,'updated');const before=await readFile(join(dir,'awardclaw-feed.json'),'utf8');
 assert.equal((await refreshAwardClaw({...options,fetchImpl:async()=>new Response(JSON.stringify(raw([{...row,partner:'unknown'}])),{status:200})})).status,'failed');
 assert.equal(await readFile(join(dir,'awardclaw-feed.json'),'utf8'),before);
});

test('informational watched program leads remain distinct from qualified alerts',async()=>{
 const {informationalLeads}=await import('../../src/alerts/index.mjs');
 const feed=normalizeAwardClaw(raw([row]),now);
 assert.equal(informationalLeads([goal],feed,now).length,1);
 assert.equal(informationalLeads([{...goal,active:false}],feed,now).length,0);
 assert.equal(informationalLeads([{...goal,destination:'world-of-hyatt'}],feed,now).length,0);
 assert.equal(informationalLeads([goal],feed,'2027-01-04T00:00:01Z').length,0);
 const expired=structuredClone(feed); expired.bonuses[0].effectiveUntil='2027-01-01T11:00:00Z';
 assert.equal(informationalLeads([goal],expired,now).length,0);
 assert.equal(evaluateAlerts([goal],feed,[],now).alerts.length,0);
});
