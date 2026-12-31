// Puts the built pages (ui/dist) where the phone apps take them from. Maps for debugging stay out.
import { cpSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url)), from = at('../../ui/dist'), to = at('../www');
if (!existsSync(from)) throw new Error('Build the pages first: npm run build --workspace ui');
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true, filter: (p) => !p.endsWith('.map') });
const git = (...a) => { try { return execFileSync('git', a, { cwd: at('..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
writeFileSync(`${to}/build.json`, `${JSON.stringify({ version: `0.1.${process.env.BUILD_NUMBER ?? 0}`, commit: git('rev-parse', 'HEAD'), changed: git('log', '-1', '--format=%cI') })}\n`);
