import test from 'node:test';
import assert from 'node:assert/strict';
import {matchProperty,properties} from '../../src/resorts/index.mjs';
const asOf='2026-12-31';
test('official URL identifies Cancun, strips tracking and exposes dated evidence without a quote',()=>{
 const r=matchProperty({url:'https://www.hyatt.com/ziva/en-US/canif-hyatt-ziva-cancun/?tracking=demo',asOf,startDate:'2027-03-01',endDate:'2027-03-04',guests:2,room:'standard'});
 assert.equal(r.status,'match');assert.equal(r.requiresConfirmation,false);assert.equal(r.matches[0].property.id,'hyatt-ziva-cancun');assert.equal(r.matches[0].participation.program,'world-of-hyatt');assert.equal(r.matches[0].participation.checkedAt,asOf);assert.equal(r.trip.guests,2);assert.equal('awardQuote' in r,false);
});
test('exact name and destination distinguishes similarly named properties',()=>{
 assert.equal(matchProperty({name:'Hyatt Zíva Cancún',destination:'Cancun, Mexico',asOf}).matches[0].property.id,'hyatt-ziva-cancun');
 assert.equal(matchProperty({name:'Hyatt Zilara Cancun',destination:'Cancun, Mexico',asOf}).matches[0].property.id,'hyatt-zilara-cancun');
 assert.equal(matchProperty({name:'Hyatt Ziva',destination:'Cancun, Mexico',asOf}).status,'unknown');
});
test('unknown URL, conflicting brand, independent and ambiguous matches need confirmation',()=>{
 const bad=matchProperty({url:'https://hyatt.com.evil.test/ziva/en-US/canif-hyatt-ziva-cancun',name:'Hyatt Ziva Cancun',destination:'Cancun, Mexico',asOf});assert.equal(bad.status,'unsupported-url');assert.equal(bad.requiresConfirmation,true);
 const conflict=matchProperty({url:properties[0].officialUrl,name:'Hyatt Zilara Cancun',asOf});assert.equal(conflict.status,'conflict');assert.equal(conflict.requiresConfirmation,true);
 const independent=matchProperty({url:properties[2].officialUrl,asOf});assert.equal(independent.matches[0].participation.status,'unknown');assert.equal(independent.requiresConfirmation,true);
 const duplicate={...properties[0],id:'duplicate'};const ambiguous=matchProperty({name:'Hyatt Ziva Cancun',destination:'Cancun, Mexico',asOf},[properties[0],duplicate]);assert.equal(ambiguous.status,'ambiguous');assert.equal(ambiguous.requiresConfirmation,true);
});
test('dated affiliations, nonparticipation and explicit correction are preserved',()=>{
 const p={id:'synthetic',name:'Example Independent',aliases:[],destination:'Example',officialUrl:'https://example.com/hotel',participation:[{program:'program-a',status:'confirmed',from:'2025-01-01',until:'2026-01-01',checkedAt:'2025-01-01',sourceUrl:'https://example.com/source'},{program:null,status:'not-participating',from:'2026-01-01',until:null,checkedAt:'2026-01-01',sourceUrl:'https://example.com/source'}]};
 assert.equal(matchProperty({url:p.officialUrl,asOf:'2025-12-31'},[p]).matches[0].participation.program,'program-a');
 const later=matchProperty({url:p.officialUrl,asOf:'2026-01-01'},[p]);assert.equal(later.matches[0].participation.status,'not-participating');assert.equal(later.requiresConfirmation,true);
 const manual=matchProperty({name:'wrong',manualPropertyId:'synthetic',manualConfirmed:true,asOf:'2025-12-31'},[p]);assert.equal(manual.status,'manual');assert.equal(manual.matches[0].property.id,'synthetic');assert.equal(manual.requiresConfirmation,false);
 assert.equal(matchProperty({url:properties[0].officialUrl},properties).requiresConfirmation,true);
 assert.throws(()=>matchProperty({name:'x',startDate:'2026-02-30'}));
});
