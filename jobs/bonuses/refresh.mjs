import {mkdir,readFile,rename,writeFile,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {normalizeFeed} from '../../src/bonus-source/index.mjs';
const MAX_BYTES=2_000_000;
async function existing(path){try{return await readFile(path,'utf8');}catch(e){if(e.code==='ENOENT')return null;throw e;}}
async function atomic(path,data){const tmp=path+'.'+randomUUID()+'.tmp';try{await writeFile(tmp,data,{flag:'wx'});await rename(tmp,path);}finally{await rm(tmp,{force:true});}}
function allowed(url){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash;}catch{return false;}}
/** Pull an explicitly authorized normalized feed; never erase last good on failure. */
export async function refresh({url,outputDir,fetchImpl=fetch,now=()=>new Date().toISOString(),timeoutMs=10000}) {
 if(!allowed(url))throw new TypeError('A credential-free HTTPS source URL is required');
 if(!outputDir)throw new TypeError('outputDir required');
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000)throw new TypeError('Invalid timeout');
 const dir=resolve(outputDir);await mkdir(dir,{recursive:true});const good=join(dir,'feed.json'),attempt=join(dir,'last-attempt.json');
 let prior=null;try{const text=await existing(good);if(text)prior=normalizeFeed(text);}catch{};
 let metadata=null;try{const data=await existing(attempt);if(data)metadata=JSON.parse(data);}catch{};
 const headers={accept:'application/json'};
 if(prior?.source.url===url&&metadata?.url===url&&typeof metadata.etag==='string')headers['if-none-match']=metadata.etag;
 if(prior?.source.url===url&&metadata?.url===url&&typeof metadata.lastModified==='string')headers['if-modified-since']=metadata.lastModified;
 const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),timeoutMs);const checkedAt=now();
 try {
  const response=await fetchImpl(url,{headers,signal:controller.signal,redirect:'error'});
  if(response.status===304) {if(!prior||prior.source.url!==url)throw new Error('304 without matching last good feed');const status={version:1,url,checkedAt,status:'not-modified',stale:false,etag:metadata?.etag??null,lastModified:metadata?.lastModified??null};await atomic(attempt,JSON.stringify(status,null,2)+'\n');return status;}
  if(!response.ok)throw new Error(`HTTP ${response.status}`);
  const length=Number(response.headers.get('content-length'));if(Number.isFinite(length)&&length>MAX_BYTES)throw new Error('Feed too large');
  let total=0,parts=[];
  if(!response.body)throw new Error('Missing response body');
  for await(const part of response.body){total+=part.byteLength;if(total>MAX_BYTES)throw new Error('Feed too large');parts.push(part);}
  const feed=normalizeFeed(Buffer.concat(parts).toString('utf8'));if(feed.source.url!==url)throw new Error('Source URL does not match configured endpoint');
  const tmp=good+'.'+randomUUID()+'.tmp';try{await writeFile(tmp,JSON.stringify(feed,null,2)+'\n',{flag:'wx'});normalizeFeed(await readFile(tmp,'utf8'));await rename(tmp,good);}finally{await rm(tmp,{force:true});}
  const status={version:1,url,checkedAt,status:'updated',stale:false,etag:response.headers.get('etag'),lastModified:response.headers.get('last-modified')};await atomic(attempt,JSON.stringify(status,null,2)+'\n');return status;
 } catch(error) {
  const status={version:1,url,checkedAt,status:'failed',stale:true,reason:error.name==='AbortError'?'Timed out':'Refresh failed',etag:metadata?.etag??null,lastModified:metadata?.lastModified??null};
  await atomic(attempt,JSON.stringify(status,null,2)+'\n');return status;
 } finally {clearTimeout(timer);}
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(new URL(import.meta.url).pathname)) {
 const url=process.env.TAPWISE_BONUS_FEED_URL,outputDir=process.env.TAPWISE_BONUS_OUTPUT_DIR;
 if(!url||!outputDir){console.error('Set TAPWISE_BONUS_FEED_URL and TAPWISE_BONUS_OUTPUT_DIR; only use an explicitly permitted HTTPS JSON feed.');process.exitCode=2;}
 else {const result=await refresh({url,outputDir});console.log(JSON.stringify(result));if(result.stale)process.exitCode=1;}
}
