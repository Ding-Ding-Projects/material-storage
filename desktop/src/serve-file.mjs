// app://files/<id>: one file of the open vault, read as it is needed, so a film starts at once and can be
// moved through. It is opened piece by piece in memory and never written to the disk.
const PIECE = 2 << 20, SAFE = /^(image\/(?!svg)[\w.+-]+|audio\/[\w.+-]+|video\/[\w.+-]+|application\/pdf)$/;
export async function serveFile(engine, req, policy) {
  const u = new URL(req.url), id = decodeURIComponent(u.pathname.slice(1)), version = u.searchParams.get('v') ?? undefined, asked = u.searchParams.get('type') ?? '';
  const r = await engine.call('item', { id }), it = r.value; if (!it || it.kind !== 'file') return new Response('Not found', { status: 404 });
  const size = version ? it.history?.find((v) => v.id === version)?.size ?? it.size : it.size; let a = 0, b = size - 1;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? ''), part = !!m && (m[1] || m[2]) && size > 0;
  if (part) { if (m[1]) { a = Number(m[1]); if (m[2]) b = Math.min(b, Number(m[2])); } else a = Math.max(0, size - Number(m[2])); if (a > b) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } }); }
  let at = a;
  const body = new ReadableStream({ async pull(c) { if (at > b) { c.close(); return; } const g = await engine.call('read', { id, version, from: at, length: Math.min(PIECE, b - at + 1) }); if (g.failed || !g.value?.length) { c.error(new Error(g.failed?.message ?? 'The file ended early.')); return; } at += g.value.length; c.enqueue(new Uint8Array(g.value)); } }, { highWaterMark: 1 });
  return new Response(req.method === 'HEAD' ? null : body, { status: part ? 206 : 200, headers: { 'content-type': SAFE.test(asked) ? asked : 'text/plain; charset=utf-8', 'content-length': String(Math.max(0, b - a + 1)), 'accept-ranges': 'bytes', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': policy, ...(part ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}) } });
}
