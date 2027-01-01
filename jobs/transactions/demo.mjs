// Synthetic-only demo. All paths must be outside the project.
import {privateFileStore} from '../../src/transaction-sync/private-store.mjs';
import {syncConnection, shopperSnapshot} from '../../src/transaction-sync/core.mjs';
import {open, realpath} from 'node:fs/promises';
import {dirname, resolve, relative} from 'node:path';
import {fileURLToPath} from 'node:url';
const [stateFile, exportFile, shopperId, cardId, postedDate] = process.argv.slice(2);
if (!stateFile || !exportFile || !shopperId || !cardId || !postedDate) throw new Error('Usage: demo.mjs PRIVATE_STATE PRIVATE_EXPORT SHOPPER_ID CARD_ID YYYY-MM-DD');
const root=await realpath(fileURLToPath(new URL('../..', import.meta.url)));
const parent=await realpath(dirname(resolve(exportFile)));
const rel=relative(root,parent);
if(rel==='' || (!rel.startsWith('../') && rel!=='..')) throw new Error('Export must be outside project');
const store = await privateFileStore(stateFile,root);
const provider = {async fetchPage() { return {added:[{transactionId:'demo-1',accountId:'demo-account',pending:false,postedDate,amountCents:2500,currency:'USD',merchantName:'Synthetic store'}],modified:[],removed:[],nextCursor:'demo-cursor',hasMore:false}; }};
const result = await syncConnection({store, provider, shopperId, connectionId:'demo-connection', mappings:[{shopperId,connectionId:'demo-connection',accountId:'demo-account',cardId}]});
if(result.status!=='ready') throw new Error('Synthetic sync failed');
const snapshot=shopperSnapshot(await store.read(),shopperId);
// Exclusive create prevents accidental overwrite and follows no existing symlink.
const out=await open(resolve(exportFile),'wx',0o600);
try {await out.writeFile(JSON.stringify(snapshot,null,2)+'\n'); await out.sync();} finally {await out.close();}
console.log('Synthetic snapshot exported');
