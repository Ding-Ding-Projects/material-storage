// What Proxmox can do only in its shell: that nothing is missing, that every form makes a sound command, and that no name
// or value a person types can turn into a command of its own.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FILES, JOBS, LOOKS, PARTS } from '../src/views/tools/proxmox/shell/index';
import { blocks } from '../src/views/tools/proxmox/shell/disks';
import { changed, counted, readConf, writeConf, fileOf } from '../src/views/tools/proxmox/shell/files';
import { Job, start, V, wrong } from '../src/views/tools/proxmox/shell/kit';
import { SOURCES } from '../src/views/tools/proxmox/shell/sources';
import { poolTree } from '../src/views/tools/proxmox/shell/zfs';
import cli from './proxmox-shell.json';

function shell(name: 'sh' | 'bash') {
  if (process.platform === 'win32' && process.env.ProgramFiles) {
    const exe = join(process.env.ProgramFiles, 'Git', 'bin', name + '.exe');
    if (existsSync(exe)) return exe;
  }
  return name;
}

const KNOWN = /^(vms|cts|guests|allguests|nodes|storages( \w+)?)$/;
/** A value that fits the field, for one that only takes certain ones. */
const fits: Record<string, string> = { vmid: '100', ds: 'tank/media', snap: 'tank/media@one', pool: 'tank', kernel: '6.17.4-1-pve', part: '/dev/sdz2', disk: '/dev/sdz', disks: '/dev/sdy,/dev/sdz', dev: '/dev/sdz1', good: '/dev/sdy', new: '/dev/sdz', old: '/dev/sdy', vg: 'pve', lv: 'pve/data', pv: '/dev/sdz1', by: '20G', size: '8G', most: '1G', unit: 'pveproxy.service', pkg: 'htop', pkgs: 'htop,tmux', nic: 'nic0', bridge: 'vmbr1', in: 'vmbr0', out: 'vmbr0', net: '10.10.10.0/24', to: 'tank/copy', host: '192.168.1.5', storage: 'tank', file: '/mnt/usb/a b.vmdk', vol: 'tank:vm-100-disk-0', source: 'esxi:a/b.vmx', cards: '01:00.0,01:00.1', card: '01:00.0', mod: 'nouveau', zone: 'America/Toronto', user: 'pat', id: '100-0', key: 'ssh-ed25519 AAAAC3Nz pat', print: 'SHA256:abc', osd: '3', pg: '2.1f', code: 'OSD_DOWN', crash: '2027-01-01_x', name: 'name1', newid: '123', word: 'iommu=pt', entry: '0001', version: '1.2.3', dst: '10.0.5.0/24', via: '10.0.0.1', time: '30 3 * * 1', portal: '10.0.0.5', target: 'iqn.2027-01.example:a', nqn: 'nqn.2027-01.example:a', address: '10.0.0.9', from: 'outside', servers: '192.168.1.1', pid: '4711', port: '443', a: '/mnt/a', b: '/mnt/b', at: '/mnt/usb', src: '10.0.0.5:/a b', gb: '8', n: '4', votes: '1', uid: '1000', gid: '1000', image: 'vm-100-disk-0', driver: 'usbhid-ups', url: 'http://10.0.0.1:3142', mail: 'root', line: 'echo hi', value: 'on', prop: 'quota', w: '1', min: '5', secs: '10', swapfile: '/swapfile', fast: 'pve/fast', dir: '/mnt/usb', map: 'mpatha', node: 'pve2', sure: 'pve1', listen: '10.0.0.5', allow: '10.0.0.0/8', path: '/', lbaf: '1', only: 'osd.3' };
const own: Record<string, V> = { 'zpool-set': { value: 'on' }, 'move-id': { to: '222' }, 'n-pin': { to: 'lan0' }, 'n-portin': { to: '10.0.0.5:443' }, 'fw-what': { to: 'vm100' }, 'mail-relay': { from: 'a@example.com', to: 'b@example.com' }, 'mail-try': { to: 'root' }, 'ct-pull': { from: '/a', to: '/b' }, 'ct-push': { from: '/a', to: '/b', user: 'root' }, 'move-dead': { from: 'pve3' }, 'image-convert': { out: '/mnt/b.qcow2', to: 'qcow2' }, 'lv-create': { size: '20G', pool: '' }, 'log-size': { most: '1G' }, 'ce-release': { name: 'squid' }, 'zfs-send': { host: '', to: 'backup/media' } };
/** Every way a form can be filled in that changes its command: each choice once, and every switch on and off. */
function ways(j: Job): V[] {
  const base: V = start(j), guestly = j.f.find((x) => x.n === 'vmid')?.rx?.test('vm100'); for (const x of j.f) if (!x.opts && x.kind !== 'yes' && (own[j.id]?.[x.n] ?? fits[x.n]) !== undefined) base[x.n] = own[j.id]?.[x.n] ?? fits[x.n]; if (guestly) base.vmid = 'vm100'; if (j.f.some((x) => x.n === 'pass')) base.pass = 'correct horse';
  const out = [base]; for (const x of j.f) { if (x.opts) for (const [v] of x.opts) out.push({ ...base, [x.n]: v }); else if (x.kind === 'yes') out.push({ ...base, [x.n]: '1' }, { ...base, [x.n]: '' }); else if (!x.must) out.push({ ...base, [x.n]: '' }); } if (guestly) out.push({ ...base, vmid: 'ct101' }); return out;
}
/** Whether every place the sign stands is between single quotes, where a shell reads nothing but the sign itself. */
function quoted(cmd: string, sign: string): boolean {
  let q = '', i = 0; for (; i < cmd.length; i++) { if (cmd.startsWith(sign, i)) { if (q !== "'") return false; i += sign.length - 1; continue; } const c = cmd[i]; if (q === "'") { if (c === "'") q = ''; } else if (c === '\\') i++; else if (q === '"') { if (c === '"') q = ''; } else if (c === "'" || c === '"') q = c; } return true;
}

