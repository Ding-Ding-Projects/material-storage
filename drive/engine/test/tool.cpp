// For the tests: takes one JSON command a line and answers with one line, so another program (the core of
// the other apps, in interop.test.mjs) can work on the same storage as this engine.
#include "drives.h"
#include "telegram.h"
#include "joining.h"
#include "vault.h"
#include "vpn.h"
#include "wording.h"
#include <iostream>

using namespace ms;
static int64_t ahead = 0;  // how far the clock of this device is set, for what happens after two weeks
int main() {
  startCrypto(); Http http; Account account; std::unique_ptr<Vault> v; std::vector<PlacePtr> places; std::shared_ptr<HiddenNames> names; std::string line, token; Kdf cheap{2, 64ull << 20, ""};
  auto run = [&](const json& o) -> json {
    std::string op = o.at("op"); auto s = [&](const char* k) { return o.value(k, std::string()); };
    if (op == "signIn") { account = Account::signIn(ownHost(http, s("base")), s("email"), s("password"), &cheap); return {{"data", account.data}, {"vault", account.vault}, {"vk", b64(view(account.vk))}}; }
    if (op == "create") { account = Account::create(ownHost(http, s("base")), s("email"), s("password"), s("invite"), o.value("data", json::object()), &cheap); return {{"sheet", account.sheet}, {"vk", b64(view(account.vk))}, {"vault", account.vault}}; }
    if (op == "change") { account.change([&](json d) { d[s("key")] = o.at("value"); return d; }); return account.data; }
    if (op == "refresh") return account.refresh();
    // The drives of the account that is open. After "drive" everything goes to that one.
    if (op == "drives") return unpackDrives(account.data); if (op == "packed") { json d = o.at("data"); packDrives(d, o.at("drives")); return d; }
    if (op == "drive") { static Account outer; static Outer out{[] { return outer.data; }, [](auto& f) { outer.change(f); }, [](bool) { outer.refresh(); }}; if (!names) { outer = account; token = account.session.value("token", ""); } json all = unpackDrives(outer.data); account = driveAccount(out, s("id"), outer.email); names = std::make_shared<HiddenNames>(view(account.vk)); return account.data; }
    if (op == "keys") { auto k = passwordKeys(s("password"), o.at("kdf")); auto r = recoveryKeys(s("sheet")); return {{"key", b64(view(k.key))}, {"proof", k.proof}, {"recoveryKey", b64(view(r.key))}, {"recoveryProof", r.proof}, {"salt", kdfFor(s("email")).salt}}; }
    if (op == "record") return {{"byPassword", readRecord(o.at("record"), view(openSlot("password", o["record"]["vault"].get<std::string>(), view(passwordKeys(s("password"), o["record"]["kdf"]).key), o["record"]["slots"]["password"].get<std::string>())))}, {"byRecovery", readRecord(o.at("copy"), view(openSlot("recovery", o["copy"]["vault"].get<std::string>(), view(recoveryKeys(s("sheet")).key), o["copy"]["slots"]["recovery"].get<std::string>())))}, {"copy", publicCopy(o["record"], view(unb64(s("vk"))))}};
    if (op == "vpnFile") return readVpnFile(s("name"), str(view(unb64(s("b64"))))); if (op == "privateIp") return privateIp(s("address"));
    // `names` says where the names lead, the way atHome() sees them. null means that nobody has it.
    if (op == "atHome") { json asked = json::array(); bool r = atHome(s("url"), [&](const std::string& n) { asked.push_back(n); json l = o.value("names", json::object()).value(n, json()); if (!l.is_array()) throw Unreached("no such name"); return l.get<std::vector<std::string>>(); }); return {{"home", r}, {"asked", asked}}; }
    if (op == "fetch") { Request q; q.url = s("url"); q.seconds = 8; q.open = o.value("open", false); auto go = [&]() -> json { try { auto a = http.send(q); return {{"status", a.status}, {"text", str(view(a.body))}}; } catch (const Unreached& e) { return {{"unreached", e.what()}}; } }; if (!o.value("home", false) && !o.contains("lane")) return go(); Lane l; l.home = o.value("home", false); l.proxy = o.value("lane", ""); InLane in(l); return go(); }
    if (op == "wording") { Wording w(o.at("entries")); json a = json::array(); for (auto& t : o.at("texts")) a.push_back(w(t.get<std::string>())); return a; }
    if (op == "weak") return weakness(s("password"), s("email"));
    if (op == "open") { v = std::make_unique<Vault>(o.contains("vk") ? unb64(s("vk")) : account.vk, s("dev"), folderPlace(pathOf(s("dir")), "here"), [] { return nowMs() + ahead; }, names ? std::function<std::string(char)>([n = names](char k) { return n->make(k); }) : newName); v->load(); places.clear(); v->setPlaces({}, o.value("copies", 1)); return {}; }
    if (op == "botTransfer") {
      json config{{"telegramBot", {{"base", s("base")}, {"gap", 0}}}};
      auto p = o.at("place");
      auto key = unb64(s("vk"));
      auto name = s("name");
      if (o.contains("file")) connectBot(http, p, s("token"), view(key), config, false, nullptr);
      auto bot = botPlace(http, p, s("token"), view(key), config);
      bot->list(nullptr);
      if (o.contains("file")) bot->put(name, readFile(pathOf(s("file"))), nullptr);
      auto b = bot->get(name, o.at("from").get<uint64_t>(), o.at("to").get<uint64_t>(), nullptr);
      return hex(view(sha256(view(b))));
    }
    if (op == "place") {
      PlacePtr p; std::string k = s("kind");
      if (k == "folder") p = folderPlace(pathOf(s("dir")), s("dir")); else if (k == "host") p = hostPlace(http, s("base"), [&] { return account.session.contains("token") ? account.session["token"].get<std::string>() : token; }, "host " + s("base"));
      else if (k == "github") { GithubAt a{s("api"), s("api"), s("api"), 0, o.value("perRelease", size_t(990))}; json i = prepareGithub(http, s("token"), true, a); p = githubPlace(http, i["owner"], i["repo"], i["token"], a); }
      else if (k == "docker") { DockerAt a{s("base"), s("base"), 0}; a.limit = o.value("limit", a.limit); a.older = [l = o.value("older", json::array())] { return l; }; if (!s("token").empty()) checkDocker(http, s("user"), s("token"), a); p = dockerPlace(http, s("user"), "material-storage-files", s("token"), a); }
      else if (k == "quay" || k == "huggingface") {
        auto details = providerDetails(k, o);
        if (k == "quay") {
          DockerAt at{s("base"), "", 0, true};
          checkQuay(http, details, at);
          p = dockerPlace(http, details.at("user"), details.at("repo"), details.at("token"), at);
        } else p = hfPlace(http, details, {{"huggingface", {{"base", s("base")}, {"site", s("base")}, {"gap", 0}}}}, true);
      }
      if (names) p = hiddenPlace(p, names); places.push_back(p); v->setPlaces(places, o.value("copies", 1)); return p->id;
    }
    if (op == "repos") return places.at(0)->repos(); if (op == "finish") { v->clearPlace(places.at(0), {}); return {}; } if (op == "without") { places.at(0)->without(o.at("n"), nullptr); return {}; } if (op == "home") { places.at(0)->home(nullptr); return {}; } if (op == "look") { places.at(0)->look(nullptr); return {}; } if (op == "forget") { v->forget({s("id")}); return {}; }
    if (op == "sync") { auto r = v->sync(); json e = json::array(); for (auto& [p, m] : r.errors) e.push_back(p + ": " + m); return {{"errors", e}, {"sent", r.sent}, {"safe", r.safe}, {"changed", r.changed}, {"holes", r.holes}}; }
    if (op == "ahead") { ahead = o.at("ms"); return {}; } if (op == "packs") return v->look([&](auto& t) { json a = json::object(); for (auto& p : t.packs()) a[p] = t.idle(p) ? json(*t.idle(p)) : json(); return a; });
    if (op == "combine") {
      int remaining = o.value("checks", 1000);
      return v->combineSmall(nullptr, [&] { return remaining-- > 0; }, [&] {
        return !busyJoining(o, "writer", nowMs());
      });
    }
    if (op == "pendingCopies") return v->pendingCopies();
    if (op == "tidy") return v->tidy(o.value("grace", int64_t(14ll * 86400000)), o.value("force", false)); if (op == "makeRoom") return v->makeRoom(); if (op == "usage") return v->usage(o.value("own", false));
    if (op == "folder") return v->folder(s("parent"), s("name")); if (op == "rename") { v->rename(s("id"), s("name")); return {}; } if (op == "move") { v->move(s("id"), s("parent")); return {}; } if (op == "trash") { v->trash({s("id")}, o.value("on", true)); return {}; }
    if (op == "add" || op == "write") { Bytes b = o.contains("file") ? readFile(pathOf(s("file"))) : bytes(s("text")); return op == "add" ? v->add(s("parent"), s("name"), bytesSource(b), o.value("mtime", nowMs())) : v->write(s("id"), bytesSource(b), o.value("mtime", nowMs())); }
    if (op == "bringBack") { v->bringBack(s("id"), s("version")); return {}; } if (op == "find") return v->look([&](auto& t) { std::string at = Tree::ROOT; for (auto& n : o.at("path")) at = t.find(at, n.template get<std::string>()); return at; });
    if (op == "read") { if (o.value("ahead", false)) v->fetchAhead(s("id"), "", 0, UINT64_MAX, nullptr); Bytes b = v->read(s("id"), o.value("from", uint64_t(0)), o.value("length", uint64_t(UINT64_MAX))); return {{"size", b.size()}, {"hash", hex(view(sha256(view(b))))}, {"text", b.size() < 2000 && goodUtf8(str(view(b))) ? str(view(b)) : ""}}; }
    if (op == "versions") { json a = json::array(); for (auto& x : v->look([&](auto& t) { return t.versions(s("id")); })) a.push_back(x.id); return a; }
    if (op == "tree") return v->look([&](auto& t) { json a = json::array(); std::function<void(const std::string&, const std::string&)> go = [&](const std::string& id, const std::string& at) { for (auto& k : t.kids(id)) { auto i = *t.item(k); a.push_back({{"path", at + "/" + i.name}, {"id", k}, {"folder", i.folder}, {"size", i.size}, {"mtime", i.mtime}, {"trash", i.trash}, {"star", i.star}}); go(k, at + "/" + i.name); } }; go(Tree::ROOT, ""); return a; });
    if (op == "share") return v->share(s("id"), s("page")); if (op == "readRecord") return places.at(0)->readRecord(nullptr); if (op == "writeRecord") { places.at(0)->writeRecord(publicCopy(account.record, view(account.vk)), nullptr); return {}; }
    throw std::runtime_error("Unknown: " + op);
  };
  while (std::getline(std::cin, line)) { json a; try { a = {{"ok", run(parse(line))}}; } catch (const Fault& f) { a = {{"error", f.what()}, {"code", f.code}}; } catch (const std::exception& e) { a = {{"error", e.what()}, {"code", "broken"}}; } std::cout << a.dump(-1, ' ', false, json::error_handler_t::replace) << std::endl; }
}
