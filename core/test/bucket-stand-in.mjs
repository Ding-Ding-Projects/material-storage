// The gateway of Hugging Face in small. It checks every signature, and writes down whatever it gets.
import { createHash, createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { hfPlace } from '../src/places/huggingface.js';
export async function bucketStandIn({ keyId = 'HFAKTEST', secret = 'a secret', user = 'sam', bucket = 'material-storage-files' } = {}) {
  const s = { files: new Map(), there: true, open: false, full: false, page: 3, got: [] }, mac = (k, t) => createHmac('sha256', k).update(t).digest(), sha = (b) => createHash('sha256').update(b).digest('hex');
  const server = createServer(async (req, res) => {
    const l = []; for await (const c of req) l.push(c); const body = Buffer.concat(l), u = new URL(req.url, 'http://x'), end = (code, b = '', h = {}) => { res.writeHead(code, h); res.end(b); }; s.got.push({ line: `${req.method} ${req.url}`, headers: JSON.stringify(req.headers), body });
    if (u.pathname.startsWith('/api/buckets/')) return end(s.open ? 200 : 401, '{}');
    const a = /Credential=([^/]+)\/(\d+)\/([\w-]+)\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=(\w+)/.exec(req.headers.authorization ?? ''); if (!a || a[1] !== keyId) return end(403, '<Error><Code>InvalidAccessKeyId</Code></Error>');
    const names = a[4].split(';'), q = [...u.searchParams].map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).sort().join('&'), ask = [req.method, u.pathname, q, ...names.map((n) => `${n}:${req.headers[n]}`), '', a[4], sha(body)].join('\n'), key = [a[3], 's3', 'aws4_request'].reduce((k, x) => mac(k, x), mac(`AWS4${secret}`, a[2]));
    if (mac(key, ['AWS4-HMAC-SHA256', req.headers['x-amz-date'], `${a[2]}/${a[3]}/s3/aws4_request`, sha(ask)].join('\n')).toString('hex') !== a[5]) return end(403, '<Error><Code>SignatureDoesNotMatch</Code></Error>');
    if (!s.there || !u.pathname.startsWith(`/${bucket}`)) return end(404, '<Error><Code>NoSuchBucket</Code></Error>'); const k = decodeURIComponent(u.pathname.slice(bucket.length + 2));
    if (!k) { const all = [...s.files.keys()].filter((n) => n.startsWith(u.searchParams.get('prefix') ?? '')).sort(), from = Number(u.searchParams.get('continuation-token')?.split('+/')[1] ?? 0), some = all.slice(from, from + s.page), more = from + s.page < all.length; return end(200, `<ListBucketResult><IsTruncated>${more}</IsTruncated>${some.map((n) => `<Contents><Key>${n}</Key><Size>${s.files.get(n).length}</Size></Contents>`).join('')}${more ? `<NextContinuationToken>t+/${from + s.page}</NextContinuationToken>` : ''}</ListBucketResult>`); }
    if (req.method === 'PUT') { if (s.full) return end(403, '<Error><Code>AccessDenied</Code><Message>Private repository storage limit reached</Message></Error>'); s.files.set(k, body); return end(200); } if (req.method === 'DELETE') { s.files.delete(k); return end(204); }
    const f = s.files.get(k); if (!f) return end(404, '<Error><Code>NoSuchKey</Code></Error>'); const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? ''); return r ? end(206, f.subarray(Number(r[1]), r[2] ? Number(r[2]) + 1 : undefined)) : end(200, f);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${server.address().port}`; return { s, base, place: (o = {}) => hfPlace({ user, keyId, secret, base, site: base, gap: 0, ...o }), close: () => { server.close(); server.closeAllConnections(); } };
}
