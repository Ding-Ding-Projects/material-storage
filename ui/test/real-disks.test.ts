// The jobs for ZFS, LVM, BTRFS and disks, on real kernels and real programs: disks made of files, on a machine that is
// thrown away afterwards. It erases what it is given, so it only runs where REAL_DISKS says so.
//   sudo REAL_DISKS=yes-erase-them npx vitest run test/real-disks.test.ts
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LOOKS, jobOf } from '../src/views/tools/proxmox/shell/index';
import { Row, start, V, wrong } from '../src/views/tools/proxmox/shell/kit';
import { wrap } from '../src/views/tools/proxmox/shell/reach';

const go = process.env.REAL_DISKS === 'yes-erase-them' && process.getuid?.() === 0, DIR = '/var/tmp/ms-disks', d: string[] = [], tried = new Set<string>();
const sh = (c: string, input = '') => { const r = spawnSync('/bin/sh', ['-c', c], { input, encoding: 'utf8', timeout: 120_000 }); return { code: r.status ?? -1, out: r.stdout, err: r.stderr }; };
/** What the page would do after the form was filled in. */
function run(id: string, v: V = {}, fails = false): string {
  const j = jobOf(id)!, all = start(j, v), no = wrong(j, all); expect(no, `${id} turned something away`).toEqual({}); tried.add(id);
  const r = sh(wrap(j.cmd(all, 'pve1'), 'root'), j.input?.(all) ?? ''); if (!fails && r.code) throw new Error(`${id} ended with ${r.code}:\n${j.cmd(all, 'pve1')}\n${r.out}${r.err}`); if (fails) expect(r.code, id).not.toBe(0); return r.out + r.err;
}
const look = (id: string): Row[] => { const l = LOOKS.find((x) => x.id === id)!, r = sh(wrap(l.cmd, 'root')); expect(r.code, `${id}: ${r.err}`).toBe(0); return l.read(r.out); };
const has = (id: string, t: string): Row => { const r = look(id).find((x) => x.t === t || Object.values(x.with ?? {}).includes(t)); if (!r) throw new Error(`${t} is not in ${id}: ${JSON.stringify(look(id)).slice(0, 1500)}`); return r; };

