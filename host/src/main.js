// Starts the host. Settings come from the environment, and every one has a value that works.
import { existsSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHost } from './server.js';

const env = process.env, dir = env.STORAGE_DIR ?? './data', port = Number(env.PORT ?? 8787), built = fileURLToPath(new URL('../web', import.meta.url));
if (process.argv.includes('--facts')) {
  async function count(folder, accounts = false) {
    const path = join(dir, folder);
    const entries = await readdir(path, { withFileTypes: true }).catch(e => { if (e.code === 'ENOENT') return []; throw e; });
    let n = 0;
    for (const entry of entries) {
      if (entry.isFile()) n += accounts ? Number(/^[0-9a-f]{32}\.json$/.test(entry.name)) : (await stat(join(path, entry.name))).size;
      else if (!accounts && entry.isDirectory()) n += await count(join(folder, entry.name));
    }
    return n;
  }
  console.log(JSON.stringify({ accounts: await count('accounts', true), bytes: await count('files'), shared: await count('shared') }));
} else {
  const host = await createHost({ dir, firstCodeHash: env.FIRST_CODE_HASH, title: env.HOST_TITLE, web: env.WEB_DIR ?? (existsSync(built) ? built : undefined), open: env.OPEN_ACCOUNTS === '1', proxies: Number(env.PROXIES ?? 0) });
  await host.listen(port, env.ADDRESS ?? '0.0.0.0');
  console.log(`Material Storage listening on port ${port}`);
  for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => { void host.close().then(() => process.exit(0)); });
}
