import { validateRecord } from '../contracts/index.mjs';

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const fields = ['version','shopperId','profile','stores','offers','purchases','goals'];
const collections = {stores:'Store',offers:'Offer',purchases:'Purchase',goals:'Goal'};
const forbidden = /^(?:password|passcode|credential|credentials|secret|token|accessToken|refreshToken|session|sessionId|cardNumber|accountNumber|cvv|cvc|pan|currentLocation|locationHistory|visitHistory|gps)$/i;
function checkId(id) { if (typeof id !== 'string' || !ID.test(id)) throw new TypeError('Invalid shopper ID'); }
function inspect(value, shopperId, seen = new Set()) {
 if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
 if (typeof value === 'number' && Number.isFinite(value)) return;
 if (!value || typeof value !== 'object' || seen.has(value)) throw new TypeError('State must be acyclic JSON');
 if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) throw new TypeError('State must contain plain objects');
 seen.add(value);
 for (const [key, item] of Object.entries(value)) {
  if (forbidden.test(key)) throw new TypeError(`Disallowed field: ${key}`);
  if (key === 'shopperId' && item !== shopperId) throw new TypeError('Shopper mismatch');
  inspect(item,shopperId,seen);
 }
 seen.delete(value);
}
/** Empty, versioned shopper document. */
export function emptyState(shopperId) { checkId(shopperId); return {version:1,shopperId,profile:null,stores:[],offers:[],purchases:[],goals:[]}; }
/** Validate a shopper document, including shared record boundaries and isolation. */
export function validateState(state) {
 if (!state || typeof state !== 'object' || Array.isArray(state) || state.version !== 1) throw new TypeError('Unsupported state version');
 checkId(state.shopperId);
 if (Object.keys(state).length !== fields.length || fields.some(k=>!Object.hasOwn(state,k))) throw new TypeError('Invalid state fields');
 inspect(state,state.shopperId);
 if (state.profile !== null) validateRecord('Profile',state.profile);
 for (const [key,type] of Object.entries(collections)) {
  if (!Array.isArray(state[key])) throw new TypeError(`${key} must be an array`);
  const ids = new Set();
  for (const record of state[key]) {
   validateRecord(type,record);
   const id = key === 'stores' ? record.storeId : record.id;
   if (ids.has(id)) throw new TypeError(`Duplicate ${key} ID`);
   ids.add(id);
  }
 }
 return state;
}
/** Convert the explicitly supported v0 backup envelope to v1. Does not write. */
export function migrateBackup(input) {
 if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Invalid backup');
 if (input.version !== 0 && input.version !== 1) throw new TypeError('Unsupported backup version');
 const migrated = structuredClone(input);
 if (migrated.version === 0) migrated.version = 1;
 return migrated;
}
/** Validate without opening a transaction, returning a detached preview. */
export function previewBackup(input) {
 let parsed;
 try { parsed = typeof input === 'string' ? JSON.parse(input) : input; } catch { throw new TypeError('Invalid backup JSON'); }
 const backup = migrateBackup(parsed);
 if (Object.keys(backup).sort().join(',') !== ['revision','shopperId','state','version'].sort().join(',')) throw new TypeError('Invalid backup fields');
 checkId(backup.shopperId);
 if (!Number.isSafeInteger(backup.revision) || backup.revision < 0) throw new TypeError('Invalid backup revision');
 validateState(backup.state);
 if (backup.shopperId !== backup.state.shopperId) throw new TypeError('Shopper mismatch');
 return backup;
}
export class StorageError extends Error { constructor(message, code, cause) { super(message,{cause}); this.name='StorageError'; this.code=code; } }
function failure(error) {
 if (error instanceof StorageError) return error;
 if (error?.name === 'QuotaExceededError') return new StorageError('Storage is full. Free space and try again.','QUOTA',error);
 return new StorageError('Local storage failed. Your previous data may still be available.','STORAGE',error);
}
function transactionDone(tx) { return new Promise((resolve,reject)=>{ tx.oncomplete=()=>resolve(); tx.onabort=()=>reject(failure(tx.error)); tx.onerror=()=>{}; }); }
function requestResult(req) { return new Promise((resolve,reject)=>{ req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(failure(req.error)); }); }
/**
 * Open a local IndexedDB repository. Options: `name` (default tapwise), `indexedDB`
 * (default globalThis.indexedDB). Each operation takes an explicit shopper ID.
 * `read(id)` => {state, revision}; `revision(id)` => integer;
 * `change(id, expectedRevision, nextState)` atomically replaces state;
 * `backup(id)` => detached v1 envelope; `preview(input)` validates without writing;
 * `restore(id, expectedRevision, input)` validates first and atomically replaces;
 * `erase(id, expectedRevision)` removes shopper data, preserving a revision tombstone.
 * Writes resolve to the new revision. Revision conflicts throw StorageError with
 * code CONFLICT: reload and retry. `close()` releases the connection. `deleteAll()`
 * closes this connection and deletes the database; other tabs must close too.
 * Pass `{onBlocked}` to be notified while deletion remains pending.
 *
 * Example: const repo = await openStore(); const {state, revision} = await repo.read('demo');
 * state.profile = profile; await repo.change('demo', revision, state);
 */