describe('the jobs of the shell', () => {
  it('each has a name of its own, a place, words in both languages, and lists that exist', () => {
    const ids = [...JOBS, ...LOOKS].map((j) => j.id); expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([]); const bad: string[] = [], kinds = new Set(JOBS.flatMap((j) => j.on ?? []));
    for (const j of JOBS) { if (!PARTS.some((p) => p.id === j.area)) bad.push(`${j.id}: no area`); for (const w of [j.t, j.s, ...j.f.flatMap((x) => [x.t, ...(x.opts ?? []).map((y): [string, string] => [y[1], y[2]]), ...(x.hint ? [x.hint] : [])])]) if (!w[0] || !w[1]) bad.push(`${j.id}: ${w}`); for (const x of j.f) if (x.from && !SOURCES[x.from] && !KNOWN.test(x.from)) bad.push(`${j.id}: ${x.from}`); }
    for (const l of LOOKS) for (const a of l.add ?? []) if (!JOBS.some((j) => j.id === a)) bad.push(`${l.id}: ${a}`); for (const k of ['zpool', 'vdev', 'vgroup', 'zset', 'zsnap', 'disk', 'part', 'vg', 'pv', 'lv', 'thin', 'mount', 'btrfs', 'mpath', 'iscsi', 'kernel', 'esp', 'efi', 'cmdword', 'card', 'locked', 'unit', 'timer', 'cron', 'nic', 'repl', 'upd', 'held', 'broken', 'rootkey', 'sysuser', 'root', 'swap', 'ksm', 'cwarn', 'cflag', 'ccrash', 'vm', 'ct', 'guest', 'quorum', 'voter', 'qdevice', 'link']) if (!kinds.has(k)) bad.push(`nothing for ${k}`); expect(bad).toEqual([]);
  });
  it('cover every command that Proxmox has only in its shell', () => {
    const has = new Set(JOBS.flatMap((j) => j.was ?? [])), { inner, web } = other;
    expect(Object.keys(cli).filter((c) => !has.has(c) && !inner.includes(c) && !web.includes(c))).toEqual([]);
  });
  it('are all in the list for people', () => {
    const file = join(process.cwd(), '../docs/PROXMOX.md'), was = readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), only = Object.keys(cli).filter((c) => !other.inner.includes(c) && !other.web.includes(c)), safe = (t: string) => t.replace(/\|/g, '\\|').replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;'));
    const text = [`${only.length} commands of Proxmox have no other way in. Each has a form:`, '', '| Command | Where |', '| --- | --- |', ...only.map((c) => `| \`${c}\` | ${[...new Set(JOBS.filter((j) => j.was?.includes(c)).map((j) => `${PARTS.find((p) => p.id === j.area)!.t[0]}: ${j.t[0]}`))].map(safe).join('<br>')} |`), '', `With the work around them there are ${JOBS.length} forms and ${FILES.length} settings files:`, '', ...PARTS.filter((p) => p.id !== 'files').map((p) => `- **${p.t[0]}:** ${JOBS.filter((j) => j.area === p.id).map((j) => j.t[0]).map(safe).join(', ')}.`), `- **Settings files:** ${FILES.map((f) => `\`${f.path}\``).join(', ')}.`].join('\n'), now = was.replace(/(<!-- lists:[^\n]*\n)[\s\S]*(<!-- end -->)/, (_m, a: string, b: string) => `${a}\n${text}\n\n${b}`);
    if (process.env.WRITE) writeFileSync(file, now); expect(now === was || !!process.env.WRITE, 'docs/PROXMOX.md is older than the jobs. Run this test with WRITE=1.').toBe(true);
  });
  const other = { /** Parts that the programs of Proxmox only call among themselves. */ inner: ['qm mtunnel', 'qm vncproxy', 'qm cleanup', 'pct mtunnel', 'pvecm mtunnel', 'pvesr prepare-local-job', 'pvesr finalize-local-job', 'pvesr set-state', 'pvesubscription set-offline-key', 'pvesm apiinfo'],
      /** The same can be asked through the web page's own way in, and the pages of this app do. */ web: ['qm remote-migrate', 'pct remote-migrate', 'qm status', 'pct status', 'qm guest exec', 'qm monitor', 'qm terminal', 'pct console', 'pct enter', 'pvesm prune-backups', 'pveum user tfa delete', 'pveum user tfa list', 'pveum user token permissions', 'pvecm add', 'pveceph osd details', 'pvenode acme account register', 'pveam update', 'pveam available', 'pveam list', 'pveam remove'] };
  it('use only options those commands know', () => {
    const bad: string[] = []; for (const j of JOBS) for (const v of ways(j)) for (const l of j.cmd(v, 'pve1').split(/\n|;|&&|\|\||\|/)) for (const [c, d] of Object.entries(cli) as [string, { fields: string[] }][]) { const m = new RegExp(`(?:^|\\s)${c} (.*)$`).exec(l); if (m) for (const o of m[1].matchAll(/(?:^|\s)--([a-z][\w-]*)/g)) if (!d.fields.includes(o[1])) bad.push(`${j.id}: ${c} --${o[1]}`); } expect([...new Set(bad)]).toEqual([]);
  });
  it('fill in to commands a shell can read', () => {
    const all = JOBS.flatMap((j) => ways(j).map((v) => [j.id, j.cmd(v, 'pve1'), wrong(j, v)] as const)), dir = mkdtempSync(join(tmpdir(), 'ms-jobs-')); expect(all.filter(([, , w]) => Object.keys(w).length > 2).map(([id, , w]) => `${id}: ${Object.keys(w)}`)).toEqual([]);
    const seen = new Set<string>(), bad: string[] = [], file = join(dir, 'one.sh'); for (const l of LOOKS) seen.add(`${l.id}\0${l.cmd}`); for (const [n, x] of Object.entries(SOURCES)) seen.add(`${n}\0${x.cmd}`); for (const [id, c] of all) { expect(c, id).not.toMatch(/undefined|\[object|NaN/); seen.add(`${id}\0${c}`); }
    // All of them as functions of one file, so bash starts only once.
    const l = [...seen].map((x) => x.split('\0')); writeFileSync(file, l.map(([id, c], i) => `# ${id}\nf${i}() {\n${c}\n:\n}\n`).join('')); const r = spawnSync(shell('bash'), ['-n', file], { encoding: 'utf8' }); if (r.stderr) bad.push(r.stderr.slice(0, 2000)); expect(bad).toEqual([]); expect(l.length).toBeGreaterThan(700);
  }, 60_000);
  it('keep whatever a person types as one word', () => {
    const SIGN = '$(reboot)`id`', bad: string[] = []; let tried = 0;
    for (const j of JOBS) for (const x of j.f) { if (x.opts || x.kind === 'yes' || x.kind === 'number') continue; for (const shape of [SIGN, `a'${SIGN}'b`, `/x ${SIGN}`, `a:${SIGN}`, `a@${SIGN}`]) for (const w of ways(j).slice(0, 12)) { const v = { ...w, [x.n]: shape }; if (x.when && !x.when(v)) continue; if (wrong(j, v)[x.n]) continue; tried++; const c = j.cmd(v, 'pve1'); if (!quoted(c, SIGN)) bad.push(`${j.id} ${x.n}: ${c.slice(0, 200)}`); } }
    expect([...new Set(bad)]).toEqual([]); expect(tried).toBeGreaterThan(300);
  });
  it('do not let a value pass as an option', () => { const bad: string[] = []; for (const j of JOBS) for (const x of j.f) if (!x.opts && !x.free && x.kind !== 'yes' && x.kind !== 'secret' && x.kind !== 'area' && !wrong(j, { ...start(j), ...fits, [x.n]: '--force', ...(x.when ? {} : {}) })[x.n] && !(x.when && !x.when({ ...start(j), ...fits }))) bad.push(`${j.id} ${x.n}`); expect(bad).toEqual([]); });
  it('never put a password into the command', () => { for (const j of JOBS) if (j.f.some((x) => x.kind === 'secret')) for (const v of ways(j)) { expect(j.cmd(v, 'pve1'), j.id).not.toContain('correct horse'); } expect(JOBS.filter((j) => j.f.some((x) => x.kind === 'secret') && !j.input).map((j) => j.id)).toEqual([]); });
  it('ask before anything that deletes, erases or stops', () => {
    const bad: string[] = []; for (const j of JOBS) if (!j.look) for (const v of ways(j)) { const c = j.cmd(v, 'pve1'), a = typeof j.ask === 'function' ? j.ask(v) : j.ask; if (!a && /\b(zpool destroy|zfs destroy|wipefs|sgdisk --zap|lvremove|vgremove|mkfs|dd if=\/dev\/zero|blkdiscard|qm stop|rm -rf|systemctl reboot|userdel|pveceph purge|pvecm expected)\b/.test(c) && !/--one-file-system|mktemp -d/.test(c)) bad.push(j.id); } expect([...new Set(bad)]).toEqual([]);
    // What is lost for good wants the name typed.
    for (const id of ['zpool-destroy', 'zfs-destroy', 'disk-wipe', 'vg-remove', 'lv-remove', 'fs-make', 'zfs-rollback', 'esp-format', 'c-expected', 'c-leave', 'user-drop', 'ce-zap']) { const j = JOBS.find((x) => x.id === id)!, a = typeof j.ask === 'function' ? j.ask(ways(j)[0]) : j.ask; expect(a?.type, id).toBeTruthy(); }
  });
  it('send a nested command whole', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ms-nest-')); for (const n of ['ssh', 'zfs']) { writeFileSync(join(dir, n), n === 'ssh' ? '#!/bin/sh\nfor a; do l=$a; done\nexec sh -c "$l"\n' : `#!/bin/sh\ncase "$1" in send|receive) ;; *) exit 1;; esac\nfor a; do printf '[%s]' "$a"; done > "./$1.log"\n`); chmodSync(join(dir, n), 0o755); }
    const j = JOBS.find((x) => x.id === 'zfs-send')!;
    // Set the path inside the shell so the test doubles win on both Windows and Unix.
    const command = j.cmd({ snap: "tank/it's $(touch x)@a", host: 'root@h', to: 'b/c', deep: '1' }, 'pve1');
    const result = spawnSync(shell('bash'), ['-c', 'export PATH="$PWD:$PATH"\n' +
      '[[ "$(command -v ssh)" == "$PWD/ssh" && "$(command -v zfs)" == "$PWD/zfs" ]] || exit 1\n' + command],
      { cwd: dir, encoding: 'utf8' });
    expect(result.status, result.error?.message ?? result.stderr).toBe(0);
    // Both ends of the pipe run concurrently, so never interleave their arguments.
    expect(readFileSync(join(dir, 'send.log'), 'utf8')).toContain("[tank/it's $(touch x)@a]");
    expect(readFileSync(join(dir, 'receive.log'), 'utf8')).toContain('[receive][-u][b/c]'); expect(existsSync(join(dir, 'x'))).toBe(false);
  });
});

