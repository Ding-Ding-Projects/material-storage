// Fetches GitHub's own program, starts its sign-in, and checks that the code is heard. Nobody says yes, so nothing is
// signed in: node desktop/test/try-github-cli.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGithubCli } from '../src/local/github-cli.mjs';
const root = mkdtempSync(join(tmpdir(), 'ms-cli-')), stop = new AbortController(), steps = [], late = setTimeout(() => stop.abort(new Error('no code after two minutes')), 120_000);
const cli = createGithubCli({ root, fetcher: (u, o = {}) => fetch(u, process.env.TRY_TOKEN && String(u).startsWith('https://api.github.com/') ? { ...o, headers: { ...o.headers, authorization: `Bearer ${process.env.TRY_TOKEN}` } } : o) });
const got = await new Promise((ok, no) => cli.sign({ signal: stop.signal, tell: (o) => { steps.push(o.step); if (o.code) ok(o); } }).then(() => no(new Error('signed in without a yes')), (e) => no(e)));
clearTimeout(late); assert.match(got.code, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/); assert.equal(got.page, 'https://github.com/login/device'); stop.abort(); await new Promise((ok) => setTimeout(ok, 1500));
assert.equal(readdirSync(tmpdir()).filter((n) => n.startsWith('ms-gh-')).length, 0, 'nothing of the sign-in is left'); console.log(`TRY the sign-in: ${steps.join(', ')}; the code was heard, and nothing is left behind`); process.exit(0);