export async function openStore({name='tapwise', indexedDB=globalThis.indexedDB} = {}) {
 if (!indexedDB) throw new StorageError('IndexedDB is unavailable.','UNAVAILABLE');
 let db;
 try {
  const req = indexedDB.open(name,1);
  req.onupgradeneeded=()=>{ if (!req.result.objectStoreNames.contains('shoppers')) req.result.createObjectStore('shoppers',{keyPath:'shopperId'}); };
  db = await requestResult(req);
 } catch (error) { throw failure(error); }
 db.onversionchange=()=>db.close();
 async function read(id) {
  checkId(id);
  try {
   const tx=db.transaction('shoppers','readonly'), done=transactionDone(tx);
   const [row]=await Promise.all([requestResult(tx.objectStore('shoppers').get(id)),done]);
   if (row && (!Number.isSafeInteger(row.revision) || row.revision < 1)) throw new StorageError('Stored revision is invalid. Restore from a validated backup.','CORRUPT');
   if (!row || row.state === null) return {state:emptyState(id),revision:row?.revision ?? 0};
   validateState(row.state);
   return {state:structuredClone(row.state),revision:row.revision};
  } catch (e) { throw failure(e); }
 }
 async function write(id, expected, state) {
  checkId(id);
  if (!Number.isSafeInteger(expected) || expected < 0 || expected === Number.MAX_SAFE_INTEGER) throw new TypeError('Invalid expected revision');
  if (state !== null) { validateState(state); if (state.shopperId !== id) throw new TypeError('Shopper mismatch'); state=structuredClone(state); }
  return new Promise((resolve,reject)=>{
   let tx, conflict=false, corrupt=false;
   try {
    tx=db.transaction('shoppers','readwrite');
    const store=tx.objectStore('shoppers');
    const req=store.get(id);
    req.onsuccess=()=>{
     const row=req.result;
     if (row && (!Number.isSafeInteger(row.revision) || row.revision < 1 || row.revision === Number.MAX_SAFE_INTEGER)) { corrupt=true; tx.abort(); return; }
     const current=row?.revision ?? 0;
     if (current !== expected) { conflict=true; tx.abort(); return; }
     store.put({shopperId:id,revision:current+1,state});
    };
    tx.oncomplete=()=>resolve(expected+1);
    tx.onabort=()=>reject(conflict ? new StorageError('Data changed in another tab. Reload and retry.','CONFLICT') : corrupt ? new StorageError('Stored revision is invalid. Restore from a validated backup.','CORRUPT') : failure(tx.error));
    tx.onerror=()=>{};
   } catch (error) { try { tx?.abort(); } catch {} reject(failure(error)); }
  });
 }
 return {
  read, revision:async id=>(await read(id)).revision,
  change:(id,expected,state)=>write(id,expected,state),
  backup:async id=>{const {state,revision}=await read(id); return {version:1,shopperId:id,revision,state};},
  preview:previewBackup,
  restore:(id,expected,input)=>{ const backup=previewBackup(input); if (backup.shopperId !== id) throw new TypeError('Shopper mismatch'); return write(id,expected,backup.state); },
  erase:(id,expected)=>write(id,expected,null),
  close:()=>db.close(),
  deleteAll:({onBlocked=()=>{}}={})=>new Promise((resolve,reject)=>{ db.close(); const req=indexedDB.deleteDatabase(name); req.onsuccess=()=>resolve(); req.onerror=()=>reject(failure(req.error)); req.onblocked=()=>{ try { onBlocked(); } catch {} }; })
 };
}
