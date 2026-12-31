// Brings the two small programs for VPN files (vpn/) into the app that is being built: the published ones, at the
// one version that vpn/release.json names, each checked against its sum. They are kept between builds.
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const to = fileURLToPath(new URL('../app-vpn/', import.meta.url)), r = JSON.parse(readFileSync(new URL('../../vpn/release.json', import.meta.url), 'utf8')), kind = process.argv[2] ?? `${process.platform}-${process.arch}`;
const sum = (b) => createHash('sha256').update(b).digest('hex'); mkdirSync(to, { recursive: true });
async function fetched(url) { for (let i = 0; ; i++) try { const a = await fetch(url); if (!a.ok) throw new Error(`${a.status} for ${url}`); return Buffer.from(await a.arrayBuffer()); } catch (e) { if (i > 3) throw e; await new Promise((ok) => setTimeout(ok, 2000 * 2 ** i)); } }
for (const [f, name] of [[r.files?.[kind], 'material-storage-vpn'], [r.wireguard?.[kind], 'material-storage-wireguard']]) {
  if (!f) { console.log(`${name} is not published for ${kind}, so this build has none.`); continue; }
  const file = join(to, `${name}${kind.startsWith('win32') ? '.exe' : ''}`); if (existsSync(file) && sum(readFileSync(file)) === f.sha256) continue;
  const b = await fetched(f.url); if (sum(b) !== f.sha256) throw new Error(`${f.name} is not the file that vpn/release.json names.`);
  writeFileSync(`${file}.part`, b); renameSync(`${file}.part`, file); chmodSync(file, 0o755);
}
if (r.licences) { const file = join(to, 'LICENCES.txt'); if (!existsSync(file) || sum(readFileSync(file)) !== r.licences.sha256) { const b = await fetched(r.licences.url); if (sum(b) !== r.licences.sha256) throw new Error('The licences are not the file that vpn/release.json names.'); writeFileSync(file, b); } }
console.log(`The programs for VPN files are ready (${r.version}).`);
