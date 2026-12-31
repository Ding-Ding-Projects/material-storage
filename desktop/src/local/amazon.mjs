// A site of the web app builder in a person's own Amazon Web Services account. Everything it makes there
// stands in one CloudFormation stack with a tag of this app, so all of it can be named before it is made,
// is put back by Amazon when a step fails, and goes away together. Amazon's own command line program does
// the talking and keeps the sign-in; no key of the account is ever read here.
import { execFile, spawn } from 'node:child_process';
import { randomBytes, scrypt } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { bring } from './bring.mjs';
import { dataDir } from './where.mjs';

export const TAG = 'material-storage.site';
const ID = /^(?!(?:con|prn|aux|nul|com\d|lpt\d)$)[a-z0-9][a-z0-9-]{0,50}$/, REGION = /^[a-z]{2}(-[a-z]+)+-\d$/, PROFILE = /^[\w.@+ -]{1,64}$/, CERT = /^arn:aws[\w-]*:acm:[a-z0-9-]+:\d{12}:certificate\/[\w-]+$/;
const ref = (Ref) => ({ Ref }), att = (...a) => ({ 'Fn::GetAtt': a }), named = (words) => [{ Key: 'Name', Value: words }];

/** Everything a site needs there. Before there is an image it is only the place that images go to. */
export function template(id, { up: full = true, closed = false, asks = false, tls = false } = {}) {
  const up = (Type, Properties, more = {}) => ({ Type, Properties, ...more }), all = named(`mhf-site-${id}`), to = [{ Type: 'forward', TargetGroupArn: ref('Target') }];
  const door = (FromPort) => ({ IpProtocol: 'tcp', FromPort, ToPort: FromPort, CidrIp: ref('Reach') });
  return {
    AWSTemplateFormatVersion: '2010-09-09', Description: 'A site made with the web app builder of Material Storage',
    ...(full ? { Parameters: { Image: { Type: 'String' }, Reach: { Type: 'String' }, ...(tls ? { Certificate: { Type: 'String' } } : {}), ...(asks ? { Token: { Type: 'String', NoEcho: true } } : {}) } } : {}),
    Resources: { Images: { Type: 'AWS::ECR::Repository', Properties: { RepositoryName: `mhf-site-${id}`, EmptyOnDelete: true, ImageTagMutability: 'IMMUTABLE', ImageScanningConfiguration: { ScanOnPush: true }, LifecyclePolicy: { LifecyclePolicyText: JSON.stringify({ rules: [{ rulePriority: 1, description: 'Keep the last five', selection: { tagStatus: 'any', countType: 'imageCountMoreThan', countNumber: 5 }, action: { type: 'expire' } }] }) } } }, ...(full ? {
      Network: up('AWS::EC2::VPC', { CidrBlock: '10.77.0.0/24', EnableDnsSupport: true, EnableDnsHostnames: true, Tags: all }),
      ...Object.fromEntries(['A', 'B'].flatMap((n, i) => [[`Part${n}`, up('AWS::EC2::Subnet', { VpcId: ref('Network'), CidrBlock: `10.77.0.${i * 64}/26`, AvailabilityZone: { 'Fn::Select': [i, { 'Fn::GetAZs': '' }] }, Tags: all })], [`Part${n}Routes`, up('AWS::EC2::SubnetRouteTableAssociation', { SubnetId: ref(`Part${n}`), RouteTableId: ref('Routes') })]])),
      Gateway: up('AWS::EC2::InternetGateway', { Tags: all }), Joined: up('AWS::EC2::VPCGatewayAttachment', { VpcId: ref('Network'), InternetGatewayId: ref('Gateway') }),
      Routes: up('AWS::EC2::RouteTable', { VpcId: ref('Network'), Tags: all }), WayOut: up('AWS::EC2::Route', { RouteTableId: ref('Routes'), DestinationCidrBlock: '0.0.0.0/0', GatewayId: ref('Gateway') }, { DependsOn: 'Joined' }),
      DoorRules: up('AWS::EC2::SecurityGroup', { GroupDescription: 'Who may open the site', VpcId: ref('Network'), SecurityGroupIngress: [door(80), ...(tls ? [door(443)] : [])], Tags: all }),
      SiteRules: up('AWS::EC2::SecurityGroup', { GroupDescription: 'Only the load balancer reaches the site itself', VpcId: ref('Network'), SecurityGroupIngress: [{ IpProtocol: 'tcp', FromPort: 8080, ToPort: 8080, SourceSecurityGroupId: ref('DoorRules') }], Tags: all }),
      Door: up('AWS::ElasticLoadBalancingV2::LoadBalancer', { Type: 'application', Scheme: 'internet-facing', Subnets: [ref('PartA'), ref('PartB')], SecurityGroups: [ref('DoorRules')], LoadBalancerAttributes: [{ Key: 'routing.http.drop_invalid_header_fields.enabled', Value: 'true' }], Tags: all }, { DependsOn: 'Joined' }),
      Target: up('AWS::ElasticLoadBalancingV2::TargetGroup', { VpcId: ref('Network'), Port: 8080, Protocol: 'HTTP', TargetType: 'ip', HealthCheckPath: '/healthz', HealthCheckIntervalSeconds: 15, HealthyThresholdCount: 2, TargetGroupAttributes: [{ Key: 'deregistration_delay.timeout_seconds', Value: '15' }], Tags: all }),
      Http: up('AWS::ElasticLoadBalancingV2::Listener', { LoadBalancerArn: ref('Door'), Port: 80, Protocol: 'HTTP', DefaultActions: tls ? [{ Type: 'redirect', RedirectConfig: { Protocol: 'HTTPS', Port: '443', StatusCode: 'HTTP_301' } }] : to }),
      ...(tls ? { Https: up('AWS::ElasticLoadBalancingV2::Listener', { LoadBalancerArn: ref('Door'), Port: 443, Protocol: 'HTTPS', SslPolicy: 'ELBSecurityPolicy-TLS13-1-2-2021-06', Certificates: [{ CertificateArn: ref('Certificate') }], DefaultActions: to }) } : {}),
      Words: up('AWS::Logs::LogGroup', { RetentionInDays: 365, Tags: all }),
      ...(asks ? { Key: up('AWS::SecretsManager::Secret', { Description: 'The Hugging Face token the site asks a model with', SecretString: ref('Token'), Tags: all }) } : {}),
      ...(closed ? { People: up('AWS::SecretsManager::Secret', { Description: 'Who may sign in. It holds no password, only what one is checked against', SecretString: '{}', Tags: all }) } : {}),
      Starter: up('AWS::IAM::Role', { AssumeRolePolicyDocument: { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Principal: { Service: 'ecs-tasks.amazonaws.com' }, Action: 'sts:AssumeRole' }] }, ManagedPolicyArns: [{ 'Fn::Sub': 'arn:${AWS::Partition}:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy' }],
        Policies: [...(closed ? ['People'] : []), ...(asks ? ['Key'] : [])].map((n) => ({ PolicyName: `reads-${n.toLowerCase()}`, PolicyDocument: { Version: '2012-10-17', Statement: [{ Effect: 'Allow', Action: 'secretsmanager:GetSecretValue', Resource: ref(n) }] } })), Tags: all }),
      Cluster: up('AWS::ECS::Cluster', { Tags: all }),
      Task: up('AWS::ECS::TaskDefinition', { RequiresCompatibilities: ['FARGATE'], NetworkMode: 'awsvpc', Cpu: '256', Memory: '512', ExecutionRoleArn: att('Starter', 'Arn'), RuntimePlatform: { CpuArchitecture: 'X86_64', OperatingSystemFamily: 'LINUX' }, Tags: all, ContainerDefinitions: [{ Name: 'site', Image: ref('Image'), Essential: true, ReadonlyRootFilesystem: true, LinuxParameters: { InitProcessEnabled: true, Capabilities: { Drop: ['ALL'] } }, PortMappings: [{ ContainerPort: 8080, Protocol: 'tcp' }], Environment: [{ Name: 'ANSWERS', Value: 'log' }, { Name: 'BEHIND', Value: '1' }], Secrets: [...(closed ? [{ Name: 'PEOPLE', ValueFrom: ref('People') }] : []), ...(asks ? [{ Name: 'HF_TOKEN', ValueFrom: ref('Key') }] : [])], LogConfiguration: { LogDriver: 'awslogs', Options: { 'awslogs-group': ref('Words'), 'awslogs-region': ref('AWS::Region'), 'awslogs-stream-prefix': 'site' } } }] }),
      Service: up('AWS::ECS::Service', { Cluster: ref('Cluster'), TaskDefinition: ref('Task'), LaunchType: 'FARGATE', DesiredCount: 1, HealthCheckGracePeriodSeconds: 30, DeploymentConfiguration: { MinimumHealthyPercent: 100, MaximumPercent: 200, DeploymentCircuitBreaker: { Enable: true, Rollback: true } }, NetworkConfiguration: { AwsvpcConfiguration: { AssignPublicIp: 'ENABLED', Subnets: [ref('PartA'), ref('PartB')], SecurityGroups: [ref('SiteRules')] } }, LoadBalancers: [{ ContainerName: 'site', ContainerPort: 8080, TargetGroupArn: ref('Target') }], Tags: all }, { DependsOn: ['Http', 'WayOut'] }),
    } : {}) },
    Outputs: Object.fromEntries([['Images', att('Images', 'RepositoryUri')], ...(full ? [['Address', att('Door', 'DNSName')], ['Words', ref('Words')], ['Cluster', ref('Cluster')], ['Service', ref('Service')], ['Reach', ref('Reach')], ...(tls ? [['Certificate', ref('Certificate')]] : []), ...(closed ? [['People', ref('People')]] : [])] : [])].map(([n, Value]) => [n, { Value }])),
  };
}
/** What costs money there, in the order a bill would show it. Amounts change, so Amazon's own page gives them. */
export const billed = ({ closed, token } = {}) => ['balancer', 'task', 'addresses', 'images', 'words', ...(closed || token ? ['secrets'] : [])];

