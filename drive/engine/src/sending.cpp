#include "sending.h"
#include <algorithm>
#include <ctime>

namespace ms {
static bool inside(const std::string& path, const std::string& dir) { return path.size() > dir.size() && path[dir.size()] == '/' && lower(path.substr(0, dir.size())) == lower(dir); }
Sending::Sending(Vault& v, Disk& d, Notebook& n, std::function<int64_t()> now, Sending* with) : s_(with ? with->s_ : std::make_shared<Shared>()), own_(!with), v_(v), d_(d), n_(n), now_(std::move(now)) {
  json j = n_.value("sending"); if (!j.is_object()) return; auto& l = j["limit"]; if (own_) s_->limit = {l.value("on", false), l.value("bytes", s_->limit.bytes), l.value("used", uint64_t(0)), l.value("then", std::string("hold")), l.value("since", int64_t(0))};
  for (auto& r : j["rules"]) rules_.push_back({r.at("path"), r.at("file"), r.at("upTo"), r.at("got"), r.at("later"), r.at("paused"), r.at("first")});
}
void Sending::save() { json j; { std::lock_guard l(s_->m); if (!dirty_) return; dirty_ = false; json a = json::array(); for (auto& r : rules_) a.push_back({{"path", r.path}, {"file", r.file}, {"upTo", r.upTo}, {"got", r.got}, {"later", r.later}, {"paused", r.paused}, {"first", r.first}}); j = {{"limit", {{"on", s_->limit.on}, {"bytes", s_->limit.bytes}, {"used", s_->limit.used}, {"then", s_->limit.then}, {"since", s_->limit.since}}}, {"rules", a}}; } n_.value("sending", j); }

/// A program that saves by making a new file keeps the path; someone who renames keeps the file.
Sending::Rule* Sending::rule(const std::string& path, uint64_t file) { Rule* by = nullptr; for (auto& r : rules_) { if (file && r.file == file) { if (r.path != path) { r.path = path; dirty_ = true; } return &r; } if (lower(r.path) == lower(path)) by = &r; } if (by && file && by->file != file) { by->file = file; by->got = 0; dirty_ = true; } return by; }
const Sending::Rule* Sending::inherited(const std::string& path) const { const Rule* best = nullptr; for (auto& r : rules_) if (inside(path, r.path) && (!best || r.path.size() > best->path.size())) best = &r; return best; }
Sending::Rule& Sending::make(const std::string& path) { auto e = d_.look(path); uint64_t f = e ? e->file : 0; auto k = std::find_if(rules_.begin(), rules_.end(), [&](auto& r) { return f && r.file == f; }); bool have = k != rules_.end();
  rules_.erase(std::remove_if(rules_.begin(), rules_.end(), [&](auto& r) { return have && r.file != f && lower(r.path) == lower(path); }), rules_.end()); if (auto r = rule(path, f)) return *r; Rule n; if (auto up = inherited(path)) { n.later = up->later; n.paused = up->paused; n.first = up->first; } n.path = path; n.file = f; rules_.push_back(n); return rules_.back(); }
/// A rule for a folder counts for what is in it, so rules below it go.
void Sending::change(const std::vector<std::string>& paths, const std::function<void(Rule&)>& f) {
  std::lock_guard l(s_->m); for (auto& p : paths) { rules_.erase(std::remove_if(rules_.begin(), rules_.end(), [&](auto& r) { return inside(r.path, p) && r.upTo == UINT64_MAX; }), rules_.end()); for (auto& r : rules_) if (inside(r.path, p)) f(r); f(make(p)); }
  rules_.erase(std::remove_if(rules_.begin(), rules_.end(), [&](auto& r) { return r.plain() && !inherited(r.path); }), rules_.end()); dirty_ = true;
}
void Sending::later(const std::vector<std::string>& p, bool on) { change(p, [&](Rule& r) { r.later = on; if (on) r.first = 0; else { r.paused = false; r.upTo = UINT64_MAX; } }); }
void Sending::pause(const std::vector<std::string>& p, bool on) { change(p, [&](Rule& r) { r.paused = on; }); }
void Sending::first(const std::vector<std::string>& p) { int64_t t = now_(); change(p, [&](Rule& r) { r.first = t; r.later = r.paused = false; r.upTo = UINT64_MAX; }); }
void Sending::amount(const std::string& path, uint64_t bytes) { uint64_t size = 0; if (auto e = d_.look(path)) size = e->size; change({path}, [&](Rule& r) { r.upTo = bytes >= size ? UINT64_MAX : bytes; r.later = r.paused = false; }); }
void Sending::limit(bool on, uint64_t bytes, const std::string& then) { std::lock_guard l(s_->m); if (on && !s_->limit.on) { s_->limit.used = 0; s_->limit.since = now_(); } s_->limit.on = on; if (bytes) s_->limit.bytes = bytes; s_->limit.then = then; dirty_ = true; }
void Sending::goOn() { std::lock_guard l(s_->m); s_->limit.used = 0; s_->limit.since = now_(); dirty_ = true; }

/// A new day, week or month starts the amount again, by the clock of this computer.
void Sending::roll() {
  if (!s_->limit.on || s_->limit.then == "hold") return; auto day = [](int64_t ms) { std::time_t t = std::time_t(ms / 1000); std::tm x{};
#ifdef _WIN32
    localtime_s(&x, &t);
#else
    localtime_r(&t, &x);
#endif
    return x; };
  auto a = day(s_->limit.since), b = day(now_()); auto monday = [](std::tm x) { x.tm_mday -= (x.tm_wday + 6) % 7; x.tm_hour = 12; x.tm_min = x.tm_sec = 0; x.tm_isdst = -1; std::mktime(&x); return std::pair{x.tm_year, x.tm_yday}; };
  bool next = s_->limit.then == "day" ? a.tm_yday != b.tm_yday || a.tm_year != b.tm_year : s_->limit.then == "week" ? monday(a) != monday(b) : a.tm_mon != b.tm_mon || a.tm_year != b.tm_year; if (next && now_() > s_->limit.since) { s_->limit.used = 0; s_->limit.since = now_(); dirty_ = true; }
}
uint64_t Sending::room() const { if (!s_->limit.on) return UINT64_MAX; uint64_t u = s_->limit.used + s_->pending; return u >= s_->limit.bytes ? 0 : s_->limit.bytes - u; }
std::string Sending::state(const Work& w, const Rule* r) const {
  if (r && r->later) return "later"; if (s_->all || (r && r->paused)) return "paused"; if (w.busy) return "going"; uint64_t most = r ? r->upTo : UINT64_MAX, got = std::max(w.r.got(), r ? r->got : 0); if (most < w.e.size && got + (w.r.cs ? w.r.cs : 1) > most) return "part"; if (room() == 0) return "limit"; return "waiting";
}

void Sending::begin() { std::lock_guard l(s_->m); roll(); for (auto& [f, w] : work_) w.here = false; }
void Sending::end(bool all) { { std::lock_guard l(s_->m); if (all) { for (auto i = work_.begin(); i != work_.end();) i = !i->second.here && !i->second.busy ? work_.erase(i) : std::next(i); } } save(); }
std::optional<Vault::Ready> Sending::ask(const std::string& path, const Entry& e, const Source& s) {
  std::unique_lock l(s_->m); Rule* own = rule(path, e.file); const Rule* r = own ? own : inherited(path); auto i = work_.find(e.file);
  if (i != work_.end() && (i->second.e.size != e.size || i->second.e.stamp != e.stamp) && !i->second.busy) { i->second.r = {}; if (own) own->got = 0; }
  if (i == work_.end()) { i = work_.emplace(e.file, Work{}).first; i->second.since = now_(); } auto& w = i->second; w.path = path; w.here = true; if (!w.busy) w.e = e;
  if (w.busy) return {}; auto st = state(w, r);
  if (st == "waiting" && w.r.chunks.is_array() && w.r.got() >= e.size && w.r.size == e.size) { auto out = std::move(w.r); work_.erase(i); if (own) { rules_.erase(rules_.begin() + (own - rules_.data())); dirty_ = true; } return out; }
  if (st == "limit" && e.size == 0) st = "waiting";
  if (st != "waiting" || e.size > SMALL || (e.size > room() && !w.r.chunks.is_array())) return {};
  s_->pending += e.size; uint64_t f = e.file; l.unlock(); auto out = v_.prepare(s); l.lock(); work_.erase(f); if (auto o = rule(path, f)) { rules_.erase(rules_.begin() + (o - rules_.data())); dirty_ = true; } return out;
}
bool Sending::whole() const { std::lock_guard l(s_->m); for (auto& [f, w] : work_) if (!w.busy && w.r.chunks.is_array() && w.r.size == w.e.size && w.r.got() >= w.e.size) return true; return false; }
void Sending::sent(uint64_t b) { std::lock_guard l(s_->m); s_->pending = 0; if (s_->limit.on) s_->limit.used += b; dirty_ = true; }

bool Sending::step(const Stop* stop, uint64_t piece) {
  uint64_t file = 0, upTo = 0; Work w; { std::lock_guard l(s_->m); roll(); Work* best = nullptr; int64_t rank = 0;
    for (auto& [f, x] : work_) { const Rule* r = rule(x.path, f); if (!r) r = inherited(x.path); if (state(x, r) != "waiting" || x.e.size <= SMALL || (x.r.chunks.is_array() && x.r.got() >= x.e.size)) continue; int64_t k = r && r->first ? r->first - INT64_MAX / 2 : x.since; if (!best || k < rank) { best = &x; rank = k; file = f; } } if (!best) return false;
    const Rule* r = rule(best->path, file); uint64_t most = r ? r->upTo : UINT64_MAX, cs = best->r.cs ? best->r.cs : 4ull << 20; upTo = std::min({best->e.size, most, best->r.got() + std::min(piece, std::max(room(), cs))}); if (upTo < best->e.size) upTo = std::max(upTo / cs * cs, best->r.got() + cs); best->busy = true; w = *best; }
  bool ok = false; std::string bad; try { auto s = d_.open(w.path, {w.e.size, w.e.stamp}); v_.prepareMore(w.r, s, upTo, {}, stop); ok = true; } catch (const Fault& f) { bad = f.code; if (bad == "stopped" || bad == "full") { std::lock_guard l(s_->m); auto i = work_.find(file); if (i != work_.end()) { i->second.busy = false; i->second.r = w.r; } throw; } }
  std::lock_guard l(s_->m); auto i = work_.find(file); if (i == work_.end()) return true; i->second.busy = false; if (!ok) { work_.erase(i); return false; }  // it changed: the next look brings it again
  s_->pending += w.r.got() - i->second.r.got(); i->second.r = std::move(w.r); if (auto r = rule(w.path, file)) { r->got = i->second.r.got(); dirty_ = true; } return true;
}
json Sending::list() const { std::lock_guard l(s_->m); json a = json::array(); for (auto& [f, w] : work_) { const Rule* r = nullptr; for (auto& x : rules_) if (x.file == f) r = &x; const Rule* own = r; if (!r) r = inherited(w.path); a.push_back({{"path", w.path}, {"size", w.e.size}, {"state", state(w, r)}, {"got", std::max(w.r.got(), own ? own->got : 0)}, {"upTo", own && own->upTo != UINT64_MAX ? json(own->upTo) : json()}, {"first", r && r->first > 0}, {"since", w.since}}); } return a; }
}  // namespace ms
