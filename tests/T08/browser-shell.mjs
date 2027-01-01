import {mount} from '/src/shell/index.mjs';
const check=(x,m)=>{if(!x)throw new Error(m);};
export async function run(root) {
 const seen=[]; let disposed=0;
 const routes={checkout:el=>{el.textContent='Checkout content'; return ()=>disposed++;},cards:el=>{el.textContent='Cards content'; return ()=>disposed++;},stores:()=>{throw Error('synthetic failure');},arrival:el=>{el.textContent='Arrival content'; return ()=>disposed++;}};
 const dispose=mount(root,{routes,navigate:r=>seen.push(r)});
 check(root.querySelector('main').textContent==='Checkout content','initial route');
 check(root.querySelector('nav [aria-current=page]').textContent==='Checkout','selected navigation');
 location.hash='cards'; await new Promise(r=>setTimeout(r,30));
 check(root.querySelector('main').textContent==='Cards content' && disposed===1,'route and cleanup');
 location.hash='stores'; await new Promise(r=>setTimeout(r,30));
 check(root.querySelector('main').textContent.includes('could not open'),'error recovery');
 location.hash='arrival'; await new Promise(r=>setTimeout(r,30));
 check(root.querySelector('main').textContent==='Arrival content','recover after failed screen');
 check([...root.querySelectorAll('nav a')].map(a=>a.textContent).join('|')==='Checkout|Cards|More','navigation order');
 location.hash='more'; await new Promise(r=>setTimeout(r,30));
 check([...root.querySelectorAll('#screen a')].map(a=>a.textContent).join('|')==='Saved stores|Arrival alerts','secondary routes remain reachable');
 check(root.scrollWidth<=document.documentElement.clientWidth,'no horizontal overflow');
 check(seen.includes('cards'),'route observer');
 dispose(); check(root.childElementCount===0,'shell disposal'); location.hash='';
}
