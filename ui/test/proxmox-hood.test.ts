// Under the hood: letting the app in once, a form for each job, long work that outlives the line, and settings files.
// The commands run for real in a folder that plays the server.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { platform } from 'node:os';
import { open, until, wait } from './proxmox-door';
import { playedNode } from './proxmox-node';
import { forgetAll } from '../src/views/tools/ssh/client';
import { pause } from '../src/views/tools/proxmox/shell/reach';
import { PARTS, JOBS } from '../src/views/tools/proxmox/shell';

let a: Awaited<ReturnType<typeof open>>, n: ReturnType<typeof playedNode>;
async function begin(inside = true, programs = {}) { n = playedNode(programs); a = await open({ rights: 'all', more: n.more, say: n.let }); if (inside) n.inside(a.id, 'pve1'); }
const go = async (...p: string[]) => { await a.go(a.id, 'node', 'pve1', 'under', ...p); await until(() => a.text().length > 40); await a.still(); };
const typed = (sel: string) => document.querySelector<HTMLInputElement>(sel)!;
beforeEach(() => { forgetAll(); pause.ms = 20; }); afterEach(async () => { await a?.close(); n?.clear(); });

// The played server needs bash and the usual Linux programs.
describe.runIf(platform() === 'linux')('under the hood', () => {
  it('lets the app in once: one fingerprint, one password that is not kept, and a key on every server', async () => {
    await begin(false); await go(); expect(a.text()).toContain('Let the app in, once'); await a.type('#sh-pass', 'correct horse'); await a.click('Let it in');
    await until(() => document.querySelector('#ssh-yes'), 'the fingerprint'); expect(a.sheet()!.textContent!.replace(/\s/g, '')).toContain('SHA256:uN3xp1Qe8ZkaYc0vHq7b'); expect(n.taken).toEqual([]); document.querySelector<HTMLElement>('#ssh-yes')!.click();
    n.put('etc/pve/nodes/pve2/ssh_known_hosts', 'pve2 ssh-rsa AAAAB3Nz\n'); await until(() => a.text().includes('Machines in trouble'), 'the areas'); expect(n.data.hosts.map((h: any) => h.pve.node)).toContain('pve1'); expect(n.data.hosts.every((h: any) => h.keys.length === 1)).toBe(true);
    expect(JSON.stringify(n.data)).not.toContain('correct horse'); expect(n.ran.map((r) => r.command + r.input).join()).not.toContain('correct horse'); expect(document.querySelector('.pv-ask')).toBeNull();
  });
  it('asks again when the password was wrong, and leaves nothing behind when it is called off', async () => {
    await begin(false); await go(); await a.type('#sh-pass', 'wrong'); await a.click('Let it in'); (await until(() => document.querySelector<HTMLElement>('#ssh-yes'))).click(); await until(() => document.querySelector('#ssh-pass'), 'the password once more'); expect(a.sheet()!.textContent).toContain('not right'); await a.click('Cancel', a.sheet()!);
    await until(() => a.text().includes('did not let the app in')); expect(n.data.hosts).toEqual([]); expect(n.data.keys).toEqual([]);
  });
  it('shows every area with its count, and finds a job by its old command name', async () => {
    await begin(); await go(); for (const p of PARTS) expect(a.text()).toContain(p.t[0]); expect(document.querySelectorAll('.sh-areas a')).toHaveLength(PARTS.length);
    await a.type('.search-box input, .search-box md-outlined-text-field', 'pvecm expected'); await until(() => a.text().includes('Go on with fewer votes') || document.querySelectorAll('.pv-row').length > 0); expect(a.box.querySelectorAll('.pv-row').length).toBeGreaterThan(0); expect(a.box.querySelectorAll('.pv-row').length).toBeLessThan(8);
  });
  it('opens every area and every form without a fault', async () => {
    await begin(); for (const p of PARTS) { await a.go(a.id, 'node', 'pve1', 'under', p.id); await until(() => !a.box.querySelector('[aria-busy=true]'), `${p.id} ${n.ran.slice(-8).map((r) => r.command.slice(150, 260)).join('\n')}`, 9000); expect(a.text(), p.id).toContain(p.t[0]); expect(a.box.querySelector('[role=alert]')?.textContent ?? '', p.id).not.toMatch(/undefined|TypeError/); }
    for (const j of JOBS) { await a.go(a.id, 'node', 'pve1', 'under', 'job', j.id); await until(() => a.text().includes(j.t[0]), j.id); const out = a.box.querySelector('.sh-job')?.textContent ?? ''; expect(out, j.id).not.toMatch(/undefined|NaN|\[object/); expect(a.box.querySelector('.sh-cmd pre')?.textContent?.trim().length, j.id).toBeGreaterThan(2); expect(a.box.querySelector('#sh-go'), j.id).not.toBeNull(); }
  }, 60_000);
  it('a drive of a pool offers what can be done with it, filled in, and the command is in sight before it runs', async () => {
    await begin(); await go('zfs'); expect(a.text()).toContain('ata-ST4000'); const row = [...a.box.querySelectorAll('.pv-row')].find((r) => r.textContent!.includes('tank') && r.querySelector('md-icon-button'))!; row.querySelector<HTMLElement>('md-icon-button')!.click(); await until(() => document.querySelector('.ctx-menu, .context-menu, [role=menu]'));
    await a.go(a.id, 'node', 'pve1', 'under', 'job', 'zpool-scrub', 'pool=tank'); await until(() => a.box.querySelector('.sh-cmd pre')?.textContent?.includes('zpool scrub')); expect(a.box.querySelector('.sh-cmd pre')!.textContent).toContain('tank'); await a.click('Do it'); await until(() => n.log().some((x) => /^scrub.* ?tank$/.test(x)), 'the scrub'); await until(() => a.box.querySelector('#sh-done .t-note.ok'), 'the word that it is done');
  });
  it('asks before something is lost, names it, and wants the name typed', async () => {
    await begin(); await a.go(a.id, 'node', 'pve1', 'under', 'job', 'zpool-destroy', 'pool=tank'); await a.still(); await a.click('Do it'); await until(() => a.sheet()); expect(a.sheet()!.textContent).toContain('tank'); expect(n.log()).toEqual([]); expect(document.querySelector('#pv-yes')!.hasAttribute('disabled')).toBe(true);
    await a.type('#pv-type', 'tank'); await until(() => !document.querySelector('#pv-yes')!.hasAttribute('disabled')); document.querySelector<HTMLElement>('#pv-yes')!.click(); await until(() => n.log().some((x) => /^destroy/.test(x)));
  });
  it('a name with odd letters stays a name', async () => {
    const bad = `tank/$(touch gone);'x \`touch gone\``; await begin(true, { zfs: 'for x in "$@"; do echo "[$x]"; done >> "$HOME/said"' }); await a.go(a.id, 'node', 'pve1', 'under', 'job', 'zfs-mount', `ds=${encodeURIComponent(bad)}`); await a.still(); await a.click('Do it'); await until(() => a.box.querySelector('#sh-done') || a.sheet()); await wait(20); expect(n.get('root/said')).toContain(`[${bad}]`); expect(n.get('root/gone')).toBeUndefined();
  });
  it('says in plain words why something failed, and offers what is missing', async () => {
    await begin(true, { zpool: 'echo "cannot export \'tank\': pool is busy" >&2; exit 1' }); await a.go(a.id, 'node', 'pve1', 'under', 'job', 'zpool-clear', 'pool=tank'); await a.still(); await a.click('Do it'); if (await until(() => a.sheet() || a.box.querySelector('#sh-done')).then(() => a.sheet())) document.querySelector<HTMLElement>('#pv-yes')?.click(); await until(() => a.text().includes('Something still uses it')); expect(a.text()).toContain('Everything it said');
    await a.go(a.id, 'node', 'pve1', 'under', 'job', JOBS.find((j) => j.needs === 'ethtool' && j.look)!.id, 'nic=eno1'); await until(() => a.text().includes('Install ethtool'), 'the way to get it', 4000);
  });
  it('long work goes on without the line, and its end is told', async () => {
    await begin(true, { 'apt-get': 'echo "step one"; sleep .3; printf "Progress: [ 62%%]\\n"; sleep .3; echo "Setting up htop"', dpkg: 'true' }); await a.go(a.id, 'node', 'pve1', 'under', 'job', 'a-install', 'pkgs=htop'); await a.still(); await a.click('Do it'); if (await until(() => a.sheet() || /\/run\//.test(location.hash)).then(() => a.sheet())) document.querySelector<HTMLElement>('#pv-yes')?.click();
    await until(() => /\/run\//.test(location.hash), 'the page of the work'); await until(() => a.text().includes('step one')); n.cut(true); await until(() => a.text().includes('The line is gone'), 'the word that the line is gone'); n.cut(false); await until(() => a.text().includes('Setting up htop') && a.box.querySelector('.t-note.ok'), 'the end', 6000);
    await go(); await until(() => a.text().includes('Install software'), 'what ran lately');
  }, 15_000);
  it('a failed long job says why', async () => {
    await begin(true, { 'apt-get': 'echo "E: Could not get lock /var/lib/dpkg/lock-frontend"; exit 100' }); await a.go(a.id, 'node', 'pve1', 'under', 'job', 'a-install', 'pkgs=htop'); await a.still(); await a.click('Do it'); if (await until(() => a.sheet() || /\/run\//.test(location.hash)).then(() => a.sheet())) document.querySelector<HTMLElement>('#pv-yes')?.click(); await until(() => a.text().includes('Another installation is running'), 'the reason', 5000);
  }, 10_000);
  it('the last words of a job are not lost when it ends while they are being read', async () => {
    await begin(true, { 'apt-get': 'sleep 0.5; echo "E: Could not get lock /var/lib/dpkg/lock-frontend"; exit 100', base64: '/usr/bin/base64 "$@"; sleep 0.8' }); await a.go(a.id, 'node', 'pve1', 'under', 'job', 'a-install', 'pkgs=htop'); await a.still(); await a.click('Do it'); await until(() => a.sheet() || /\/run\//.test(location.hash)); document.querySelector<HTMLElement>('#pv-yes')?.click(); await until(() => a.text().includes('Another installation is running'), 'the reason', 8000);
  }, 12_000);
  it('a settings file: a form, what changes, a kept copy, and back again', async () => {
    await begin(); n.put('etc/vzdump.conf', '# my notes\n#bwlimit: KBPS\ntmpdir: /var/tmp\n'); await go('file', 'vzdump'); expect(typed('#sh-tmpdir').value).toBe('/var/tmp'); await a.type('#sh-tmpdir', '/mnt/big'); await until(() => a.box.querySelector('.sh-diff .new')); expect(a.box.querySelector('.sh-diff')!.textContent).toContain('tmpdir: /mnt/big'); await a.click('Save, keep the old one');
    await until(() => n.get('etc/vzdump.conf')!.includes('/mnt/big')); expect(n.get('etc/vzdump.conf')).toBe('# my notes\n#bwlimit: KBPS\ntmpdir: /mnt/big\n'); await until(() => a.text().includes('Go back to this')); await a.click('Go back to this'); await until(() => a.text().includes('Back to how it was')); await wait(1100); await a.click('Save, keep the old one'); await until(() => n.get('etc/vzdump.conf')!.includes('/var/tmp'));
  });
  it('a file its program does not accept is not used, and a file changed meanwhile is not overwritten', async () => {
    await begin(true, { sshd: 'grep -q Nonsense "${@: -1}" && { echo "line 1: Bad configuration option: Nonsense"; exit 255; }; true', systemctl: 'true' }); n.put('etc/ssh/sshd_config', 'PermitRootLogin yes\n'); await go('file', 'sshd'); const save = async () => { await a.click('Save, keep the old one'); await until(() => a.sheet()); document.querySelector<HTMLElement>('#pv-yes')!.click(); };
    await a.type('#sh-text', 'Nonsense\n'); await save(); await until(() => a.text().includes('does not accept this file')); expect(n.get('etc/ssh/sshd_config')).toBe('PermitRootLogin yes\n'); n.put('etc/ssh/sshd_config', 'Port 2222\n'); await a.type('#sh-text', 'Port 22\n'); await save(); await until(() => a.text().includes('Somebody else changed this file')); expect(n.get('etc/ssh/sshd_config')).toBe('Port 2222\n');
  });
  it('a machine in trouble has its own list', async () => {
    await begin(); await go('for', '100'); expect(a.text()).toContain('100 files'); expect(a.box.querySelectorAll('.pv-row').length).toBeGreaterThan(8); expect([...a.box.querySelectorAll('a')].some((x) => /vmid%3D(vm)?100/.test(x.href))).toBe(true);
  });
  it('says so where no line can be opened', async () => { await begin(); n.data.can = false; await go(); expect(a.text()).toContain('Not from here'); });
});
