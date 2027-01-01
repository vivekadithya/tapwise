import test from 'node:test';
import assert from 'node:assert/strict';
import { monthlyRewards } from '../../src/monthly-rewards/index.mjs';
import { catalog } from '../../src/catalog/index.mjs';
const shopperId = 's1';
const cards = [{ shopperId, cardId:'a', productId:'amex-everyday' }, { shopperId, cardId:'b', productId:'marriott-bonvoy-boundless' }, {shopperId:'s2',cardId:'other',productId:'amex-everyday'}];
const tx = (transactionId, cardId, amountCents, postedDate = '2027-01-15') => ({version:1,transactionId,shopperId,connectionId:'c',accountId:'a',cardId,postedDate,amountCents,currency:'USD',merchantName:'Synthetic',category:null,categoryConfirmed:false});
const snapshot = transactions => ({version:1,shopperId,transactions});
const run = (transactions, extra = {}) => monthlyRewards({snapshot:snapshot(transactions),shopperId,cards,catalog,period:'2027-01',...extra});
test('estimates native programs independently, netting credits and ignoring unmapped cards', () => {
 const report = run([tx('1','a',10000), tx('2','a',-2500), tx('3','b',5000), tx('4',null,500), tx('5','other',500), tx('6','a',900,'2027-02-01')]);
 assert.deepEqual(report.totals.map(x => [x.currency,x.units.numerator,x.units.denominator]), [['membership-rewards',75n,1n],['bonvoy',100n,1n]]);
 assert.equal(report.unknown,2);
});
test('rejects duplicate or wrong shopper snapshots and uses corrected transaction exactly once', () => {
 assert.throws(() => run([tx('1','a',100), tx('1','a',200)]));
 assert.throws(() => monthlyRewards({snapshot:{...snapshot([]),shopperId:'s2'},shopperId,cards,catalog,period:'2027-01'}));
 assert.equal(run([tx('1','a',200)]).totals[0].units.numerator,2n);
});
test('welcome period spans months and evidence stays separate from estimated spend', () => {
 const welcome = {cardId:'a',start:'2027-01-01',end:'2027-02-28',thresholdCents:10000};
 const transactions = [tx('1','a',9000),tx('2','a',3000,'2027-02-02'),tx('3','a',-1000,'2027-02-03')];
 const estimated = run(transactions,{welcome});
 assert.equal(estimated.progress.netCents,11000n); assert.equal(estimated.progress.reached,true); assert.equal(estimated.progress.credited,false);
 assert.equal(run(transactions,{welcome,evidence:[{shopperId:'s2',cardId:'a',kind:'welcome-credit',start:welcome.start,end:welcome.end,source:'statement'}]}).progress.credited,false);
 assert.equal(run(transactions,{welcome,evidence:[{shopperId,cardId:'a',kind:'welcome-credit',start:welcome.start,end:welcome.end,source:'issuer activity'}]}).progress.credited,true);
 assert.equal(run(transactions,{welcome,evidence:[{shopperId,cardId:'a',kind:'welcome-credit',start:'2026-01-01',end:'2026-02-28',source:'old bonus'}]}).progress.credited,false);
});
test('base-only estimates do not assume category, caps or cycle eligibility', () => {
 const report = run([tx('1','a',600000)]);
 assert.equal(report.totals[0].units.numerator,6000n);
 assert.throws(() => run([],{welcome:{cardId:'a',start:'2027-02-30',end:'2027-03-01',thresholdCents:1}}));
});

test('reported issuer credits are explicit, validated and remain independent of estimates', async () => {
 const { reportedCredit } = await import('../../src/monthly-rewards/index.mjs');
 assert.deepEqual(reportedCredit({program:'cashback-cents',amount:'120',postedDate:'2027-01-21',source:' Issuer statement '}),{program:'cashback-cents',amount:120,postedDate:'2027-01-21',source:'Issuer statement'});
 for (const change of [{program:'unknown'},{amount:'1.5'},{amount:'0'},{amount:'9007199254740992'},{postedDate:'2027-02-30'},{source:''},{source:'x'.repeat(161)}]) {
   assert.throws(() => reportedCredit({program:'bonvoy',amount:'10',postedDate:'2027-01-01',source:'Issuer',...change}));
 }
 assert.equal(run([tx('1','a',10000)]).totals[0].units.numerator,100n);
});

 test('synthetic demo uses today within the current month and the last day otherwise', async () => {
 const { demoPostedDate } = await import('../../src/monthly-rewards/index.mjs');
 assert.equal(demoPostedDate('2026-12', '2026-12-30T12:00:00Z'), '2026-12-30');
 assert.equal(demoPostedDate('2026-12', '2027-01-01T00:00:00Z'), '2026-12-31');
 assert.equal(demoPostedDate('2028-02', '2028-03-01T00:00:00Z'), '2028-02-29');
});