describe('what programs write', () => {
  it('a pool is read drive by drive', () => {
    const t = '  pool: tank\n state: DEGRADED\n  scan: none requested\nconfig:\n\n\tNAME                          STATE     READ WRITE CKSUM\n\ttank                          DEGRADED     0     0     0\n\t  mirror-0                    DEGRADED     0     0     0\n\t    /dev/disk/by-id/ata-A     ONLINE       0     0     3\n\t    /dev/disk/by-id/ata-B     OFFLINE      0     0     0\n\tcache\n\t  /dev/nvme0n1                ONLINE       0     0     0\n\nerrors: No known data errors\n', r = poolTree(t);
    expect(r.map((x) => [x.k, x.t, x.deep ?? 0, x.lamp])).toEqual([['zpool', 'tank', 0, 'paused'], ['vgroup', 'mirror-0', 1, 'paused'], ['vdev', 'ata-A', 2, 'paused'], ['vdev', 'ata-B', 2, 'error'], ['', r[4].t, 0, undefined], ['vdev', 'nvme0n1', 1, 'running']]); expect(r[2].with).toMatchObject({ pool: 'tank', dev: '/dev/disk/by-id/ata-A' });
  });
  it('disks are read with what lies on them', () => { const r = blocks(JSON.stringify({ blockdevices: [{ name: 'sda', path: '/dev/sda', size: 1000, type: 'disk', children: [{ name: 'sda1', path: '/dev/sda1', size: 500, type: 'part', fstype: 'ext4', mountpoints: ['/x'] }] }, { name: 'sdb', path: '/dev/sdb', size: 9, type: 'disk', mountpoints: [null] }, { name: 'loop0', type: 'loop' }] })); expect(r.map((x) => [x.k, x.t, x.deep, !!x.tag])).toEqual([['disk', 'sda', 0, false], ['part', 'sda1', 1, false], ['disk', 'sdb', 0, true]]); });
});

