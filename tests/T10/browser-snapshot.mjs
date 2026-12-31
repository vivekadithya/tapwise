import { mount } from '../../src/snapshot/index.mjs';
import { fixture } from '../../src/contracts/fixtures.mjs';
import { catalog } from '../../src/catalog/index.mjs';
export async function run(root) {
const now='2026-12-30T18:00:00Z';
let revision=1, marker=null, mode='cancel', downloads=0;
const state={version:1,shopperId:'shopper-demo',profile:null,stores:[fixture('Store')],offers:[],purchases:[],goals:[]};
const repository={read:async()=>({state,revision})};
const dispose=mount(root,{repository,shopperId:'shopper-demo',clock:{now:()=>now},catalog,adapters:{getExport:()=>marker,setExport:(_id,m)=>{marker=m;},share:async()=>{if(mode==='cancel') throw new DOMException('Canceled','AbortError');}}});
const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
await pause();
if (!root.querySelector('input[type=checkbox]').checked || !root.textContent.includes('demo-cvs')) throw Error('Privacy default or branch ID missing');
const [exportButton, confirm]=root.querySelectorAll('button');
exportButton.click(); await pause();
if(marker || !confirm.hidden || !root.textContent.includes('canceled')) throw Error('Canceled share recorded');
mode='ok'; exportButton.click(); await pause();
if(marker || confirm.hidden) throw Error('Export must await confirmation');
revision=2; confirm.click(); await pause();
if(marker?.revision!==1 || !root.textContent.includes('changed since export')) throw Error('Stale confirmation');
dispose();
mount(root,{repository,shopperId:'shopper-demo',clock:{now:()=>now},catalog,adapters:{getExport:()=>marker,setExport:()=>{},download:async()=>{downloads++;}}});
await pause(); root.querySelector('button').click(); await pause();
if(downloads!==1) throw Error('Download fallback failed');
}
