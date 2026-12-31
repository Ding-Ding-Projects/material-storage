// One place that turns an action of the app's own tools into work.
import { runExtensions } from './extensions.mjs';
import { runApi } from './api-send.mjs';
import { runOllama } from './ollama.mjs';
import { runConvert } from './convert.mjs';
import { runSites } from './sites.mjs';
import { amazon } from './amazon.mjs';
import { resets } from './resets.mjs';
import { bring } from './bring.mjs';
import { hostMinecraft } from './minecraft/manager.mjs';

/** Programs this app brings along: found again at the start, and shown while one is fetched. */
export const startBringing = (changed) => { bring().ready(); bring().watch(changed); return (id) => bring().need(id); };

export async function runAction(op) {
  const kind = typeof op?.op === 'string' ? op.op.split('-')[0] : '';
  if (op?.op === 'resets-now') return { ok: true, output: JSON.stringify(await resets().now({ read: op.read === true, again: op.again === true })) };
  if (kind === 'api') return runApi(op);
  if (kind === 'ext') return runExtensions(op);
  if (kind === 'ollama') return runOllama(op);
  if (kind === 'conv') return runConvert(op);
  if (kind === 'site') return runSites(op, {});
  if (kind === 'aws') return amazon({}).run(op);
  if (kind === 'mc') return hostMinecraft().action(op);
  return { ok: false, output: '', error: 'That action is not allowed.' };
}
/** Daily restarts and backups run while the app does; every running server is asked to stop with it. */
export const startGameSchedules = () => hostMinecraft().startSchedules();
export const stopGameServers = () => hostMinecraft().shutdown();
export const gameServersRunning = () => hostMinecraft().running();
