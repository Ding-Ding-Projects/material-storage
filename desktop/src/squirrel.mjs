// Squirrel.Windows starts the app with a flag for each setup step, and once more with
// --squirrel-firstrun when setup is over. Only the steps are handled here; the first run is a normal start.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { addCommand, removeCommand } from './on-path.mjs';

const STEPS = ['--squirrel-install', '--squirrel-updated', '--squirrel-uninstall', '--squirrel-obsolete'];

/** The setup step this start is for, or null when the app should open normally. */
export const setupStep = (argv) => argv.find((a) => STEPS.includes(a)) ?? null;

/** True for a shortcut that belongs to an app folder of this project. */
export function isOurs(target, localAppData) {
  const path = resolve(String(target)).toLowerCase();
  return ['MaterialStorage', 'MaterialStorageDeploy'].some((name) => path.startsWith(`${resolve(localAppData, name).toLowerCase()}\\`));
}

/** Runs one setup step, then quits. */
export function runSetupStep(step, { app, shell }) {
  const exe = basename(process.execPath);
  const update = (args) => spawn(join(dirname(process.execPath), '..', 'Update.exe'), args, { detached: true }).on('error', () => {});
  let path = Promise.resolve();
  if (step === '--squirrel-install' || step === '--squirrel-updated') { removeOldShortcuts({ app, shell }); update(['--createShortcut', exe]); path = addCommand(process.execPath); }
  if (step === '--squirrel-uninstall') { app.removeAsDefaultProtocolClient?.('material-storage'); update(['--removeShortcut', exe]); path = removeCommand(process.execPath); }
  // Setup waits 15 seconds for each step, so this never takes longer than 12.
  void Promise.all([Promise.race([path.catch(() => {}), new Promise((r) => setTimeout(r, 12_000))]), new Promise((r) => setTimeout(r, 1000))]).then(() => app.quit());
}

/** Early builds had no name of their own, so their shortcuts were called "Electron". */
function removeOldShortcuts({ app, shell }) {
  const local = process.env.LOCALAPPDATA;
  if (!local) return;
  const places = [app.getPath('desktop'), join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'GitHub, Inc')];
  for (const place of places) {
    const link = join(place, 'Electron.lnk');
    try { if (isOurs(shell.readShortcutLink(link).target, local)) rmSync(link); } catch { /* not there, or not ours to touch */ }
  }
}
