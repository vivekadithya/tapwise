import {mount} from '/src/import/ui.mjs';
import {fixture} from '/src/contracts/fixtures.mjs';
const assert=(v,m)=>{if(!v)throw Error(m);};
export async function run(root) {
 const shopperId='shopper-demo'; let state={version:1,shopperId,profile:null,stores:[],offers:[],purchases:[],goals:[]},revision=0,writes=0;
 const repository={read:async()=>({state:structuredClone(state),revision}),change:async(id,r,s)=>{assert(r===revision,'revision');state=structuredClone(s);revision++;writes++;}};
 const dispose=mount(root,{shopperId,repository,clock:{now:()=> '2026-12-01T09:00:00Z'}}); const area=root.querySelector('textarea');const buttons=root.querySelectorAll('button');
 area.value='Merchant: <img src=x onerror=alert(1)>\nSave $5 off spend $50\nEnds 12/01/26';area.dispatchEvent(new Event('input')); buttons[0].click();
 assert(buttons[1].disabled,'ambiguous preview must not save'); assert(!root.querySelector('img'),'text rendered safely');assert(writes===0,'preview did not write');
 area.value=JSON.stringify({version:1,offers:[fixture('Offer')]});area.dispatchEvent(new Event('input'));buttons[0].click();assert(!buttons[1].disabled,'valid preview');assert(writes===0,'no write before confirmation');buttons[1].click();
 for(let i=0;i<20 && !writes;i++)await new Promise(r=>setTimeout(r,10));assert(writes===1,'exactly one confirmed write');assert(state.offers[0].activation==='unknown','import remains unverified');dispose();
}
