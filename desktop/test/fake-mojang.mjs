// In the stand-in container, Mojang is a file of names and the sums they joined with.
import { readFileSync } from 'node:fs';
globalThis.fetch = async (url) => { const q = new URL(url).searchParams; return JSON.parse(readFileSync(process.env.FAKE_MOJANG, 'utf8'))[q.get('username')] === q.get('serverId') ? Response.json({ id: 'ab'.repeat(16), name: q.get('username') }) : new Response(null, { status: 204 }); };
