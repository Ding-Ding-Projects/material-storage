// Makes the SSH of the app out of the Go code in this folder: node ssh/build.mjs
// The result lies in the repository, so nobody needs Go to build the app. --check makes it again and compares: the same
// code and the same Go give the same bytes.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
const here = dirname(fileURLToPath(import.meta.url)), to = join(here, '../core/src/ssh'), work = mkdtempSync(join(tmpdir(), 'ms-ssh-')), go = (...a) => execFileSync('go', a, { cwd: here, encoding: 'utf8', env: { ...process.env, GOOS: 'js', GOARCH: 'wasm', GOFLAGS: '-mod=readonly', CGO_ENABLED: '0' } }).trim();
try {
  const used = new Set(go('list', '-deps', '-f', '{{with .Module}}{{.Path}}{{end}}', '.').split('\n'));
  go('build', '-trimpath', '-buildvcs=false', '-ldflags', '-s -w -buildid=', '-o', join(work, 'ssh.wasm'), '.'); const made = readFileSync(join(work, 'ssh.wasm')), runtime = join(go('env', 'GOROOT'), 'lib/wasm/wasm_exec.js');
  if (process.argv.includes('--check')) { if (!gunzipSync(readFileSync(join(to, 'ssh.pack'))).equals(made)) throw new Error('core/src/ssh/ssh.pack was not made from this code. Run node ssh/build.mjs.'); if (readFileSync(join(to, 'go-runtime.js'), 'utf8') !== readFileSync(runtime, 'utf8')) throw new Error('core/src/ssh/go-runtime.js belongs to another Go.'); console.log('The SSH file was made from this code.'); }
  else { writeFileSync(join(to, 'ssh.pack'), gzipSync(made, { level: 9 })); copyFileSync(runtime, join(to, 'go-runtime.js'));
    const parts = [['Go', go('env', 'GOVERSION').slice(2), join(go('env', 'GOROOT'), 'LICENSE'), 'https://go.dev'], ...go('list', '-m', '-f', '{{if not .Main}}{{.Path}} {{.Version}} {{.Dir}}{{end}}', 'all').split('\n').map((l) => l.split(' ')).filter(([, , d]) => d).filter(([p]) => used.has(p)).map(([p, v, d]) => [p, v.slice(1), join(d, 'LICENSE'), `https://${p}`])];
    writeFileSync(join(to, 'licences.json'), `${JSON.stringify(parts.map(([name, version, file, home]) => ({ name, version, licence: 'BSD', home, text: readFileSync(file, 'utf8').trim() })), null, 1)}\n`); console.log(`Made with ${go('env', 'GOVERSION')}: ${Math.round(made.length / 1024)} KB.`); }
} finally { rmSync(work, { recursive: true, force: true }); }
