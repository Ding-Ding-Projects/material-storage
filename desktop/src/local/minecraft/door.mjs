// The front door of a server with a whitelist. Players on the list go straight through. Someone who
// is not on it proves their account to Mojang here and is turned away with a one-time code; typed on
// the approval page, that code puts exactly that account on the server's own whitelist.
import { createCipheriv, createHash, constants, generateKeyPairSync, privateDecrypt, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { createServer as createHttp } from 'node:http';
import { connect, createServer } from 'node:net';

const SESSION = 'https://sessionserver.mojang.com/session/minecraft/hasJoined';
const NAME = /^[A-Za-z0-9_]{3,16}$/;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // nothing that looks like something else
const LIFE = 10 * 60_000;
const OLDEST = 47; // Minecraft 1.8: older ones write these packets another way
const MOST_OPEN = 60;

/* Packets */

const varint = (n) => { const out = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b); } while (n); return Buffer.from(out); };
export function readVarint(b, at = 0) {
  let n = 0;
  for (let i = 0; i < 5; i++) { if (at + i >= b.length) return null; const x = b[at + i]; n |= (x & 0x7f) << (7 * i); if (!(x & 0x80)) return [n >>> 0, at + i + 1]; }
  throw new Error('bad number');
}
const withLength = (b) => Buffer.concat([varint(b.length), b]);
const text = (s) => withLength(Buffer.from(s, 'utf8'));
export const packet = (id, ...parts) => withLength(Buffer.concat([varint(id), ...parts]));
const readText = (b, at, most) => { const [n, from] = readVarint(b, at) ?? [Infinity]; if (n > most * 4 || from + n > b.length) throw new Error('bad text'); return [b.toString('utf8', from, from + n), from + n]; };
const readBytes = (b, at) => { const [n, from] = readVarint(b, at) ?? [Infinity]; if (n > 1024 || from + n > b.length) throw new Error('bad bytes'); return [b.subarray(from, from + n), from + n]; };

/** AES in the mode the game uses. Electron's own library has no name for it, so it is built from single blocks. */
export function cfb8(key, data) {
  const out = Buffer.alloc(data.length);
  let iv = Buffer.from(key);
  for (let i = 0; i < data.length; i++) {
    const c = createCipheriv('aes-128-ecb', key, null).setAutoPadding(false);
    out[i] = data[i] ^ c.update(iv)[0];
    iv = Buffer.concat([iv.subarray(1), out.subarray(i, i + 1)]);
  }
  return out;
}
/** The game writes this sum as a signed number. */
export function serverHash(...parts) {
  const h = createHash('sha1');
  for (const p of parts) h.update(p);
  let n = BigInt(`0x${h.digest('hex')}`);
  if (n >= 1n << 159n) n -= 1n << 160n;
  return n.toString(16);
}
function unlock(privateKey, data) {
  // Taken apart by hand: the usual way is switched off in some builds of the library.
  const b = privateDecrypt({ key: privateKey, padding: constants.RSA_NO_PADDING }, data);
  const end = b.indexOf(0, 2);
  if (b[0] !== 0 || b[1] !== 2 || end < 10) throw new Error('bad key');
  return b.subarray(end + 1);
}

/* Codes: kept only as sums, one for each account, gone when used, late or withdrawn. */