const plainExec = (file, args, o = {}) => new Promise((done) => { const p = execFile(file, args, { timeout: 60_000, windowsHide: true, maxBuffer: 32 * 1024 * 1024, ...o }, (e, out, err) => done({ ok: !e, out: String(out), err: e ? String(err || e.message).trim() : '', missing: e?.code === 'ENOENT' })); if (o.input !== undefined) p.stdin.end(o.input); o.started?.(p); });
const reason = (said) => said.replace(/^[\s\S]*?An error occurred \((\w+)\)[^:]*:\s*/, '').replace(/\s+/g, ' ').slice(0, 300);
export const entry = async (word) => { const salt = randomBytes(16); return { salt: salt.toString('hex'), sum: await new Promise((ok, no) => scrypt(word.normalize('NFKC'), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? no(e) : ok(k.toString('hex'))))) }; };

export function createAmazon({ exec = plainExec, get = (...a) => fetch(...a), wait = (ms) => new Promise((r) => setTimeout(r, ms)), platform = process.platform, sites = () => join(dataDir(), 'sites'), token, start = (file, args) => spawn(file, args, { detached: true, stdio: 'ignore' }).unref(), patience = { answer: 180_000, step: 4000 } } = {}) {
  const jobs = new Map(); let signing, fetching;
  const own = () => join(dataDir(), 'aws-cli'), listFile = () => join(sites(), 'amazon.json');
  const program = () => [join(own(), 'bin', 'aws'), ...(platform === 'win32' ? ['C:\\Program Files\\Amazon\\AWSCLIV2\\aws.exe'] : ['/usr/local/bin/aws', '/opt/homebrew/bin/aws'])].find((p) => existsSync(p)) ?? 'aws';
  const env = { ...process.env, AWS_PAGER: '', AWS_CLI_AUTO_PROMPT: 'off' };
  const where = (o) => { if (!PROFILE.test(o.profile ?? '') || o.profile.startsWith('-')) throw new Error('Choose a sign-in of Amazon.'); if (!REGION.test(o.region ?? '')) throw new Error('Choose a region of Amazon.'); return ['--profile', o.profile, '--region', o.region, '--output', 'json']; };
  async function aws(o, ...args) {
    const r = await exec(program(), [...args, ...where(o)], { env, timeout: 90_000 });
    if (r.missing) throw new Error('The command line program of Amazon is not on this computer.');
    if (!r.ok) { const e = new Error(/expired|ExpiredToken|Unable to locate credentials|could not be found|session.*(invalid|expired)|login/i.test(r.err) && !/ValidationError/.test(r.err) ? 'You are not signed in to Amazon with that sign-in, or it has ended. Sign in again.' : `Amazon said no: ${reason(r.err)}`); e.said = r.err; throw e; }
    return r.out.trim() ? JSON.parse(r.out) : null;
  }
  /** Hands a request over in a file only this account can read, so nothing private stands in a list of programs. */
  async function withFile(body, f) { const at = await mkdtemp(join(tmpdir(), 'mhf-aws-')); try { const p = join(at, 'request.json'); await writeFile(p, typeof body === 'string' ? body : JSON.stringify(body), { mode: 0o600 }); return await f(`file://${p}`); } finally { await rm(at, { recursive: true, force: true }); } }

  const listed = async () => { try { return JSON.parse(await readFile(listFile(), 'utf8')); } catch { return []; } };
  const note = async (change) => { const l = change(await listed()); await mkdir(sites(), { recursive: true }); const part = `${listFile()}.${randomBytes(4).toString('hex')}`; await writeFile(part, JSON.stringify(l)); await rename(part, listFile()); };
  const same = (a, b) => a.id === b.id && a.account === b.account && a.region === b.region;

  /** The stack of a site, only when it is ours. */
  async function stack(o) {
    const name = `mhf-site-${o.id}`; let s;
    try { [s] = (await aws(o, 'cloudformation', 'describe-stacks', '--stack-name', name)).Stacks; } catch (e) { if (/does not exist/.test(e.said ?? '')) return null; throw e; }
    if (!s.Tags?.some((t) => t.Key === TAG && t.Value === o.id)) throw new Error('Amazon already has a stack with that name which this app did not make, so it is left alone. Give the site another name.');
    return { name, status: s.StackStatus, out: Object.fromEntries((s.Outputs ?? []).map((x) => [x.OutputKey, x.OutputValue])) };
  }
  const link = (s, names) => (!s.out.Address ? '' : s.out.Certificate ? (names?.[0] ? `https://${names[0].replace(/^\*\./, 'www.')}` : '') : `http://${s.out.Address}`);
  /** Follows Amazon to the end of a change, and says which part was the first to fail. */
  async function settle(o, job, words) {
    for (;;) {
      const s = await stack(o); if (!s) return null;
      const parts = (await aws(o, 'cloudformation', 'describe-stack-resources', '--stack-name', s.name)).StackResources ?? [], ready = parts.filter((p) => /_COMPLETE$/.test(p.ResourceStatus) && !/^DELETE/.test(p.ResourceStatus)).length;
      if (job) { job.step = words; job.share = parts.length ? ready / parts.length : 0; }
      if (!/_IN_PROGRESS$/.test(s.status)) {
        if (/^(CREATE|UPDATE)_COMPLETE$/.test(s.status)) return s;
        const events = (await aws(o, 'cloudformation', 'describe-stack-events', '--stack-name', s.name, '--max-items', '100')).StackEvents ?? [], bad = events.filter((e) => /_FAILED$/.test(e.ResourceStatus) && e.ResourceStatusReason && !/cancelled/i.test(e.ResourceStatusReason) && (!job?.from || Date.parse(e.Timestamp) >= job.from)).at(-1);
        throw new Error(job?.stopped ? 'Stopped. Amazon put back what was there before.' : `Amazon could not do it and put back what was there before. ${bad ? `${bad.LogicalResourceId}: ${reason(bad.ResourceStatusReason)}` : s.status}`);
      }
      await wait(patience.step);
    }
  }
  async function who(o) { const w = await aws(o, 'sts', 'get-caller-identity'); return { account: w.Account, name: String(w.Arn).split(/[:/]/).at(-1), root: /:root$/.test(w.Arn) }; }

  async function put(o, job) {
    const at = join(sites(), o.id), step = (t) => { if (job.stopped) throw new Error('Stopped.'); job.step = t; job.share = undefined; job.log.push(t); };
    const run = async (file, args, more = {}) => { const r = await exec(file, args, { timeout: 30 * 60_000, ...more, started: (p) => { job.stop = () => p.kill?.(); const hear = (c) => { for (const l of String(c).split('\n')) if (l.trim()) job.log.push(l.slice(0, 400)); if (job.log.length > 400) job.log.splice(0, job.log.length - 400); }; if (!more.quiet) { p.stdout?.on('data', hear); p.stderr?.on('data', hear); } } }); job.stop = undefined; if (job.stopped) throw new Error('Stopped.'); return r; };
    step('Asking Amazon who you are');
    if ((await who(o)).account !== o.account) throw new Error('This sign-in belongs to another account now than the one you agreed to. Look again before you go on.');
    const closed = existsSync(join(at, 'people.mjs')); if (closed && !o.certificate) throw new Error('Pages with a sign-in need an https address, so that passwords travel locked. Choose a certificate.');
    const key = o.withToken === true ? await token?.() : ''; if (o.withToken === true && !key) throw new Error('Connect a Hugging Face account in the app first.');
    if (exec === plainExec) { step('Getting Docker ready'); await bring().need('docker', (t) => { job.step = t.step; }); }
    const d = await exec('docker', ['version', '--format', '{{.Server.Version}}'], { env }); if (!d.ok) throw new Error(d.missing ? 'Docker is not installed on this computer.' : 'Docker is not running. Start it, then try again.');
    let reach = '0.0.0.0/0';
    if (o.reach !== 'all') { const ip = (await get('https://checkip.amazonaws.com/', { signal: AbortSignal.timeout(15_000) }).then((r) => r.text()).catch(() => '')).trim(); if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) throw new Error('The address of your own connection could not be found, so it could not be opened for you alone.'); reach = `${ip}/32`; }
    const kind = { closed, asks: !!key, tls: !!o.certificate }, tags = [{ Key: TAG, Value: o.id }], name = `mhf-site-${o.id}`;
    const change = (what, more) => withFile({ StackName: name, TemplateBody: JSON.stringify(template(o.id, { ...kind, up: what === 'update-stack' })), Capabilities: ['CAPABILITY_IAM'], Tags: tags, ...more }, (f) => { job.from = Date.now() - 120_000; return aws(o, 'cloudformation', what, '--cli-input-json', f); });
    step('Making a place for the image'); let s = await stack(o);
    if (s && /_IN_PROGRESS$/.test(s.status)) throw new Error('Amazon is still busy with this site. Wait for it, then try again.');
    if (s && !/^(CREATE_COMPLETE|UPDATE_COMPLETE|UPDATE_ROLLBACK_COMPLETE)$/.test(s.status)) throw new Error('An earlier try is stuck at Amazon. Remove it there first, with the button below.');
    if (!s) { await note((l) => [...l.filter((x) => !same(x, o)), { id: o.id, account: o.account, region: o.region, profile: o.profile }]); await change('create-stack', {}); s = await settle(o, job, 'Making a place for the image'); }
    const uri = s.out.Images, stamp = `${new Date().toISOString().slice(0, 10)}-${randomBytes(4).toString('hex')}`, image = `${uri}:${stamp}`;
    step('Building the image'); const b = await run('docker', ['build', '--platform', 'linux/amd64', '--progress', 'plain', '-t', image, '--label', `${TAG}=${o.id}`, at], { env }); if (!b.ok) throw new Error(`Docker could not build it: ${job.log.slice(-3).join(' ')}`);
    try {
      step('Sending the image');
      // The word that lets Docker send lasts twelve hours. It lives in a folder of its own that goes away right after.
      const room = await mkdtemp(join(tmpdir(), 'mhf-ecr-'));
      try {
        const spot = (await exec('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], { env })).out.trim(), alone = { ...env, DOCKER_CONFIG: room, ...(spot && !env.DOCKER_HOST ? { DOCKER_HOST: spot } : {}) };
        const word = await exec(program(), ['ecr', 'get-login-password', ...where(o)], { env, timeout: 60_000 }); if (!word.ok) throw new Error(`Amazon said no: ${reason(word.err)}`);
        const l = await run('docker', ['login', '--username', 'AWS', '--password-stdin', uri.split('/')[0]], { env: alone, input: word.out.trim(), quiet: true }); if (!l.ok) throw new Error(`Docker could not sign in to the place for images: ${l.err.slice(0, 200)}`);
        const p = await run('docker', ['push', image], { env: alone }); if (!p.ok) throw new Error(`The image could not be sent: ${p.err.slice(0, 300)}`);
      } finally { await rm(room, { recursive: true, force: true }); }
      const digest = (await aws(o, 'ecr', 'describe-images', '--repository-name', uri.split('/').slice(1).join('/'), '--image-ids', `imageTag=${stamp}`)).imageDetails[0].imageDigest; if (!/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error('Amazon did not say which image arrived.');
      step('Amazon is making it'); job.changing = true;
      const p = (ParameterKey, ParameterValue) => ({ ParameterKey, ParameterValue });
      await change('update-stack', { Parameters: [p('Image', `${uri}@${digest}`), p('Reach', reach), ...(o.certificate ? [p('Certificate', o.certificate)] : []), ...(key ? [p('Token', key)] : [])] }); s = await settle(o, job, 'Amazon is making it');
    } finally { job.changing = false; await exec('docker', ['rmi', image], { env }); }
    job.stopped = false; step('Waiting for its first answer');
    const until = Date.now() + patience.answer; let good = false;
    while (!good && Date.now() < until) { good = await get(`http://${s.out.Address}/healthz`, { redirect: 'manual', signal: AbortSignal.timeout(8000) }).then((r) => (s.out.Certificate ? r.status === 301 : r.ok), () => false); if (!good) await wait(patience.step); }
    if (!good) throw new Error('Amazon says it runs, but its address did not answer from here yet. A new address can take some minutes to be known. Look again soon.');
    job.address = s.out.Address; step('Running');
  }

  async function act(o) {
    if (o.id !== undefined && !ID.test(o.id)) throw new Error('That site is not here.');
    const spot = `${o.id} ${o.account} ${o.region}`;
    switch (o.op) {
      case 'aws-look': {
        const v = await exec(program(), ['--version'], { env }), version = /aws-cli\/(\S+)/.exec(v.out)?.[1] ?? '', [a, b] = version.split('.').map(Number);
        if (!version) return { version: '', profiles: [], here: await listed(), fetching };
        const l = await exec(program(), ['configure', 'list-profiles'], { env }), profiles = l.out.split(/\r?\n/).filter((x) => PROFILE.test(x) && !x.startsWith('-')), regions = {};
        for (const p of profiles.slice(0, 20)) regions[p] = (await exec(program(), ['configure', 'get', 'region', '--profile', p], { env })).out.trim();
        return { version, login: a > 2 || (a === 2 && b >= 32), profiles, regions, here: await listed(), signing: signing && { profile: signing.profile, link: signing.link }, fetching };
      }
      case 'aws-get': if (!fetching || fetching.error) { fetching = { step: 'Fetching it from Amazon' }; void bring().then(() => { fetching = undefined; }, (e) => { fetching = { step: '', error: e.message }; }); } return null;
      case 'aws-login': {
        where(o); if (signing) signing.stop();
        const get1 = async (k) => (await exec(program(), ['configure', 'get', k, '--profile', o.profile], { env })).out.trim(), sso = await get1('sso_session') || await get1('sso_start_url');
        const mine = signing = { profile: o.profile, stop: () => {} };
        // Amazon's own page takes the password and the code. Only the address of that page is read here.
        const r = await exec(program(), [...(sso ? ['sso', 'login'] : ['login']), '--profile', o.profile, '--region', o.region], { env, timeout: 15 * 60_000, started: (p) => { mine.stop = () => { mine.gone = true; p.kill?.(); }; const hear = (c) => { const u = /https:\/\/[\w.-]+\.(?:amazon|awsapps|amazonaws)\.com\/\S*/.exec(String(c)); if (u) mine.link = u[0]; }; p.stdout?.on('data', hear); p.stderr?.on('data', hear); p.stdin?.end(); } });
        if (signing === mine) signing = undefined;
        if (!r.ok) throw new Error(mine.gone ? 'The sign-in was stopped.' : /Invalid choice|invalid choice/.test(r.err) ? 'This version of the program cannot open the sign-in page. Get the newest one.' : `The sign-in did not finish: ${reason(r.err)}`);
        return who(o);
      }
      case 'aws-login-stop': signing?.stop(); return null;
      case 'aws-logout': { where(o); const r = await exec(program(), ['logout', '--profile', o.profile], { env }), q = await exec(program(), ['sso', 'logout', '--profile', o.profile], { env }); if (!r.ok && !q.ok) throw new Error('Amazon\'s program could not sign out. A sign-in with fixed keys stays until you take them out of its settings file.'); return null; }
      case 'aws-who': return who(o);
      case 'aws-regions': return (await aws(o, 'ec2', 'describe-regions')).Regions.map((r) => r.RegionName).filter((r) => REGION.test(r)).sort();
      case 'aws-certs': return ((await aws(o, 'acm', 'list-certificates', '--certificate-statuses', 'ISSUED')).CertificateSummaryList ?? []).filter((c) => CERT.test(c.CertificateArn)).map((c) => ({ id: c.CertificateArn, name: c.DomainName }));
      case 'aws-plan': return { billed: billed({ closed: existsSync(join(sites(), o.id, 'people.mjs')), token: o.withToken === true }), closed: existsSync(join(sites(), o.id, 'people.mjs')) };
      case 'aws-state': {
        const j = jobs.get(spot), job = j && { step: j.step, share: j.share, done: j.done, error: j.error, log: j.log.slice(-40) }, s = await stack(o); let names = [];
        if (s?.out.Certificate) names = [(await aws(o, 'acm', 'describe-certificate', '--certificate-arn', s.out.Certificate)).Certificate.DomainName];
        return { job, here: s && { status: s.status, address: s.out.Address ?? '', link: link(s, names), name: names[0] ?? '', all: s.out.Reach === '0.0.0.0/0', reach: s.out.Reach ?? '', closed: !!s.out.People } };
      }
      case 'aws-put': {
        if (o.agreed !== true) throw new Error('Say yes to what it makes and what costs money first.');
        where(o); if (!/^\d{12}$/.test(o.account ?? '')) throw new Error('Look at the account first.'); if (o.certificate && !CERT.test(o.certificate)) throw new Error('Choose a certificate.');
        if (jobs.get(spot) && !jobs.get(spot).done) throw new Error('This site is being started already.');
        if (!existsSync(join(sites(), o.id, 'Dockerfile'))) throw new Error('That site is not here.');
        const job = { step: 'Starting', log: [], done: false, o }; jobs.set(spot, job);
        void put(o, job).catch((e) => { job.error = e.message; }).finally(() => { job.done = true; }); return { started: true };
      }
      case 'aws-put-stop': { const j = jobs.get(spot); if (!j || j.done) return null; j.stopped = true; j.stop?.(); if (j.changing) await aws(o, 'cloudformation', 'cancel-update-stack', '--stack-name', `mhf-site-${o.id}`).catch(() => {}); return null; }
      case 'aws-things': { const s = await stack(o); return s ? (await aws(o, 'cloudformation', 'describe-stack-resources', '--stack-name', s.name)).StackResources.filter((r) => r.PhysicalResourceId && !/^DELETE_COMPLETE/.test(r.ResourceStatus)).map((r) => ({ type: r.ResourceType.replace(/^AWS::/, '').replaceAll('::', ' '), name: r.PhysicalResourceId.split(/[/:]/).at(-1) })) : []; }
      case 'aws-remove': {
        if ((await who(o)).account !== o.account) throw new Error('This sign-in belongs to another account now than the one you agreed to. Look again before you go on.');
        if (jobs.get(spot) && !jobs.get(spot).done) throw new Error('This site is being started already.');
        const s = await stack(o), job = { step: 'Removing it at Amazon', log: [], done: false }; jobs.set(spot, job);
        void (async () => { if (s) { await aws(o, 'cloudformation', 'delete-stack', '--stack-name', s.name); await settle(o, job, 'Removing it at Amazon').catch((e) => { throw new Error(e.message.replace('could not do it and put back what was there before', 'could not remove everything')); }); } await note((l) => l.filter((x) => !same(x, o))); jobs.delete(spot); })().catch((e) => { job.error = e.message; }).finally(() => { job.done = true; });
        return null;
      }
      case 'aws-people': case 'aws-people-add': case 'aws-people-remove': {
        const s = await stack(o); if (!s?.out.People) throw new Error('This site has no closed pages at Amazon yet.');
        const now = JSON.parse((await aws(o, 'secretsmanager', 'get-secret-value', '--secret-id', s.out.People)).SecretString || '{}'); if (o.op === 'aws-people') return Object.keys(now);
        const name = String(o.name ?? ''); if (!/^[\p{L}\p{N}][\p{L}\p{N} ._@-]{0,59}$/u.test(name)) throw new Error('Give a name of letters, numbers, spaces and . _ @ -');
        if (o.op === 'aws-people-add') { if (String(o.word ?? '').length < 8) throw new Error('A password has at least 8 characters.'); now[name] = await entry(String(o.word)); } else delete now[name];
        await withFile({ SecretId: s.out.People, SecretString: JSON.stringify(now) }, (f) => aws(o, 'secretsmanager', 'put-secret-value', '--cli-input-json', f));
        // The list is read when the site starts, so a fresh one takes over from the one that runs.
        await aws(o, 'ecs', 'update-service', '--cluster', s.out.Cluster, '--service', s.out.Service, '--force-new-deployment'); return Object.keys(now);
      }
      case 'aws-answers': {
        const s = await stack(o); if (!s?.out.Words) throw new Error('The site is not running, so its answers cannot be read now.');
        const r = await aws(o, 'logs', 'filter-log-events', '--log-group-name', s.out.Words, '--filter-pattern', '{ $.kind = "answer" }', '--max-items', '1000');
        return (r.events ?? []).flatMap((e) => { try { const { at, form, values } = JSON.parse(e.message); return [{ at, form, values }]; } catch { return []; } }).reverse().slice(0, 300);
      }
      default: throw new Error('That action is not allowed.');
    }
  }
  /** The newest program from Amazon itself. On Windows and a Mac its own installer opens and asks; on Linux it goes into a folder of this app. */
  async function bring() {
    const room = await mkdtemp(join(tmpdir(), 'mhf-awscli-')), file = platform === 'win32' ? 'AWSCLIV2.msi' : platform === 'darwin' ? 'AWSCLIV2.pkg' : `awscli-exe-linux-${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}.zip`, to = join(room, file);
    const r = await get(`https://awscli.amazonaws.com/${file}`); if (!r.ok) throw new Error('Amazon did not give the program. Try again later.');
    await pipeline(Readable.fromWeb(r.body), createWriteStream(to));
    if (platform === 'win32') {
      const s = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$env:PSModulePath="$PSHOME\\Modules"; $s = Get-AuthenticodeSignature -LiteralPath '${to.replaceAll("'", "''")}'; "$($s.Status) $($s.SignerCertificate.Subject)"`], {}); if (!/^Valid .*O=("?)Amazon/m.test(s.out)) throw new Error('The program from Amazon is not signed by Amazon, so it was not opened.');
      start('msiexec.exe', ['/i', to]); return;
    }
    if (platform === 'darwin') { const s = await exec('pkgutil', ['--check-signature', to], {}); if (!s.ok || !/AMZN Mobile LLC/.test(s.out)) throw new Error('The program from Amazon is not signed by Amazon, so it was not opened.'); start('open', [to]); return; }
    try {
      let u = await exec('unzip', ['-q', to, '-d', room], { timeout: 180_000 }); if (u.missing) { const z = await bring().need('7zz').catch(() => undefined); if (z) u = await exec(z, ['x', '-y', `-o${room}`, to], { timeout: 180_000 }); } if (!u.ok) throw new Error(u.missing ? 'Unpacking it needs the program unzip, which is not on this computer.' : 'The program from Amazon could not be unpacked.');
      const i = await exec(join(room, 'aws', 'install'), ['--install-dir', join(own(), 'program'), '--bin-dir', join(own(), 'bin'), '--update'], { timeout: 180_000 }); if (!i.ok) throw new Error(`The program from Amazon could not be put in place: ${i.err.slice(0, 200)}`);
    } finally { await rm(room, { recursive: true, force: true }); }
  }
  return {
    run: async (o) => { try { return { ok: true, output: JSON.stringify(await act(o) ?? null), changed: false }; } catch (e) { return { ok: false, output: '', error: e instanceof Error ? e.message : String(e) }; } },
    /** Where a site still stands at Amazon, so that nobody throws away its project while it goes on costing money. */
    standing: async (id) => (await listed()).filter((x) => x.id === id), bring, stack, idle: (o) => { const j = jobs.get(`${o.id} ${o.account} ${o.region}`); return new Promise((ok) => { const t = setInterval(() => { if (!j || j.done) { clearInterval(t); ok(j); } }, 20); }); },
  };
}
let one;
export const amazon = (o) => (one ??= createAmazon(o));
