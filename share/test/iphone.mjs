// The shared page in Safari itself, on a pretend iPhone (needs a Mac with Xcode): node share/test/iphone.mjs
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { buildPage } from '../build.mjs';
import { openHere } from '../shops/here.mjs';

const run = promisify(execFile), sim = async (...a) => (await run('xcrun', ['simctl', ...a], { timeout: 300_000, maxBuffer: 1 << 26 })).stdout, sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)), said = [];
// Safari gives a page its own folder, among other things, only over https, as every real link has it. So there is a certificate here that only this pretend iPhone trusts.
const dir = mkdtempSync(join(tmpdir(), 'cert-')), f = (n) => join(dir, n), ssl = (...a) => execFileSync('openssl', a, { stdio: 'ignore' });
writeFileSync(f('ca.cnf'), '[req]\ndistinguished_name=d\nx509_extensions=v\nprompt=no\n[d]\nCN=Shared page test\n[v]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\nsubjectKeyIdentifier=hash\n'); writeFileSync(f('leaf.cnf'), 'subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n');
ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-config', f('ca.cnf'), '-keyout', f('ca.key'), '-out', f('ca.pem')); ssl('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=localhost', '-keyout', f('leaf.key'), '-out', f('leaf.csr')); ssl('x509', '-req', '-sha256', '-days', '30', '-in', f('leaf.csr'), '-CA', f('ca.pem'), '-CAkey', f('ca.key'), '-CAcreateserial', '-extfile', f('leaf.cnf'), '-out', f('leaf.pem'));
let to = 0; const front = createServer({ key: readFileSync(f('leaf.key')), cert: readFileSync(f('leaf.pem')) }, async (q, r) => {
  if (q.url === '/__say') { let b = ''; for await (const c of q) b += c; said.push(b); console.log('TRY', at(), b.slice(0, 600)); r.end(); return; }
  const x = request({ host: '127.0.0.1', port: to, path: q.url, method: q.method, headers: q.headers }, (a) => { r.writeHead(a.statusCode, a.headers); a.pipe(r); }); x.on('error', () => r.destroy()); r.on('close', () => x.destroy()); q.pipe(x);
}); await new Promise((ok) => front.listen(0, ok)); const door = front.address().port;
// Goes through the page by itself, because nobody can press on a pretend iPhone from here.
const drive = `;(async()=>{const say=(x)=>fetch('/__say',{method:'POST',body:x}),wait=async(f,ms=60000)=>{const e=Date.now()+ms;while(Date.now()<e){if(await f())return true;await new Promise((r)=>setTimeout(r,150))}throw new Error('waited in vain for '+f)},press=(s)=>{const e=document.querySelector(s);if(!e)throw new Error('no '+s);e.click()},rest=(ms)=>new Promise((r)=>setTimeout(r,ms));
addEventListener('error',(e)=>say('error '+e.message));addEventListener('unhandledrejection',(e)=>say('error '+(e.reason?.message??e.reason)));
try{const p=()=>globalThis.__page;await wait(()=>p()?.phase==='menu');await rest(1500);if(p().order)return; // opened a second time, because the pretend iPhone was slow to answer
const wide=(n)=>{if(document.documentElement.scrollWidth>innerWidth+1)say('error '+n+' is wider than the screen: '+document.documentElement.scrollWidth+' > '+innerWidth)};wide('the menu');await say('SHOT menu');await rest(2500);
p().bag=new Set(p().files.keys());dispatchEvent(new Event('resize'));await rest(500);press('.dock .g');await rest(600);wide('the bag');await say('SHOT bag');await rest(2500);press('.dock .g');await rest(300);press('.dock .btn.p');await wait(()=>p().order?.cooked,120000);await rest(500);wide('the order');
if(p().order.total>5e8){const e=await navigator.storage?.estimate?.();await wait(()=>p().save?.done>3e7||p().order.ready);if(!p().order.trouble){await say('SHOT kitchen');await rest(2500)}const t=Date.now();await wait(()=>!p().save,600000);await say('large: '+JSON.stringify({GB:(p().order.bag?.size??0)/1e9,trouble:p().order.trouble,damaged:p().order.damaged,seconds:Math.round((Date.now()-t)/1000),keeps:p().keeps,room:Math.round((e?.quota??0)/1e9)}))}
else{await wait(()=>p().order.ready,120000);await say('small: '+JSON.stringify({secure:isSecureContext,bytes:p().order.bag.size,name:p().order.bag.name,trouble:p().order.trouble,keeps:p().keeps,mended:p().order.bag.mended,send:!!document.querySelector('.good .btn.o')}));
[...document.querySelectorAll('.way')][1].click();await rest(300);wide('the ways to take it');press('.good .btn.p');await wait(()=>!p().save&&(p().order.bag||p().order.trouble),120000);await say('disk: '+JSON.stringify({bytes:p().order.bag?.size,name:p().order.bag?.name,trouble:p().order.trouble}));if(!p().order.bag)throw new Error('no disk');await say('SHOT disk');await rest(2500)}
await rest(400);scrollTo(0,0);await say('SHOT ready');await rest(2500);press('.said .lnk');await rest(1200);wide('what Grandma knows');await say('SHOT grandma');await rest(2500);await say('DONE')}catch(e){const p=globalThis.__page;await say('error '+e.message+' '+JSON.stringify({secure:isSecureContext,phase:p?.phase,order:p?.order&&{view:p.order.view,cooked:p.order.cooked,trouble:p.order.trouble},save:p?.save?.phase,note:p?.note,granny:p?.granny}));await say('SHOT stuck');await rest(1500);await say('DONE')}})();`;
const t0 = Date.now(), at = () => `${Math.round((Date.now() - t0) / 1000)}s`, snap = async (n) => { const f = `/tmp/${n}.jpg`; try { await sim('io', id, 'screenshot', '--type=jpeg', f); await run('sips', ['-Z', '1100', '-s', 'formatOptions', '40', f]); console.log(`PICTURE safari-${n} ${readFileSync(f).toString('base64')}`); } catch (e) { console.log('TRY no picture:', e.message.slice(0, 100)); } };
const page = await buildPage({ extra: drive }), id = /iPhone 1[5-9][^(]*\(([0-9A-F-]{36})\)/.exec(await sim('list', 'devices', 'available'))?.[1]; if (!id) throw new Error('No pretend iPhone here.'); try { await sim('boot', id); } catch { /* it runs */ } await sim('bootstatus', id, '-b'); await sim('keychain', id, 'add-root-cert', f('ca.pem')); console.log('TRY', at(), 'the pretend iPhone is up'); let bad = 0;
for (const [which, big] of [['family'], ['banquet', 0.3e9]]) {
  const s = await openHere(which, { page, big }); said.length = 0; let n = 0; console.log('TRY', at(), `${which} in Safari`); to = s.port; for (let i = 0; i < 4 && !said.length; i++) try { await sim('openurl', id, s.link.replace(/^http:\/\/localhost:\d+/, `https://localhost:${door}`)); break; } catch { console.log('TRY', at(), 'the pretend iPhone was too busy to open it'); await sleep(15_000); }
  for (let i = 0; i < 450 && !said.includes('DONE'); i++) { await sleep(400); while (n < said.length) { const x = said[n++]; if (x.startsWith('error')) bad++; if (x.startsWith('SHOT')) await snap(`${which}-${x.slice(5)}`); } if (i === 60 && !said.length) await snap(`${which}-quiet`); }
  if (!said.includes('DONE')) { bad++; console.log('TRY', at(), 'it never came to the end'); await snap(`${which}-stuck`); } await s.server.stop();
}
process.exit(bad ? 1 : 0);
