// How hard the processor and the graphics card work, read about every two seconds while a model of this
// computer works, and not at all otherwise.
import { spawn } from 'node:child_process';
import os from 'node:os';

const times = () => os.cpus().reduce((s, c) => { for (const [k, v] of Object.entries(c.times)) { s.all += v; if (k === 'idle') s.idle += v; } return s; }, { all: 0, idle: 0 });

export function createLoad({ cpu = times, start = spawn, look = 2000 } = {}) {
  let child, card, was, on = 0, wrong = 0;
  /** nvidia-smi goes on telling by itself, so no program is started for each look. */
  function watch() {
    if (child || wrong > 2) return;
    try {
      child = start('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits', '-l', String(Math.max(1, Math.round(look / 1000)))], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      const c = child, gone = () => { if (child === c) { child = undefined; card = undefined; if (on) wrong++; } };
      c.stdout?.setEncoding?.('utf8'); c.stdout?.on('data', (d) => { const l = String(d).split(/\r?\n/).map((x) => Number(x.trim() || NaN)).filter((n) => n >= 0 && n <= 100); if (l.length) card = Math.max(...l) / 100; });
      c.on('error', gone); c.on('close', gone);
    } catch { wrong = 9; }
  }
  return {
    begin() { if (on++) return; was = cpu(); watch(); },
    end() { on = Math.max(0, on - 1); if (on) return; const c = child; child = undefined; card = undefined; c?.kill(); },
    /** From 0 to 1 since the last look. The card is left out when it does not tell. */
    read() { const n = cpu(), all = n.all - (was?.all ?? 0), idle = n.idle - (was?.idle ?? 0); was = n; if (!child) watch(); return { cpu: all > 0 ? Math.min(1, Math.max(0, 1 - idle / all)) : 0, card }; },
    stop() { on = 0; child?.kill(); child = undefined; },
  };
}