describe('settings files', () => {
  const c = fileOf('vzdump')!, t = '# vzdump default settings\n\n#tmpdir: DIR\n#bwlimit: KBPS\nmode: snapshot\n';
  it('change only what was changed', () => { const v = readConf(c, t); expect(v).toEqual({ mode: 'snapshot' }); const n = writeConf(c, t, { ...v, bwlimit: '204800', mode: '' }); expect(n).toBe('# vzdump default settings\n\n#tmpdir: DIR\n#bwlimit: KBPS\nbwlimit: 204800\n'); expect(writeConf(c, t, v)).toBe(t); });
  it('shell files are quoted so that nothing runs', () => { const g = fileOf('pveproxy')!, n = writeConf(g, 'ALLOW_FROM="10.0.0.0/8"\n', { ALLOW_FROM: '10.0.0.0/8', CIPHERS: 'a"$(reboot)`id`' }); expect(n).toBe('ALLOW_FROM="10.0.0.0/8"\nCIPHERS="a\\"\\$(reboot)\\`id\\`"\n'); expect(readConf(g, n).CIPHERS).toBe('a"$(reboot)`id`'); const r = spawnSync(shell('sh'), ['-c', `${n}\nprintf %s "$CIPHERS"`], { encoding: 'utf8' }); expect(r.stdout).toBe('a"$(reboot)`id`'); });
  it('parts of an ini file stay apart', () => { const g = fileOf('ceph-conf')!, x = '[global]\n\tpublic_network = 10.0.0.0/24\n\n[client]\n\tkeyring = a\n', n = writeConf(g, x, { public_network: '10.0.0.0/24', osd_pool_default_size: '3' }); expect(n).toBe('[global]\n\tpublic_network = 10.0.0.0/24\n\tosd_pool_default_size = 3\n\n[client]\n\tkeyring = a\n'); });
  it('what changes is shown', () => { expect(changed('a\nb\nc\n', 'a\nx\nc\nd\n').filter(([k]) => k !== ' ')).toEqual([['-', 'b'], ['+', 'x'], ['+', 'd']]); });
  it('the version of the cluster file goes up by itself', () => { const a = 'totem {\n  config_version: 7\n}\n'; expect(counted(`${a}x`, a)).toContain('config_version: 8'); expect(counted(a.replace('7', '9'), a)).toContain('config_version: 9'); });
  it('each has both languages and a place', () => { for (const f of FILES) { expect(f.path, f.id).toMatch(/^\/etc\//); for (const w of [f.t, f.s, ...f.f.map((x) => x.t)]) expect(w[0] && w[1], f.id).toBeTruthy(); } expect(new Set(FILES.map((f) => f.id)).size).toBe(FILES.length); });
});
