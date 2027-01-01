// One look at Telegram itself, without any account: a made-up app says hello and Telegram has to answer that it does not know
// that app. That answer only comes when the connection, the ciphers and the protocol all work. Nothing is signed in or sent.
//   node core/test/try-telegram.mjs
import { telegramWasm } from '../src/platform/node.js';
import { openTelegram } from '../src/places/telegram-door.js';
const t = await openTelegram({ app: { id: 1, hash: '0'.repeat(32) }, wasm: telegramWasm }), stop = AbortSignal.timeout(60_000); let said = '';
try { await t.scan({ show: () => {}, password: async () => '', signal: stop }); } catch (e) { said = String(e?.text ?? e?.message ?? e); } await t.close();
if (!/API_ID_(INVALID|PUBLISHED)|CONNECTION_API_ID/.test(said)) { console.error(`TRY Telegram: it answered something else: ${said}`); process.exit(1); } console.log(`TRY Telegram: it was reached and answered as it should (${said})`); process.exit(0);
