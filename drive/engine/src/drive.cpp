#include "drive.h"
#include "joining.h"
#include <algorithm>
#include <fstream>

namespace ms {
namespace fs = std::filesystem;
using L = std::lock_guard<std::recursive_mutex>;
static constexpr int64_t FIRST = 2500, REST = 60000, BREATH = 200, NEVER = INT64_MAX;  // a wish that came while a loop was busy is done after a BREATH
static json plain(const std::exception& e) { auto f = dynamic_cast<const Fault*>(&e); json j{{"message", e.what()}}; if (f) { j["code"] = f->code; if (f->again) j["again"] = true; if (f->until) j["until"] = f->until; if (f->code == "sign-in") j["signIn"] = true; } return j; }
static const json START{{"start", true}, {"pauseBattery", true}, {"pauseMetered", true}, {"keepNew", false}, {"freeAfter", 30}, {"freeLow", true}, {"up", 0}, {"down", 0}, {"proxy", ""}, {"hidden", json::array()}, {"leaveOut", json::array()}, {"notices", {{"vanished", true}, {"two", true}, {"stuck", true}, {"came", false}}}, {"quietUntil", 0}, {"backup", json::array()}, {"whenDeleted", "bin"}, {"clearOnLeave", false}, {"everything", false}, {"back", json::array()}, {"root", ""}, {"vpn", {{"use", nullptr}, {"up", true}, {"down", true}}}, {"others", json::object()}};

// What every drive keeps for itself. Everything else is the same on the whole computer and comes from the first one.
static const std::set<std::string> OWN{"root", "backup", "hidden", "back", "everything", "others"};
Drive::Drive(Machine m, Emit e) : pc_(std::move(m)), emit_(std::move(e)), ownHttp_(std::make_unique<Http>()), http_(*ownHttp_), ownVpn_(std::make_unique<Vpn>(pc_.vpn, Vpn::Told{[this] { say("state"); poke(0); if (told) told(); if (pc_.notice && vpn_.now()["state"] == "failed") pc_.notice("vpn", json::object()); }, [this] { { std::lock_guard l(q_); bringAt_ = nowMs(); } goBring_.notify_all(); }, [this](const json& n) { emit_("vpn", n); }})), vpn_(*ownVpn_), work_([this](const json& l) { emit_("work", l); }) {
  fs::create_directories(pc_.dir); device_ = get("device"); if (!device_.is_object()) device_ = put("device", {{"id", newId()}, {"name", pc_.name}, {"kind", pc_.kind}}); settings_ = START; json had = get("settings"); if (had.is_object()) settings_.update(had);
  http_.limits(settings_["up"], settings_["down"]); http_.proxy(settings_["proxy"]); start();
}
Drive::Drive(Machine m, Emit e, Drive& first, const std::string& id) : pc_(std::move(m)), emit_(std::move(e)), first_(&first), http_(first.http_), vpn_(first.vpn_), work_([this](const json& l) { emit_("work", l); }) {
  fs::create_directories(pc_.dir); settings_ = START; json had = get("settings"); if (had.is_object()) for (auto& [k, v] : had.items()) if (OWN.count(k)) settings_[k] = v; json c = first.common(); follow(c); outer_ = first.outer(); me_ = driveAccount(*outer_, id, c.value("email", "")); names_ = std::make_shared<HiddenNames>(view(me_->vk)); start();
}
void Drive::start() {
  sync_ = {{"state", "idle"}, {"at", 0}, {"done", 0}, {"total", 0}, {"errors", json::array()}, {"holes", 0}}; try { if (first_) openIt(); else wake(); } catch (const std::exception& x) { if (first_) { L l(m_); s_.reset(); throw; } trouble_["account"] = plain(x); }
  t_.emplace_back([this] { passLoop(); }); t_.emplace_back([this] { talkLoop(); }); t_.emplace_back([this] { bringLoop(); }); t_.emplace_back([this] { backupLoop(); }); t_.emplace_back([this] { tellLoop(); }); putBackAll();
}
json Drive::common_(const char* k) const { L l(m_); return settings_.value(k, json::object()); } bool Drive::own(const std::string& k) { return OWN.count(k); }
GithubAt Drive::githubAt() const { GithubAt a; json at = pc_.config.value("github", json()); if (at.is_object()) { a.api = at.value("api", a.api); a.uploads = at.value("uploads", a.uploads); a.site = at.value("site", a.site); a.gap = at.value("gap", a.gap); } return a; }
json Drive::common() const { L l(m_); json c = json::object(); for (auto& [k, v] : settings_.items()) if (!OWN.count(k)) c[k] = v; return {{"settings", c}, {"device", device_}, {"paused", pausedUntil_}, {"email", me_ ? me_->email : std::string()}}; }
void Drive::follow(const json& c) { { L l(m_); settings_.update(c.at("settings")); device_ = c.at("device"); pausedUntil_ = c.at("paused"); } poke(0); }
Outer Drive::outer() { return {[this] { return data(); }, [this](auto& f) { change(f); }, [this](bool now) { renew(now ? 1 : 15000); }}; }
json Drive::data() const { L l(m_); if (!me_ || hold_) throw Fault("signed-out", "Sign in first."); return me_->data; }
bool Drive::open() const { L l(m_); return me_ && !hold_ && s_; } std::string Drive::vault() const { L l(m_); return me_ ? me_->vault : ""; } bool Drive::holds(const std::string& id) const { auto s = have(); return s && s->v->item(id).has_value(); }
/// Gives a place the record of the account, which opens there with the recovery key. Only for somebody who has just heard from the host: an older one could lack the key of a drive that another device added.
int64_t Drive::copyTo(const PlacePtr& p, const Stop* stop) {
  if (first_) return first_->copyTo(p, stop); json rec; Bytes vk; auto take = [&] { L l(m_); if (!me_ || hold_) throw Fault("signed-out", "Sign in first."); rec = me_->record; vk = me_->vk; }; take();
  json there; try { there = p->readRecord(stop); } catch (const Fault& f) { if (f.code != "damaged") throw; } auto rev = [](const json& r) { return r.is_object() && r.contains("rev") && r["rev"].is_number_integer() ? r["rev"].get<int64_t>() : int64_t(0); };
  // That of another account is the only way back in for its owner, so it is never written over.
  if (there.is_object() && there.contains("vault") && there["vault"] != rec.at("vault")) return rev(rec);
  json copy = publicCopy(rec, view(vk)); if (rev(there) > rev(copy)) { renew(1); take(); copy = publicCopy(rec, view(vk)); }  // another device was quicker
  p->writeRecord(copy, stop); return rev(rec);
}
/// Another drive has its key only in the record of the account. So before a part of it goes to a place, the record that lies there has to have that key, or nobody could open the part again.
void Drive::keyed(const PlacePtr& p, const std::string& id, const Stop* stop) {
  auto has = [&](const json& data) { json all = unpackDrives(data); return driveIn(all, id) != nullptr; }; Bytes vk; { L l(m_); if (!me_ || hold_) throw Fault("signed-out", "Sign in first."); vk = me_->vk; }
  json there; try { there = p->readRecord(stop); } catch (const Fault& f) { if (f.code != "damaged") throw; } if (there.is_object()) try { if (has(readRecord(there, view(vk)))) return; } catch (const std::exception&) { /* of another account, or damaged */ }
  try { renew(1); } catch (const Stopped&) { throw; } catch (const std::exception&) { throw Fault("key", "The account host has to answer first, so that the key of these files is kept at this place too.", true); }
  if (!has(data())) throw Fault("gone", "The key of these files is not in the account any more."); copyTo(p, stop);
}
/// Asks the host of the account whether another device changed it. Several drives ask at about the same time, so a fresh answer does for all.
bool Drive::renew(int64_t within) {
  BesideLane as; std::lock_guard w(writing_); if (within && nowMs() - renewed_ < within) return false; Account a; { L l(m_); if (!me_) throw Fault("signed-out", "Sign in first."); a = *me_; } bool fresh = a.refresh(); renewed_ = nowMs(); if (within) missed_ = missed_ || fresh; else if (std::exchange(missed_, false)) fresh = true; if (fresh) { L l(m_); if (me_ && me_->vault == a.vault) { me_->record = a.record; me_->data = a.data; me_->session = a.session; } } return fresh;
}
/// The names of files that went up a moment ago still go too, unless that takes long. Without them nobody could bring those files back.
void Drive::finish() { auto s = have(); bool paused; { L l(m_); paused = hold_ || !why_.empty(); } if (!s || paused || !s->v->owes()) return; { std::lock_guard l(q_); talkAt_ = nowMs(); } goTalk_.notify_all(); for (auto end = nowMs() + 4000; nowMs() < end && s->v->owes();) std::this_thread::sleep_for(std::chrono::milliseconds(30)); }
Drive::~Drive() { finish(); { std::lock_guard l(q_); end_ = true; } stop_.on = true; if (auto s = have()) s->stop.on = true; go_.notify_all(); goTalk_.notify_all(); goBring_.notify_all(); goBack_.notify_all(); goTell_.notify_all(); work_.stopAll(); for (auto& t : t_) t.join(); if (ownVpn_) ownVpn_->end(); L l(m_); s_.reset(); }

// ---- What is kept on this computer. Only this person can open it. ----
json Drive::put(const std::string& name, const json& v) { auto t = v.dump(-1, ' ', false, json::error_handler_t::replace); saveFile(pc_.dir / (name + ".bin"), view(pc_.seal(view(t)))); return v; }
json Drive::get(const std::string& name) { try { auto p = pc_.dir / (name + ".bin"); if (!fs::exists(p)) return nullptr; return parse(str(view(pc_.open(view(readFile(p)))))); } catch (const std::exception&) { return nullptr; } }
void Drive::saveSettings() { { L l(m_); put("settings", settings_); } if (told) told(); }
void Drive::remember() { L l(m_); if (!me_ || first_) return; put("me", {{"email", me_->email}, {"vault", me_->vault}, {"host", me_->host->facts()}, {"hostId", hostId_}, {"record", me_->record}, {"locked", hold_}, {"session", me_->session}, {"vk", b64(view(me_->vk))}}); }
void Drive::wake() {
  json m = get("me"); if (!m.is_object()) return; Account a; a.host = hostOf(m.at("host")); a.email = m.at("email"); a.vault = m.at("vault"); a.record = m.at("record"); a.session = m.at("session"); a.vk = unb64(m.at("vk").get<std::string>()); a.data = readRecord(a.record, view(a.vk)); hostId_ = m.value("hostId", ""); me_ = std::move(a); hold_ = m.value("locked", false); if (!hold_) openIt();
}
HostPtr Drive::hostOf(const json& h) {
  std::string k = h.is_object() ? h.value("kind", "firebase") : "firebase"; if (k == "own") { auto b = hostAddress(h.value("base", "")); if (b.empty()) throw Fault("host", "That is not an address."); return ownHost(http_, b); } if (k == "device") return deviceHost(pc_.dir / "account", true);
  json f = pc_.config.value("firebase", json()); if (!f.is_object()) throw Fault("setup", "The shared account host is not ready yet. Use this device or your own host for now."); return firebaseHost(http_, {f.value("apiKey", ""), f.value("projectId", ""), f.value("auth", ""), f.value("firestore", "")});
}

/// The same account host under another address, such as the one with https. The host says who it is, so the sign-in never goes to another one.
void Drive::moveHost(const std::string& text) {
  auto b = hostAddress(text); if (b.empty()) throw Fault("host", "That is not an address."); auto h = ownHost(http_, b); json x = h->about(); std::string id = x.is_object() ? x.value("id", "") : "", was;
  { L l(m_); if (!me_ || id.empty() || id != hostId_) throw Fault("refused", "That is another host. Your account is not there."); was = me_->host->facts().value("base", ""); me_->host = h; me_->session["base"] = b; } remember();
  try { change([&](json d) { for (auto& p : d["places"]) if (p.value("kind", "") == "host" && (p.value("base", "") == was || p.value("host", "") == id)) { p["base"] = b; p["host"] = id; } return d; }); } catch (const std::exception&) {} usePlaces(); { L l(m_); trouble_.clear(); } say("state"); poke(50);
}
/// A host that was added without https outside of the own network gets nothing any more. When it has https at the same name, the drive goes over to that by itself.
void Drive::toHttps() {
  std::string b; { L l(m_); if (!me_ || hostId_.empty()) return; json f = me_->host->facts(); b = f.value("kind", "") == "own" ? f.value("base", "") : ""; } if (b.rfind("http:", 0) != 0 || tried_ == b) return; tried_ = b;
  std::string to = "https:" + b.substr(5); auto slash = to.find('/', 8), colon = to.rfind(':', slash == std::string::npos ? std::string::npos : slash); std::string bare = colon != std::string::npos && colon > 8 && to.find(']', colon) == std::string::npos ? to.substr(0, colon) + (slash == std::string::npos ? "" : to.substr(slash)) : to;
  for (auto& x : {to, bare}) try { moveHost(x); return; } catch (const std::exception&) {}
}

// ---- Storage places ----
/// A place as it is. Every drive of the account gets the same object for it.
PlacePtr Drive::raw(const json& p, std::string& at_) {
  if (first_) return first_->raw(p, at_); L mine_(m_); json same = p; same.erase("added"); auto mark = same.dump(); std::lock_guard one(pool_); for (auto i = pooled_.begin(); i != pooled_.end();) i = i->second.expired() ? pooled_.erase(i) : std::next(i);
  std::string k = p.value("kind", ""), id = p.at("id"); PlacePtr r; auto s = [&](const char* n) { return p.value(n, std::string()); }; json at = pc_.config.value("github", json());
  if (k == "github") { GithubAt a; if (at.is_object()) { a.api = at.value("api", a.api); a.uploads = at.value("uploads", a.uploads); a.site = at.value("site", a.site); a.gap = at.value("gap", a.gap); } r = githubPlace(http_, s("owner"), s("repo"), s("token"), a); }
  else if (k == "telegramBot") {
    if (!me_ || hold_) return nullptr;
    auto local = get(botDrawer(me_->vault, id));
    if (!local.is_string()) return nullptr;
    mark += hex(view(sha256(view(local.get<std::string>())))) + me_->vault;
    if (auto had = pooled_[mark].lock()) return had;
    r = botPlace(http_, p, local.get<std::string>(), view(me_->vk), pc_.config);
  }
  else if (k == "quay") r = dockerPlace(http_, s("user"), s("repo"), s("token"), quayAt(pc_.config));
  else if (k == "huggingface") r = hfPlace(http_, p, pc_.config);
  else if (k == "dockerhub") { DockerAt a = dockerAt(pc_.config); a.older = [this] { L l(m_); json o = json::array(); if (me_) for (auto& x : me_->data.value("devices", json::array())) if (x.is_object() && !x.contains("repos") && x.value("id", "") != device_.value("id", "")) o.push_back(x.value("name", "")); return o; }; r = dockerPlace(http_, s("user"), p.value("repo", "material-storage-files"), s("token"), a); }
  else if (k == "host") { bool mine = me_ && me_->session.is_object() && me_->host->facts().value("kind", "") == "own" && (me_->host->facts().value("base", "") == s("base") || (!hostId_.empty() && s("host") == hostId_)); std::string base = mine ? me_->host->facts().value("base", "") : s("base"), token = s("token"); at_ = base; r = hostPlace(http_, base, [this, mine, token] { if (!mine) return token; L l(m_); return me_ ? me_->session.value("token", std::string()) : std::string(); }, id); }
  else if (k == "folder" && s("device") == device_.at("id")) r = folderPlace(ms::pathOf(s("dir")), id); else if (k == "radicle") { r = radiclePlace(http_, s("rid")); r->extra = true; } if (!r) return r; r->id = id;
  if (k == "host") return r; if (auto had = pooled_[mark].lock()) return had; r = inTurns(r); pooled_[mark] = r; return r;
}
PlacePtr Drive::make(const json& p) { std::string at; auto r = raw(p, at); 
  // Another drive has its key only in the record of the account. So the record that lies at a place has to have that key before a part goes there.
  if (names_ && r) r = hiddenPlace(r, names_, r->kind == "host" ? std::function<void(const Stop*)>() : [this, r, id = me_->vault](const Stop* s) { first_->keyed(r, id, s); }); return vpn_.guard(r, at); }
/// A place as another drive of this account sees it, for somebody who only erases there.
PlacePtr Drive::placeOf(const json& p, std::shared_ptr<const HiddenNames> n) { std::string at; return vpn_.guard(hiddenPlace(raw(p, at), std::move(n)), at); }
/// A few numbers for the list of drives.
json Drive::brief() {
  auto s = have(); if (!s) return {{"waiting", 0}}; json r = s->v->look([&](auto& t) { if (t.stamp() != counted_.second) { uint64_t n = 0, z = 0; for (auto& i : t.all()) { auto x = t.item(i); if (x && !x->folder && !t.inTrash(i)) { n++; z += x->size; } } counted_ = {{{"files", n}, {"size", z}}, t.stamp()}; } return counted_.first; });
  size_t up = s->v->pendingCopies(); if (s->out) for (auto& w : s->out->list()) up += json(w).value("state", "") != "later"; r["waiting"] = up; L l(m_); size_t bad = 0; for (auto& [k, x] : trouble_) bad += k != "account"; if (bad) r["trouble"] = bad; if (sync_["state"] == "working") r["busy"] = true; return r;
}
void Drive::usePlaces() { L l(m_); places_.clear(); json off = me_->data.value("off", json::array()); std::vector<PlacePtr> on; for (auto& p : me_->data.value("places", json::array())) { PlacePtr x; try { x = make(p); } catch (const std::exception&) {} places_.emplace_back(p, x); if (x && std::find(off.begin(), off.end(), p.at("id")) == off.end()) on.push_back(x); } on_ = on; if (s_) s_->v->setPlaces(on, me_->data.value("copies", 2)); }
void Drive::change(const std::function<json(json)>& f) { std::lock_guard w(writing_); Account a; { L l(m_); if (!me_) throw Fault("signed-out", "Sign in first."); a = *me_; } a.change(f); { L l(m_); if (!me_ || me_->vault != a.vault) return; me_->record = a.record; me_->data = a.data; me_->session = a.session; } remember(); say("state"); }

// ---- Beginning and ending ----
void Drive::begin(Account a) {
  close(); { L l(m_); me_ = std::move(a); hold_ = false; hostId_.clear(); trouble_.clear(); copied_.clear(); known_ = false; } json h = me_->host->facts();
  if (h.value("kind", "") == "own") { try { json x = me_->host->about(); if (x.is_object()) hostId_ = x.value("id", ""); } catch (const std::exception&) {} std::string base = h["base"]; bool has = false; for (auto& p : me_->data.value("places", json::array())) has = has || (p.value("kind", "") == "host" && (p.value("base", "") == base || (!hostId_.empty() && p.value("host", "") == hostId_))); if (!has) try { change([&](json d) { auto l = d.value("places", json::array()); l.push_back({{"id", "host " + base}, {"kind", "host"}, {"base", base}, {"host", hostId_}, {"added", nowMs()}}); d["places"] = l; return d; }); } catch (const std::exception&) {} }
  openIt(); remember(); try { change([&](json d) { json l = json::array(); for (auto& x : d.value("devices", json::array())) if (x.value("id", "") != device_["id"]) l.push_back(x); json me = device_; me["seen"] = nowMs(); me["drives"] = me["repos"] = 1; l.push_back(me); d["devices"] = l; return d; }); } catch (const std::exception&) {} poke();
}
/// An app from before this one does not know that a place may hold more than one drive, or more than one repository (`repos`), so the screens can name the devices that have it.
void Drive::knows() {
  auto mine = [&](const json& d) { for (auto& x : d.value("devices", json::array())) if (x.value("id", "") == device_["id"]) return x.contains("drives") && x.contains("repos"); return false; }; { L l(m_); if (std::exchange(known_, true) || !me_ || mine(me_->data)) return; }
  try { change([&](json d) { if (mine(d)) return d; json l = json::array(), me = device_; me["seen"] = nowMs(); for (auto& x : d.value("devices", json::array())) if (x.value("id", "") == device_["id"]) me.update(x); else l.push_back(x); me["drives"] = me["repos"] = 1; l.push_back(me); d["devices"] = l; return d; }); } catch (const std::exception&) { L l(m_); known_ = false; }
}
void Drive::openIt() {
  auto s = std::make_shared<Session>(); s->combineAfter = nowMs() + pc_.config.value("joinAfter", int64_t(10 * 60000)); auto base = pc_.dir / ms::pathOf(me_->vault); fs::create_directories(base); s->v = std::make_unique<Vault>(me_->vk, device_["id"].get<std::string>(), folderPlace(base / "parts", "here"), nowMs, names_ ? std::function<std::string(char)>([n = names_](char k) { return n->make(k); }) : newName); s->v->load(); { L l(m_); s_ = s; } usePlaces(); Bytes key = hash(32, view(me_->vk), view("material storage drive notebook")); s->n = std::make_unique<Notebook>(base / "drive.db", key);
  std::string r = settings_.value("root", "");
  // Another drive has its folder beside the first one: Windows allows none inside of another. It keeps that place when the drive gets a new name.
  if (r.empty() && !pc_.key.empty() && pc_.disk) { auto base = pc_.known("home") / ms::pathOf("Material Storage - " + Mirror::legal(pc_.title)); auto p = base; std::error_code e; for (int n = 2; fs::exists(p, e) && !fs::is_empty(p, e); n++) { p = base; p += " " + std::to_string(n); } r = textOf(p); { L l(m_); settings_["root"] = r; } saveSettings(); }
  s->root = r.empty() ? pc_.known("home") / "Material Storage" : ms::pathOf(r); if (!pc_.disk && !pc_.key.empty()) s->root.clear(); if (pc_.disk) { s->d = pc_.disk(s->root, *this, pc_); auto mark = s->d->mark(); json was = s->n->value("root"); if (was.is_string() && was != mark) s->n->clear(); s->n->value("root", mark); s->m = std::make_unique<Mirror>(*s->v, *s->d, *s->n); s->out = std::make_unique<Sending>(*s->v, *s->d, *s->n); auto* out = s->out.get(); s->m->prepare = [out](auto& p, auto& e, auto& x) { return out->ask(p, e, x); }; s->m->told = [this](auto& w, auto& p, auto& i) { { L l(m_); lately_.push_front({{"what", w}, {"path", p}, {"id", i}, {"at", nowMs()}}); if (lately_.size() > 60) lately_.pop_back(); } if (w == "vanished" || w == "two") pc_.notice(w, {{"path", p}}); }; }
  units(s); questions_ = json::array(); if (s->m) for (auto& q : s->m->questions()) questions_.push_back({{"id", q.id}, {"kind", q.kind}, {"more", q.more}}); s->v->changed = [this] { { std::lock_guard l(q_); tell_ = true; } goTell_.notify_all(); poke(FIRST); }; lookAll(); poke(400); useVpn(); say("state"); say("files");
}
/// Which file of the account the transfers of this computer go through. The files are in the account, the choice is not.
void Drive::useVpn() { if (first_) return; json set, file; { L l(m_); set = settings_["vpn"]; if (me_ && !hold_ && s_) for (auto& f : me_->data.value("vpns", json::array())) if (f.value("id", "") == set["use"]) file = f; } vpn_.use(set, file); }
/// The folders that are backed up, each with a notebook of its own.
void Drive::units(const S& s) {
  std::vector<std::shared_ptr<Unit>> l; Bytes key = hash(32, view(me_->vk), view("material storage drive notebook")); json b; { L g(m_); b = settings_["backup"]; }
  for (auto& x : b) { if (!x.value("on", true)) continue; std::string name = x.at("name"), p = x.value("path", ""); std::shared_ptr<Unit> u; for (auto& o : s->units) if (o->name == name && textOf(o->path) == p) u = o; if (!u) { u = std::make_shared<Unit>(); u->name = name; u->path = ms::pathOf(p); u->d = std::make_unique<PlainDisk>(u->path); u->n = std::make_unique<Notebook>(pc_.dir / ms::pathOf(me_->vault) / ("backup-" + hex(view(hash(16, view(key), view(p)))) + ".db"), key); u->out = std::make_unique<Sending>(*s->v, *u->d, *u->n, nowMs, s->out.get()); } l.push_back(u); } L g(m_); s->units = l;
}
void Drive::close() { S s; { L l(m_); s = s_; } if (!s) return; if (!first_) vpn_.use(json::object(), nullptr); s->stop.on = true; stop_.on = true; for (int i = 0; i < 600; i++) { { std::lock_guard l(q_); if (!passing_ && !talking_ && !bringing2_ && !backing_) break; } std::this_thread::sleep_for(std::chrono::milliseconds(50)); }
  // A look over the folder that was cut short did not write down what is to wait.
  try { if (s->out) s->out->save(); for (auto& u : s->units) u->out->save(); } catch (const std::exception&) {}
  L l(m_); s_.reset(); questions_ = json::array(); issues_.clear(); lately_.clear(); safe_ = nullptr; bringing_ = nullptr; stop_.on = false; }
Drive::S Drive::have() const { L l(m_); return s_; }
Drive::S Drive::need() const { L l(m_); if (!me_ || !s_ || hold_) throw Fault("signed-out", "Sign in first."); return s_; }
fs::path Drive::root() const { auto s = have(); return s ? s->root : fs::path(); }
std::string Drive::pathOf(const std::string& id) { auto s = have(); return s && s->m ? s->m->pathOf(id) : ""; }
std::string Drive::idAt(const std::string& p) { auto s = have(); return s && s->m ? s->m->idAt(p) : ""; }
Bytes Drive::content(const std::string& id, const std::string& ver, uint64_t from, uint64_t len, const Stop* stop) { auto s = need(); if (len > (1u << 20)) s->v->fetchAhead(id, ver, from, len, stop); return s->v->read(id, from, len, ver, stop); }

// ---- Telling the windows ----
void Drive::say(const char* name) { std::string n = name; if (n == "state") emit_("state", state()); else if (n == "files") { auto s = have(); emit_("files", {{"stamp", s ? s->v->look([](auto& t) { return t.stamp(); }) : 0}}); } emit_("drive", json::object()); }
/// The vault says that it changed while it holds its own lock, so the windows hear it from here: asking the vault for
/// its stamp under the lock of the drive, and the drive under the lock of the vault, would stop both for good.
void Drive::tellLoop() { for (;;) { { std::unique_lock l(q_); goTell_.wait(l, [&] { return tell_ || end_; }); if (end_) return; tell_ = false; } try { say("files"); } catch (const std::exception&) {} } }
void Drive::poke(int64_t in) { { std::lock_guard l(q_); talkAt_ = std::min(talkAt_, nowMs() + in); } goTalk_.notify_all(); }
void Drive::post(std::function<void(const S&)> f) { { std::lock_guard l(q_); tasks_.push_back(std::move(f)); } go_.notify_all(); }
void Drive::touched(const std::vector<std::string>& d) { { std::lock_guard l(q_); for (auto& x : d) if (x == "*") full_ = true; else dirs_.insert(x); passAt_ = std::min(passAt_, nowMs() + (std::getenv("DRIVE_FAST") ? 200 : FIRST)); bringAt_ = std::min(bringAt_, nowMs() + 1500); } go_.notify_all(); goBring_.notify_all(); }
void Drive::lookAll(int64_t in) { { std::lock_guard l(q_); full_ = true; passAt_ = std::min(passAt_, nowMs() + in); bringAt_ = nowMs() + 1000; backAt_ = std::min(backAt_, nowMs() + 1500); } go_.notify_all(); goBring_.notify_all(); goBack_.notify_all(); }
bool Drive::quiet() const { std::lock_guard l(const_cast<std::mutex&>(q_)); int64_t soon = nowMs() + 5000; return tasks_.empty() && !passing_ && !talking_ && !bringing2_ && !backing_ && !full_ && dirs_.empty() && passAt_ > soon && talkAt_ > soon && bringAt_ > soon && backAt_ > soon; }

// ---- One look at the folder after the other ----
void Drive::passLoop() {
  int64_t lastFull = 0; int tries = 0;
  for (;;) {
    std::vector<std::function<void(const S&)>> todo; std::set<std::string> dirs; bool full = false, pass = false; { std::unique_lock l(q_); passing_ = false; auto due = [&] { return end_ || !tasks_.empty() || nowMs() >= passAt_; }; while (!due()) go_.wait_for(l, std::chrono::milliseconds(std::clamp<int64_t>(passAt_ - nowMs(), 5, 20000))); if (end_) return; todo.swap(tasks_); if (nowMs() >= passAt_) { pass = true; full = full_ || nowMs() - lastFull > 30 * 60000; dirs.swap(dirs_); full_ = false; passAt_ = NEVER; } passing_ = true; }
    auto s = have(); if (!s || hold_ || !s->m) continue;
    for (auto& f : todo) try { f(s); } catch (const std::exception&) {}
    if (!pass) continue; std::string bad; PassResult r;
    s->scanned = 0;
    s->scanning = true;
    auto lastNotice = nowMs();
    s->m->examined = [this, session = s.get(), lastNotice]() mutable {
      session->stop.check();
      auto count = ++session->scanned;
      if (count % 32 == 0 && nowMs() - lastNotice >= 750) {
        lastNotice = nowMs();
        emit_("drive", json::object());
      }
    };
    try { { L l(m_); s->m->rules.leaveOut = settings_["leaveOut"].get<std::vector<std::string>>(); auto h = settings_["hidden"].get<std::vector<std::string>>(); s->m->rules.hidden = {h.begin(), h.end()}; s->m->rules.device = device_["name"]; json dev = me_->data.value("devices", json::array()); s->m->rules.nameOf = [dev](const std::string& d) { for (auto& x : dev) if (x.value("id", "") == d) return x.value("name", std::string("another device")); return std::string("another device"); }; }
      s->out->begin(); r = s->m->pass(full ? nullptr : &dirs); s->out->end(full); s->m->settle(); if (full) lastFull = nowMs(); tries = r.again ? tries + 1 : 0;
      L l(m_); if (full) issues_.clear(); issues_.erase("*"); for (auto& [p, w] : r.later) if (w != "This one is being read.") issues_[p] = w; questions_ = json::array(); for (auto& q : s->m->questions()) questions_.push_back({{"id", q.id}, {"kind", q.kind}, {"more", q.more}}); safe_ = nullptr;
    } catch (const Fault& f) { bad = f.what(); tries++; L l(m_); if (f.code != "stopped") issues_["*"] = bad; } catch (const std::exception& e) { bad = e.what(); tries++; L l(m_); issues_["*"] = bad; }
    if (!bad.empty() || r.again) { std::lock_guard l(q_); if (!bad.empty() || full) full_ = true; else dirs_.insert(dirs.begin(), dirs.end()); if (tries > 3) full_ = true; passAt_ = std::min(passAt_, nowMs() + std::min<int64_t>(3000ll << std::min(tries, 6), 120000)); }
    s->scanning = false;
    if (r.up || r.moved || r.binned || r.kept) poke(200); else if (!s->out->list().empty()) poke(200); bool wanted; { L l(m_); wanted = !soon_.empty(); } if (r.down || wanted) { std::lock_guard l(q_); bringAt_ = nowMs() + (wanted ? 0 : 500); } goBring_.notify_all(); say("files");
  }
}

// ---- Talking with the storage places ----
std::string Drive::pausedWhy(Way w) { { L l(m_); if (pausedUntil_ > nowMs() || pausedUntil_ < 0) return "you"; pausedUntil_ = 0; } json f = pc_.facts ? pc_.facts() : json::object(); std::vector<PlacePtr> on; { L l(m_); if (settings_["pauseBattery"] == true && f.value("battery", false)) return "battery"; if (settings_["pauseMetered"] == true && f.value("metered", false)) return "metered"; on = on_; }
  // With a place that needs no VPN the work goes on, and only the others wait.
  return !on.empty() && vpn_.through(w) && !vpn_.open() && std::all_of(on.begin(), on.end(), Vpn::leads) ? "vpn" : ""; }
void Drive::talkLoop() {
  for (;;) {
    { std::unique_lock l(q_); talking_ = false; talkAt_ = std::max(talkAt_, nowMs() + BREATH); while (!end_ && nowMs() < talkAt_) goTalk_.wait_for(l, std::chrono::milliseconds(std::clamp<int64_t>(talkAt_ - nowMs(), 5, 20000))); if (end_) return; talkAt_ = NEVER; talking_ = true; }
    auto s = have(); if (!s || hold_) { std::lock_guard l(q_); talkAt_ = std::min(talkAt_, nowMs() + REST); continue; }
    auto why = pausedWhy(); bool was; { L l(m_); was = why_ != why; why_ = why; } if (s->out) s->out->pauseAll(!why.empty() && why != "vpn"); if (was) say("state"); int64_t next = REST; if (why.empty()) { if (was) lookAll(); talk(s); L l(m_); for (auto& [p, x] : places_) if (x && x->pausedUntil() > nowMs()) next = std::max(next, x->pausedUntil() - nowMs()); } else next = 15000;
    std::lock_guard l(q_); talkAt_ = std::min(talkAt_, nowMs() + next);
  }
}
void Drive::talk(const S& s) {
  { L l(m_); sync_["state"] = "working"; sync_["done"] = sync_["total"] = 0; } say("state");
  try {
    bool fresh = false, open = false, newest = true; try { fresh = renew(); } catch (const Fault& f) { newest = false; open = f.code == "open"; if (f.code == "signed-out") { L l(m_); trouble_["account"] = plain(f); } } catch (const std::exception&) { newest = false; } if (open) toHttps(); if (newest && !first_) knows(); if (fresh) { usePlaces(); useVpn(); remember(); json x; { L l(m_); x = me_->data.value("settings", json()); } emit_("settings", x); }
    auto told = [&](uint64_t d, uint64_t t) { { L l(m_); sync_["done"] = d; sync_["total"] = t; } emit_("drive", json::object()); }; SyncResult r; auto send = [&] { bool limited; { L l(m_); limited = settings_["up"].get<double>() > 0; } s->v->oneLine(limited); r = s->v->sync(told, &s->stop); if (s->out) s->out->sent(r.fresh); return r.errors.empty(); };
    // Large files go in pieces, so little of them is on the disk twice.
    bool ok = true; std::vector<Sending*> outs; if (s->out) outs.push_back(s->out.get()); std::vector<std::shared_ptr<Unit>> us; { L l(m_); us = s->units; } for (auto& u : us) outs.push_back(u->out.get()); bool any = false; for (auto* o : outs) while (ok && o->step(&s->stop)) { any = true; ok = send(); s->v->makeRoom(0); say("files"); if (!pausedWhy().empty()) break; }
    if (!any || ok) ok = send(); bool whole = s->out && s->out->whole(), backs = false; for (auto& u : us) backs = backs || u->out->whole();
    { L l(m_); auto acc = trouble_.find("account"); json keep = acc == trouble_.end() || fresh ? json() : acc->second; trouble_.clear(); json e = json::array(); for (auto& [p, w] : r.errors) { auto c = r.codes.find(p); json t{{"message", w}}; if (c != r.codes.end()) { t["code"] = c->second; if (c->second == "sign-in") t["signIn"] = true; } if (auto x = r.repos.find(p); x != r.repos.end()) { t["repo"] = x->second.first; t["n"] = x->second.second; } trouble_.emplace(p, t); t["place"] = p; e.push_back(t); } sync_["errors"] = e; sync_["holes"] = r.holes; sync_["at"] = nowMs(); sync_["state"] = e.empty() ? "idle" : "trouble"; looked_ = nowMs(); }
    // Every place also gets the copy that opens with the recovery key, and only the newest one.
    std::vector<std::pair<json, PlacePtr>> ps; int64_t rev; { L l(m_); ps = places_; rev = first_ ? me_->session.value("rev", int64_t(0)) : me_->record.at("rev").get<int64_t>(); } if (newest) for (auto& [i, p] : ps) if (p && p->kind != "host" && !p->reads && !trouble_.count(p->id) && i.value("kind", "") != "host" && copied_[p->id] != rev) try { auto got = copyTo(p, &s->stop); copied_[p->id] = first_ ? rev : got; } catch (const Stopped&) { throw; } catch (const std::exception&) {}
    for (auto& p : s->v->places()) if (!r.codes.count(p->id)) try { p->look(&s->stop); p->home(&s->stop); } catch (const Stopped&) { throw; } catch (const std::exception&) {}
    if (r.errors.empty()) {
      auto shareFree = [&] {
        L l(m_);
        return me_ && !hold_ && me_->data.value("shares", json::array()).empty();
      };
      try { s->v->tidy(shareFree() && newest ? 14LL * 86400000 : INT64_MAX, false, &s->stop); }
      catch (const Stopped&) { throw; } catch (const std::exception&) {}
      // Maintenance starts only after ten quiet minutes. Yield between
      // objects to a new scan, a paused connection or queued user work.
      const int64_t delay = pc_.config.value("joinAfter", int64_t(10 * 60000));
      auto quiet = [&] {
        if (s->scanning || s->stop.on || !pausedWhy().empty() || !shareFree()) return false;
        for (auto* out : outs) if (out->limit().on || !out->list().empty()) return false;
        {
          L l(m_);
          if (!issues_.empty() || !questions_.empty() || !trouble_.empty() || !bringing_.is_null()) return false;
          for (auto& u : us) if (u->waiting || !u->trouble.empty()) return false;
          for (auto& [info, p] : places_) if (!p || p->pausedUntil() > nowMs()) return false;
        }
        std::lock_guard l(q_);
        return !passing_ && !backing_ && !bringing2_ && !full_ && dirs_.empty() && tasks_.empty();
      };
      const bool step = std::exchange(s->combined, false);  // what was sent just now is the list of the last step
      if (!newest || any || fresh || (r.sent && !step) || r.changed || r.holes || !r.safe || s->v->pendingCopies())
        s->combineAfter = nowMs() + delay;
      else if (nowMs() >= s->combineAfter && quiet()) {
        s->combineAfter = nowMs() + delay;
        s->combining = true;
        emit_("drive", json::object());
        try {
          std::string device;
          { L l(m_); device = device_.at("id"); }
          int64_t until = 0;
          auto reserve = [&] {
            auto current = data();
            if (busyJoining(current, device, nowMs())) return false;
            if (joiningUntil(current, device) < nowMs() + JOIN_TURN / 4) {
              // Without the host of the account nobody can know whose turn it is, so it waits.
              try { change([&](json d) {
                if (!busyJoining(d, device, nowMs()) && d.value("shares", json::array()).empty())
                  d["joining"] = {{"dev", device}, {"until", nowMs() + JOIN_TURN}};
                return d;
              }); } catch (const Stopped&) { throw; } catch (const std::exception&) { return false; }
              current = data();
            }
            until = joiningUntil(current, device);
            return until > nowMs();
          };
          auto stillQuiet = [&] { return nowMs() < until && quiet(); };
          if (s->v->combineSmall(&s->stop, stillQuiet, reserve)) { s->combined = true; s->combineAfter = nowMs() + std::min<int64_t>(20000, delay); poke(0); }
        } catch (...) { s->combining = false; throw; }
        s->combining = false;
      }
    } else s->combineAfter = nowMs() + pc_.config.value("joinAfter", int64_t(10 * 60000));
    s->v->makeRoom(0);
    { std::lock_guard l(q_); if (whole) full_ = true; passAt_ = std::min(passAt_, nowMs() + (r.changed || whole ? 0 : 50)); if (backs) backAt_ = nowMs(); } go_.notify_all(); goBack_.notify_all();
  } catch (const Stopped&) { L l(m_); sync_["state"] = "idle"; } catch (const std::exception& e) { L l(m_); sync_["state"] = "trouble"; sync_["errors"] = json::array({plain(e)}); }
  { L l(m_); sync_["total"] = 0; safe_ = nullptr; } say("state");
}

// ---- Bringing down what should be here, and letting go of what need not be ----
void Drive::bringLoop() {
  for (;;) {
    { std::unique_lock l(q_); bringing2_ = false; bringAt_ = std::max(bringAt_, nowMs() + BREATH); while (!end_ && nowMs() < bringAt_) goBring_.wait_for(l, std::chrono::milliseconds(std::clamp<int64_t>(bringAt_ - nowMs(), 5, 20000))); if (end_) return; bringAt_ = nowMs() + 10 * 60000; bringing2_ = true; }
    auto s = have(); if (!s || hold_ || !s->d) continue; bool all, low; int64_t days; { L l(m_); all = settings_["everything"] == true || settings_["keepNew"] == true; days = settings_["freeAfter"]; low = settings_["freeLow"] == true; } if (low && pc_.facts) low = pc_.facts().value("low", false); else low = false;
    struct Want { std::string path; uint64_t size; }; std::vector<Want> down, up; uint64_t bytes = 0; try { std::function<void(const std::string&)> go = [&](const std::string& d) { s->stop.check(); for (auto& e : s->d->list(d)) { std::string p = d.empty() ? e.name : d + "/" + e.name; if (e.folder) { go(p); continue; } if (e.online && (e.pinned || (all && !e.unpinned))) { down.push_back({p, e.size}); bytes += e.size; } else if (!e.online && e.ours && e.inSync && e.size && (e.unpinned || (!e.pinned && !all && ((days > 0 && e.used && nowMs() - e.used > days * 86400000ll) || low)))) up.push_back({p, e.size}); } }; go(""); } catch (const std::exception&) { continue; }
    for (auto& w : up) try { s->d->free(w.path); } catch (const std::exception&) {}
    // Someone asked for these before they were stored. A changed one is in use again, so it stays.
    bool waits = false; std::map<std::string, Soon> soon; { L l(m_); soon = soon_; } for (auto& [p, w] : soon) try { auto e = s->d->look(p); bool over = !e || e->online || e->pinned || e->size != w.size || std::abs(e->mtime - w.mtime) >= 2000; if (!over && e->ours && e->inSync) { s->d->pin(p, false); s->d->free(p); over = true; up.push_back({p, w.size}); } if (over) { L l(m_); soon_.erase(p); } } catch (const std::exception&) { waits = true; }
    size_t left = down.size(); bool bad = false; for (auto& w : down) { if (s->stop.on || end_) break; if (!pausedWhy(Way::down).empty()) { bad = true; break; } { L l(m_); bringing_ = {{"left", left}, {"bytes", bytes}, {"name", w.path}, {"total", down.size()}}; } emit_("drive", json::object()); try { s->d->bring(w.path); } catch (const Fault& f) { bad = true; L l(m_); if (f.code == "full") { issues_[w.path] = f.what(); break; } } catch (const std::exception&) { bad = true; } left--; bytes -= w.size; }
    { L l(m_); bringing_ = nullptr; safe_ = nullptr; } if (bad || waits) { std::lock_guard l(q_); bringAt_ = nowMs() + (waits ? 3000 : 30000); } if (!down.empty() || !up.empty()) say("files");
  }
}

// ---- Folders that are backed up ----
void Drive::backupLoop() {
  for (;;) {
    { std::unique_lock l(q_); backing_ = false; backAt_ = std::max(backAt_, nowMs() + BREATH); while (!end_ && nowMs() < backAt_) goBack_.wait_for(l, std::chrono::milliseconds(std::clamp<int64_t>(backAt_ - nowMs(), 5, 20000))); if (end_) return; backAt_ = nowMs() + 5 * 60000; backing_ = true; }
    auto s = have(); if (!s || hold_) continue; std::vector<std::shared_ptr<Unit>> us; bool bin; MirrorRules rules; { L l(m_); us = s->units; bin = settings_["whenDeleted"] == "bin"; rules.leaveOut = settings_["leaveOut"].get<std::vector<std::string>>(); } if (us.empty() || !pausedWhy().empty()) continue; bool more = false;
    for (auto& u : us) try {
        auto folder = [&](const std::string& p, const std::string& n) { auto f = s->v->look([&](auto& t) { return t.find(p, n); }); return f.empty() ? s->v->folder(p, n) : f; }; std::string dev; { L l(m_); dev = Mirror::legal(device_["name"]); } std::string home = u->n->value("home").is_string() ? u->n->value("home").get<std::string>() : ""; auto it = home.empty() ? std::nullopt : s->v->item(home); if (!it || s->v->look([&](auto& t) { return t.inTrash(home); })) { home = folder(folder(folder(Tree::ROOT, "Backups"), dev), u->name); if (u->n->value("home") != home) u->n->clear(); u->n->value("home", home); }
        auto r = backUp(*s->v, *u->d, *u->n, *u->out, home, rules, bin, &s->stop); L l(m_); u->at = nowMs(); u->waiting = r.waiting; u->trouble = ""; for (auto& [p, w] : r.later) issues_[u->name + "/" + p] = w; more = more || r.up || r.binned || r.waiting;
      } catch (const Stopped&) { break; } catch (const std::exception& e) { L l(m_); u->trouble = e.what(); }
    if (more) poke(200); say("files");
  }
}
/// Takes what is safe at the places out of the folder. What is only here stays.
void Drive::cleanFolder(const S& s, bool) {
  if (!s->d || !s->m) return; std::function<void(const std::string&)> go = [&](const std::string& d) { for (auto& e : s->d->list(d)) { std::string p = d.empty() ? e.name : d + "/" + e.name; try { if (e.folder) { go(p); s->d->removeFolder(p); } else if (e.ours && e.inSync) { auto r = s->n->byFile(e.file); if (e.online || (r && s->v->safe(r->id, r->version).first > 0)) s->d->removeFile(p, {e.size, e.stamp}); } } catch (const std::exception&) {} } }; go("");
}
}  // namespace ms
