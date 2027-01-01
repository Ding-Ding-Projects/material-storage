#include "telegram.h"
#include <algorithm>
#include <regex>
#include <thread>

namespace ms {
namespace {
constexpr size_t piece = 16 * 1024 * 1024; // Below the hosted Bot API download limit.
const std::string caption = "Material Storage | Encrypted index | Keep this pinned";
struct BotApi {
  Http& http;
  std::string base, token;
  int gap;
  int64_t next = 0;
  std::atomic<int64_t> paused{0};

  BotApi(Http& h, const std::string& t, const json& config) : http(h), token(t) {
    if (!std::regex_match(t, std::regex("[0-9]{3,20}:[A-Za-z0-9_-]{20,128}")))
      throw Fault("sign-in", "Paste the bot token from BotFather.");
    auto cfg = config.value("telegramBot", json::object());
    base = cfg.value("base", "https://api.telegram.org");
    gap = cfg.value("gap", 1150);
  }

  Response send(Request& r, const Stop* stop) {
    if (stop) stop->check();
    if (paused > nowMs()) throw Fault("pause", "Telegram asked for a pause.", true);
    try { return http.send(r, stop); }
    catch (const Unreached&) { throw Fault("offline", "Telegram could not be reached.", true); }
  }
  json call(const std::string& method, json args, const Stop* stop, const Bytes* data = nullptr) {
    Request r;
    r.method = "POST";
    r.url = base + "/bot" + token + "/" + method;
    r.hasBody = true;
    if (data) {
      while (nowMs() < next) {
        if (stop) stop->check();
        std::this_thread::sleep_for(std::chrono::milliseconds(50));
      }
      next = nowMs() + gap;
      r.seconds = 1800;
      const auto boundary = "ms" + hex(view(random(16)));
      r.headers = {{"content-type", "multipart/form-data; boundary=" + boundary}};
      std::string head;
      for (auto& [key, v] : args.items()) {
        head += "--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + key + "\"\r\n\r\n";
        head += (v.is_string() ? v.get<std::string>() : v.dump()) + "\r\n";
      }
      const std::string field = method == "editMessageMedia" ? "index" : "document";
      head += "--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + field +
              "\"; filename=\"" + newId() + ".bin\"\r\nContent-Type: application/octet-stream\r\n\r\n";
      r.body = join({view(head), view(*data), view("\r\n--" + boundary + "--\r\n")});
    } else {
      r.headers = {{"content-type", "application/json"}};
      r.body = bytes(args.dump());
    }
    auto response = send(r, stop);
    auto j = json::parse(response.body.begin(), response.body.end(), nullptr, false);
    if (response.ok() && j.is_object() && j.value("ok", false) && j.contains("result")) return j.at("result");
    if (response.status == 429) {
      auto seconds = j.is_object() ? j.value("parameters", json::object()).value("retry_after", 60) : 60;
      paused = nowMs() + 1000LL * std::clamp(seconds, 1, 86400);
      Fault f("pause", "Telegram asked for a pause.", true); f.until = paused; throw f;
    }
    if (response.status == 401 || response.status == 404)
      throw Fault("sign-in", "Telegram could not verify the bot token. Check it in BotFather.");
    if (response.status == 409) throw Fault("busy", "Use a dedicated bot without another listener or webhook.");
    if (response.status == 403) throw Fault("sign-in", "Unblock the bot in your private chat and press Start.");
    throw Fault("telegram", "Telegram did not accept " + method + ".", response.status >= 500);
  }
  Bytes download(const std::string& file, const Stop* stop) {
    auto info = call("getFile", {{"file_id", file}}, stop);
    auto path = info.value("file_path", "");
    if (path.empty() || path.find("..") != std::string::npos ||
        path.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_./-") != std::string::npos)
      throw damaged();
    Request r;
    r.url = base + "/file/bot" + token + "/" + path;
    r.seconds = 1800;
    auto response = send(r, stop);
    if (!response.ok()) throw missing("Telegram could not return this file.");
    return std::move(response.body);
  }
};

struct TelegramBot : Place {
  BotApi api;
  std::mutex mutex;
  int64_t chat, bot, pin = 0;
  Bytes key;
  std::string indexFile;
  json catalog = json::object();
  bool loaded = false;
  TelegramBot(Http& h, const json& p, const std::string& t, View vk, const json& config)
    : api(h, t, config), chat(p.at("chat")), bot(p.at("bot")),
      key(hash(32, vk, view("material-storage/telegram-bot/v1/" + p.at("id").get<std::string>()))) {
    id = p.at("id"); kind = "telegramBot"; extra = last = true;
    if (chat <= 0 || bot <= 0 || t.substr(0, t.find(':')) != std::to_string(bot)) throw damaged();
  }
  ~TelegramBot() override { wipe(key); }
  int64_t pausedUntil() const override { return api.paused; }
  json pinned(const Stop* s) {
    auto room = api.call("getChat", {{"chat_id", chat}}, s);
    if (room.value("type", "") != "private" || room.at("id") != chat) throw damaged();
    auto msg = room.value("pinned_message", json::object());
    if (msg.empty()) return msg;
    if (msg.value("caption", "") != caption || msg.at("from").at("id") != bot || !msg.contains("document"))
      throw Fault("index", "Use a dedicated bot chat with only the Material Storage index pinned.");
    return msg;
  }
  void load(const Stop* s) {
    auto msg = pinned(s);
    if (msg.empty()) throw Fault("index", "The encrypted Telegram index is missing. Pin it again in your bot chat.");
    auto file = msg.at("document").at("file_id").get<std::string>();
    if (loaded && file == indexFile) return;
    auto data = api.download(file, s);
    auto next = parse(str(view(openWith(view(key), view(data)))));
    if (!next.is_object() || next.value("version", 0) != 1 || !next.at("parts").is_object()) throw damaged();
    catalog = std::move(next);
    indexFile = file;
    pin = msg.at("message_id");
    loaded = true;
  }
  void save(const json& next, const Stop* s) {
    auto body = sealWith(view(key), view(next.dump()));
    if (body.size() > piece) throw Fault("full", "The Telegram index has reached its size limit.");
    auto msg = pinned(s);
    if (pin) {
      if (msg.empty() || msg.at("message_id") != pin || msg.at("document").at("file_id") != indexFile)
        throw Fault("index", "The pinned Telegram index changed. Sync again before writing.", true);
      json media{{"type", "document"}, {"media", "attach://index"}, {"caption", caption}};
      msg = api.call("editMessageMedia", {{"chat_id", chat}, {"message_id", pin}, {"media", media}}, s, &body);
    } else {
      if (!msg.empty()) throw Fault("index", "This bot chat already has a pinned index.");
      msg = api.call("sendDocument", {{"chat_id", chat}, {"caption", caption}, {"disable_notification", true}}, s, &body);
      if (api.call("pinChatMessage", {{"chat_id", chat}, {"message_id", msg.at("message_id")}, {"disable_notification", true}}, s) != true)
        throw Fault("index", "Telegram could not pin the encrypted index.");
    }
    pin = msg.at("message_id");
    indexFile = msg.at("document").at("file_id").get<std::string>();
    catalog = next;
    loaded = true;
  }
  void connect(bool existing, const Stop* s) {
    if (existing || !pinned(s).empty()) load(s);
    else save({{"version", 1}, {"parts", json::object()}}, s);
  }
  std::map<std::string, uint64_t> list(const Stop* s) override {
    std::lock_guard guard(mutex);
    load(s);
    std::map<std::string, uint64_t> result;
    for (const auto& [n, item] : catalog.at("parts").items())
      if (isName(n)) result[n] = item.at("size").get<uint64_t>();
    return result;
  }
  void put(const std::string& n, const Bytes& b, const Stop* s) override {
    std::lock_guard guard(mutex);
    if (!isName(n) || b.empty()) throw damaged();
    if (!loaded) load(s);
    json chunks = json::array();
    for (size_t from = 0; from < b.size(); from += piece) {
      Bytes part(b.begin() + from, b.begin() + std::min(b.size(), from + piece));
      auto msg = api.call("sendDocument", {{"chat_id", chat}, {"disable_notification", true}}, s, &part);
      chunks.push_back({{"file", msg.at("document").at("file_id")}, {"message", msg.at("message_id")},
                        {"sum", hex(view(sha256(view(part))))}});
    }
    auto next = catalog;
    next["parts"][n] = {{"size", b.size()}, {"chunks", chunks}};
    save(next, s);
  }
  Bytes get(const std::string& n, uint64_t from, uint64_t to, const Stop* s) override {
    std::lock_guard guard(mutex);
    if (!loaded) load(s);
    if (!catalog.at("parts").contains(n)) throw missing();
    const auto& item = catalog.at("parts").at(n);
    auto size = item.at("size").get<uint64_t>();
    to = std::min(to, size);
    Bytes out;
    if (from >= to) return out;
    for (auto i = from / piece; i <= (to - 1) / piece; ++i) {
      auto& part = item.at("chunks").at(i);
      auto b = api.download(part.at("file"), s);
      auto start = i * piece;
      if (b.size() != std::min<uint64_t>(piece, size - start) || hex(view(sha256(view(b)))) != part.at("sum")) throw damaged();
      out.insert(out.end(), b.begin() + (std::max(start, from) - start), b.begin() + (std::min(start + b.size(), to) - start));
    }
    return out;
  }
  bool remove(const std::string& n, const Stop* s) override {
    std::lock_guard guard(mutex);
    if (!loaded) load(s);
    if (!catalog.at("parts").contains(n)) return true;
    auto next = catalog;
    auto chunks = next.at("parts").at(n).at("chunks");
    next.at("parts").erase(n);
    save(next, s);
    bool removed = true;
    for (auto& part : chunks) {
      try { api.call("deleteMessage", {{"chat_id", chat}, {"message_id", part.at("message")}}, s); }
      catch (const Fault&) { removed = false; }
    }
    return removed;
  }
  json readRecord(const Stop* s) override {
    std::lock_guard guard(mutex);
    if (!loaded) load(s);
    return catalog.value("record", json());
  }
  void writeRecord(const json& record, const Stop* s) override {
    std::lock_guard guard(mutex);
    if (!loaded) load(s);
    auto next = catalog;
    next["record"] = record;
    save(next, s);
  }
};
}  // namespace

std::string botDrawer(const std::string& vault, const std::string& id) {
  return "telegram-" + hex(view(sha256(view(vault + ":" + id))));
}

BotPairing beginBot(Http& h, const std::string& token, const json& config, const Stop* stop) {
  BotApi api(h, token, config);
  auto me = api.call("getMe", json::object(), stop);
  auto name = me.value("username", "");
  if (!me.value("is_bot", false) || !std::regex_match(name, std::regex("[A-Za-z0-9_]{5,32}")))
    throw Fault("sign-in", "Telegram did not return a bot account.");
  if (!api.call("getWebhookInfo", json::object(), stop).value("url", "").empty())
    throw Fault("busy", "This bot has a webhook. Create a dedicated one in BotFather.");
  return {hex(view(random(18))), hex(view(sha256(view(token)))), name, nowMs() + 600000, me.at("id").get<int64_t>()};
}

json finishBot(Http& h, const std::string& token, const BotPairing& pairing, const json& config, const Stop* stop) {
  if (pairing.challenge.empty() || pairing.expires < nowMs() || pairing.fingerprint != hex(view(sha256(view(token)))))
    throw Fault("expired", "Get a new Telegram link and press Start again.");
  BotApi api(h, token, config);
  auto updates = api.call("getUpdates", {{"timeout", 0}, {"limit", 100}, {"allowed_updates", json::array({"message"})}}, stop);
  for (const auto& update : updates) {
    if (!update.contains("message")) continue;
    const auto& msg = update.at("message");
    if (msg.value("text", "") != "/start " + pairing.challenge || msg.contains("forward_origin")) continue;
    auto chat = msg.at("chat"), from = msg.at("from");
    if (chat.value("type", "") != "private" || from.value("is_bot", true) || from.at("id") != chat.at("id")) continue;
    auto id = chat.at("id").get<int64_t>();
    if (id <= 0) continue;
    return {{"kind", "telegramBot"}, {"id", "telegramBot " + std::to_string(pairing.bot) + "/" + std::to_string(id)},
            {"name", "@" + pairing.username}, {"bot", pairing.bot}, {"chat", id}};
  }
  throw Fault("waiting", "Waiting for Start. Open the link in Telegram and press Start, then check again.");
}

PlacePtr botPlace(Http& h, const json& p, const std::string& token, View vk, const json& config) {
  return std::make_shared<TelegramBot>(h, p, token, vk, config);
}
void connectBot(Http& h, const json& p, const std::string& token, View vk, const json& config, bool existing, const Stop* stop) {
  TelegramBot(h, p, token, vk, config).connect(existing, stop);
}
}  // namespace ms
