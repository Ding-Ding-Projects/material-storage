// @vitest-environment node
// A site with closed pages, built and then run for real with Node.
import { execFile, spawn, ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildSite } from '../src/web/build';
import { isBox, KINDS, make } from '../src/web/library';
import { LOOK, Page, readSite, Site } from '../src/web/model';

const page = (name: string, path: string, body: Page['body'], closed = false): Page => ({ id: name, name, path, title: name, about: '', body, ...(closed ? { closed } : {}) });
const words = (text: string) => make('heading', { text, level: '1' });
const site = (...pages: Page[]): Site => ({ v: 1, name: 'Club', look: { ...LOOK }, header: [], footer: [], pages, data: {}, parts: [], css: '' });
const club = site(page('Home', '', [words('Open to all'), make('form', { name: 'open' })]), page('Plans', 'plans', [words('Our secret plan'), make('form', { name: 'vote' }), make('signout')], true), page('Deep', 'plans/deep', [words('Deeper still')]));

let dir = '', port = 0, server: ChildProcess;
const cli = (args: string[], input = '') => new Promise<{ code: number; out: string }>((done) => { const p = execFile(process.execPath, ['people.mjs', ...args], { cwd: dir }, (e, out, err) => done({ code: e ? 1 : 0, out: out + err })); p.stdin!.end(input); });
interface Got { status: number; headers: { get(n: string): string | null }; text(): Promise<string> }
/** Only this computer is asked; the tests have no other network. */
const ask = (path: string, o: { method?: string; body?: URLSearchParams; headers?: Record<string, string>; visit?: string } = {}) => new Promise<Got>((ok, no) => {
  const body = o.body?.toString() ?? '', r = request({ host: '127.0.0.1', port, path, method: o.method ?? 'GET', headers: { ...(o.visit ? { cookie: o.visit } : {}), ...(body ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body) } : {}), ...o.headers } }, (res) => { let t = ''; res.on('data', (c) => { t += c; }).on('end', () => ok({ status: res.statusCode!, headers: { get: (n) => { const v = res.headers[n]; return v === undefined ? null : String(v); } }, text: async () => t })); });
  r.on('error', no).end(body);
});
const enter = (name: string, password: string, to = '/plans/') => ask('/sign-in', { method: 'POST', body: new URLSearchParams({ name, password, to }) });
/** Written by hand, so that nothing tidies the address before it is sent. */
const raw = (path: string) => new Promise<string>((done) => { const s = connect(port, '127.0.0.1', () => s.end(`GET ${path} HTTP/1.1\r\nhost: x\r\nconnection: close\r\n\r\n`)); let t = ''; s.on('data', (c) => { t += c; }).on('close', () => done(t)); });

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'club-'));
  for (const [n, b] of Object.entries(buildSite(club))) { await mkdir(dirname(join(dir, n)), { recursive: true }); await writeFile(join(dir, n), b); }
  port = await new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); }); });
  server = spawn(process.execPath, ['server.mjs'], { cwd: dir, env: { ...process.env, PORT: String(port), PEOPLE: '' } });
  await new Promise<void>((ok, no) => { server.stdout!.once('data', () => ok()); server.stderr!.once('data', (c) => no(new Error(String(c)))); });
});
// Windows keeps the folder until the server is really gone, so wait for it and let the removal try again.
afterAll(async () => { if (server && server.exitCode === null) { const gone = new Promise((r) => { server.once('exit', r); }); server.kill(); await gone; } await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

describe('closed pages of a site', () => {
  it('open pages stay open, and closed ones lead to the page to sign in', async () => {
    expect(await (await ask('/')).text()).toContain('Open to all');
    for (const p of ['/plans/', '/plans/index.html', '/plans/deep/', '//plans/', '/x/../plans/', '/%70lans/', '/PLANS/', '/plans//index.html', '/./plans/./index.html']) {
      const t = await raw(p); expect(t, p).not.toContain('secret plan'); expect(t, p).not.toContain('Deeper still'); expect(t, p).not.toMatch(/^HTTP\/1.1 200/);
    }
    const r = await ask('/plans/'); expect(r.status).toBe(303); expect(r.headers.get('location')).toBe('/sign-in/?to=%2Fplans%2F');
    expect(await (await ask('/sign-in/')).text()).toContain('autocomplete="current-password"');
    // A form that stands only on a closed page is closed too.
    expect((await ask('/send/vote', { method: 'POST', body: new URLSearchParams({ name: 'x' }) })).status).toBe(401);
    expect((await ask('/send/open', { method: 'POST', headers: { accept: 'application/json' }, body: new URLSearchParams({ name: 'x' }) })).status).toBe(200);
  });
  it('lets a person in with the right password only, and out again', async () => {
    expect((await cli(['add', 'Mei Ling'], 'short')).code).toBe(1);
    expect((await cli(['add', '../x'], 'long enough')).code).toBe(1);
    expect((await cli(['add', 'Mei Ling'], 'har gow & siu mai')).code).toBe(0);
    expect((await cli(['list'])).out.trim()).toBe('["Mei Ling"]');
    for (const [n, w] of [['Mei Ling', 'wrong one'], ['Nobody', 'har gow & siu mai'], ['__proto__', 'x'], ['constructor', '']]) { const r = await enter(n, w); expect(r.headers.get('set-cookie')).toBeNull(); expect(r.headers.get('location')).toContain('/sign-in/?wrong=1'); }
    const r = await enter('Mei Ling', 'har gow & siu mai'), cookie = r.headers.get('set-cookie')!; expect(r.headers.get('location')).toBe('/plans/'); expect(cookie).toMatch(/HttpOnly; SameSite=Lax/);
    const visit = cookie.split(';')[0], seen = await ask('/plans/', { visit }); expect(await seen.text()).toContain('secret plan'); expect(seen.headers.get('cache-control')).toBe('no-store');
    expect((await ask('/plans/', { visit: `${visit}x` })).status).toBe(303);
    for (const to of ['//evil.example', '/\\evil.example', 'https://evil.example', '/a\r\nx: y']) expect((await enter('Mei Ling', 'har gow & siu mai', to)).headers.get('location'), to).toMatch(/^\/$|^\/sign-in\/\?wrong=often/);
    await ask('/sign-out', { method: 'POST', visit }); expect((await ask('/plans/', { visit })).status).toBe(303);
  });
  it('ends a visit when the person is taken off the list, and keeps no password', async () => {
    await cli(['add', 'Kim'], 'cheung fun 123'); await cli(['remove', 'Mei Ling']);
    const { readFile } = await import('node:fs/promises'), kept = await readFile(join(dir, 'data/people.json'), 'utf8'); expect(kept).not.toContain('cheung'); expect(Object.keys(JSON.parse(kept))).toEqual(['Kim']);
    expect((await cli(['hash', 'Lee'], 'egg tart 456')).out).toMatch(/^\{"Lee":\{"salt":"[0-9a-f]{32}","sum":"[0-9a-f]{64}"\}\}/);
  });
});
describe('a site behind a load balancer, with nothing it can write to', () => {
  it('writes what people sent where the host keeps its words, counts each visitor alone, and knows people added from the app', async () => {
    const { entry } = await import(/* @vite-ignore */ `${'../../desktop/src/local/amazon.mjs'}`) as { entry: (word: string) => Promise<unknown> };
    const at = await new Promise<number>((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); }); });
    const p = spawn(process.execPath, ['server.mjs'], { cwd: dir, env: { ...process.env, PORT: String(at), DATA_DIR: join(dir, 'nowhere'), ANSWERS: 'log', BEHIND: '1', PEOPLE: JSON.stringify({ Ana: await entry('wörd of ten') }) } }); let out = '';
    try {
      await new Promise<void>((ok) => { p.stdout!.on('data', (c) => { out += c; ok(); }); }); const was = port; port = at;
      try {
        const post = (path: string, o: Record<string, string>, ip: string) => ask(path, { method: 'POST', body: new URLSearchParams(o), headers: { accept: 'application/json', 'x-forwarded-for': `9.9.9.9, ${ip}` } });
        for (let i = 0; i < 10; i++) expect((await post('/send/open', { name: `n${i}` }, '1.1.1.1')).status).toBe(200);
        expect((await post('/send/open', { name: 'x' }, '1.1.1.1')).status).toBe(429); expect((await post('/send/open', { name: 'other' }, '2.2.2.2')).status).toBe(200);
        expect((await enter('Ana', 'wörd of ten')).headers.get('set-cookie')).toContain('visit='); expect((await enter('Ana', 'word of ten')).headers.get('set-cookie')).toBeNull();
      } finally { port = was; }
      const lines = out.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)); expect(lines).toHaveLength(11); expect(lines[10]).toMatchObject({ kind: 'answer', form: 'open' });
      const { existsSync } = await import('node:fs'); expect(existsSync(join(dir, 'nowhere'))).toBe(false);
    } finally { p.kill(); }
  });
});
describe('building it', () => {
  it('uses the page that has the element, leaves plain sites as they were, and remembers what is closed', () => {
    const own = buildSite(site(page('Home', '', [words('Hi'), make('signin')]), page('In', 'in', [words('x')], true)));
    expect(own['site/sign-in/index.html']).toBeUndefined(); expect(JSON.parse(own['server.json'] as string)).toMatchObject({ closed: ['in'], login: '' }); expect(own.Dockerfile).toContain('people.mjs');
    const plain = buildSite(site(page('Home', '', [words('Hi')]))); expect(plain['people.mjs']).toBeUndefined(); expect(plain.Dockerfile).not.toContain('people'); expect(plain['server.json']).not.toContain('closed');
    const back = readSite(JSON.parse(buildSite(club)['project.site.json'] as string), (k) => KINDS.some((x) => x.id === k), isBox); expect(back.pages.map((p) => !!p.closed)).toEqual([false, true, false]);
  });
});
