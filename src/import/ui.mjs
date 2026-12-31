import {importPersonal,confirmPersonal} from './index.mjs';
/** Separate personal import panel; no network or upload. Returns dispose. */
export function mount(root,{shopperId,repository,clock}) {
 const doc=root.ownerDocument; let preview=null,disposed=false;
 const h=doc.createElement('h2');h.textContent='Import personal offers';
 const info=doc.createElement('p');info.textContent='Paste offer text or select a JSON file. Everything stays on this device. Review before saving.';
 const label=doc.createElement('label');label.textContent='Offer text or structured JSON';
 const area=doc.createElement('textarea');area.rows=8;area.setAttribute('aria-label','Offer text or structured JSON');label.append(area);
 const fileLabel=doc.createElement('label');fileLabel.textContent=' Or choose a JSON file';const file=doc.createElement('input');file.type='file';file.accept='application/json,.json';fileLabel.append(file);
 const previewButton=doc.createElement('button');previewButton.type='button';previewButton.textContent='Preview';
 const confirm=doc.createElement('button');confirm.type='button';confirm.textContent='Confirm import';confirm.disabled=true;
 const status=doc.createElement('p');status.setAttribute('role','status');
 const results=doc.createElement('pre');results.style.whiteSpace='pre-wrap';results.style.overflowWrap='anywhere';
 root.replaceChildren(h,info,label,fileLabel,previewButton,confirm,status,results);
 async function showLast() {try{const {state}=await repository.read(shopperId);const times=state.offers.map(o=>o.evidence?.kind==='personal-import'?o.evidence.importedAt:null).filter(Boolean).sort();if(!disposed)status.textContent=times.length?`Last saved import: ${times.at(-1)}`:'No saved import yet.';}catch{if(!disposed)status.textContent='Could not read local offers.';}}
 function invalidate(){preview=null;confirm.disabled=true;results.textContent='';}
 area.addEventListener('input',invalidate);
 file.addEventListener('change',async()=>{invalidate();try {if(file.files[0])area.value=await file.files[0].text();}catch{status.textContent='Could not read this file.';}});
 previewButton.addEventListener('click',()=>{try{preview=importPersonal(area.value,shopperId);results.textContent=JSON.stringify(preview.candidates,null,2);confirm.disabled=!preview.candidates.length||preview.candidates.some(c=>!c.ready);status.textContent=confirm.disabled?'Review the draft and enter missing details in offer setup; incomplete text cannot be saved here.':'Review the offers and confirm to save.';}catch(e){invalidate();status.textContent=`Could not preview: ${e.message}`;}});
 confirm.addEventListener('click',async()=>{confirm.disabled=true;try{const result=await confirmPersonal(preview,{shopperId,repository,clock});if(disposed)return;status.textContent=`Saved ${result.changed}; retained ${result.retained}.`;preview=null;area.value='';results.textContent='';}catch(e){if(!disposed){status.textContent=`Could not save: ${e.message}`;confirm.disabled=false;}}});
 showLast(); return ()=>{disposed=true;root.replaceChildren();};
}