describe.skipIf(!go)('on disks that may be erased', () => {
  beforeAll(() => {
    mkdirSync(DIR, { recursive: true }); mkdirSync('/dev/disk/by-id', { recursive: true });
    for (let i = 0; i < 8; i++) { execFileSync('truncate', ['-s', '700M', `${DIR}/${i}`]); const x = execFileSync('losetup', ['-P', '-f', '--show', `${DIR}/${i}`], { encoding: 'utf8' }).trim(); d.push(x); const id = `/dev/disk/by-id/ms-${i}`; if (!existsSync(id)) symlinkSync(x, id); }
  });
  afterAll(() => { for (const x of d) spawnSync('losetup', ['-d', x]); console.log(`${tried.size} jobs ran on real disks: ${[...tried].join(', ')}`); });

  it('ZFS: a pool and its drives', () => {
    expect(run('zpool-try', { pool: 'tank', level: '', disks: d[2] }, true)).toMatch(/tank/); run('zpool-create', { name: 'tank', level: '', disks: d[0] }); has('zpools', 'tank'); expect(run('disk-wipe', { disk: d[0] }, true)).toMatch(/still in use: tank/); run('zpool-attach', { pool: 'tank', dev: d[0], disk: d[1] }); expect(look('zstatus').length).toBeGreaterThan(2);
    run('zpool-offline', { pool: 'tank', dev: d[1] }); expect(JSON.stringify(look('zpools'))).toMatch(/DEGRADED|degraded|drive|Drive/i); run('zpool-online', { pool: 'tank', dev: d[1] }); run('zpool-replace', { pool: 'tank', dev: d[1], disk: d[2] }); sh('zpool wait -t replace,resilver tank');
    run('zpool-try', { pool: 'tank', level: 'mirror', disks: `${d[3]},${d[4]}` }); run('zpool-add', { pool: 'tank', level: 'mirror', disks: `${d[3]},${d[4]}` }); run('zpool-scrub', { pool: 'tank' }); sh('zpool wait -t scrub tank'); look('zscan');
    for (const j of ['zpool-clear', 'zpool-trim', 'zpool-get', 'zpool-history', 'zpool-iostat', 'zpool-upgrade']) run(j, { pool: 'tank' }); run('zpool-events'); run('zpool-set', { pool: 'tank', prop: 'autoexpand', value: 'on' });
  }, 300_000);
  it('ZFS: folders, disks, snapshots and locks', () => {
    run('zfs-create', { ds: 'tank', name: 'media', compression: 'zstd' }); run('zfs-create', { ds: 'tank', name: 'secret', lock: '1', pass: 'correct horse' }); run('zfs-volume', { ds: 'tank', name: 'disk0', size: '64M' }); has('zsets', 'tank/media'); has('zsets', 'tank/secret'); has('zsets', 'tank/disk0');
    writeFileSync('/tank/media/note', 'one'); run('zfs-snap', { ds: 'tank/media', name: 'one' }); has('zsnapshots', 'tank/media@one'); writeFileSync('/tank/media/note', 'two'); writeFileSync('/tank/media/new file', 'x'); expect(run('zfs-diff', { snap: 'tank/media@one' })).toMatch(/note/); run('zfs-rollback', { snap: 'tank/media@one' }); expect(readFileSync('/tank/media/note', 'utf8')).toBe('one');
    run('zfs-clone', { snap: 'tank/media@one', to: 'tank/copy' }); run('zfs-promote', { ds: 'tank/copy' }); run('zfs-promote', { ds: 'tank/media' }); run('zfs-destroy', { ds: 'tank/copy' }); run('zfs-hold', { snap: 'tank/media@one' }); run('zfs-snapdrop', { snap: 'tank/media@one' }, true); run('zfs-hold', { snap: 'tank/media@one', what: 'release' });
    run('zfs-send', { snap: 'tank/media@one', to: 'tank/there' }); has('zsets', 'tank/there'); run('zfs-set', { ds: 'tank/media', prop: 'quota', value: '100M' }); run('zfs-get', { ds: 'tank/media' }); run('zfs-inherit', { ds: 'tank/media', prop: 'compression' }); run('zfs-space', { ds: 'tank' }); run('zfs-rename', { ds: 'tank/there', to: 'tank/here' });
    run('zfs-lock', { ds: 'tank/secret' }); run('zfs-unlock', { ds: 'tank/secret', pass: 'wrong word' }, true); run('zfs-unlock', { ds: 'tank/secret', pass: 'correct horse' }); run('zfs-password', { ds: 'tank/secret', pass: 'battery staple' }); run('zfs-lock', { ds: 'tank/secret' }); run('zfs-unlock', { ds: 'tank/secret', pass: 'battery staple' });
    run('zfs-mount', { ds: 'tank/media', what: 'unmount' }); run('zfs-mount', { ds: 'tank/media' }); run('zfs-snapdrop', { snap: 'tank/media@one' }); run('zfs-arcsee');
  }, 300_000);
  it('ZFS: away and back, in two, and gone', () => {
    run('zpool-export', { pool: 'tank' }); expect(look('zpools').some((x) => x.t === 'tank')).toBe(false); run('zpool-import', { pool: 'tank' }); has('zpools', 'tank'); run('zpool-split', { pool: 'tank', name: 'half' }); run('zpool-import', { pool: 'half', as: 'second' }); run('zpool-destroy', { pool: 'second' }); run('zpool-destroy', { pool: 'tank' }); expect(look('zpools')).toEqual([]);
    for (const x of d) sh(`for p in $(lsblk -lnpo NAME ${x} | tac); do zpool labelclear -f $p; wipefs -a $p; done; sgdisk --zap-all ${x}; partprobe ${x}; udevadm settle`);
  }, 300_000);
  it('disks: divided, filled, opened as a folder, and wiped', () => {
    run('disk-table', { disk: d[0] }); run('part-new', { disk: d[0], size: '300M' }); const p = `${d[0]}p1`; run('fs-make', { dev: p, fs: 'ext4', label: 'usb' }); run('mount-add', { dev: p, at: '/mnt/ms usb' }); writeFileSync('/mnt/ms usb/a', 'x'); has('mounts', '/mnt/ms usb'); expect(run('disk-wipe', { disk: d[0] }, true)).toMatch(/still in use: \/mnt/); run('disk-table', { disk: d[0] }, true); expect(readFileSync('/mnt/ms usb/a', 'utf8')).toBe('x'); expect(readFileSync('/etc/fstab', 'utf8')).toMatch(/ms\\040usb/);
    run('mount-add', { dev: '/dev/none', at: '/mnt/no' }, true); expect(readFileSync('/etc/fstab', 'utf8')).not.toMatch(/mnt\/no/); run('mount-who', { at: '/mnt/ms usb' }); run('fs-check', { dev: p }, true); run('mount-drop', { at: '/mnt/ms usb' }); expect(readFileSync('/etc/fstab', 'utf8')).not.toMatch(/ms\\040usb/); run('fs-check', { dev: p }); run('part-grow', { part: p }); run('fs-make', { dev: p, fs: 'xfs' }); run('fs-check', { dev: p }); run('disk-speed', { disk: d[0] }); run('part-drop', { part: p }); run('disk-wipe', { disk: d[0] }); run('rescan-disks');
    sh('rm -f "/var/tmp/ms swap"'); run('swap-file', { file: '/var/tmp/ms swap', size: '64M' }); expect(sh('swapon --show=NAME --noheadings').out).toMatch(/ms/); run('swap-off', { file: '/var/tmp/ms swap' }); expect(readFileSync('/etc/fstab', 'utf8')).not.toMatch(/ms\\040swap/);
  }, 300_000);
  it('LVM: groups, volumes, thin ones, snapshots', () => {
    run('pv-create', { dev: d[0] }); run('vg-create', { name: 'box', disks: d[0] }); has('vgs', 'box'); run('vg-extend', { vg: 'box', dev: d[1] }); has('pvs', d[1]); expect(run('disk-wipe', { disk: d[1] }, true)).toMatch(/still in use: box/); run('pv-create', { dev: d[1] }, true); run('fs-make', { dev: d[1] }, true); run('btrfs-create', { name: 'no', disks: d[1] }, true); run('swap-file', { kind: 'dev', dev: d[1] }, true); run('lv-create', { vg: 'box', name: 'one', size: '100M' }); has('lvs', 'box/one'); expect(run('disk-wipe', { disk: d[0] }, true)).toMatch(/box-one/); run('fs-make', { dev: '/dev/box/one', fs: 'ext4' }); run('lv-extend', { lv: 'box/one', by: '100M' }); run('lv-snap', { lv: 'box/one', name: 'then', size: '50M' }); run('lv-merge', { lv: 'box/then' });
    run('lv-shrink', { lv: 'box/one', size: '120M' }); run('lv-rename', { lv: 'box/one', name: 'uno' }); run('lv-open', { lv: 'box/uno', what: 'n' }); run('lv-open', { lv: 'box/uno' }); run('lv-thinpool', { vg: 'box', name: 'data', size: '60%FREE' }); run('lv-create', { vg: 'box', name: 'thin', size: '1G', pool: 'box/data' }); run('lv-snap', { lv: 'box/thin', name: 'thinthen', size: '' }); run('lv-meta', { lv: 'box/data', by: '8M' });
    run('lv-remove', { lv: 'box/thinthen' }); run('lv-remove', { lv: 'box/thin' }); run('lv-repair', { lv: 'box/data' }); run('lv-remove', { lv: 'box/data' }); run('lv-create', { vg: 'box', name: 'fast', size: '64M' }); run('lv-cache', { lv: 'box/uno', fast: 'box/fast' }); run('lv-cache', { lv: 'box/uno', what: 'off' });
    run('vg-restore', { vg: 'box' }); run('vg-missing', { vg: 'box' }); run('vg-reduce', { vg: 'box', pv: d[1] }); run('pv-resize', { pv: d[0] }); run('vg-rename', { vg: 'box', name: 'crate' }); run('vg-open', { vg: 'crate', what: 'n' }); run('vg-open', { vg: 'crate' }); run('vg-remove', { vg: 'crate' }); expect(look('vgs').some((x) => x.t === 'crate')).toBe(false);
  }, 300_000);
  it('BTRFS: made, grown, changed and looked after', () => {
    for (const x of d.slice(0, 4)) { sh('vgchange -an; true'); run('disk-wipe', { disk: x }); } run('btrfs-create', { name: 'pile', level: 'raid1', disks: `${d[0]},${d[1]}` }); run('mount-add', { dev: d[0], at: '/mnt/pile' }); has('btrfs', '/mnt/pile'); run('btrfs-sub', { a: '/mnt/pile/a' }); writeFileSync('/mnt/pile/a/x', '1'); run('btrfs-sub', { what: 'snap', a: '/mnt/pile/a', b: '/mnt/pile/b' }); expect(readFileSync('/mnt/pile/b/x', 'utf8')).toBe('1'); run('btrfs-sub', { what: 'delete', a: '/mnt/pile/b' });
    run('btrfs-disk', { at: '/mnt/pile', what: 'add', new: d[2] }); run('btrfs-balance', { at: '/mnt/pile' }); run('btrfs-disk', { at: '/mnt/pile', what: 'replace', old: d[1], new: d[3] }); run('btrfs-disk', { at: '/mnt/pile', what: 'remove', old: d[2] }); run('btrfs-scrub', { at: '/mnt/pile' }); run('btrfs-see', { at: '/mnt/pile' }); run('mount-drop', { at: '/mnt/pile' });
  }, 300_000);
});
