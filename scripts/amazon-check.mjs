// A site of the web app builder in an Amazon account that is played on this computer by moto, asked by Amazon's own
// real command line program. Nothing here reaches Amazon except the download of that program. Docker is played: what it
// would send is put down at the stand-in. With "bring" it fetches the program itself and looks who signed it.
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'ms-amazon-')), PORT = 5077, bring = process.argv[2] === 'bring'; let bad = 0;
const must = (x, why) => { if (!x) throw new Error(why); };
async function step(name, f) { const at = Date.now(); try { const said = await f(); console.log(` ok   ${name}${said ? ` (${said})` : ''} ${((Date.now() - at) / 1000).toFixed(1)}s`); } catch (e) { bad++; console.log(` FAIL ${name}: ${e.message}`); } }
const real = (file, args, o = {}) => new Promise((done) => { const p = execFile(file, args, { timeout: 120_000, maxBuffer: 1 << 25, ...o }, (e, out, err) => done({ ok: !e, out: String(out), err: e ? String(err || e.message).trim() : '', missing: e?.code === 'ENOENT' })); if (o.input !== undefined) p.stdin.end(o.input); o.started?.(p); });
process.env.MS_DATA = root;
if (!bring) {
  Object.assign(process.env, { AWS_ENDPOINT_URL: `http://127.0.0.1:${PORT}`, AWS_CONFIG_FILE: join(root, 'config'), AWS_SHARED_CREDENTIALS_FILE: join(root, 'credentials'), NO_PROXY: '127.0.0.1,localhost' });
  writeFileSync(process.env.AWS_CONFIG_FILE, '[default]\nregion = us-east-1\n[profile work]\nregion = eu-central-1\n'); writeFileSync(process.env.AWS_SHARED_CREDENTIALS_FILE, '[default]\naws_access_key_id = testing\naws_secret_access_key = testing\n');
}
const { createAmazon } = await import('../desktop/src/local/amazon.mjs');

if (bring) {
  const opened = [], a = createAmazon({ start: (...x) => opened.push(x) });
  await step('the program comes from Amazon and is signed by Amazon', async () => { await a.bring(); if (process.platform !== 'linux') { must(opened.length === 1, 'its installer was not opened'); return opened[0].flat().at(-1).split(/[\\/]/).at(-1); } const at = join(root, 'aws-cli', 'bin', 'aws'); must(existsSync(at), 'it is not in the folder of the app'); return (await real(at, ['--version'])).out.trim(); });
  if (process.platform === 'linux') await step('the app finds it there', async () => { const r = JSON.parse((await a.run({ op: 'aws-look' })).output); must(r.login, `version ${r.version}`); return r.version; });
} else {
  const moto = spawn('moto_server', ['-p', String(PORT)], { stdio: 'ignore' });
  try {
    for (let i = 0; i < 90 && !(await fetch(`http://127.0.0.1:${PORT}/moto-api/`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 500));
    const said = [], exec = async (file, args, o) => {
      said.push([file, ...args].join(' ')); if (file !== 'docker') return real(file, args, o);
      if (args[0] === 'push') { const [, repo, tag] = /\/(.+):([^:]+)$/.exec(args[1]); return real('aws', ['ecr', 'put-image', '--repository-name', repo, '--image-tag', tag, '--region', 'us-east-1', '--image-manifest', JSON.stringify({ schemaVersion: 2, mediaType: 'application/vnd.docker.distribution.manifest.v2+json', config: { mediaType: 'x', size: 1, digest: `sha256:${'a'.repeat(64)}` }, layers: [] })]); }
      return { ok: true, out: '', err: '' };
    };
    const site = join(root, 'sites', 'tea'); mkdirSync(site, { recursive: true }); writeFileSync(join(site, 'Dockerfile'), 'FROM scratch');
    const a = createAmazon({ exec, get: async (u) => (/checkip/.test(u) ? { text: async () => '203.0.113.9' } : { ok: true, status: 200 }), patience: { answer: 1000, step: 200 } }), O = { id: 'tea', profile: 'default', region: 'us-east-1', account: '123456789012' };
    const ask = async (op, more) => { const r = await a.run({ op, ...O, ...more }); if (!r.ok) throw new Error(r.error); return JSON.parse(r.output); };
    await step('the program is asked for its sign-ins', async () => { const l = await ask('aws-look'); must(l.profiles.join() === 'default,work' && l.regions.work === 'eu-central-1', JSON.stringify(l)); return `${l.version}, own sign-in page: ${l.login}`; });
    await step('and whose they are', async () => { must((await ask('aws-who')).account === O.account, 'another account'); must((await ask('aws-regions')).includes('eu-central-1'), 'no regions'); });
    await step('a site goes up in one stack', async () => { await ask('aws-put', { agreed: true }); const j = await a.idle(O); must(!j.error, `${j.step}: ${j.error}`); const s = await ask('aws-state'); must(/^http:\/\/.*elb/.test(s.here.link) && s.here.reach === '203.0.113.9/32', JSON.stringify(s.here)); const things = await ask('aws-things'); must(things.length > 18, `only ${things.length}`); return `${things.length} parts`; });
    await step('a newer version takes its place, open to everyone when that was chosen', async () => { await ask('aws-put', { agreed: true, reach: 'all' }); const j = await a.idle(O); must(!j.error, `${j.step}: ${j.error}`); must((await ask('aws-state')).here.all, 'it is still closed'); must(Array.isArray(await ask('aws-answers')), 'no list of answers'); });
    await step('nothing private stood in a list of programs', () => must(!said.some((x) => /testing|password-stdin \S+ \S{40}/.test(x)), 'it did'));
  } finally { moto.kill(); }
}
rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
process.exit(bad ? 1 : 0);
