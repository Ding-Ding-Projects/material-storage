// The requests the Machine tools page can make. They always act on this computer, never on a host.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { release, version } from 'node:os';
import { run as runProgram } from './run.mjs';
import { allAttached, createVhd, inspect, listFolder, seen, setAttached } from './disks.mjs';
import * as change from './disk-change.mjs';
import { pack, preview } from './pack.mjs';
import { problem } from './problem.mjs';
import { certificates } from './installer-sign.mjs';
import { openInstaller } from './installer-open.mjs';
import { build as buildSetup, preview as previewSetup, script as setupScript } from './installer.mjs';
import { createMachine } from './new-vm.mjs';
import { createVms, findVmrun, machineFiles } from './vms.mjs';

export function createMachines({ runnerPack, run = runProgram, platform = process.platform, env = process.env, appData, documents, tools = join(appData ?? '.', 'installer-tools'), vmrun = () => findVmrun(env), fetcher = globalThis.fetch, files = () => machineFiles({ appData, documents }) }) {
  const vms = createVms({ run, vmrun, files });

  async function check() {
    if (platform !== 'win32') return { supported: false };
    const box = join(env.ProgramFiles || 'C:\\Program Files', 'Oracle', 'VirtualBox', 'VBoxManage.exe');
    const docker = await run('docker', ['info', '--format', '{{.ServerVersion}}'], { timeoutMs: 15_000 });
    const client = docker.ok ? docker : await run('docker', ['--version'], { timeoutMs: 15_000 });
    return {
      supported: true,
      windows: `${version()} (${release()})`,
      vmware: !!vmrun(),
      virtualbox: existsSync(box),
      docker: docker.ok && docker.output.trim() ? 'running' : client.ok ? 'stopped' : 'missing',
    };
  }

  const away = () => runnerPack ?? (() => { throw problem('This works in the desktop app.', '要喺桌面程式先用得。'); })();
  const actions = {
    check,
    'disk-inspect': ({ path }) => inspect(path),
    'disk-list': ({ folder }) => listFolder(folder),
    'disk-attached': () => allAttached(run),
    'disk-create': ({ folder, name, gigabytes, fixed }) => (fixed ? change.createFixed(run, folder, name, gigabytes) : createVhd(folder, name, gigabytes)),
    'disk-make': (request) => change.make(run, request),
    'disk-resize': ({ path, name, gigabytes }) => change.resize(run, path, name, gigabytes),
    'disk-smallest': ({ path, name }) => change.smallest(run, path, name),
    'disk-fit': ({ path }) => change.fitLast(run, path, 'grow'),
    'disk-convert': ({ path, name, format, fixed, block }) => change.convert(run, path, name, format, !!fixed, block),
    'disk-compact': ({ path, name }) => change.compact(run, path, name),
    'disk-details': ({ path }) => change.details(run, path),
    'disk-chain': ({ path }) => change.chain(run, path),
    'disk-siblings': ({ path }) => change.siblings(run, path),
    'disk-merge': ({ path }) => change.merge(run, path),
    'disk-parent': ({ path, parent }) => change.setParent(run, path, parent),
    'disk-new-id': ({ path }) => change.newId(run, path),
    'disk-track': ({ path, on }) => change.track(run, path, on),
    'disk-points': ({ path }) => change.points(path),
    'disk-point': ({ path, what, name, id }) => change.point(run, path, what, { name, id }),
    'disk-prepare': (request) => change.prepare(run, request),
    'disk-sign-in': ({ path, on }) => change.atSignIn(run, path, on),
    'disk-state': ({ path }) => seen(run, path),
    'disk-attach': ({ path, readOnly, noLetter }) => setAttached(run, path, true, { readOnly, noLetter }),
    'disk-detach': ({ path }) => setAttached(run, path, false),
    'runner-status': () => away().status(),
    'runner-sign-in': ({ more }) => away().signIn(more === true),
    'runner-cancel-sign-in': () => away().cancelSignIn(),
    'runner-sign-out': () => away().signOut(),
    'runner-look': ({ folder }) => away().look(folder),
    'runner-start': ({ folder, agreed, setup }) => away().start(folder, agreed, setup),
    'runner-list': () => away().list(),
    'runner-resume': ({ id }) => away().resume(id),
    'runner-cancel': ({ id }) => away().cancel(id),
    'runner-forget': ({ id }) => away().forget(id),
    'pack-preview': ({ folder, kind }) => preview(folder, kind),
    'pack-make': ({ folder, kind }) => pack(run, env, folder, kind),
    'setup-preview': ({ folder }) => previewSetup(folder),
    'setup-script': (request) => setupScript(request),
    'setup-certs': () => (platform === 'win32' ? certificates(run) : []),
    'setup-open': (request) => openInstaller(run, env, request, { dir: tools, fetch: fetcher }),
    'setup-build': (request) => buildSetup(run, env, request, { dir: tools, fetch: fetcher }),
    'vm-list': () => vms.list(),
    'vm-create': (request) => createMachine({ run, vmrun, documents, fetcher }, request),
    'vm-open': ({ path }) => vms.open(path),
    'vm-start': ({ path }) => vms.start(path),
    'vm-stop': ({ path }) => vms.stop(path),
    'vm-snapshots': ({ path }) => vms.snapshots(path),
    'vm-snapshot': ({ path, name }) => vms.snapshot(path, name),
    'vm-restore': ({ path, name }) => vms.restore(path, name),
    'vm-delete-snapshot': ({ path, name }) => vms.deleteSnapshot(path, name),
  };

  // What needs no Windows here: a zip is a zip, and a runner of GitHub brings its own.
  const anywhere = ({ op, kind }) => op === 'check' || op.startsWith('runner-') || ['setup-preview', 'setup-script', 'setup-certs', 'pack-preview'].includes(op) || (['setup-build', 'pack-make'].includes(op) && kind === 'zip');
  return async function machines(request) {
    const op = request?.op;
    if (!Object.hasOwn(actions, op)) return { ok: false, error: 'Unknown request.', errorZh: '唔識呢個要求。' };
    if (platform !== 'win32' && !anywhere(request)) return { ok: false, error: 'These tools work on Windows only.', errorZh: '呢啲工具淨係 Windows 用得。', notHere: true };
    try { return { ok: true, value: await actions[op](request) }; }
    catch (e) {
      const [error, errorZh] = e?.code === 'EEXIST' ? ['A file with that name is already there.', '嗰度已經有個同名檔案。']
        : e?.code === 'ENOENT' ? ['That file or folder was not found.', '搵唔到嗰個檔案或者資料夾。']
        : e?.code === 'EACCES' || e?.code === 'EPERM' ? ['Windows does not let this account read or write there.', 'Windows 唔俾呢個帳戶喺嗰度讀寫。']
        : [e?.message || String(e), e?.zh];
      return { ok: false, error, errorZh };
    }
  };
}
