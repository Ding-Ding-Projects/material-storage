// A site in an Amazon account, with Amazon and Docker played: what is made, what is kept out of sight, and what is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'mhf-aws-test-')); process.env.MS_DATA = dir; test.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
const { createAmazon, entry, template, TAG } = await import('../src/local/amazon.mjs'), { runSites } = await import('../src/local/sites.mjs');
const O = { id: 'tea', profile: 'me', region: 'eu-central-1', account: '123456789012' }, CERT = 'arn:aws:acm:eu-central-1:123456789012:certificate/ab-12', yes = (v = '') => ({ ok: true, out: typeof v === 'string' ? v : JSON.stringify(v), err: '' }), no = (err) => ({ ok: false, out: '', err });
function scene(more = {}) {
  const said = [], bodies = [], stacks = new Map(), secrets = new Map(); let asked = 0;
  const exec = async (file, args, o = {}) => {
    said.push([file, ...args].join(' ')); const a = args.join(' '), at = args.find((x) => x.startsWith('file://')), body = at ? JSON.parse(readFileSync(at.slice(7), 'utf8')) : undefined; if (body) bodies.push([a, body, at.slice(7)]);
    if (file === 'docker') { o.started?.({ kill() {} }); if (args[0] === 'login') assert.equal(o.input, 'the word'); if (args[0] === 'push' && more.offline) return no('no such host'); return yes(args[0] === 'context' ? 'unix:///var/run/docker.sock' : ''); }
    const name = args[args.indexOf('--stack-name') + 1];
    if (a.startsWith('sts')) return more.out ? no('An error occurred (ExpiredToken) when calling the GetCallerIdentity operation: expired') : yes({ Account: more.other ? '999999999999' : O.account, Arn: `arn:aws:iam::${O.account}:user/pat` });
    if (a.startsWith('cloudformation describe-stacks')) { const s = stacks.get(name); if (!s) return no(`An error occurred (ValidationError) when calling the DescribeStacks operation: Stack with id ${name} does not exist`); if (s.next?.length && asked++ % 2) s.StackStatus = s.next.shift(); if (s.StackStatus === 'GONE') { stacks.delete(name); return no('An error occurred (ValidationError): Stack does not exist'); } return yes({ Stacks: [s] }); }
    if (a.startsWith('cloudformation create-stack')) { stacks.set(body.StackName, { StackStatus: 'CREATE_IN_PROGRESS', next: ['CREATE_COMPLETE'], Tags: body.Tags, Outputs: [{ OutputKey: 'Images', OutputValue: '123456789012.dkr.ecr.eu-central-1.amazonaws.com/mhf-site-tea' }] }); return yes({}); }
    if (a.startsWith('cloudformation update-stack')) { const s = stacks.get(body.StackName), p = Object.fromEntries(body.Parameters.map((x) => [x.ParameterKey, x.ParameterValue])); s.StackStatus = 'UPDATE_IN_PROGRESS'; s.next = [more.breaks ? 'UPDATE_ROLLBACK_COMPLETE' : 'UPDATE_COMPLETE']; s.Outputs = [s.Outputs[0], ...(more.breaks ? [] : [['Address', 'door.elb.example'], ['Words', 'words'], ['Cluster', 'c'], ['Service', 's'], ['Reach', p.Reach], ...(p.Certificate ? [['Certificate', p.Certificate]] : []), ...(JSON.parse(body.TemplateBody).Resources.People ? [['People', 'arn:people']] : [])].map(([OutputKey, OutputValue]) => ({ OutputKey, OutputValue })))]; return yes({}); }
    if (a.startsWith('cloudformation delete-stack')) { stacks.get(name).StackStatus = 'DELETE_IN_PROGRESS'; stacks.get(name).next = ['GONE']; return yes(); }
    if (a.startsWith('cloudformation describe-stack-resources')) return yes({ StackResources: [{ ResourceStatus: 'CREATE_COMPLETE', ResourceType: 'AWS::ECR::Repository', PhysicalResourceId: 'mhf-site-tea' }] });
    if (a.startsWith('cloudformation describe-stack-events')) return yes({ StackEvents: [{ LogicalResourceId: 'Task', ResourceStatus: 'CREATE_FAILED', ResourceStatusReason: 'Resource creation cancelled', Timestamp: new Date() }, { LogicalResourceId: 'Door', ResourceStatus: 'CREATE_FAILED', ResourceStatusReason: 'Too many load balancers', Timestamp: new Date() }] });
    if (a.startsWith('ecr get-login-password')) return yes('the word\n');
    if (a.startsWith('ecr describe-images')) return yes({ imageDetails: [{ imageDigest: `sha256:${'a'.repeat(64)}` }] });
    if (a.startsWith('acm describe')) return yes({ Certificate: { DomainName: 'tea.example.com' } });
    if (a.startsWith('secretsmanager get')) return yes({ SecretString: secrets.get('p') ?? '{}' });
    if (a.startsWith('secretsmanager put')) { secrets.set('p', body.SecretString); return yes({}); }
    if (a.startsWith('logs filter')) return yes({ events: [{ message: JSON.stringify({ kind: 'answer', at: '2026-01-01', form: 'f', values: { q: 'hello' } }) }, { message: 'not one' }] });
    if (a === '--version') return yes(`aws-cli/${more.version ?? '2.33.1'} Python`); if (a === 'configure list-profiles') return yes('me\nwork\n--evil\n'); if (a.startsWith('configure get region')) return yes('eu-central-1\n'); if (a.startsWith('configure get')) return no('');
    if (a.startsWith('login')) { o.started?.({ stdout: { on: (_e, f) => f('Open https://eu-central-1.signin.aws.amazon.com/authorize?x=1 now') }, kill() {} }); return yes(); }
    return yes({});
  };
  const a = createAmazon({ exec, get: async (u) => (/checkip/.test(u) ? { text: async () => more.ip ?? '203.0.113.9\n' } : { ok: true, status: more.cert ? 301 : 200 }), wait: async () => {}, token: async () => 'hf_theToken', patience: { answer: 50, step: 0 } });
  const ask = async (op, x) => { const r = await a.run({ op, ...O, ...x }); if (!r.ok) throw new Error(r.error); return JSON.parse(r.output); };
  rmSync(join(dir, 'sites'), { recursive: true, force: true }); mkdirSync(join(dir, 'sites', 'tea'), { recursive: true }); writeFileSync(join(dir, 'sites', 'tea', 'Dockerfile'), 'FROM x'); if (more.closed) writeFileSync(join(dir, 'sites', 'tea', 'people.mjs'), '');
  return { a, ask, said, bodies, stacks, secrets, put: async (x) => { await ask('aws-put', { agreed: true, ...x }); const j = await a.idle(O); return j; } };
}
test('a site goes up in one stack that carries its tag, open to nobody else unless that was chosen', async () => {
  const s = scene(); await assert.rejects(s.ask('aws-put', {}), /costs money/); assert.equal(s.said.length, 0);
  const j = await s.put({ withToken: true }); assert.equal(j.error, undefined); assert.equal(j.step, 'Running');
  const [make, change] = s.bodies.map(([, b]) => b), p = Object.fromEntries(change.Parameters.map((x) => [x.ParameterKey, x.ParameterValue]));
  assert.equal(make.Parameters, undefined, 'first only the place for images'); assert.deepEqual(make.Tags, [{ Key: TAG, Value: 'tea' }]); assert.equal(p.Reach, '203.0.113.9/32'); assert.match(p.Image, /mhf-site-tea@sha256:a{64}$/); assert.equal(p.Token, 'hf_theToken');
  assert.ok(!s.said.some((x) => /hf_theToken|the word/.test(x)), 'no secret stands in a list of programs'); assert.ok(s.bodies.every(([, , f]) => !existsSync(f)), 'nor is it left in a file');
  assert.ok(s.said.some((x) => x.startsWith('docker build --platform linux/amd64')));
  const st = await s.ask('aws-state'); assert.equal(st.here.link, 'http://door.elb.example'); assert.equal(st.here.all, false);
  assert.deepEqual(await s.ask('aws-answers'), [{ at: '2026-01-01', form: 'f', values: { q: 'hello' } }]);
  const del = await runSites({ op: 'site-delete', id: 'tea' }); assert.match(del.error, /costs money there/); assert.ok(existsSync(join(dir, 'sites', 'tea')));
  await s.ask('aws-remove'); await s.a.idle(O); await new Promise((r) => setTimeout(r, 50)); assert.equal(s.stacks.size, 0); assert.deepEqual(await s.a.standing('tea'), []);
});
test('another account, a stack of somebody else, a wrong address and a missing certificate stop it before anything is made', async () => {
  for (const [more, x, why] of [[{ other: true }, {}, /another account/], [{ out: true }, {}, /not signed in/], [{ closed: true }, {}, /https address/], [{ ip: '<html>' }, {}, /address of your own connection/]]) { const s = scene(more), j = await s.put(x); assert.match(j.error, why); assert.equal(s.bodies.length, 0); }
  const s = scene(); s.stacks.set('mhf-site-tea', { StackStatus: 'CREATE_COMPLETE', Tags: [], Outputs: [] }); assert.match((await s.put({})).error, /did not make/); await assert.rejects(s.ask('aws-things'), /did not make/); await s.ask('aws-remove').then(() => assert.fail('it went on'), (e) => assert.match(e.message, /did not make/)); assert.ok(!s.said.some((x) => /delete-stack|create-stack|update-stack/.test(x)));
  for (const x of [{ profile: '--debug' }, { profile: 'a\nb' }, { region: 'x' }, { region: '../y' }, { id: '../tea' }, { account: '12' }, { certificate: 'arn:x' }]) await assert.rejects(scene().ask('aws-put', { agreed: true, ...x }), undefined, JSON.stringify(x));
});
test('when Amazon cannot do it, the part that failed is named, and an image that did not travel changes nothing', async () => {
  assert.match((await scene({ breaks: true }).put({})).error, /put back what was there before\. Door: Too many load balancers/);
  const s = scene({ offline: true }); assert.match((await s.put({})).error, /could not be sent: no such host/); assert.equal(s.bodies.length, 1);
});
test('closed pages need https, and a person added there is one the site itself accepts', async () => {
  const s = scene({ closed: true, cert: true }), j = await s.put({ certificate: CERT, reach: 'all' }); assert.equal(j.error, undefined); const st = (await s.ask('aws-state')).here; assert.equal(st.link, 'https://tea.example.com'); assert.equal(st.all, true); assert.equal(st.closed, true);
  await assert.rejects(s.ask('aws-people-add', { name: 'Ana', word: 'short' }), /8 characters/); assert.deepEqual(await s.ask('aws-people-add', { name: 'Ana', word: 'correct horse' }), ['Ana']); assert.ok(!s.said.join('\n').includes('correct horse')); assert.ok(!s.secrets.get('p').includes('correct horse')); assert.ok(s.said.at(-1).includes('--force-new-deployment'));
  assert.deepEqual(await s.ask('aws-people-remove', { name: 'Ana' }), []);
  const e = await entry('wörd'); assert.match(e.sum, /^[0-9a-f]{64}$/); assert.match(e.salt, /^[0-9a-f]{32}$/);
});
test('the sign-in happens on the page of Amazon, and only names a program can take are offered', async () => {
  const s = scene(), l = await s.ask('aws-look'); assert.equal(l.login, true); assert.deepEqual(l.profiles, ['me', 'work']); assert.deepEqual(await s.ask('aws-login'), { account: O.account, name: 'pat', root: false }); assert.ok(s.said.some((x) => /aws(?:\.exe)? login --profile me --region eu-central-1$/.test(x)));
  assert.equal((await scene({ version: '2.20.0' }).ask('aws-look')).login, false);
});
test('only the load balancer reaches the site, and nothing that costs by the hour stands there before an image does', () => {
  assert.deepEqual(Object.keys(template('tea', { up: false, closed: true, tls: true, asks: true }).Resources), ['Images']);
  for (const closed of [false, true]) for (const asks of [false, true]) for (const tls of [false, true]) {
    const t = template('tea', { closed, asks, tls }), r = t.Resources; assert.deepEqual(r.SiteRules.Properties.SecurityGroupIngress, [{ IpProtocol: 'tcp', FromPort: 8080, ToPort: 8080, SourceSecurityGroupId: { Ref: 'DoorRules' } }]);
    assert.deepEqual(r.DoorRules.Properties.SecurityGroupIngress.map((x) => [x.FromPort, x.CidrIp]), [[80, { Ref: 'Reach' }], ...(tls ? [[443, { Ref: 'Reach' }]] : [])]); assert.equal(r.Http.Properties.DefaultActions[0].Type, tls ? 'redirect' : 'forward');
    assert.equal(!!r.Key, asks); if (asks) assert.equal(t.Parameters.Token.NoEcho, true); assert.equal(!!r.People, closed); assert.deepEqual(r.Task.Properties.ContainerDefinitions[0].Secrets.map((x) => x.Name), [...(closed ? ['PEOPLE'] : []), ...(asks ? ['HF_TOKEN'] : [])]); assert.ok(JSON.stringify(t).length < 51_200);
  }
});
