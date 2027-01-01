// An extra copy at Hugging Face, in a private bucket of the person. Hugging Face is made for work with AI, so this is never
// the only copy, and the bucket says in a note what lies in it. It speaks the way of S3, each request signed with a key that
// can only do what the person allowed it.
import { sodium } from '../sodium.js';
import { utf8 } from '../bytes.js';
import { isName } from '../object.js';
import { PlaceError } from './memory.js';
import { talker } from './web.js';

const hex = (b) => sodium.to_hex(b), sha = (b) => sodium.crypto_hash_sha256(b), WHO = 'Hugging Face', NOTE = 'README.md', RECORD = 'record.json', REGION = 'us-east-1';
export const HF_BUCKET = 'material-storage-files';
const README = `# Locked files\n\nThis private bucket holds an extra copy of somebody's own files, put here by [Material Storage](https://github.com/Ding-Ding-Projects/material-storage). They were locked on that person's own device, and only their key opens them. They are not a model and not a data set.\n`;
function mac(key, text) { const s = sodium.crypto_auth_hmacsha256_init(key); sodium.crypto_auth_hmacsha256_update(s, typeof text === 'string' ? utf8(text) : text); return sodium.crypto_auth_hmacsha256_final(s); }
const safe = (t) => encodeURIComponent(t).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
/** Signature version 4, over the address, the time and the content. */
export function signed({ method, url, body, keyId, secret, at, headers = {} }) {
  const u = new URL(url), time = new Date(at).toISOString().replace(/[-:]|\.\d{3}/g, ''), day = time.slice(0, 8), sum = hex(sha(body ?? new Uint8Array())), all = { host: u.host, 'x-amz-content-sha256': sum, 'x-amz-date': time, ...headers }, names = Object.keys(all).sort();
  const query = [...u.searchParams].map(([k, v]) => `${safe(k)}=${safe(v)}`).sort().join('&'), scope = `${day}/${REGION}/s3/aws4_request`, path = u.pathname.split('/').map((p) => safe(decodeURIComponent(p))).join('/');
  const ask = [method, path, query, ...names.map((n) => `${n}:${String(all[n]).trim()}`), '', names.join(';'), sum].join('\n'), key = [REGION, 's3', 'aws4_request'].reduce((k, x) => mac(k, x), mac(utf8(`AWS4${secret}`), day));
  const { host: _, ...out } = all; return { ...out, authorization: `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${hex(mac(key, ['AWS4-HMAC-SHA256', time, scope, hex(sha(utf8(ask)))].join('\n')))}` };
}
export function hfPlace({ user, bucket = HF_BUCKET, keyId, secret, fetch = (...a) => globalThis.fetch(...a), base = `https://${user.toLowerCase()}.s3.hf.co`, site = 'https://huggingface.co', gap = 100, ...rest }) {
  const t = talker({ who: WHO, fetch, gap, ...rest }), now = rest.now ?? Date.now, at = (n) => { if (!isName(n)) throw new PlaceError('That is not a name of ours.'); return `parts/${n[1]}/${n}`; }; let told = false;
  async function call(key, { method = 'GET', query = {}, body, ok = [], range, signal } = {}) {
    if (!secret) throw new PlaceError(`${WHO} does not accept this sign-in any more. Connect it again.`, { signIn: true });
    const u = new URL(`${base}/${bucket}${key ? `/${key}` : ''}`); for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v); const url = `${u.origin}${u.pathname}${u.search.replace(/\+/g, '%20')}`;
    try { return await t.ask(url, { method, signal, ok: [404, ...ok], ms: 1_800_000, headers: { ...signed({ method, url, body, keyId, secret, at: now() }), ...(range ? { range } : {}) }, ...(body ? { body } : {}) }); }
    catch (e) { if (/storage|quota|exceed/i.test(e.said ?? '') || e.status === 402) throw new PlaceError('There is no room left at Hugging Face. Its free plan has 100 GB for private files.', { full: true }); throw e; }
  }
  const put = async (key, bytes, signal) => { const r = await call(key, { method: 'PUT', body: bytes, signal }); await r.body?.cancel?.(); if (r.status === 404) throw new PlaceError(`There is no bucket ${user}/${bucket} at Hugging Face.`, { code: 'bucket', status: 404 }); };
  const un = (x) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  return {
    id: `huggingface ${user.toLowerCase()}/${bucket}`, kind: 'huggingface', user, repo: bucket, web: `${site}/buckets/${user}/${bucket}`, pausedUntil: t.pausedUntil,
    // On top of the other copies, and never counted as one of them.
    extra: true, last: true, takes: () => true,
    async list({ signal } = {}) {
      const out = new Map(); let next; do {
        const r = await call('', { query: { 'list-type': '2', prefix: 'parts/', 'max-keys': '1000', ...(next ? { 'continuation-token': next } : {}) }, signal }); if (r.status === 404) { await r.body?.cancel?.(); throw new PlaceError(`There is no bucket ${user}/${bucket} at Hugging Face.`, { code: 'bucket', status: 404 }); }
        const x = await r.text(); for (const [, c] of x.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) { const n = /<Key>([^<]*)<\/Key>/.exec(c)?.[1]?.split('/').pop(), s = /<Size>(\d+)<\/Size>/.exec(c)?.[1]; if (isName(n ?? '') && s) out.set(n, Number(s)); }
        next = /<IsTruncated>true</.test(x) ? un(/<NextContinuationToken>([^<]*)</.exec(x)?.[1] ?? '') : '';
      } while (next); return out;
    },
    async put(n, bytes, { signal } = {}) { await t.pace(signal); if (!told) { await put(NOTE, utf8(README), signal); told = true; } await put(at(n), bytes, signal); },
    async get(n, from = 0, to = Infinity, { signal } = {}) { const r = await call(at(n), { signal, range: from || to < Infinity ? `bytes=${from}-${to < Infinity ? to - 1 : ''}` : undefined }); if (r.status === 404) { await r.body?.cancel?.(); throw new PlaceError('This part is not there.', { missing: true }); } const b = new Uint8Array(await r.arrayBuffer()); return r.status === 206 ? b : b.slice(from, to); },
    async remove(n, { signal } = {}) { const r = await call(at(n), { method: 'DELETE', signal }); await r.body?.cancel?.(); return true; },
    async readRecord({ signal } = {}) { const r = await call(RECORD, { signal }); if (r.status === 404) { await r.body?.cancel?.(); return null; } return JSON.parse(await r.text()); },
    writeRecord: (r, { signal } = {}) => put(RECORD, utf8(JSON.stringify(r)), signal),
    /** Whether the key works there, and whether the bucket is really private: a stranger must not even see it. */
    async check({ signal } = {}) {
      const r = await call('', { query: { 'list-type': '2', 'max-keys': '1' }, signal }); await r.body?.cancel?.(); if (r.status === 404) throw new PlaceError(`There is no bucket ${user}/${bucket} at Hugging Face.`, { code: 'bucket', status: 404 });
      const s = await t.ask(`${site}/api/buckets/${user}/${bucket}`, { signal, ok: [401, 403, 404] }); await s.body?.cancel?.(); if (s.ok) throw new PlaceError('That bucket is public. Make it private at Hugging Face first.', { code: 'public' });
      await put(NOTE, utf8(README), signal); told = true;
    },
  };
}
