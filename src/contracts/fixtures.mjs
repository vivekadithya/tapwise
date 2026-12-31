import { validateRecord } from './index.mjs';
const t = '2026-12-01T08:00:00Z';
const values = {
 Profile:{shopperId:'shopper-demo',cards:[],valuations:{}},
 Card:{shopperId:'shopper-demo',cardId:'card-demo',productId:'product-demo',ownership:'owner',enabled:true,methods:['applePay','physical'],default:false,valuations:{points:18000},counters:[],caps:[]},
 Rule:{productId:'product-demo',scope:{category:'general'},currency:'points',rate:{numerator:1,denominator:1},cap:null,reset:null,condition:null,excludedChannels:[],effectiveFrom:t,effectiveUntil:null,sourceUrl:'https://example.com/rule',checkedAt:t},
 Store:{storeId:'demo-cvs',merchantId:'demo-merchant',label:'CVS',category:'drugstore',confidence:'confirmed',acceptedMethods:null,acceptedNetworks:null,address:null,coordinates:null},
 Visit:{storeId:'demo-cvs',shopperId:'shopper-demo',channel:'inStore',eligibleSubtotalCents:5000,now:t,timezone:'America/Los_Angeles'},
 Offer:{id:'offer-demo',source:'example',sourceOfferId:'source-demo',shopperId:'shopper-demo',eligibleCardIds:['card-demo'],merchantId:'demo-merchant',channel:'inStore',method:null,activation:'confirmed',linkedCard:'confirmed',start:t,end:'2026-12-31T08:00:00Z',thresholdCents:5000,fixedCents:500,basisPoints:null,extraPoints:null,maximumBenefitLeftCents:500,remainingUses:1,exclusions:[],stackRestrictions:[],evidence:null,checkedAt:t},
 Pick:{storeId:'demo-cvs',cardId:'card-demo',method:'physical',reason:'Linked offer',rewards:[],conditions:[],alternatives:[],uncertaintyFlags:[],quoteTime:t,validUntil:'2026-12-02T08:00:00Z',recoveryAction:null},
 Purchase:{id:'purchase-demo',shopperId:'shopper-demo',storeId:'demo-cvs',amountCents:5000,recommendedCardId:'card-demo',actualCardId:'card-demo',method:'physical',occurredAt:t,confirmation:'confirmed',refundId:null,observedRewards:null},
 Partner:{sourceProgram:'points',productId:'product-demo',destination:'hotel',ratio:{numerator:4,denominator:3},increment:1000,limits:null,estimatedDelay:null,effectiveFrom:t,effectiveUntil:null,eligibility:null,registration:null,sourceUrl:'https://example.com/partner',checkedAt:t},
 Bonus:{id:'bonus-demo',sourceProgram:'points',destination:'hotel',rate:{numerator:1,denominator:4},effectiveFrom:t,effectiveUntil:null,eligibility:null,registration:null,sourceUrl:'https://example.com/bonus',checkedAt:t},
 Goal:{id:'goal-demo',resortId:'resort-demo',program:'hotel',startDate:'2027-01-01',endDate:'2027-01-03',guests:2,room:'standard',awardQuote:null,cashQuote:null,balances:[],quotedAt:null},
 Quote:{goalId:'goal-demo',remainingGap:60000,transferSteps:[],savingsCents:null,verificationFlags:[],quotedAt:t},
 Snapshot:{revision:7,generatedAt:t,stores:{'demo-cvs':{label:'CVS',pick:{card:'Example A',method:'physical',reason:'Linked offer',validUntil:'2026-12-02T08:00:00Z'},base:{card:'Example B',method:'applePay',reason:'Best travel value',validUntil:'2026-12-08T08:00:00Z'}}}}
};
/** Independent mutable synthetic fixture, optionally with top-level overrides. */
export function fixture(type, overrides = {}) {
 if (!Object.hasOwn(values,type)) throw new TypeError(`Unknown fixture: ${type}`);
 return validateRecord(type,{version:1,...structuredClone(values[type]),...overrides});
}
