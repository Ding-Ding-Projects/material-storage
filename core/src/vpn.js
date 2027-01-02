// The app's own transfers through a VPN, with the connection file the person's VPN gave them.
//
// A file is never trusted: only options that are known go on, and lines that would run a program, load a
// plugin or read another file are left out and named. The small program that connects (vpn/) checks it all
// once more. The files lie in the locked record of the account, like the sign-ins of the storage places.
import { PlaceError } from './places/memory.js';
import { newId } from './keys.js';

const words = (s) => new Set(s.split(' '));
const KEEP = words('client dev dev-type proto remote port rport remote-random remote-random-hostname tun-mtu mssfix comp-lzo compress cipher auth key-direction verify-x509-name remote-cert-tls remote-cert-eku remote-cert-ku ns-cert-type tls-version-min tls-cipher tls-ciphersuites tls-groups tls-cert-profile auth-user-pass reneg-sec hand-window tran-window server-poll-timeout dhcp-option');
// Harmless and without a meaning here, so nobody is told about them.
const QUIET = words('pull tls-client nobind float persist-key persist-tun resolv-retry tun-mtu-extra link-mtu udp-mtu ping ping-restart ping-exit ping-timer-rem keepalive reneg-bytes reneg-pkts auth-nocache auth-retry verb mute mute-replay-warnings fast-io data-ciphers ncp-ciphers data-ciphers-fallback ncp-disable tls-version-max sndbuf rcvbuf socket-flags tcp-nodelay txqueuelen explicit-exit-notify connect-retry connect-retry-max connect-timeout redirect-gateway redirect-private route route-ipv6 route-gateway route-delay route-method route-metric route-nopull max-routes block-outside-dns block-ipv6 register-dns ip-win32 topology replay-window mtu-disc push-peer-info allow-compression disable-dco disable-occ ecdh-curve tun-ipv6 allow-recursive-routing suppress-timestamps lport windows-driver pull-filter setenv');
const INSIDE = words('ca cert key extra-certs tls-auth tls-crypt tls-crypt-v2 peer-fingerprint');
const MOST = 256 << 10;
const no = (why) => ({ ok: false, why });

function openvpn(text) {
  const lines = text.split(/\r\n|\r|\n/), out = [], left = []; let server = '', proto = 'UDP', port = '1194', user = false, ca = false, group = false;
  const leave = (n) => { if (!left.includes(n)) left.push(n); };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim(); if (!l || l[0] === '#' || l[0] === ';') continue;
    if (/^<\/?connection>$/.test(l)) { group = l[1] !== '/'; out.push(l); continue; }
    const tag = /^<([\w-]+)>$/.exec(l)?.[1];
    if (tag) {
      const end = lines.findIndex((x, k) => k > i && x.trim() === `</${tag}>`); if (end < 0) return no('A part of the file never ends. Download it again.');
      if (INSIDE.has(tag)) { out.push(l, ...lines.slice(i + 1, end).map((x) => x.trimEnd()).filter(Boolean), `</${tag}>`); if (tag === 'ca' || tag === 'peer-fingerprint') ca = true; } else leave(tag);
      i = end; continue;
    }
    const [first, ...a] = l.split(/\s+/), n = first.replace(/^--/, '').slice(0, 40);
    if (INSIDE.has(n) && n !== 'peer-fingerprint') return no(`The file points at another file for “${n}”. Download the kind that has everything inside.`);
    if (QUIET.has(n)) continue;
    if (!KEEP.has(n)) { leave(n); continue; }
    if ((n === 'dev' || n === 'dev-type') && !/^tun/.test(a[0] ?? '')) return no('The file is for a kind of network this app cannot use. Only files with “dev tun” work.');
    if (n === 'auth-user-pass') { user = true; out.push(n); continue; }
    if (n === 'proto') proto = /^tcp/.test(a[0] ?? '') ? 'TCP' : 'UDP'; if (n === 'port' || n === 'rport') port = a[0];
    if (n === 'remote' && !server) { server = a[0]; if (a[1]) port = a[1]; if (a[2]) proto = /^tcp/.test(a[2]) ? 'TCP' : 'UDP'; }
    out.push(l);
  }
  if (group) return no('A part of the file never ends. Download it again.');
  if (!server) return no('The file names no server.'); if (!ca) return no('The file has no certificate, so nobody could tell whether the server is the right one.');
  return { ok: true, kind: 'openvpn', proto, server: `${server}:${port}`, user, left, text: `${out.join('\n')}\n` };
}

