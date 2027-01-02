#include "many.h"
#include <algorithm>
#include <future>

namespace ms {
namespace fs = std::filesystem;
using L = std::lock_guard<std::recursive_mutex>;
static constexpr size_t FOLDERS = 12, ROOM = 190000;  // so many drives get a folder by themselves; the person can turn on any other
static constexpr int64_t GONE = 400ll * 86400000;
static std::string str(const json& o, const char* k, const std::string& d = "") { return o.is_object() && o.contains(k) && o[k].is_string() ? o[k].get<std::string>() : d; }
static std::string fold(const std::string& s) { return lower(nfc(trim(s))); }
static std::string word(const std::string& s) { std::string o; for (unsigned char c : s) if ((std::isalnum(c) || c == '-') && o.size() < 24) o += char(c); return o; }
static size_t letters(const std::string& s) { size_t n = 0; for (unsigned char c : s) n += (c & 0xC0) != 0x80; return n; }
static std::string named(const std::string& name) { std::string n; for (unsigned char c : nfc(name)) if (c >= 32 && c != 127) n += char(c); n = trim(n); if (n.empty()) throw Fault("name", "Give the drive a name."); if (letters(n) > 60) throw Fault("name", "That name is too long."); return n; }
static json places(const json& d) { json l = d.is_object() ? d.value("places", json::array()) : json(); return l.is_array() ? l : json::array(); }
static bool off(const json& d, const json& id) { json l = d.value("off", json::array()); return std::find(l.begin(), l.end(), id) != l.end(); }
static bool uses(const json& d, const std::string& place) { for (auto& p : places(d)) if (str(p, "id") == place) return true; return false; }
static json shown(const json& p) { json o; for (auto k : {"id", "kind", "name", "repo", "owner", "user"}) if (p.contains(k)) o[k] = p[k]; return o; }
static json clean(json p) { p.erase("web"); p.erase("trouble"); p["added"] = nowMs(); return p; }
static Fault gone() { return {"gone", "That drive is not there any more."}; }

/// Somebody may still be asking it something. It uses the connection of the first drive and the place of its folder, so the end waits for that.
static void alone(const std::shared_ptr<Drive>& p) { for (int i = 0; i < 1500 && p.use_count() > 1; i++) std::this_thread::sleep_for(std::chrono::milliseconds(20)); }

Drives::Drives(Machine m, Drive::Emit emit) : pc_(m), emit_(std::move(emit)), work_([this](const json& l) { heard("*", "work", l); }, 1) {
  first_ = std::make_shared<Drive>(std::move(m), [this](auto& n, auto& v) { heard("", n, v); }); first_->told = [this] { { std::lock_guard l(q_); push_ = true; } go_.notify_all(); };
  json s = first_->get("shown"); if (s.is_string()) shown_ = s; ready_ = true; t_ = std::thread([this] { loop(); });
}
Drives::~Drives() { { std::lock_guard l(q_); end_ = true; } go_.notify_all(); t_.join(); first_->told = {}; work_.stopAll(); std::map<std::string, P> o; { L l(m_); o.swap(open_); } for (auto& [k, p] : o) alone(p); o.clear(); ready_ = false; first_.reset(); }
std::vector<Drives::P> Drives::all() const { L l(m_); std::vector<P> r{first_}; for (auto& [k, p] : open_) r.push_back(p); return r; }
Drives::P Drives::at(const std::string& id) const { if (id.empty() || id == "first" || id == first_->vault()) return first_; L l(m_); auto i = open_.find(id); return i == open_.end() ? nullptr : i->second; }
Drives::P Drives::shownOne() const { std::string id; { L l(m_); id = shown_; } auto p = at(id); return p ? p : first_; }
std::vector<fs::path> Drives::roots() const { std::vector<fs::path> r; for (auto& p : all()) if (auto x = p->root(); !x.empty()) r.push_back(x); return r; }
Drives::P Drives::whose(const fs::path& p, std::string* inside) const {
  auto flat = [](const fs::path& x) { std::string s = textOf(x); for (char& c : s) if (c == '\\') c = '/'; while (s.size() > 1 && s.back() == '/') s.pop_back(); return s; }; std::string q = flat(p); for (auto& d : all()) { auto r = d->root(); if (r.empty()) continue; std::string b = flat(r); bool same = lower(q) == lower(b); if (!same && lower(q).rfind(lower(b) + "/", 0) != 0) continue; if (inside) *inside = same ? "" : q.substr(b.size() + 1); return d; } return nullptr;
}
void Drives::lookAll(int64_t in) { for (auto& p : all()) p->lookAll(in); }
bool Drives::quiet() { { std::lock_guard l(q_); if (look_ || push_) return false; } for (auto& p : all()) if (!p->quiet()) return false; return true; }

Bytes Drives::content(const std::string& id, const std::string& version, uint64_t from, uint64_t length, const Stop* stop) { for (auto& p : all()) if (p->holds(id)) return p->content(id, version, from, length, stop); return shownOne()->content(id, version, from, length, stop); }

// ---- The list in the account ----
json Drives::list() const { json l = json::array(); if (!first_->open()) return l; json all = unpackDrives(first_->data()); return all["list"]; }
json Drives::must(const std::string& id, json*) const { for (auto& d : list()) if (d["id"] == id) return d; throw gone(); }
void Drives::edit(const std::function<void(json&)>& f, bool grows) {
  bool device = first_->call("state", json::object()).value("host", json::object()).value("kind", "") == "device";
  first_->change([&](json d) { json b = unpackDrives(d); f(b); packDrives(d, b); if (grows && !device && double(d.dump(-1, ' ', false, json::error_handler_t::replace).size()) * 4 / 3 > ROOM) throw Fault("full", "The account host has no room for another drive. Set up fewer shared links, or remove a drive."); return d; }); learn();
}
void Drives::settle() { learn(); }

// ---- Opening and closing ----
bool Drives::wanted(const json& d, size_t open) const { json o = first_->common_("others"); auto i = o.find(d["id"].get<std::string>()); return i != o.end() && i->is_boolean() ? i->get<bool>() : open < FOLDERS; }
Drives::P Drives::openOne(const json& d, bool folder) {
  std::string id = d["id"]; Machine m = pc_; m.dir = pc_.dir / "drives" / ms::pathOf(id); m.key = id; m.title = str(d, "name"); if (!folder) { m.disk = nullptr; m.leave = nullptr; m.count = nullptr; } auto p = std::make_shared<Drive>(std::move(m), [this, id](auto& n, auto& v) { heard(id, n, v); }, *first_, id); L l(m_); open_[id] = p; trouble_.erase(id); return p;
}
/// `how`: "close" leaves everything where it is, "signOut" makes the folder an ordinary one again, "lock" is the lock of the whole account.
void Drives::shut(const std::string& id, const char* how, bool wipe) {
  P p; { L l(m_); auto i = open_.find(id); if (i == open_.end()) { if (!wipe) return; } else { p = i->second; open_.erase(i); } } if (p && std::string(how) != "close") try { p->call(how, json::object()); } catch (const std::exception&) {} if (p) alone(p); p.reset(); { std::lock_guard l(q_); works_.erase(id); }
  if (wipe) { std::error_code e; fs::remove_all(pc_.dir / "drives" / ms::pathOf(id), e); }
}
/// Takes in the list as the account has it now: what another device added, changed or removed.
void Drives::learn() {
  std::lock_guard one(learning_); std::map<std::string, P> have; { L l(m_); have = open_; } if (!first_->open()) { std::vector<std::string> ids; for (auto& [id, p] : have) ids.push_back(id); have.clear(); for (auto& id : ids) shut(id, "close"); return; }
  json all; try { all = unpackDrives(first_->data()); } catch (const Fault& f) { L l(m_); trouble_["*"] = f.what(); return; } { L l(m_); trouble_.erase("*"); } std::map<std::string, json> is; for (auto& d : all["list"]) is[d["id"]] = d; std::string s; { L l(m_); s = shown_; }
  std::vector<std::string> ids; for (auto& [id, p] : have) ids.push_back(id); have.clear();
  for (auto& id : ids) { auto i = is.find(id); bool away = false; for (auto& g : all["gone"]) away = away || (g.is_array() && !g.empty() && g[0] == id); if (i == is.end()) { shut(id, "signOut", away); continue; } if (i->second.contains("aside") || i->second.contains("leaving")) { shut(id, "signOut"); continue; } }
  // A drive that was removed for good leaves this computer too, also when it was not open. One that is missing for any other reason stays.
  for (auto& g : all["gone"]) if (g.is_array() && !g.empty() && g[0].is_string() && !is.count(g[0])) { std::error_code e; auto d = pc_.dir / "drives" / ms::pathOf(g[0].get<std::string>()); if (fs::exists(d, e)) fs::remove_all(d, e); }
  size_t n = 1; for (auto& d : all["list"]) { std::string id = d["id"]; if (d.contains("aside") || d.contains("leaving")) continue; bool want = pc_.disk && wanted(d, n); if (want) n++; auto p = at(id); if (p && p != first_ && p->root().empty() == want && pc_.disk) { p = nullptr; shut(id, want ? "close" : "signOut"); } if (p || (!want && id != s)) continue; try { openOne(d, want); } catch (const std::exception& e) { L l(m_); trouble_[id] = e.what(); } }
  if (!s.empty() && (!is.count(s) || is[s].contains("aside") || is[s].contains("leaving"))) { { L l(m_); shown_.clear(); } first_->put("shown", ""); emit_("files", {{"stamp", nowMs()}, {"drive", first_->vault()}}); }
}
void Drives::loop() {
  int64_t last = 0; for (;;) {
    bool look, push, say; { std::unique_lock l(q_); go_.wait_for(l, std::chrono::seconds(30), [&] { return look_ || push_ || say_ || end_; }); if (end_) return; look = std::exchange(look_, false) || nowMs() - last > 30000; push = std::exchange(push_, false); say = std::exchange(say_, false); }
    try { if (push) { json c = first_->common(); for (auto& p : all()) if (p != first_) p->follow(c); look = true; } if (look) { last = nowMs(); learn(); } if (say || look || push) emit_("state", state()); } catch (const std::exception&) {}
    std::unique_lock l(q_); go_.wait_for(l, std::chrono::milliseconds(60), [&] { return end_; });
  }
}

// ---- What the drives say ----
void Drives::heard(const std::string& id, const std::string& name, const json& v) {
  if (!ready_) { std::lock_guard l(q_); if (name == "work") works_[id] = v; look_ = say_ = true; return; }
  if (name == "work") { json a = json::array(); { std::lock_guard l(q_); works_[id] = v; for (auto& [k, w] : works_) for (auto x : w) { if (!k.empty() && k != "*") x["drive"] = k; a.push_back(x); } } emit_("work", a); return; }
  if (name == "state") { { std::lock_guard l(q_); say_ = true; if (id.empty()) look_ = true; } go_.notify_all(); return; } if (name == "files") { std::string s; { L l(m_); s = shown_; } if (s != id) { emit_("drive", json::object()); return; } json x = v; x["drive"] = id.empty() ? first_->vault() : id; emit_(name, x); return; }
  if (!id.empty() && name != "drive") return; emit_(name, v);
}
json Drives::row(const json& d, bool one, const std::map<std::string, int>& used) {
  std::string id = d["id"]; auto p = at(id); json r{{"id", id}, {"name", str(d, "name")}, {"color", str(d, "color")}, {"icon", str(d, "icon")}, {"open", p && p->open()}, {"waiting", 0}}; if (one) r["first"] = true; for (auto k : {"aside", "leaving"}) if (d.contains(k)) r[k] = true; if (d.contains("at") && d["at"].is_number()) r["at"] = d["at"]; if (p) { json b = p->brief(); { L l(m_); facts_[id] = b; } r.update(b); if (!p->root().empty()) r["folder"] = textOf(p->root()); } else { L l(m_); auto f = facts_.find(id); if (f != facts_.end()) for (auto k : {"files", "size"}) if (f->second.contains(k)) r[k] = f->second[k]; }
  { L l(m_); if (trouble_.count(id)) r["trouble"] = 1; } json a = json::array(); for (auto& x : places(d.value("data", json::object()))) { json y = shown(x); auto u = used.find(str(x, "id")); y["shared"] = u != used.end() && u->second > 1; a.push_back(y); } r["places"] = a; return r;
}
json Drives::rows() {
  json data = first_->data(), l = unpackDrives(data)["list"], f = data.value("first", json::object()), a = json::array(); if (!f.is_object()) f = json::object(); f["id"] = first_->vault(); f["at"] = data.value("made", json()); f["data"] = data; std::map<std::string, int> used; for (auto& p : places(data)) used[str(p, "id")]++; for (auto& d : l) for (auto& p : places(d["data"])) used[str(p, "id")]++;
  a.push_back(row(f, true, used)); for (auto& d : l) a.push_back(row(d, false, used)); return a;
}
json Drives::state() {
  json r = first_->state(); if (!first_->open()) return r; auto p = shownOne(); if (p != first_) { json c = p->state(); for (auto k : {"copies", "places", "here", "sync"}) if (c.contains(k)) r[k] = c[k]; } r["drive"] = p->vault(); try { r["drives"] = rows(); } catch (const std::exception&) {} return r;
}
json Drives::now() { auto p = shownOne(); json r = p->now(); if (!first_->open()) return r; r["drive"] = p->vault(); json a = json::array(); try { for (auto& x : rows()) if (!x.contains("aside") && !x.contains("leaving")) a.push_back(x); } catch (const std::exception&) {} r["drives"] = a; return r; }

// ---- Requests ----
Drives::P Drives::route(const std::string& op, const json& o) {
  static const std::set<std::string> ACCOUNT{"create", "signIn", "recover", "fromPlace", "askMail", "changePassword", "rehost", "settings", "renameDevice", "dropDevice", "formats", "openLink", "unlock", "unlockHere", "drive.known", "drive.encryption", "drive.words"};
  if (!first_->open() || ACCOUNT.count(op) || op.rfind("host.", 0) == 0 || op.rfind("vpn.", 0) == 0) return first_; std::string want; bool asked = o.contains("in") && o["in"].is_string(); { L l(m_); want = asked ? o["in"].get<std::string>() : shown_; } if (want == "first" || want == first_->vault()) want.clear();
  P p = at(want); if (!p) { json d = must(want); if (d.contains("leaving")) throw Fault("gone", "That drive is being removed."); if (d.contains("aside")) throw Fault("aside", "That drive is set aside. Bring it back first."); std::lock_guard one(learning_); p = at(want); if (!p) p = openOne(d, false); } if (op.rfind("place.", 0) == 0 || op == "copies" || op.rfind("drive.", 0) == 0) return p;
  // The names of files are random, so a file is in one drive alone.
  json ids = o.value("ids", json::array()); std::string id = str(o, "id", ids.is_array() && !ids.empty() && ids[0].is_string() ? ids[0].get<std::string>() : str(o, "parent")); if (id.empty() || id == Tree::ROOT) return p;
  if (op == "unshare" || op == "share.look") { auto has = [&](const json& d) { for (auto& s : d.value("shares", json::array())) if (str(s, "id") == id) return true; return false; }; if (has(first_->data())) return first_; for (auto& d : list()) if (has(d["data"])) if (auto q = at(d["id"])) return q; return p; }
  if (p->holds(id)) return p; for (auto& q : all()) if (q->holds(id)) return q; return p;
}
json Drives::call(const std::string& op, const json& o0) {
  json o = o0.is_object() ? o0 : json::object(); if (op == "state") return state(); if (op == "drive.now") return now(); if (op == "drives" || op.rfind("drives.", 0) == 0) { if (!first_->open()) throw Fault("signed-out", "Sign in first."); return drives(op, o); }
  if (op == "signOut" || op == "lock") { std::lock_guard one(learning_); std::vector<std::string> ids; { L l(m_); for (auto& [k, p] : open_) ids.push_back(k); } work_.stopAll(); for (auto& id : ids) { if (auto p = at(id)) try { p->call(op, o); } catch (const std::exception&) {} shut(id, "close"); } json r = first_->call(op, o); if (op == "signOut") { first_->put("shown", ""); L l(m_); shown_.clear(); facts_.clear(); } return r; }
  if (op == "work") { std::lock_guard l(q_); json a = json::array(); for (auto& [k, w] : works_) for (auto x : w) { if (!k.empty() && k != "*") x["drive"] = k; a.push_back(x); } return a; } if (op.rfind("work.", 0) == 0) { for (auto& p : all()) p->call(op, o); std::string id = str(o, "id"); if (op == "work.pause") work_.pause(id, true); else if (op == "work.resume") work_.pause(id, false); else if (op == "work.stop") work_.stop(id); else work_.clear(); return nullptr; }
  if (op == "drive.hold" || op == "drive.resume" || (op == "sync" && o.value("all", false))) { json r; for (auto& p : all()) r = p->call(op, o); return r; }
  if (op == "drive.set") { json mine = json::object(), rest = json::object(); for (auto& [k, v] : o.items()) if (k != "in") (Drive::own(k) ? mine : rest)[k] = v; auto p = route(op, o); json r = first_->call(op, p == first_ ? [&] { rest.update(mine); return rest; }() : rest); if (p != first_ && !mine.empty()) r = p->call(op, mine); return r; }
  auto p = route(op, o); bool had = o.contains("in"); o.erase("in"); std::string id = p->vault();
  if (op == "drive.state") { auto r = p->root(); json s = p->common(); return {{"on", !r.empty()}, {"at", textOf(r)}, {"auto", true}, {"can", !!pc_.disk}, {"kind", "folder"}, {"limit", 4e18}}; }
  if (op == "drive.on" || op == "drive.off") { if (p == first_) { if (op == "drive.on") return json::object(); throw Fault("refused", "The folder of the first drive stays while you are signed in."); } json x = first_->common_("others"); x[id] = op == "drive.on"; p.reset(); first_->call("drive.set", {{"others", x}}); learn(); if (auto q = at(id); op == "drive.on" && (!q || q->root().empty())) { L l(m_); throw Fault("refused", trouble_.count(id) ? trouble_[id] : "The folder is not ready."); } { std::lock_guard l(q_); say_ = true; } go_.notify_all(); return json::object(); } if (op == "drive.auto") return json::object();
  if (op.rfind("drive.", 0) == 0 && op != "drive.set" && p->root().empty()) throw Fault("refused", "This drive has no folder on this computer. Turn it on first."); (void)had;
  json r = p->call(op, o); if (op == "list" && r.is_object()) r["drive"] = id; return r;
}

// ---- Places ----
json Drives::known() const { json a = json::array(); std::set<std::string> s; auto add = [&](const json& d) { for (auto& p : places(d)) if (str(p, "kind") != "radicle" && s.insert(str(p, "id")).second) a.push_back(p); }; add(first_->data()); for (auto& d : list()) add(d["data"]); return a; }
/// The places the first drive uses now. An account that has none there takes those of another drive.
json Drives::usual() const { auto of = [](const json& d) { json a = json::array(); for (auto& p : places(d)) if (str(p, "kind") != "radicle" && !off(d, p["id"])) a.push_back(p); return a; }; json a = of(first_->data()); if (a.empty()) for (auto& d : list()) if (a = of(d["data"]); !a.empty()) break; return a; }
/// A place like this one that nothing else uses. Its name says nothing about the drive.
json Drives::apart(const json& p, const std::string& slug) {
  std::string k = str(p, "kind"); auto& f = *first_;
  if (k == "github") { GithubAt a = f.githubAt(); json q = f.vpn_.run(Way::any, 20000, nullptr, [&] { return prepareGithub(f.http_, str(p, "token"), true, a, nullptr, "material-storage-files-" + slug); }); q["id"] = "github " + str(q, "owner") + "/" + str(q, "repo"); return clean(q); }
  if (k == "dockerhub") { json q{{"kind", k}, {"user", str(p, "user")}, {"token", str(p, "token")}, {"repo", "material-storage-files-" + slug}}; q["id"] = "docker " + lower(str(p, "user")) + "/" + str(q, "repo"); return clean(q); }
  if (k == "folder" && p.value("device", json()) == f.device_["id"]) { auto d = ms::pathOf(str(p, "dir")) / slug; std::error_code e; fs::create_directories(d, e); if (e) throw Fault("refused", "That folder cannot be written to."); return clean({{"kind", k}, {"dir", textOf(d)}, {"device", p["device"]}, {"name", textOf(d)}, {"id", "folder " + str(p, "device") + " " + textOf(d)}}); }
  throw Fault("hand", k == "host" ? "Your own host keeps all drives together, each locked with its own key." : "This place cannot be had twice.");
}
json Drives::give(const std::string& id, json p) { auto d = at(id); if (!d) d = route("place.", {{"in", id}}); return d->addPlace(std::move(p)); }
static std::string newSlug() { std::string s = newId(); return s.substr(0, 6); }

json Drives::drives(const std::string& op, const json& o) {
  std::string id = str(o, "id"); bool one = id.empty() || id == "first" || id == first_->vault(); auto tell = [&] { { std::lock_guard l(q_); say_ = true; } go_.notify_all(); }; auto taken = [&](const json& b, const std::string& n, const std::string& but) { json f = first_->data().value("first", json::object()); if (but != first_->vault() && fold(str(f, "name")) == fold(n)) return true; for (auto& d : b["list"]) if (d["id"] != but && fold(str(d, "name")) == fold(n)) return true; return false; }; const Fault twice("name", "There is a drive with that name already.");
  if (op == "drives") return rows();
  if (op == "drives.add") {
    std::string n = named(str(o, "name")), use = str(o, "use", "share"); json ps = json::array(), from = usual(); if (use == "share") for (auto& p : from) ps.push_back(clean(p)); json d{{"id", newId()}, {"vk", b64(view(random(32)))}, {"at", nowMs()}, {"name", n}, {"color", word(str(o, "color"))}, {"icon", word(str(o, "icon"))}, {"data", {{"made", nowMs()}, {"copies", first_->data().value("copies", 2)}, {"places", ps}}}}; std::string nid = d["id"];
    edit([&](json& b) { if (taken(b, n, "")) throw twice; b["list"].push_back(d); }, true); json bad = json::array(); if (use == "own") { auto slug = newSlug(); for (auto& p : from) try { give(nid, str(p, "kind") == "host" ? clean(p) : apart(p, slug)); } catch (const std::exception& e) { bad.push_back({{"kind", str(p, "kind")}, {"place", str(p, "id")}, {"message", e.what()}}); } } if (o.value("show", true)) drives("drives.show", {{"id", nid}}); tell(); return {{"id", nid}, {"bad", bad}};
  }
  if (op == "drives.change") {
    json c = json::object(); if (o.contains("name")) c["name"] = named(str(o, "name")); for (auto k : {"color", "icon"}) if (o.contains(k)) c[k] = word(str(o, k)); if (one) first_->change([&](json d) { if (c.contains("name") && taken(unpackDrives(d), c["name"], first_->vault())) throw twice; json f = d.value("first", json::object()); f.update(c); d["first"] = f; return d; }); else { must(id); edit([&](json& b) { if (c.contains("name") && taken(b, c["name"], id)) throw twice; if (auto* d = driveIn(b, id)) d->update(c); else throw gone(); }); } tell(); return json::object();
  }
  if (op == "drives.show") { std::string to = one ? "" : id; if (!to.empty()) route("list", {{"in", to}}); { L l(m_); shown_ = to; } first_->put("shown", to); emit_("files", {{"stamp", nowMs()}, {"drive", one ? first_->vault() : to}}); tell(); if (auto p = at(to)) p->poke(300); return json::object(); }
  if (op == "drives.aside") {
    bool on = o.value("on", true); if (one) throw Fault("refused", "The first drive belongs to the account itself."); must(id); if (on) { auto p = route("list", {{"in", id}}); auto s = p->need(); if (!s->v->places().empty()) s->v->sync(); if (p->brief().value("waiting", 0) || !s->v->sync().safe) throw Fault("only", "Some files of this drive are only on this device. Add a place for it, or wait until they are sent."); } edit([&](json& b) { if (auto* d = driveIn(b, id)) { if (on) (*d)["aside"] = true; else d->erase("aside"); } else throw gone(); }); tell(); return json::object();
  }
  if (op == "drives.look") {
    json d = must(id), r{{"id", id}, {"name", str(d, "name")}, {"bin", 0}, {"only", 0}, {"running", 0}, {"shares", d["data"].value("shares", json::array()).size()}}; if (!d.contains("aside") && !d.contains("leaving")) try { auto p = route("list", {{"in", id}}); json b = p->brief(); r["files"] = b.value("files", 0); r["size"] = b.value("size", 0ull); r["only"] = b.value("waiting", 0); r["bin"] = p->need()->v->look([](auto& t) { size_t n = 0; for (auto& i : t.all()) { auto x = t.item(i); n += x && x->trash; } return n; }); } catch (const std::exception&) {}
    json a = json::array(), all = known(); for (auto& p : places(d["data"])) { json x = shown(p); int n = uses(first_->data(), str(p, "id")); for (auto& e : list()) n += uses(e["data"], str(p, "id")); x["shared"] = n > 1; std::string b; x["away"] = !first_->raw(p, b); a.push_back(x); } r["places"] = a; return r;
  }
  if (op == "drives.places") { json a = json::array(); for (auto& p : known()) { json x = shown(p), l = json::array(); if (p.contains("dir")) x["dir"] = p["dir"]; if (uses(first_->data(), str(p, "id"))) l.push_back(first_->vault()); for (auto& d : list()) if (uses(d["data"], str(p, "id"))) l.push_back(d["id"]); x["drives"] = l; a.push_back(x); } return a; }
  if (op == "drives.use") { for (auto& p : known()) if (str(p, "id") == str(o, "place")) return give(one ? "" : id, clean(p)); throw Fault("gone", "That place is not there any more."); }
  // For good. The name has to be typed. The key goes last, so a removal that was cut off can go on.
  if (op == "drives.remove") {
    if (one) throw Fault("refused", "The first drive belongs to the account itself. You can empty it, but not remove it."); json d = must(id); if (!d.contains("leaving") && fold(str(o, "name")) != fold(str(d, "name"))) throw Fault("name", "That is not the name of this drive."); bool anyway = o.value("anyway", false); edit([&](json& b) { if (auto* x = driveIn(b, id)) { x->erase("aside"); (*x)["leaving"] = true; } else throw gone(); });
    auto end = std::make_shared<std::promise<json>>(); auto got = end->get_future(); work_.start("clear", str(d, "name"), 0, json::object(), [this, d, id, anyway, end](Work::Job& j) { j.unit = "parts"; try {
        auto names = std::make_shared<HiddenNames>(view(unb64(str(d, "vk")))); json left = json::array(), stuck = json::array(); for (auto& p : places(d["data"])) { j.stop.check(); auto x = first_->placeOf(p, names); if (!x) { left.push_back(str(p, "id")); continue; } try { std::vector<std::string> all; for (auto& [n, z] : x->list(&j.stop)) all.push_back(n); for (auto& s : d["data"].value("shares", json::array())) if (str(s, "place") == str(p, "id")) all.push_back(str(s, "id")); j.total += all.size(); bool held = false; for (auto& n : all) { if (!x->remove(n, &j.stop)) held = true; j.step(j.done + 1); } if (held) stuck.push_back(str(p, "id")); else x->finish(&j.stop); } catch (const Stopped&) { throw; } catch (const std::exception&) { left.push_back(str(p, "id")); } }
        if (!left.empty() && !anyway) throw Fault("left", "Not every storage place of this drive could be reached, so some of its locked parts are still there. Try again, or remove it all the same.");
        edit([&](json& b) { json l = json::array(), g = json::array(); for (auto& x : b["list"]) if (x["id"] != id) l.push_back(x); for (auto& x : b["gone"]) if (x.is_array() && x.size() == 2 && x[0] != id && x[1].is_number() && nowMs() - x[1].get<int64_t>() < GONE) g.push_back(x); g.push_back({id, nowMs()}); b["list"] = l; b["gone"] = g; }); end->set_value({{"stuck", stuck}, {"left", left}}); } catch (...) { end->set_exception(std::current_exception()); throw; } });
    json r = got.get(), own = json::array(); for (auto& p : places(d["data"])) { bool more = uses(first_->data(), str(p, "id")); for (auto& e : list()) more = more || uses(e["data"], str(p, "id")); if (!more) own.push_back(shown(p)); } r["own"] = own; tell(); return r;
  }
  // Later a drive can still get repositories of its own, or move in with the others. Every part is copied first, and only then leaves where it was.
  if (op == "drives.move") {
    json d = must(id); bool own = o.value("own", false); auto p = route("place.", {{"in", id}}); auto shared = [&](const std::string& x) { bool m = uses(first_->data(), x); for (auto& e : list()) m = m || (e["id"] != id && uses(e["data"], x)); return m; }; json from = json::array(), ground = json::array(), bad = json::array(); for (auto& x : places(d["data"])) { std::string k = str(x, "kind"); if (k != "host" && k != "radicle" && shared(str(x, "id")) == own) from.push_back(x); } if (own) ground = from; else for (auto& x : usual()) if (!uses(d["data"], str(x, "id"))) ground.push_back(x); if (from.empty()) return {{"bad", bad}};
    auto slug = newSlug(); std::set<std::string> kinds; for (auto& x : ground) try { give(id, own ? apart(x, slug) : clean(x)); kinds.insert(str(x, "kind")); } catch (const std::exception& e) { bad.push_back({{"kind", str(x, "kind")}, {"place", str(x, "id")}, {"message", e.what()}}); } if (kinds.empty()) throw Fault("place", bad.empty() ? "There is no other place to move to." : str(bad[0], "message")); for (auto& x : from) if (kinds.count(str(x, "kind"))) p->call("place.remove", {{"id", str(x, "id")}, {"clear", true}}); tell(); return {{"bad", bad}};
  }
  // A copy of files in another drive.
  if (op == "drives.send") {
    auto a = route("list", {{"in", str(o, "from", "first")}}), b = route("list", {{"in", str(o, "to", "first")}}); std::vector<std::string> ids; for (auto& x : o.value("ids", json::array())) ids.push_back(x); std::string parent = str(o, "parent", Tree::ROOT); if (ids.empty() || a == b) throw Fault("refused", "Choose another drive."); auto s = a->need(), t = b->need(); auto i0 = s->v->item(ids[0]); uint64_t total = 0; for (auto& i : ids) s->v->look([&](auto& x) { for (auto& k : x.under(i)) if (auto q = x.item(k); q && !x.inTrash(k)) total += q->size; if (auto q = x.item(i)) total += q->size; return 0; });
    auto w = work_.start("in", ids.size() == 1 && i0 ? i0->name : std::to_string(ids.size()) + " files", total, {{"parent", parent}}, [a, b, s, t, ids, parent](Work::Job& j) { uint64_t done = 0; std::function<void(const std::string&, const std::string&)> go = [&](const std::string& i, const std::string& to) { auto x = s->v->item(i); if (!x || x->trash) return; std::string n = x->name; auto free = [&](const std::string& m) { return t->v->look([&](auto& q) { return q.find(to, m).empty(); }); }; if (!free(n)) { auto dot = x->folder ? std::string::npos : n.rfind('.'); std::string l = dot == std::string::npos || !dot ? n : n.substr(0, dot), r = dot == std::string::npos || !dot ? "" : n.substr(dot); for (int k = 2;; k++) if (n = l + " (" + std::to_string(k) + ")" + r; free(n)) break; }
          if (x->folder) { auto f = t->v->folder(to, n, true); for (auto& k : s->v->look([&](auto& q) { return std::vector<std::string>(q.kids(i).begin(), q.kids(i).end()); })) go(k, f); return; } Source src{x->size, [&](uint64_t f, uint64_t e) { j.step(done + f, n); return s->v->read(i, f, e - f, "", &j.stop); }}; t->v->add(to, n, src, x->mtime, true, {}, &j.stop); done += x->size; j.step(done, n); }; for (auto& i : ids) go(i, parent); t->v->done(); b->nudge(200); }); return {{"work", w}};
  }
  throw Fault("unknown", "Unknown request: " + op);
}
}  // namespace ms
