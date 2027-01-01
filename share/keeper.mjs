// What runs in the container of one share: the door for visitors, the tunnel that leads to it, and a clock. When the
// time is over it leaves, and the container and all it held go with it, also when the app that began it is long gone.
// Only this container can reach the second door, which is for the person who shares: docker exec … wget 127.0.0.1:8090.
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { createShareServer } from './server.mjs';
import { folderStore } from './store.mjs';

const DATA = process.env.SHARE_DATA ?? '/data', DOOR = Number(process.env.SHARE_DOOR ?? 8080), BACK = Number(process.env.SHARE_BACK ?? 8090), TUNNEL = process.env.SHARE_TUNNEL ?? 'cloudflared', PARTS = join(DATA, 'parts'), page = readFileSync(new URL('./share.html', import.meta.url), 'utf8');
mkdirSync(PARTS, { recursive: true }); const born = Date.now(), read = (f) => { try { return JSON.parse(readFileSync(join(DATA, f), 'utf8')); } catch { return undefined; } }, write = (f, o) => { writeFileSync(join(DATA, `${f}.new`), JSON.stringify(o)); renameSync(join(DATA, `${f}.new`), join(DATA, f)); };
const log = (...x) => console.log(new Date().toISOString(), ...x); process.on('uncaughtException', (e) => log('went on after:', e?.stack ?? e)); process.on('unhandledRejection', (e) => log('went on after:', e?.stack ?? e));
let share, url, trouble, line, lies = 0, leaving = false, end = born + Number(process.env.SHARE_SECONDS ?? 21_600) * 1000;
const leave = (why) => { if (leaving) return; leaving = true; log('closing:', why); line?.kill(); setTimeout(() => process.exit(0), 300); };
const clock = setInterval(() => { if (!share && Date.now() > end) leave('the time is over'); }, 1000); for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { clearInterval(clock); if (share) void share.stop(); leave('stopped'); });

/** The free tunnel gives a new address each time it starts, so when it breaks for good the address changes. */
function tunnel(turn = 0) {
  if (TUNNEL === 'none') { url = `http://127.0.0.1:${DOOR}`; return; } let said = '';
  line = spawn(TUNNEL, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${DOOR}`], { stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: '/tmp', TUNNEL_LOGLEVEL: 'info' } });
  const hear = (c) => { said = (said + c).slice(-20_000); const m = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/.exec(said); if (m && url !== m[0]) { url = m[0]; trouble = undefined; turn = 0; log('open at', url); } }; line.stdout.on('data', hear); line.stderr.on('data', hear);
  line.on('error', (e) => { trouble = `The tunnel could not start: ${e.message}`; }); line.on('close', (code) => { if (leaving) return; url = undefined; trouble = `The tunnel closed (${code}). ${said.split('\n').filter((l) => /ERR|error|failed/i.test(l)).at(-1)?.slice(0, 300) ?? ''}`; log(trouble); setTimeout(() => tunnel(turn + 1), Math.min(60_000, 2000 * 2 ** turn)); });
}
async function begin(o) {
  if (share) return; const sizes = new Map(readdirSync(PARTS).filter((f) => f.endsWith('.bin')).map((f) => [f.slice(0, -4), statSync(join(PARTS, f)).size])), far = new Map(Object.entries(read('far.json') ?? {})), saved = read('saved.json'); lies = [...sizes.values()].reduce((a, b) => a + b, 0); if (!sizes.has(o.list) && !far.has(o.list)) throw new Error('The list of the files is not here.');
  share = createShareServer({ page, list: o.list, until: end, have: (n) => sizes.get(n), read: (n, a, b) => createReadStream(join(PARTS, `${n}.bin`), { start: a, end: b - 1 }), far, store: far.size ? folderStore(join(DATA, 'orders'), Math.min(Math.max(o.most ?? 20e9, o.ahead === false ? 0 : [...far.values()].reduce((n, f) => n + f.size, 0) * 1.01), room() * 0.8)) : undefined, saved, save: (x) => write('saved.json', x), speed: o.speed ?? 0, cooks: o.cooks ?? 3, ahead: o.ahead !== false, onEnd: () => leave('the time is over') });
  await share.listen(DOOR, '127.0.0.1'); clearInterval(clock);
  // Packed first: nobody gets an address before everything lies here, unless there is no room for all of it.
  if (o.ahead !== false && far.size) for (let a; !leaving && (a = share.status().ahead) && a.on && a.fits && a.done < a.total;) await new Promise((ok) => setTimeout(ok, 500));
  if (!leaving) tunnel();
}
const room = () => { const s = statfsSync(DATA); return s.bavail * s.bsize; };
const DO = {
  status: () => ({ born, now: Date.now(), until: share?.until ?? end, url, trouble, open: !!share, room: room(), lies, parts: readdirSync(PARTS).filter((f) => f.endsWith('.bin')).length, memory: process.memoryUsage().rss, cores: availableParallelism(), ...(share ? share.status() : {}) }),
  async begin(o) { void begin(o).catch((e) => { trouble = e.message; log(e); }); for (let i = 0; i < 50 && !share && !trouble; i++) await new Promise((ok) => setTimeout(ok, 100)); if (!share) throw new Error(trouble ?? 'It did not start.'); return DO.status(); }, extend: ({ seconds }) => { const t = Date.now() + seconds * 1000; if (share && !share.extend(t)) throw new Error('That share is over.'); end = t; return DO.status(); },
  answer: ({ number, seconds }) => { if (!share?.answer(number, seconds ? Date.now() + seconds * 1000 : null)) throw new Error('That question is not here any more.'); return DO.status(); }, allow: ({ mark }) => { share?.allow(mark); return DO.status(); }, limit: (o) => { share?.limit(o); return DO.status(); }, stop: async () => { setTimeout(() => { void share?.stop(); leave('stopped by hand'); }, 50); return {}; },
};
createServer(async (req, res) => { try { let b = ''; for await (const c of req) b += c; const f = DO[req.url.slice(1)]; if (!f || (req.method !== 'POST' && req.url !== '/status')) throw new Error('No.'); const o = JSON.stringify(await f(b ? JSON.parse(b) : {})); res.end(o); } catch (e) { res.end(JSON.stringify({ error: e.message })); } }).listen(BACK, '127.0.0.1', () => log('waiting for the parts'));
if (existsSync(join(DATA, 'begin.json'))) void begin(read('begin.json'));