const WG = { interface: { privatekey: 'PrivateKey', address: 'Address', dns: 'DNS', mtu: 'MTU' }, peer: { publickey: 'PublicKey', presharedkey: 'PresharedKey', allowedips: 'AllowedIPs', endpoint: 'Endpoint', persistentkeepalive: 'PersistentKeepalive' } };
function wireguard(text) {
  const out = [], left = [], got = {}; let part = '', peers = 0;
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const l = raw.replace(/[#;].*$/, '').trim(); if (!l) continue;
    const head = /^\[(\w+)\]$/.exec(l)?.[1]?.toLowerCase(); if (head) { part = head; if (head === 'peer' && ++peers > 1) return no('The file names more than one server.'); if (WG[head]) out.push(`[${head === 'peer' ? 'Peer' : 'Interface'}]`); else left.push(head); continue; }
    const at = l.indexOf('='), k = l.slice(0, at < 0 ? 40 : at).trim(), key = WG[part]?.[k.toLowerCase()], v = l.slice(at + 1).trim();
    if (at < 0 || !key) { if (!/^(listenport|table|fwmark|saveconfig)$/i.test(k) && !left.includes(k)) left.push(k.slice(0, 40)); continue; }
    if (/key$/i.test(key) && !/^[A-Za-z0-9+/]{43}=$/.test(v)) return no('A key in the file is not whole. Download it again.');
    got[key] = v; out.push(`${key} = ${v}`);
  }
  if (!got.PrivateKey) return no('The file has no private key.'); if (!got.PublicKey || !got.Endpoint) return no('The file names no server.'); if (!got.Address) return no('The file gives no address.'); if (!got.DNS) return no('The file names no DNS server, so no name could be looked up behind the VPN.');
  return { ok: true, kind: 'wireguard', proto: 'UDP', server: got.Endpoint, user: false, left, text: `${out.join('\n')}\n` };
}

/** Tells by itself which kind of file it is, and what of it can be used. */
export function readVpnFile(name, content) {
  const label = String(name).replace(/^.*[\\/]/, '').replace(/\.(conf|ovpn|txt)$/i, '').replace(/[._]+/g, ' ').trim().slice(0, 80) || 'VPN';
  const done = (r) => ({ file: String(name).slice(0, 200), name: label, ...r });
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : new Uint8Array(content);
  if (/\.(der|cer|crt|pem|p12|pfx|mobileconfig|sswan|pbk)$/i.test(name)) return done(no('This belongs to IKEv2. That way of connecting is a setting of the whole computer, so it cannot be kept to this app. Take the WireGuard or OpenVPN file instead.'));
  if (/\.zip$/i.test(name)) return done(no('Open the zip first, then add the files that are in it.'));
  if (bytes.length > MOST) return done(no('This is too large for a connection file.'));
  let text; try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return done(no('This is not a connection file.')); }
  if (text.includes('\0')) return done(no('This is not a connection file.'));
  if (/^\s*\[Interface\]/im.test(text)) return done(wireguard(text));
  if (/^\s*(--)?(remote|client|dev)\b/m.test(text)) return done(openvpn(text));
  return done(no('This is not a connection file. A WireGuard file ends in .conf, an OpenVPN file in .ovpn.'));
}

const v4 = (a) => { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a); return m && m.slice(1).every((n) => n < 256) ? m.slice(1).map(Number) : null; };
/** Whether an address, and only an address, belongs to this computer or its own network. A name never does. */
export function privateIp(address) {
  let a = String(address).replace(/^\[|\]$/g, '').replace(/%.*$/, ''); const own = ([w, x]) => w === 10 || w === 127 || (w === 192 && x === 168) || (w === 169 && x === 254) || (w === 172 && x >= 16 && x < 32);
  const four = v4(a); if (four) return own(four); if (!a.includes(':')) return false;
  // Every way of writing the same IPv6 address becomes one: small hex groups, the longest row of zeros left out.
  try { a = new URL(`http://[${a}]/`).hostname.slice(1, -1); } catch { return false; }
  const m = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(a); if (m) { const [h, l] = [parseInt(m[1], 16), parseInt(m[2], 16)]; return own([h >> 8, h & 255, l >> 8, l & 255]); }
  if (a === '::1') return true; if (a.startsWith(':')) return false; const g = parseInt(a.split(':')[0], 16); return (g & 0xfe00) === 0xfc00 || (g & 0xffc0) === 0xfe80;
}
/** The host of an address as a browser reads it: 0x7f.1, 2130706433 and 127.0.0.1 are the same there. */
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^\[|\]$/g, '').replace(/\.$/, ''); } catch { return ''; } };
export const isAddress = (host) => !!v4(host) || host.includes(':');
/** A name that is only used inside an own network. Where it leads is still to be looked up. */
const homeName = (h) => !!h && !isAddress(h) && (!h.includes('.') || /\.(local|lan|home|internal|localhost|home\.arpa)$/.test(h));
/** Reads like the own network: for what is shown, and for not following a site into it. It never decides which way something goes out. */
export const near = (url) => { const h = hostOf(url); return isAddress(h) ? privateIp(h) : homeName(h); };
/**
 * Whether it really leads into the own network, where a VPN does not go. A private address does. A home name does when every
 * address behind it is private. Any other name goes through the VPN and is not even looked up here, as that alone would tell of it.
 */