export function createCodes({ now = Date.now } = {}) {
  const live = new Map(); // account id -> { sum, until, profile }
  const given = new Map(); // account id -> times
  const tried = new Map(); // address -> times
  const recent = (map, key, most) => {
    const t = (map.get(key) ?? []).filter((x) => x > now() - LIFE);
    if (t.length >= most) { map.set(key, t); return false; }
    t.push(now()); map.set(key, t);
    if (map.size > 5000) map.delete(map.keys().next().value);
    return true;
  };
  const sum = (code) => createHash('sha256').update(code).digest();
  return {
    give(profile) {
      if (!recent(given, profile.id, 5)) return null;
      const code = Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
      live.set(profile.id, { sum: sum(code), until: now() + LIFE, profile });
      return { code: `${code.slice(0, 4)}-${code.slice(4)}`, minutes: LIFE / 60_000 };
    },
    /** `address` is null for visitors who all seem to come from one place; the limit for everyone still counts.
     *  Takes the code out before anything else happens, so two at once cannot both use it. */
    take(typed, address) {
      if ((address !== null && !recent(tried, address, 10)) || !recent(tried, '', 200)) return { why: 'slow' };
      const code = String(typed ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const s = sum(code);
      for (const [id, c] of live) {
        if (c.until < now()) { live.delete(id); continue; }
        if (timingSafeEqual(c.sum, s)) { live.delete(id); return { profile: c.profile }; }
      }
      return { why: 'wrong' };
    },
    forget: () => live.clear(),
    count: () => { for (const [id, c] of live) if (c.until < now()) live.delete(id); return live.size; },
  };
}

/* The door */

const dashed = (id) => id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

/**
 * `lists()` gives the server's own { allowed, ops, banned } as { name, uuid }; `approve(profile)` adds one and says
 * whether the server's file really holds it now. `port` is the server's own port on this computer.
 */
export function createDoor({ port, host = '127.0.0.1', lists, approve, name, fetcher = fetch, codes = createCodes(), note = () => {}, wait = 30_000, shared = '' }) {
  const keys = generateKeyPairSync('rsa', { modulusLength: 1024, publicKeyEncoding: { type: 'spki', format: 'der' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const open = new Set();
  const same = (p, who) => p.name?.toLowerCase() === who.name.toLowerCase();

  function onward(client, before) {
    const server = connect(port, host);
    open.add(server);
    server.on('close', () => { open.delete(server); client.destroy(); }).on('error', () => client.destroy());
    client.on('close', () => server.destroy());
    client.setTimeout(0);
    server.write(before);
    client.pipe(server); server.pipe(client);
  }

  const game = createServer((client) => {
    if (open.size > MOST_OPEN * 4) { client.destroy(); return; }
    open.add(client);
    client.on('close', () => open.delete(client)).on('error', () => client.destroy());
    client.setTimeout(wait, () => client.destroy());
    let all = Buffer.alloc(0); // everything so far, so the real server can hear it from the start
    let at = 0;
    let step = 'hello';
    let protocol = 0, who = '', secret, busy = false;
    const token = randomBytes(4);
    const turnAway = (words) => {
      const p = packet(0, text(JSON.stringify({ text: words })));
      client.end(secret ? cfb8(secret, p) : p);
    };
    const hear = async (body) => {
      const [id, from] = readVarint(body);
      if (step === 'hello') {
        if (id !== 0) throw new Error('not a greeting');
        const [version, a] = readVarint(body, from);
        const [, b] = readText(body, a, 255);
        const [next] = readVarint(body, b + 2);
        protocol = version;
        if (next === 1) { step = 'through'; return; }
        step = 'name';
      } else if (step === 'name') {
        if (id !== 0) throw new Error('no name');
        [who] = readText(body, from, 16);
        if (!NAME.test(who)) throw new Error('bad name');
        const l = await lists();
        // The list, the operators and the bans are the server's to judge, with its own check of the account.
        if ([...l.allowed, ...l.ops, ...l.banned].some((p) => same(p, { name: who }))) { step = 'through'; return; }
        if (protocol < OLDEST) { turnAway('You are not on the whitelist of this server. Your version is too old to get a code.'); return; }
        step = 'proof';
        client.write(packet(1, text(''), withLength(keys.publicKey), withLength(token), ...(protocol >= 766 ? [Buffer.from([1])] : [])));
      } else if (step === 'proof') {
        if (id !== 1) throw new Error('no proof');
        step = 'done';
        const [locked, a] = readBytes(body, from);
        const key = unlock(keys.privateKey, locked);
        if (key.length !== 16) throw new Error('bad key');
        // 1.19 to 1.19.2 may sign the token instead. Mojang's answer below is the proof either way.
        const plain = protocol === 759 || protocol === 760 ? body[a] === 1 && a + 1 : a;
        if (plain !== false && !unlock(keys.privateKey, readBytes(body, plain)[0]).equals(token)) throw new Error('bad token');
        secret = key;
        let profile;
        try {
          const r = await fetcher(`${SESSION}?username=${encodeURIComponent(who)}&serverId=${serverHash('', key, keys.publicKey)}`, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
          if (r.status === 200) profile = await r.json();
        } catch { turnAway('Mojang could not be asked about your account. Try again in a minute.'); return; }
        if (!/^[0-9a-f]{32}$/.test(profile?.id ?? '') || !NAME.test(profile.name ?? '') || !same(profile, { name: who })) { turnAway('Your account could not be verified.'); return; }
        const code = codes.give({ id: dashed(profile.id), name: profile.name });
        note({ what: code ? 'code' : 'slow', name: profile.name });
        turnAway(code ? `You are not on the whitelist of this server.\n\nYour code: ${code.code}\n\nIt works once, for the next ${code.minutes} minutes.\nType it on the approval page you were given, then join again.` : 'You asked for too many codes. Try again in ten minutes.');
      }
    };
    const more = async () => {
      if (busy) return;
      busy = true;
      try {
        for (;;) {
          const [n, from] = readVarint(all, at) ?? [];
          if (n > 4096) throw new Error('too long');
          if (from === undefined || from + n > all.length) break;
          await hear(all.subarray(from, from + n));
          at = from + n;
          if (step === 'through') { client.off('data', data); onward(client, all); return; }
          if (step === 'done') return;
        }
      } catch { client.destroy(); } finally { busy = false; }
    };
    const data = (chunk) => { all = Buffer.concat([all, chunk]); if (all.length > 16_384) client.destroy(); else void more(); };
    client.on('data', data);
  });

  const page = createHttp((req, res) => {
    const send = (status, body, type = 'text/html; charset=utf-8') => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'" });
      res.end(body);
    };
    const path = String(req.url).split('?')[0];
    if (path !== '/') return send(404, visitorPage(name(), 'There is nothing here.'));
    if (req.method === 'GET') return send(200, visitorPage(name()));
    if (req.method !== 'POST') return send(405, visitorPage(name()));
    let body = '';
    req.setEncoding('utf8').on('data', (d) => { body += d; if (body.length > 1000) req.destroy(); });
    return req.on('end', async () => {
      // A tunnel on this computer says who is behind it. Nobody else is believed.
      const near = /^(::ffff:)?127\.|^::1$/.test(req.socket.remoteAddress ?? '');
      const passed = shared && String(req.socket.remoteAddress ?? '').replace(/^::ffff:/, '') === shared;
      const address = passed ? null : (near && String(req.headers['cf-connecting-ip'] ?? '')) || req.socket.remoteAddress || 'unknown';
      const r = codes.take(new URLSearchParams(body).get('code'), address);
      if (r.why === 'slow') return send(429, visitorPage(name(), 'Too many tries. Wait ten minutes.'));
      if (r.why) return send(400, visitorPage(name(), 'That code is not right, or it is too late for it. Join the server again for a new one.'));
      try {
        const l = await lists();
        const id = r.profile.id.toLowerCase();
        const is = (p) => p.uuid?.toLowerCase() === id || same(p, r.profile);
        // Looked at again now: things may have changed since the code was given.
        if ([...l.banned, ...l.ops].some(is) || l.allowed.some((p) => same(p, r.profile) && p.uuid?.toLowerCase() !== id)) { note({ what: 'refused', name: r.profile.name, id }); return send(403, visitorPage(name(), 'This account cannot be approved here. Ask the person who runs the server.')); }
        const done = await approve(r.profile);
        note({ what: done ? 'approved' : 'failed', name: r.profile.name, id });
        return done ? send(200, visitorPage(name(), `${r.profile.name} is on the whitelist now. Join the server again.`, true)) : send(503, visitorPage(name(), 'The server did not confirm it. Ask the person who runs the server.'));
      } catch { note({ what: 'failed', name: r.profile.name }); return send(503, visitorPage(name(), 'The server is not running now. Try again when it is.')); }
    });
  });
  page.requestTimeout = 15_000;
  page.on('connection', (s) => { open.add(s); s.on('close', () => open.delete(s)); });

  const listen = (server, p) => new Promise((done, fail) => { server.once('error', fail); server.listen(p, () => { server.off('error', fail); server.on('error', () => {}); done(server.address().port); }); });
  return {
    codes,
    async start(gamePort, pagePort) {
      const a = await listen(game, gamePort);
      try { return { game: a, page: await listen(page, pagePort) }; } catch (e) { game.close(); throw e; }
    },
    async stop() { codes.forget(); for (const s of open) s.destroy(); await Promise.all([game, page].map((s) => new Promise((d) => (s.listening ? s.close(d) : d())))); },
  };
}

const safe = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
function visitorPage(name, said = '', good = false) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safe(name)}</title>
<style>:root{color-scheme:light dark;--bg:#fff8f0;--card:#fff;--ink:#221a10;--soft:#6b5d4b;--main:#7a5900;--on:#fff}@media(prefers-color-scheme:dark){:root{--bg:#17130c;--card:#241f17;--ink:#ede1d3;--soft:#cfc3b2;--main:#f5bf48;--on:#402d00}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}main{width:min(420px,100%);padding:28px;border-radius:28px;background:var(--card);box-shadow:0 2px 14px #0002}h1{margin:0 0 6px;font-size:1.5rem}p{margin:0 0 16px;color:var(--soft)}p.said{padding:12px 16px;border-radius:16px;background:color-mix(in srgb,var(--main) 16%,transparent);color:var(--ink)}
label{display:block;margin-bottom:6px;font-weight:600}input{width:100%;padding:14px 16px;border:2px solid var(--soft);border-radius:14px;background:none;color:inherit;font:600 1.4rem ui-monospace,monospace;letter-spacing:.12em;text-transform:uppercase}input:focus{outline:0;border-color:var(--main)}button{margin-top:16px;width:100%;min-height:52px;border:0;border-radius:999px;background:var(--main);color:var(--on);font:600 1rem system-ui,sans-serif;cursor:pointer}</style>
<main><h1>${safe(name)}</h1>${said ? `<p class="said" role="status">${safe(said)}</p>` : ''}${good ? '' : `<p>Join the server once. The message that turns you away holds a code.</p><form method="post" action="/"><label for="c">Your code</label><input id="c" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" placeholder="ABCD-EFGH" required autofocus><button>Put me on the whitelist</button></form>`}</main></html>`;
}
