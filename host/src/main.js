// Starts the host. Settings come from the environment, and every one has a value that works.
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHost } from './server.js';

const env = process.env, dir = env.STORAGE_DIR ?? './data', port = Number(env.PORT ?? 8787), built = fileURLToPath(new URL('../web', import.meta.url));
const host = await createHost({ dir, web: env.WEB_DIR ?? (existsSync(built) ? built : undefined), open: env.OPEN_ACCOUNTS === '1', proxies: Number(env.PROXIES ?? 0) });
await host.listen(port, env.ADDRESS ?? '0.0.0.0');
const at = Object.values(networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal)?.address ?? 'localhost';
console.log(`Material Storage is at http://${at}:${port}\n${host.accounts.count() ? '' : 'The first account made there owns this host.\n'}Browsers only lock files on https or on this computer itself. docs/OWN-HOST.md says how to get https.`);
for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => { void host.close().then(() => process.exit(0)); });
