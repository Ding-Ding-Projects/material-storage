// This repository is public, so it must not contain the private nicknames its owner uses in
// conversation. The list of forbidden words is kept outside the repository; set
// PRIVATE_WORDS_FILE to a file with one word per line to run the full check locally. Without it,
// this checks that no tracked file names a private vocabulary file.
import { execFileSync, execSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';

const files = execSync("git ls-files", { encoding: 'utf8' }).split('\n').filter((f) => f && !f.endsWith('package-lock.json') && !/\.(png|jpg|webp|woff2?|ico)$/.test(f));
const list = process.env.PRIVATE_WORDS_FILE && existsSync(process.env.PRIVATE_WORDS_FILE)
  ? readFileSync(process.env.PRIVATE_WORDS_FILE, 'utf8').split('\n').map((w) => w.trim()).filter(Boolean)
  : [];
const always = [/PERSONAL_VOCABULARY\.json/i, /agent-global-memory/i];
let bad = 0;
for (const f of files) {
  // A folder that was left out of a partial checkout is still in git.
  const bytes = existsSync(f) ? readFileSync(f) : execFileSync('git', ['show', `:${f}`], { maxBuffer: 1 << 28 });
  // Not text, by the rule git goes by. Locked example files are random bytes, and any short word turns up in a few million of them.
  if (bytes.subarray(0, 8000).includes(0)) continue;
  const text = bytes.toString('utf8');
  for (const re of always) if (re.test(text) && f !== 'scripts/check-public-language.mjs') { console.error(`${f}: mentions a private file (${re})`); bad++; }
  for (const w of list) if (new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text)) { console.error(`${f}: contains a private word`); bad++; }
}
if (bad) { console.error(`${bad} problem(s) found.`); process.exit(1); }
console.log(`Checked ${files.length} files${list.length ? ` against ${list.length} private words` : ''}: clean.`);
