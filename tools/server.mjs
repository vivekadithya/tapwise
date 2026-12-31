import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
const mime = {'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json','.md':'text/plain; charset=utf-8'};
export async function serve(root, port = 0) {
 const base = resolve(root);
 const server = createServer(async (req,res) => { try {
  const relative = decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const path = resolve(base,'.'+(relative==='/'?'/index.html':relative));
  if (path !== base && !path.startsWith(base+sep)) throw new Error('outside root');
  const bytes = await readFile(path); res.writeHead(200,{'content-type':mime[extname(path)] || 'application/octet-stream','cache-control':'no-store'}); res.end(bytes);
 } catch { res.writeHead(404); res.end('Not found'); } });
 await new Promise((ok,fail)=>{ server.once('error',fail); server.listen(port,'127.0.0.1',ok); });
 return {url:`http://127.0.0.1:${server.address().port}`, close:()=>new Promise((ok,fail)=>server.close(e=>e?fail(e):ok()))};
}
if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) { const server = await serve(process.argv[2] || '.', Number(process.env.PORT || 0)); console.log(server.url); }
