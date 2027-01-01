// The app's own local tools (web requests, Ollama, extensions, game servers) run in the main
// process of the desktop app. This is the one door to them. In a plain browser there is no door,
// and the controls say so.
import { inBrowser } from './where';
import { zh } from './cantonese';
import { reported } from './motion/events';
import { reportAnswer } from './personal/drumroll';
import { jobs } from './jobs';
import { tp } from './i18n';

export type BridgeOp = { op: `ext-${string}` | `link-${string}` | `api-${string}` | `ollama-${string}` | `llama-${string}` | `here-${string}` | `mc-${string}` | `conv-${string}` | `trace-${string}` | `site-${string}` | `plan-${string}` | `resets-${string}`; [k: string]: unknown };
export interface BridgeResult { ok: boolean; output: string; error?: string; errorZh?: string; changed?: boolean; data?: Uint8Array }

interface DesktopBridge { run(op: BridgeOp): Promise<BridgeResult> }
const desktop = (): DesktopBridge | undefined => (globalThis as any).materialStorage?.bridge;

/** Whether the local tools can run here. */
export const canAct = (): boolean => !!desktop();
export const WHY_NO_BRIDGE = inBrowser() ? 'This works in the desktop app. A browser page cannot reach the programs on this computer.' : 'This works in Material Storage, the main app. The drive does not start other programs on this computer.';

/** For questions asked again and again: no job is listed. */
export async function askBridge(op: BridgeOp): Promise<BridgeResult> {
  const d = desktop();
  if (!d) return { ok: false, output: '', error: WHY_NO_BRIDGE };
  const r = await d.run(op);
  return r.error ? { ...r, error: zh(r.error) } : r; // The desktop side writes its reasons in English.
}

// Ollama, llama.cpp and sites tell the bar themselves, with their progress.
const NAMES: Record<string, () => [string, string]> = { ext: () => [tp('Extensions', '擴充功能'), 'extension'], api: () => [tp('Web request', '網絡請求'), 'http'], mc: () => [tp('Minecraft server', 'Minecraft 伺服器'), 'dns'], conv: () => [tp('Converting a file', '轉緊檔案'), 'sync_alt'], trace: () => [tp('Reading sessions', '讀緊工作階段'), 'timeline'] };
export async function runBridge(op: BridgeOp): Promise<BridgeResult> {
  const named = NAMES[op.op.split('-')[0]]?.();
  const job = jobs.start('Action', op.op, ['Asked the app'], named ? { name: named[0], icon: named[1] } : { listed: true });
  try {
    const r = await askBridge(op);
    if (r.ok) jobs.finish(job); else jobs.fail(job, r.error ?? r.output);
    reported(op.op, r.ok, r.changed);
    reportAnswer(r.ok, `${r.error ?? ''}\n${r.output ?? ''}`, op.op);
    return r;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    jobs.fail(job, msg);
    reported(op.op, false);
    return { ok: false, output: '', error: msg };
  }
}
