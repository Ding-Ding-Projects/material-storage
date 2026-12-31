// Runs the approval door inside a container. What only the app can do, reading the server's lists and
// putting someone on the whitelist, is asked for in lines on the way out and answered in lines on the way in.
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createDoor } from './door.mjs';

const { MC_HOST = 'host.docker.internal', MC_PORT, DOOR_PORT, PAGE_PORT, SERVER_NAME } = process.env;
const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
let n = 0;
const waiting = new Map();
const ask = (what, more) => new Promise((ok, no) => {
  const id = ++n, late = setTimeout(() => { waiting.delete(id); no(new Error('late')); }, 20_000);
  waiting.set(id, (m) => { clearTimeout(late); waiting.delete(id); if (m.error) no(new Error(m.error)); else ok(m.value); });
  say({ ask: what, id, ...more });
});
/** The address every visitor seems to have when Docker passes them on. They cannot be told apart by it. */
const gateway = () => { try { const x = readFileSync('/proc/net/route', 'utf8').split('\n').map((l) => l.split('\t')).find((c) => c[1] === '00000000')?.[2]; return x ? x.match(/../g).reverse().map((h) => parseInt(h, 16)).join('.') : ''; } catch { return ''; } };

const door = createDoor({ port: Number(MC_PORT), host: MC_HOST, name: () => SERVER_NAME, lists: () => ask('lists'), approve: (who) => ask('approve', { who }), note: (note) => say({ note }), shared: gateway() });
let told = -1;
const count = () => { const c = door.codes.count(); if (c !== told) say({ codes: told = c }); };
setInterval(count, 1000);
const end = async () => { await door.stop(); process.exit(0); };
createInterface({ input: process.stdin }).on('line', (l) => {
  let m; try { m = JSON.parse(l); } catch { return; }
  if (m.forget) { door.codes.forget(); count(); } else waiting.get(m.id)?.(m);
}).on('close', end); // the app has gone
process.on('SIGTERM', end);
door.start(Number(DOOR_PORT), Number(PAGE_PORT)).then((at) => say({ at }), (e) => { say({ failed: e.message }); process.exit(1); });
