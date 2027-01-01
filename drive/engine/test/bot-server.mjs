// A loopback Bot API. Every file is in memory and no Telegram account is contacted.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';

export async function botServer(t) {
  const token = '123456:' + randomBytes(24).toString('hex');
  const files = new Map(), methods = [];
  const bot = { token, files, methods, updates: [], pin: null, webhook: '', blocked: false };
  bot.start = (challenge, type = 'private') => {
    bot.updates = [{ message: { chat: { id: 99, type }, from: { id: 99, is_bot: false }, text: '/start ' + challenge } }];
  };
  const server = createServer(async (req, res) => {
    const reply = (result, code = 200) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: code === 200, result }));
    };
    const method = req.url.split('/').pop();
    methods.push(method);
    if (req.url.startsWith('/file/bot' + token + '/')) {
      if (!files.has(method)) return reply(null, 404);
      return res.end(files.get(method));
    }
    if (!req.url.startsWith('/bot' + token + '/')) return reply(null, 401);
    if (method === 'getMe') return reply({ id: 123456, username: 'sample_test_bot', is_bot: true });
    if (method === 'getWebhookInfo') return reply({ url: bot.webhook });
    if (method === 'getUpdates') return reply(bot.updates);
    if (method === 'getChat') return reply({ id: 99, type: 'private', pinned_message: bot.pin ?? undefined });
    if (method === 'getFile') {
      const data = await new Response(req).json();
      return reply({ file_path: 'documents/' + data.file_id });
    }
    if (method === 'sendDocument' || method === 'editMessageMedia') {
      const form = await new Response(req, { headers: { 'content-type': req.headers['content-type'] } }).formData();
      const edit = method === 'editMessageMedia', file = form.get(edit ? 'index' : 'document');
      if (form.get('chat_id') !== '99' || !file || file.size > 16 * 1024 * 1024) return reply(null, 400);
      if (edit && (form.get('message_id') !== '1' || JSON.parse(form.get('media')).media !== 'attach://index')) return reply(null, 400);
      const id = String(files.size + 1);
      files.set(id, Buffer.from(await file.arrayBuffer()));
      const msg = { message_id: edit ? 1 : Number(id), document: { file_id: id }, from: { id: 123456 },
        caption: edit ? JSON.parse(form.get('media')).caption : form.get('caption') };
      if (edit) bot.pin = msg;
      else if (msg.caption) bot.candidate = msg;
      return reply(msg);
    }
    if (method === 'pinChatMessage') { bot.pin = bot.candidate; return reply(true); }
    if (method === 'deleteMessage') return reply(true);
    reply(null, 400);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  bot.config = { base: 'http://127.0.0.1:' + server.address().port, gap: 0 };
  return bot;
}
