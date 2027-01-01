// The real engine in a thread of its own, as in the apps, for tests of the whole window.
import { parentPort, workerData } from 'node:worker_threads';
import { createStorage } from '../../core/src/storage.js';
import { nodePlatform } from '../../core/src/platform/node.js';

const secret = { put: async (t) => Buffer.from(t).toString('base64'), get: async (t) => Buffer.from(t, 'base64').toString() };
const engine = await createStorage(nodePlatform({ dir: workerData.dir, secret, name: 'Test' }), { cost: { ops: 2, mem: 64 << 20 }, emit: (name, value) => parentPort.postMessage({ name, value }) });
parentPort.on('message', async ({ id, op, o }) => { try { parentPort.postMessage({ id, value: await engine.call(op, o) }); } catch (e) { parentPort.postMessage({ id, failed: { message: e.message, code: e.code } }); } });
parentPort.postMessage({ up: true });
