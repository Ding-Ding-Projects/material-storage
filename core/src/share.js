// Section 6: one file, locked with a key of its own that is only in the link, after the "#".
import { b64, concat, text, unb64, utf8 } from './bytes.js';
import { isName, MOST, newName, openWith, sealWith } from './object.js';
import { random } from './sodium.js';
import { PlaceError } from './places/memory.js';

export const PAGE = 'https://ding-ding-projects.github.io/material-storage/open/';
const TYPES = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', heic: 'image/heic', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', zip: 'application/zip', html: 'text/html' };
export const typeOf = (name) => TYPES[/\.(\w+)$/.exec(name)?.[1]?.toLowerCase()] ?? 'application/octet-stream';

/** Tries the places in turn and gives { id, place, link }. */
export async function makeShare({ name, bytes, type = typeOf(name) }, places, { page = PAGE } = {}) {
  const head = utf8(JSON.stringify({ v: 1, name, type })), content = concat(head, new Uint8Array(1), bytes);
  if (content.length > MOST) throw new PlaceError('A shared file can have up to 64 MB. Export a larger one instead.', { code: 'large' });
  const key = random(32), id = newName('s'), box = sealWith(key, content); let last;
  const can = places.filter((p) => p.putShared); if (!can.length) throw new PlaceError('Connect GitHub or your own host first. A shared link needs one of them.', { code: 'place' });
  for (const p of can) try { const at = await p.putShared(id, box); return { id, place: p.id, link: `${at.page ?? page}#1.${b64(utf8(JSON.stringify(at.where)))}.${id}.${b64(key)}` }; } catch (e) { last = e; }
  throw last;
}
export function readLink(link) {
  const m = /#1\.([\w-]+)\.([a-z0-9]+)\.([\w-]{43})$/.exec(String(link).trim()); let where; try { where = JSON.parse(text(unb64(m[1]))); } catch { where = null; }
  if (!where || !isName(m[2]) || m[2][0] !== 's') throw new PlaceError('That is not a whole link of Material Storage.');
  const ok = (s) => typeof s === 'string' && /^[\w.-]{1,100}$/.test(s) && !/^\.+$/.test(s);
  let url;
  if (where.h) { const u = new URL(where.h); if (!/^https?:$/.test(u.protocol) || u.search || u.hash || u.username) throw new PlaceError('That is not a whole link of Material Storage.'); url = `${u.origin}${u.pathname.replace(/\/+$/, '')}/api/v1/shared/${m[2]}`; }
  else if (where.g?.length === 2 && where.g.every(ok)) url = `https://raw.githubusercontent.com/${where.g[0]}/${where.g[1]}/shared/${m[2]}.bin`;
  else if (where.a?.length === 3 && where.a.slice(0, 2).every(ok) && /^\d+$/.test(where.a[2])) url = `https://github.com/${where.a[0]}/${where.a[1]}/releases/download/parts-${where.a[2]}/${m[2]}.bin`;
  else throw new PlaceError('That is not a whole link of Material Storage.');
  return { url, id: m[2], key: unb64(m[3]) };
}
export async function openShare(link, { fetch = (...a) => globalThis.fetch(...a), config = {} } = {}) {
  const l = readLink(link), url = config.shared ? config.shared(l.url) : l.url; let res;
  try { res = await fetch(url); } catch (e) { throw new PlaceError('The shared file could not be fetched. Check the connection.', { again: true, cause: e }); }
  if (!res.ok) throw new PlaceError(res.status === 404 ? 'This link has been switched off, or it is not whole.' : 'The shared file could not be fetched.', { status: res.status });
  const b = openWith(l.key, new Uint8Array(await res.arrayBuffer())), cut = b.indexOf(0), o = JSON.parse(text(b.subarray(0, cut)));
  return { name: String(o.name).replace(/[\u0000-\u001f\u007f/\\]/g, '_').slice(0, 240) || 'File', type: String(o.type), size: b.length - cut - 1, bytes: b.slice(cut + 1) };
}
