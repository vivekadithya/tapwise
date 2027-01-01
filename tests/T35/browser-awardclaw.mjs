import {mount} from '../../src/alerts/index.mjs';
const now='2027-01-01T12:00:00Z';
export async function run(root) {
 const state={profile:{cards:[{cardId:'c',productId:'p',enabled:true}]},goals:[{id:'g',fundingAccountId:'c',watch:true,program:'flying-blue',propertyName:'Synthetic resort'}]};
 let quotes=0;
 const dispose=mount(root,{repository:{read:async()=>({state})},shopperId:'t35-browser',clock:{now:()=>now},catalog:()=>({products:[{productId:'p',currency:'ultimate-rewards',transferEligible:true}]}),adapters:{partners:()=>[{destination:'flying-blue'}],showBonus:()=>quotes++}});
 try {
  const source={id:'awardclaw',url:'https://www.awardclaw.com/transfer-bonuses',checkedAt:'2027-01-01T00:00:00Z'};
  const bonus={version:1,id:'b',sourcePromotionId:'b',sourceProgram:'ultimate-rewards',destination:'flying-blue',rate:{numerator:20,denominator:100},effectiveFrom:'2026-12-01T00:00:00Z',effectiveUntil:'2027-01-31T00:00:00Z',eligibility:'Verify issuer',registration:null,sourceUrl:source.url,checkedAt:source.checkedAt,eligibleProductIds:[]};
  root.querySelector('textarea').value=JSON.stringify({version:1,source,complete:true,bonuses:[bonus]});
  const check=[...root.querySelectorAll('button')].find(x=>x.textContent==='Check feed');
  for(let n=0;n<2;n++) {
   check.click(); for(let i=0;i<100 && check.disabled;i++) await new Promise(r=>setTimeout(r,10));
   if(!root.textContent.includes('1 informational program leads') || !root.textContent.includes('Verify issuer terms.') || !root.querySelector('a[href="https://www.awardclaw.com/transfer-bonuses"]') || quotes) throw Error('Informational lead not displayed safely');
  }
 } finally {dispose(); localStorage.removeItem('tapwise.transfer-alert.web.t35-browser');}
}