export async function atHome(url, lookup) {
  const h = hostOf(url); if (isAddress(h)) return privateIp(h); if (!lookup || !homeName(h)) return false;
  try { const l = await lookup(h); return l.length > 0 && l.every(privateIp); } catch { return true; } // Nobody has that name, so nothing can go out to it either.
}
/** What a file brings back, against everything that is about sending or looking. */
const content = (url, o) => (o?.method ?? 'GET') === 'GET' && /\/releases\/(assets|download)\/|\/blobs\/|\/parts\/|\/raw\/|raw\.githubusercontent/.test(String(url));

/**
 * `run` is the device's own part: run({ kind, text, user, password }, tell) -> { fetch, close }.
 * `home` is { fetch, lookup(name) -> addresses } for the own network. Its fetch must refuse to connect anywhere else.
 * `list()` gives the files of the account, `changed()` tells the screens, `back()` is called when the way is open again.
 */
export function createVpn({ run, kv, list, changed = () => {}, counts = () => {}, back = () => {}, direct, home, now = Date.now, later = setTimeout }) {
  let set = { use: null, up: true, down: true }, on, at = 0, turns = 0, timer, tries = 0; const waits = new Set();
  const calm = () => ({ state: 'off', why: '', code: '', server: '', ip: '', since: 0, sent: 0, got: 0 }); let is = calm();
  const file = () => list().find((f) => f.id === set.use), wanted = () => !!run && (set.up || set.down) && !!file();
  const wake = () => { for (const w of [...waits]) w(); };
  const off = () => { at++; clearTimeout(timer); const o = on; on = undefined; is = calm(); void Promise.resolve(o?.close()).catch(() => {}); };
  function start() {
    off(); const f = file(); if (!wanted()) { changed(); wake(); return; }
    const mine = at, tell = (s) => {
      if (mine !== at) return; if ('up' in s) { is.sent = s.up; is.got = s.down; counts(is); return; }
      const was = is.state; turns++; is = { ...is, ...s, since: s.state === 'connected' ? now() : 0 };
      if (s.state === 'connected') { tries = 0; if (was !== 'connected') back(); }
      // Only a wrong password or a file that cannot be used is final. A server that does not answer is asked again.
      if (s.state === 'failed' || s.state === 'stopped') { on = undefined; if (s.code !== 'auth' && s.code !== 'profile' && s.code !== 'tls') { is.state = 'reconnecting'; timer = later(() => { if (mine === at) start(); }, [5, 15, 60][Math.min(tries++, 2)] * 1000); timer.unref?.(); } else is.state = 'failed'; }
      changed(); wake();
    };
    is = { ...calm(), state: 'connecting', server: f.server }; changed();
    Promise.resolve().then(() => run({ kind: f.kind, text: f.text, user: f.user, password: f.password }, tell)).then((x) => { if (mine === at) on = x; else void x?.close(); }, (e) => tell({ state: 'failed', code: e.code ?? 'other', why: e.message }));
  }
  const keep = () => kv.set('vpn', set);
  const through = (way) => wanted() && (way === 'any' ? true : set[way]);
  /** Waits until the way is open. It ends early only when waiting has no use, or the person stops it. */
  async function open(signal) {
    while (is.state !== 'connected' || !on) {
      signal?.throwIfAborted(); if (is.state === 'failed') throw new PlaceError(`The VPN is not connected, so nothing goes out. ${is.why}`.trim(), { code: 'vpn', again: true });
      if (!wanted()) return false;
      await new Promise((ok, bad) => { const end = () => { waits.delete(go); signal?.removeEventListener('abort', stop); }, go = () => { end(); ok(); }, stop = () => { end(); bad(signal.reason); }; waits.add(go); signal?.addEventListener('abort', stop, { once: true }); });
    }
    return true;
  }
  const inside = (url) => atHome(url, home?.lookup);
  /** Without the device's own part only a private address is let through, and it may not send the request on to another one. */
  const homeward = (url, o) => (home ? home.fetch(url, o) : direct(url, { ...o, redirect: o?.redirect === 'manual' ? 'manual' : 'error' }));
  return {
    /** Waits until this address can be asked. */
    async ready(url, way, signal) { if (through(way) && !(await inside(url))) await open(signal); },
    get now() { return { ...is }; }, get set() { return { ...set }; }, can: !!run, through, open, start, stop: off,
    async load() { set = { ...set, ...(await kv.get('vpn')) }; },
    async change(s) { const was = set; set = { ...set, ...s }; await keep(); if (set.use !== was.use || !wanted() || is.state === 'off' || is.state === 'failed') start(); else { changed(); wake(); } },
    /** The way out for everything that has to do with files. */
    async fetch(url, o) {
      const { way = content(url, o) ? 'down' : 'any', ...rest } = o ?? {}; o = rest; if (!through(way)) return direct(url, o); if (await inside(url)) return homeward(url, o);
      if (!through(way)) return direct(url, o); if (is.state !== 'connected' || !on) throw new PlaceError('The VPN is not connected yet, so this waits.', { code: 'vpn', again: true });
      return on.fetch(url, o);
    },
    /** For a connection that stays open and carries both ways: it goes through the VPN as soon as one way does. `way` changes whenever it has to be opened anew. */
    get way() { return through('any') ? `vpn ${at} ${is.state}` : 'direct'; },
    socket() { if (!through('any')) return undefined; if (is.state !== 'connected' || !on?.socket) throw new PlaceError('The VPN is not connected yet, so this waits.', { code: 'vpn', again: true }); return on.socket; },
    /** A storage place whose requests wait for the VPN and go on after it dropped. Folders and hosts at home are left alone. */
    guard(p) {
      if (!run || p.kind === 'folder') return p; const base = p.kind === 'host' ? p.base ?? p.id.slice(5) : '';
      const WAYS = { list: 'any', put: 'up', get: 'down', remove: 'any', readRecord: 'any', writeRecord: 'any', putShared: 'up', settle: 'any', look: 'any', home: 'any', finish: 'any', without: 'any' };
      for (const [n, way] of Object.entries(WAYS)) {
        const f = p[n]; if (!f) continue;
        p[n] = async function (...a) {
          const signal = a.find((x) => x?.signal)?.signal;
          if (p.kind === 'radicle' && !p.reads && through('up') && ['put', 'settle', 'remove', 'writeRecord'].includes(n)) { if (n === 'put' || n === 'remove') throw new PlaceError('Radicle cannot go through a VPN file, so nothing is sent there while uploads go through it.', { code: 'vpn' }); return undefined; }
          if (base && through(way) && (await inside(base))) return f.apply(this, a);
          for (let i = 0; ; i++) {
            if (through(way)) await open(signal); const run1 = at, state = is.state, turn = turns;
            try { return await f.apply(this, a); } catch (e) {
              if (signal?.aborted || i > 20 || !through(way)) throw e;
              // The way may have closed under it, which is told a moment later. Then this part is asked for again once it is open.
              if (e.code !== 'vpn' && !e.status && is.state === 'connected' && at === run1) await new Promise((r) => { later(r, 400); });
              if (is.state !== 'connected' || at !== run1 || state !== 'connected' || turns !== turn) continue; throw e;
            }
          }
        };
      }
      return p;
    },
  };
}
export const vpnFacts = ({ id, name, kind, proto, server, user, added }) => ({ id, name, kind, proto, server, user: !!user, added });
export const newVpn = (r, more) => ({ id: newId(), name: String(more.name || r.name).slice(0, 80), kind: r.kind, proto: r.proto, server: r.server, text: r.text, ...(r.user ? { user: String(more.user ?? ''), password: String(more.password ?? '') } : {}), added: more.added });
