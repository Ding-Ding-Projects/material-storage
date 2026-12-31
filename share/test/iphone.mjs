// The shared page in Safari itself, on a pretend iPhone (needs a Mac with Xcode): node share/test/iphone.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { buildPage } from '../build.mjs';
import { openHere } from '../shops/here.mjs';

const sim = (...a) => execFileSync('xcrun', ['simctl', ...a], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000 }).toString(), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)), said = [], ears = createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; if (b) { said.push(b); console.log('TRY', at(), b.slice(0, 600)); } r.writeHead(200, { 'access-control-allow-origin': '*' }); r.end(); }); await new Promise((ok) => ears.listen(0, ok)); const door = ears.address().port;
// Goes through the page by itself, because nobody can press on a pretend iPhone from here.
const drive = `;(async()=>{const say=(x)=>fetch('http://localhost:${door}/',{method:'POST',body:x}),wait=async(f,ms=60000)=>{const e=Date.now()+ms;while(Date.now()<e){if(await f())return true;await new Promise((r)=>setTimeout(r,150))}throw new Error('waited in vain for '+f)},press=(s)=>{const e=document.querySelector(s);if(!e)throw new Error('no '+s);e.click()},rest=(ms)=>new Promise((r)=>setTimeout(r,ms));
addEventListener('error',(e)=>say('error '+e.message));addEventListener('unhandledrejection',(e)=>say('error '+(e.reason?.message??e.reason)));
try{const p=()=>globalThis.__page;await wait(()=>p()?.phase==='menu');await rest(1500);const wide=(n)=>{if(document.documentElement.scrollWidth>innerWidth+1)say('error '+n+' is wider than the screen: '+document.documentElement.scrollWidth+' > '+innerWidth)};wide('the menu');await say('SHOT menu');await rest(2500);
p().bag=new Set(p().files.keys());dispatchEvent(new Event('resize'));await rest(500);press('.dock .g');await rest(600);wide('the bag');await say('SHOT bag');await rest(2500);press('.dock .g');await rest(300);press('.dock .btn.p');await wait(()=>p().order?.ready);await rest(500);wide('the order');
if(p().order.total>5e8||!p().order.bag){const e=await navigator.storage?.estimate?.();const b=[...document.querySelectorAll('.good .btn.p')][0];b.click();await wait(()=>p().save?.done>3e7||p().order.trouble);if(!p().order.trouble){await say('SHOT kitchen');await rest(2500)}const t=Date.now();await wait(()=>!p().save,600000);await say('large: '+JSON.stringify({GB:(p().order.bag?.size??0)/1e9,trouble:p().order.trouble,damaged:p().order.damaged,seconds:Math.round((Date.now()-t)/1000),keeps:p().keeps,room:Math.round((e?.quota??0)/1e9)}))}
else await say('small: '+JSON.stringify({bytes:p().order.bag.size,name:p().order.bag.name,trouble:p().order.trouble,keeps:p().keeps,mended:p().order.bag.mended,send:!!document.querySelector('.good .btn.o')}));
await rest(400);scrollTo(0,0);await say('SHOT ready');await rest(2500);press('.said .lnk');await rest(1200);wide('what Grandma knows');await say('SHOT grandma');await rest(2500);await say('DONE')}catch(e){await say('error '+e.message+' '+document.body.innerText.slice(0,200));await say('DONE')}})();`;
const t0 = Date.now(), at = () => `${Math.round((Date.now() - t0) / 1000)}s`, snap = (n) => { const f = `/tmp/${n}.jpg`; try { sim('io', id, 'screenshot', '--type=jpeg', f); execFileSync('sips', ['-Z', '1100', '-s', 'formatOptions', '40', f]); console.log(`PICTURE safari-${n} ${readFileSync(f).toString('base64')}`); } catch (e) { console.log('TRY no picture:', e.message.slice(0, 100)); } };
const page = await buildPage({ extra: drive }), id = /iPhone 1[5-9][^(]*\(([0-9A-F-]{36})\)/.exec(sim('list', 'devices', 'available'))?.[1]; if (!id) throw new Error('No pretend iPhone here.'); try { sim('boot', id); } catch { /* it runs */ } sim('bootstatus', id, '-b'); console.log('TRY', at(), 'the pretend iPhone is up'); let bad = 0;
for (const [which, big] of [['family'], ['banquet', 0.3e9]]) {
  const s = await openHere(which, { page, big }); said.length = 0; let n = 0; console.log('TRY', at(), `${which} in Safari`); sim('openurl', id, s.link);
  for (let i = 0; i < 450 && !said.includes('DONE'); i++) { await sleep(400); while (n < said.length) { const x = said[n++]; if (x.startsWith('error')) bad++; if (x.startsWith('SHOT')) snap(`${which}-${x.slice(5)}`); } if (i === 60 && !said.length) snap(`${which}-quiet`); }
  if (!said.includes('DONE')) { bad++; console.log('TRY', at(), 'it never came to the end'); snap(`${which}-stuck`); } await s.server.stop();
}
process.exit(bad ? 1 : 0);
