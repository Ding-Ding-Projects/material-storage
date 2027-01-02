#include "vault.h"
#include <algorithm>
#include <condition_variable>
#include <cstring>
#include <thread>

namespace ms {
static constexpr uint64_t MIB = 1 << 20, CACHE = 256 * MIB, ROOM = 80 * MIB; static constexpr size_t SNAP_AFTER = 64;
using Lock = std::lock_guard<std::recursive_mutex>;
Source bytesSource(Bytes b) { auto p = std::make_shared<Bytes>(std::move(b)); return {p->size(), [p](uint64_t a, uint64_t e) { return Bytes(p->begin() + long(a), p->begin() + long(e)); }}; }
std::string nameTrouble(const std::string& n) { if (trim(n).empty()) return "A name is needed."; if (n == "." || n == "..") return "A name cannot have / or \\ in it."; for (unsigned char c : n) if (c < 32 || c == 127 || c == '/' || c == '\\') return "A name cannot have / or \\ in it."; if (n.size() > 240) return "That name is too long."; return ""; }
static std::string named(const std::string& n) { auto t = nameTrouble(n); if (!t.empty()) throw Fault("name", t); return nfc(n); }

Vault::Vault(Bytes vk, std::string dev, PlacePtr local, Tree::Now now, std::function<std::string(char)> make) : make_(std::move(make)), vk_(std::move(vk)), keys_(view(vk_)), dev_(std::move(dev)), local_(std::move(local)), tree_(dev_, now), now_(std::move(now)) {}
void Vault::load() { Lock l(m_); for (auto& [n, s] : local_->list(nullptr)) { sizes_[n] = s; here_.insert(n); } auto all = here_; for (auto& n : all) if (n[0] == 'l') learn(n, local_->get(n, 0, UINT64_MAX, nullptr)); }
void Vault::setPlaces(std::vector<PlacePtr> p, int c) { Lock l(m_); places_ = std::move(p); copies_ = c; for (auto& x : places_) at_[x->id]; }
std::vector<PlacePtr> Vault::places() const { Lock l(m_); return places_; }

// ---- Lists of changes ----
void Vault::learn(const std::string& name, const Bytes& stored) {
  if (seen_.count(name)) return; json j = parse(str(view(inflate(view(openObject(view(keys_.obj), name, view(stored))))))); if (j.value("v", 0) != 1) throw damaged("This storage was changed by a newer version of the app. Update this one.");
  if (!here_.count(name)) meet(j.at("ops")); for (auto& o : j.at("ops")) tree_.apply(o); seen_.insert(name); lists_++;
  if (j.contains("snap") && j["snap"].is_object()) for (auto& [d, n] : j["snap"].items()) { int64_t k = n; snap_[d] = std::max(snap_[d], k); lastOf_[d] = std::max(lastOf_[d], k); if (d == dev_) seq_ = std::max(seq_, k); }
  else { std::string d = j.at("dev"); int64_t k = j.at("seq"); madeBy_[name] = {d, k}; lastOf_[d] = std::max(lastOf_[d], k); got_[d].insert(k); if (d == dev_) { seq_ = std::max(seq_, k); needsOf(name, j.at("ops")); } }
}
void Vault::needsOf(const std::string& list, const json& ops) { Needs n; for (auto& o : ops) { auto k = o.value("o", ""); if (k == "pack") n.packs.push_back(o.at("p")); else if (k == "ver") { named_[o.at("id")] = list; for (auto& c : o.at("c")) n.chunks.push_back(c); } } if (!n.packs.empty() || !n.chunks.empty()) needs_[list] = std::move(n); }
bool Vault::anywhere(const std::string& name) const { return std::any_of(places_.begin(), places_.end(), [&](auto& p) { return !p->extra && has(p->id, name); }); }
/// Whether everything a list speaks of is at a place, so nobody ever sees a file without its parts.
bool Vault::ready(const Needs& n) const {
  for (auto& p : n.packs) if (!tree_.dropped(p) && !anywhere(p)) return false;
  for (auto& c : n.chunks) { if (waiting_.count(c)) return false; auto w = tree_.where(c); if (!w.empty() && std::none_of(w.begin(), w.end(), [&](auto& x) { return anywhere(x.pack); })) return false; } return true;
}
size_t Vault::holes() const { size_t n = 0; for (auto& [d, k] : lastOf_) { auto s = snap_.find(d); auto g = got_.find(d); for (int64_t i = (s == snap_.end() ? 0 : s->second) + 1; i <= k; i++) n += g == got_.end() || !g->second.count(i); } return n; }
bool Vault::covered(const std::string& n) const { auto i = madeBy_.find(n); if (i == madeBy_.end()) return false; auto s = snap_.find(i->second.first); return i->second.second <= (s == snap_.end() ? 0 : s->second); }
void Vault::store(const std::string& n, const Bytes& b) { local_->put(n, b, nullptr); sizes_[n] = b.size(); here_.insert(n); }
/// Writes what changed as one list. Contents are always stored before the list that names them.
/// What arrives now was unknown when we wrote ours. If ours is the newer one, theirs would vanish behind it.
void Vault::meet(const json& ops) {
  for (auto& o : ops) { if (!o.is_object() || o.value("o", "") != "ver" || !o.contains("t") || !o["t"].is_array() || o["t"].size() != 3 || !o.contains("n") || !o.contains("id") || !o.contains("c")) continue; std::string n = o.at("n"), id = o.at("id"); auto cur = tree_.version(n); if (!cur || cur->t.dev != dev_ || tree_.version(n, id)) continue; Time t{o.at("t")[0], o.at("t")[1], o.at("t")[2]}; if (t.dev == dev_ || later(t, cur->t) > 0 || o.at("c") == json(cur->c)) continue;
    bool old = false; for (auto& v : tree_.versions(n)) old = old || (v.t.dev == t.dev && later(v.t, t) > 0) || json(v.c) == o.at("c"); if (old) continue; for (auto& c : clash_) if (c.id == n && c.dev == t.dev) { c.version = id; old = true; } if (!old) clash_.push_back({n, id, t.dev}); }
}
std::string Vault::commit() {
  flush(); if (ops_.empty()) return ""; json mine = std::move(ops_); ops_ = json::array(); std::string name = make_('l');
  try { json j{{"v", 1}, {"dev", dev_}, {"seq", seq_ + 1}, {"ops", mine}}; auto t = j.dump(-1, ' ', false, json::error_handler_t::replace); store(name, seal(view(keys_.obj), name, view(deflate(view(t))))); needsOf(name, mine); } catch (...) { ops_ = std::move(mine); throw; }
  seq_++; seen_.insert(name); unsent_.push_back(name); madeBy_[name] = {dev_, seq_}; lists_++; lastOf_[dev_] = seq_; got_[dev_].insert(seq_); if (changed) changed(); return name;
}
void Vault::done() { Lock l(m_); commit(); }
void Vault::op(json o) { tree_.apply(o); ops_.push_back(std::move(o)); }
void Vault::set(const std::string& n, const char* f, json x) { op({{"o", "set"}, {"n", n}, {"f", f}, {"x", std::move(x)}, {"t", tree_.tick().toJson()}}); }

// ---- Packs ----
/// How many of the first parts go into the next object, so that little of it is filled with nothing.
size_t portion(const std::vector<Bytes>& parts) { size_t all = 0; for (auto& p : parts) all += p.size(); size_t w = fits(all); if (w <= MIB || w - all <= all / 4) return parts.size(); size_t size = w / 2 - 8, n = 0, k = 0; while (k < parts.size() && n + parts[k].size() <= size) n += parts[k++].size(); return double(n) >= double(size) * 0.75 ? k : parts.size(); }
void Vault::flush() {
  while (pack_) {
    size_t k = portion(pack_->parts); std::string name = make_('p'); Bytes all; uint64_t used = 0; for (size_t i = 0; i < k; i++) used += pack_->parts[i].size(); all.reserve(used); for (size_t i = 0; i < k; i++) all.insert(all.end(), pack_->parts[i].begin(), pack_->parts[i].end());
    store(name, seal(view(keys_.obj), name, view(all)));  // when this fails, everything is still waiting
    json c = json::array(); for (size_t i = 0; i < k; i++) { auto& [id, x] = pack_->list[i]; c.push_back({id, x.at, x.length, x.plain, x.squeezed ? 1 : 0}); waiting_.erase(id); }
    auto next = std::make_unique<Pack>(); for (size_t i = k; i < pack_->parts.size(); i++) { auto e = std::move(pack_->list[i]); e.second.at -= used; next->list.push_back(std::move(e)); next->size += pack_->parts[i].size(); next->parts.push_back(std::move(pack_->parts[i])); }
    pack_ = next->parts.empty() ? nullptr : std::move(next); op({{"o", "pack"}, {"p", name}, {"c", c}});
  }
}
std::string Vault::putChunk(View plain) {
  std::string id = b64(view(hash(16, view(keys_.id), plain))); auto known = [&] { if (waiting_.count(id)) return true; for (auto& p : tree_.where(id)) if (!tree_.idle(p.pack)) return true; return false; };
  { Lock l(m_); if (known()) return id; }
  Bytes small = deflate(plain); bool z = double(small.size()) <= double(plain.size()) * 0.97; Bytes body = z ? std::move(small) : Bytes(plain.begin(), plain.end());
  Lock l(m_); if (known()) return id; if (pack_ && pack_->size + body.size() > MOST) flush(); if (!pack_) pack_ = std::make_unique<Pack>();
  pack_->list.push_back({id, {"", pack_->size, body.size(), plain.size(), z}}); pack_->size += body.size(); pack_->parts.push_back(std::move(body)); waiting_[id] = plain.size(); return id;
}
static uint64_t cutFor(uint64_t size) { return size > 256 * MIB ? 4 * MIB - 16384 : MIB - 4096; }
Vault::Ready Vault::prepare(const Source& s, const Told& told, const Stop* stop) { Ready r{s.size, cutFor(s.size), json::array()}; for (uint64_t i = 0; i < s.size; i = r.got()) piece(r, s, told, stop); return r; }
void Vault::piece(Ready& r, const Source& s, const Told& told, const Stop* stop) { if (stop) stop->check(); uint64_t i = r.got(), e = std::min(r.size, i + r.cs); Bytes b = s.read(i, e); if (b.size() != e - i) throw Fault("moving", "The file changed while it was read.", true); r.chunks.push_back(putChunk(view(b))); if (told) told(e, r.size); }
void Vault::prepareMore(Ready& r, const Source& s, uint64_t upTo, const Told& told, const Stop* stop) { if (!r.chunks.is_array()) r = {s.size, cutFor(s.size), json::array()}; if (r.size != s.size) throw Fault("moving", "The file changed while it was read.", true); while (r.got() < std::min(upTo, r.size)) piece(r, s, told, stop); Lock l(m_); commit(); }
bool Vault::sameContent(const std::string& id, const std::string& ver, const Source& s) const {
  auto v = look([&](auto& t) { return t.version(id, ver); }); if (!v || v->size != s.size || (s.size && !v->cs)) return false;
  for (uint64_t i = 0, k = 0; i < s.size; i += v->cs, k++) { uint64_t e = std::min(s.size, i + v->cs); Bytes b = s.read(i, e); if (b.size() != e - i || k >= v->c.size() || b64(view(hash(16, view(keys_.id), view(b)))) != v->c[k]) return false; } return true;
}

// ---- Changing ----
static Fault gone() { return {"gone", "That is not there any more."}; }
std::string Vault::node(const std::string& parent, const std::string& name, bool folder) { auto p = tree_.item(parent); if (!p) throw gone(); if (!p->folder) throw Fault("refused", "That is not a folder."); std::string n = newId(); tree_.insertLocal(n, parent, name, folder, ops_); return n; }
void Vault::version(const std::string& id, const Ready& r, int64_t mtime) { std::string v = newId(); named_[v]; op({{"o", "ver"}, {"n", id}, {"id", v}, {"size", r.size}, {"mtime", mtime}, {"cs", r.cs}, {"c", r.chunks}, {"t", tree_.tick().toJson()}}); set(id, "cur", v); }
std::string Vault::folder(const std::string& parent, const std::string& name, bool more) { auto n = named(name); Lock l(m_); auto id = node(parent, n, true); if (!more) commit(); return id; }
std::string Vault::addReady(const std::string& parent, const std::string& name, const Ready& r, int64_t mtime, bool more) { auto n = named(name); Lock l(m_); auto id = node(parent, n, false); version(id, r, mtime); if (!more) commit(); return id; }
std::string Vault::writeReady(const std::string& id, const Ready& r, int64_t mtime, bool more) { Lock l(m_); auto it = tree_.item(id); if (!it || it->folder) throw gone(); version(id, r, mtime); if (!more) commit(); return tree_.item(id)->version; }
std::string Vault::add(const std::string& parent, const std::string& name, const Source& s, int64_t mtime, bool more, const Told& told, const Stop* stop) { named(name); if (!item(parent)) throw gone(); return addReady(parent, name, prepare(s, told, stop), mtime, more); }
std::string Vault::write(const std::string& id, const Source& s, int64_t mtime, bool more, const Told& told, const Stop* stop) { if (!item(id)) throw gone(); return writeReady(id, prepare(s, told, stop), mtime, more); }
void Vault::rename(const std::string& id, const std::string& name, bool more) { auto n = named(name); Lock l(m_); if (!tree_.item(id)) throw gone(); set(id, "name", n); if (!more) commit(); }
void Vault::move(const std::string& id, const std::string& parent, bool more) { Lock l(m_); auto p = tree_.item(parent); if (!tree_.item(id) || !p || !p->folder) throw gone(); for (std::string at = parent; at != Tree::ROOT && !at.empty(); at = tree_.parentOf(at)) if (at == id) throw Fault("loop", "A folder cannot go into itself."); set(id, "parent", parent); if (!more) commit(); }
void Vault::trash(const std::vector<std::string>& ids, bool on, bool more) { Lock l(m_); for (auto& id : ids) if (tree_.item(id)) set(id, "trash", on); if (!more) commit(); }
void Vault::mark(const std::string& id, const std::string& f, const json& v) { if (f != "star" && f != "color" && f != "note" && f != "tags") throw Fault("refused", "Unknown field."); Lock l(m_); if (!tree_.item(id)) throw gone(); set(id, f.c_str(), v); commit(); }
void Vault::bringBack(const std::string& id, const std::string& v) { Lock l(m_); if (!tree_.version(id, v)) throw Fault("gone", "That version is not there."); set(id, "cur", v); commit(); }

std::string Vault::copy(const std::string& id, const std::string& parent, const std::string& name, bool more) {
  Lock l(m_); auto it = tree_.item(id); if (!it) throw gone(); std::string want = name.empty() ? it->name : name; if (name.empty()) { auto d = it->folder ? std::string::npos : want.rfind('.'); std::string a = d == std::string::npos || d == 0 ? want : want.substr(0, d), b = want.substr(a.size()); for (int i = 2; !tree_.find(parent, want).empty(); i++) want = a + " (" + std::to_string(i) + ")" + b; }
  for (std::string at = parent; at != Tree::ROOT && !at.empty(); at = tree_.parentOf(at)) if (at == id) throw Fault("loop", "A folder cannot go into itself."); std::string n = node(parent, want, it->folder); if (it->folder) { for (auto& k : tree_.kids(id)) if (tree_.item(k) && !tree_.item(k)->trash) copy(k, n, "", true); } else if (auto v = tree_.version(id)) version(n, {v->size, v->cs, json(v->c)}, v->mtime); if (!more) commit(); return n;
}
void Vault::forget(const std::vector<std::string>& ids) { Lock l(m_); for (auto& id : ids) { auto all = tree_.under(id); all.push_back(id); for (auto& n : all) op({{"o", "forget"}, {"n", n}, {"t", tree_.tick().toJson()}}); } commit(); }

// ---- Reading ----
static Fault nowhere() { return {"missing", "No storage place has this part right now.", true}; }
Bytes Vault::whole(const std::string& name, const std::vector<PlacePtr>& from, const Stop* stop) { uint64_t size; { Lock l(m_); size = sizes_.count(name) ? sizes_[name] : 0; } std::exception_ptr last; for (auto& p : from) { { Lock l(m_); if (!has(p->id, name)) continue; } try { return p->get(name, 0, size ? size : UINT64_MAX, stop); } catch (const Stopped&) { throw; } catch (const std::exception&) { last = std::current_exception(); } } if (last) std::rethrow_exception(last); throw nowhere(); }
/// Right after a start nobody has asked the places yet what they hold. A file that is opened then asks at once instead of failing.
void Vault::lookFor(const std::string& name, const Stop* stop) {
  auto known = [&] { Lock l(m_); if (!sizes_.count(name)) return false; if (here_.count(name)) return true; for (auto& p : places_) if (has(p->id, name)) return true; return false; }; if (known()) return; std::lock_guard a(askM_); if (known()) return; std::exception_ptr last;
  for (auto& p : places()) { { Lock l(m_); if (asked_.count(p->id)) continue; } try { auto got = p->list(stop); Lock l(m_); for (auto& [n, s] : got) sizes_.emplace(n, s); at_[p->id] = std::move(got); asked_.insert(p->id); } catch (const Stopped&) { throw; } catch (const std::exception&) { last = std::current_exception(); } if (known()) return; } if (last) std::rethrow_exception(last);
}
Bytes Vault::readObject(const std::string& name, uint64_t from, uint64_t length, const Stop* stop) {
  { std::unique_lock l(cacheM_); while (fetching_.count(name)) { fetched_.wait_for(l, std::chrono::milliseconds(200)); if (stop) stop->check(); } auto c = cache_.find(name); if (c != cache_.end()) { c->second.second = nowMs(); if (from + length > c->second.first.size()) throw damaged(); return {c->second.first.begin() + long(from), c->second.first.begin() + long(from + length)}; } }
  lookFor(name, stop); bool local; uint64_t size; { Lock l(m_); local = here_.count(name); size = sizes_.count(name) ? sizes_[name] : 0; } if (!size) throw nowhere();
  if (local) try { return openRange(view(keys_.obj), name, size, from, length, [&](uint64_t a, uint64_t b) { return local_->get(name, a, b, stop); }); } catch (const Fault& f) { if (f.code == "missing") { Lock l(m_); here_.erase(name); } else if (f.code != "damaged") throw; }
  std::exception_ptr last; for (auto& p : places()) { { Lock l(m_); if (!has(p->id, name)) continue; } try { return openRange(view(keys_.obj), name, size, from, length, [&](uint64_t a, uint64_t b) { return p->get(name, a, b, stop); }); } catch (const Stopped&) { throw; } catch (const std::exception&) { last = std::current_exception(); } }
  if (last) std::rethrow_exception(last); throw nowhere();
}
Bytes Vault::readChunk(const std::string& id, const Stop* stop) {
  // A part may be put together with others while it is being read. Then it is looked up once more.
  for (bool again = true;; again = false) { uint64_t was = look([](auto& t) { return t.stamp(); }); try { return readOnce(id, stop); } catch (const Stopped&) { throw; } catch (const std::exception&) { if (!again || was == look([](auto& t) { return t.stamp(); })) throw; } }
}
Bytes Vault::readOnce(const std::string& id, const Stop* stop) {
  std::vector<Piece> at; { Lock l(m_); if (pack_ && waiting_.count(id)) for (size_t i = 0; i < pack_->list.size(); i++) if (pack_->list[i].first == id) return pack_->list[i].second.squeezed ? inflate(view(pack_->parts[i])) : pack_->parts[i]; at = tree_.where(id); }
  std::exception_ptr last; for (auto& p : at) try { Bytes b = readObject(p.pack, p.at, p.length, stop); if (p.squeezed) b = inflate(view(b), size_t(p.plain) + 1); if (b.size() != p.plain || b64(view(hash(16, view(keys_.id), view(b)))) != id) throw damaged(); return b; } catch (const Stopped&) { throw; } catch (const std::exception&) { last = std::current_exception(); }
  if (last) std::rethrow_exception(last); throw damaged("A part of this file is missing.");
}
Bytes Vault::read(const std::string& id, uint64_t from, uint64_t length, const std::string& ver, const Stop* stop) {
  auto v = look([&](auto& t) { return t.version(id, ver); }); if (!v) throw gone(); uint64_t end = length > v->size - std::min(from, v->size) ? v->size : from + length; if (from >= end) return {}; if (!v->cs) throw damaged();
  Bytes out(size_t(end - from)); for (uint64_t i = from / v->cs; i <= (end - 1) / v->cs; i++) { if (stop) stop->check(); if (i >= v->c.size()) throw damaged(); Bytes c = readChunk(v->c[i], stop); uint64_t s = i * v->cs, x = std::max(from, s), y = std::min<uint64_t>(end, s + c.size()); if (c.size() != std::min(v->cs, v->size - s)) throw damaged(); std::memcpy(out.data() + (x - from), c.data() + (x - s), size_t(y - x)); }
  return out;
}
void Vault::fetchAhead(const std::string& id, const std::string& ver, uint64_t from, uint64_t length, const Stop* stop) {
  std::map<std::string, uint64_t> want; { Lock l(m_); auto v = tree_.version(id, ver); if (!v || !v->cs) return; uint64_t end = std::min(v->size, from + length); for (uint64_t i = from / v->cs; i * v->cs < end && i < v->c.size(); i++) { auto w = tree_.where(v->c[i]); if (!w.empty() && !here_.count(w[0].pack)) want[w[0].pack] += w[0].length; } for (auto i = want.begin(); i != want.end();) i = i->second * 3 < sizes_[i->first] ? want.erase(i) : std::next(i); }  // only when a good part of the object is needed
  std::vector<std::string> todo; { std::lock_guard l(cacheM_); for (auto& [n, k] : want) if (!cache_.count(n) && !fetching_.count(n)) { todo.push_back(n); fetching_.insert(n); } } if (todo.empty()) return;
  std::atomic<size_t> next{0}; auto run = [&] { for (size_t i; (i = next++) < todo.size();) { Bytes b; bool ok = false; try { if (stop) stop->check(); lookFor(todo[i], stop); b = openObject(view(keys_.obj), todo[i], view(whole(todo[i], places(), stop))); ok = true; } catch (const std::exception&) {} std::lock_guard l(cacheM_); fetching_.erase(todo[i]); if (ok) { cacheSize_ += b.size(); cache_[todo[i]] = {std::move(b), nowMs()}; while (cacheSize_ > CACHE && cache_.size() > 1) { auto old = std::min_element(cache_.begin(), cache_.end(), [](auto& a, auto& b2) { return a.second.second < b2.second.second; }); cacheSize_ -= old->second.first.size(); cache_.erase(old); } } fetched_.notify_all(); } };
  std::vector<std::thread> t; for (size_t i = 1; i < std::min<size_t>(3, todo.size()); i++) t.emplace_back(run); run(); for (auto& x : t) x.join();
}
bool Vault::hereWhole(const std::string& id, const std::string& ver) const { Lock l(m_); auto v = tree_.version(id, ver); if (!v) return false; for (auto& c : v->c) { bool ok = waiting_.count(c) > 0; for (auto& p : tree_.where(c)) ok = ok || here_.count(p.pack); if (!ok) return false; } return true; }
std::map<std::string, bool> Vault::whereIs(const std::string& id) const { Lock l(m_); std::map<std::string, bool> o; auto v = tree_.version(id); for (auto& p : places_) { bool all = v.has_value(); if (v) for (auto& c : v->c) { bool ok = false; for (auto& x : tree_.where(c)) ok = ok || has(p->id, x.pack); all = all && ok; } o[p->id] = all; } return o; }
bool Vault::owes() const { Lock l(m_); if (places_.empty()) return false; if (!ops_.empty()) return true; for (auto& [name, by] : madeBy_) if (by.first == dev_ && seen_.count(name) && !covered(name) && !anywhere(name)) return true; return false; }
std::pair<int, int> Vault::safe(const std::string& id, const std::string& ver) const {
  Lock l(m_); int firm = 0, least = 1000; for (auto& p : places_) firm += !p->extra; auto v = tree_.version(id, ver); if (!v) return {0, firm};
  for (auto& c : v->c) { int best = 0; for (auto& x : tree_.where(c)) { int n = 0; for (auto& p : places_) n += !p->extra && has(p->id, x.pack); best = std::max(best, n); } least = std::min(least, best); }
  // Its contents alone help nobody: the list that names it has to be there too. One that was folded into a newer list is everywhere.
  if (auto i = named_.find(v->id); i != named_.end() && (i->second.empty() || (seen_.count(i->second) && !covered(i->second)))) { int n = 0; for (auto& p : places_) n += !p->extra && has(p->id, i->second); least = std::min(least, n); } return {std::min(least, firm), firm};
}

// ---- Storage places ----
/// Another device may have dropped a part that a file made here at the same time still needs.
void Vault::heal() {
  std::set<std::string> want; for (auto& c : tree_.needed()) if (tree_.where(c).empty() && !waiting_.count(c)) want.insert(c); if (want.empty()) return;
  auto all = here_; for (auto& p : all) if (p[0] == 'p') for (auto& [c, x] : tree_.inside(p)) if (want.count(c)) { Bytes b = openRange(view(keys_.obj), p, sizes_[p], x.at, x.length, [&](uint64_t a, uint64_t e) { return local_->get(p, a, e, nullptr); }); want.erase(c); if (x.squeezed) b = inflate(view(b)); putChunk(view(b)); } commit();
}
SyncResult Vault::sync(const Told& told, const Stop* stop) {
  std::lock_guard one(talk_); { Lock l(m_); commit(); } SyncResult r; auto all = places(); std::vector<PlacePtr> up; std::mutex rm;
  auto wrong = [&](const PlacePtr& p, const std::exception& e) { std::lock_guard l(rm); auto f = dynamic_cast<const Fault*>(&e); r.errors.emplace_back(p->id, e.what()); r.codes.emplace(p->id, f ? f->code : "refused"); if (f && !f->repo.empty()) r.repos.emplace(p->id, std::pair{f->repo, f->n}); if (r.firstCode.empty()) r.firstCode = f ? f->code : "refused"; if (f) r.until = std::max(r.until, f->until); };
  { std::vector<std::thread> t; for (auto& p : all) t.emplace_back([&, p] { try { auto l = p->list(stop); Lock k(m_); for (auto& [n, z] : l) sizes_.emplace(n, z); at_[p->id] = std::move(l); asked_.insert(p->id); std::lock_guard g(rm); up.push_back(p); } catch (const std::exception& e) { wrong(p, e); } }); for (auto& x : t) x.join(); } if (stop) stop->check();
  std::sort(up.begin(), up.end(), [&](auto& a, auto& b) { return std::find(all.begin(), all.end(), a) < std::find(all.begin(), all.end(), b); });
  std::map<std::string, std::vector<PlacePtr>> news; { Lock l(m_); for (auto& p : up) for (auto& [n, s] : at_[p->id]) { sizes_.emplace(n, s); if (n[0] == 'l' && !seen_.count(n)) news[n].push_back(p); } }
  for (auto& [n, from] : news) { if (stop) stop->check(); bool ok = false; for (auto& p : from) try { Bytes b = p->get(n, 0, UINT64_MAX, stop); Lock l(m_); learn(n, b); store(n, b); ok = r.changed = true; missing_.erase(n); break; } catch (const Stopped&) { throw; } catch (const std::exception& e) { wrong(p, e); } if (!ok) { Lock l(m_); missing_.insert(n); } }
  if (r.changed && changed) changed();
  if (std::any_of(up.begin(), up.end(), [](auto& p) { return !p->reads; })) gather(stop);
  // Contents first, then the lists that name them, so no other device ever sees a file without its parts.
  std::vector<std::pair<PlacePtr, std::string>> jobs; std::vector<std::string> packs, known; std::vector<PlacePtr> firm; uint64_t total = 0, sentBytes = 0;
  { Lock l(m_); heal(); if (std::any_of(up.begin(), up.end(), [](auto& p) { return !p->reads; })) unsent_.clear();  // from here on it stays as it is
    packs = tree_.packs(); known.assign(seen_.begin(), seen_.end()); for (auto& p : up) if (!p->extra) firm.push_back(p); auto order = firm; std::stable_sort(order.begin(), order.end(), [](auto& a, auto& b) { return a->last < b->last; });
    for (auto& n : packs) { int need = std::min<int>(copies_, int(firm.size())); for (auto& p : firm) need -= has(p->id, n); for (auto& p : order) if (need > 0 && !has(p->id, n)) { jobs.emplace_back(p, n); total += sizes_[n]; need--; } } }
  std::set<std::string> failed; auto bad = [&](const PlacePtr& p) { std::lock_guard l(rm); return failed.count(p->id) > 0; };
  auto send = [&](const PlacePtr& p, const std::string& n) {
    if (stop) stop->check(); if (bad(p)) return; bool local; { Lock l(m_); local = here_.count(n); } Bytes b;
    try { b = local ? local_->get(n, 0, UINT64_MAX, stop) : whole(n, up, stop); } catch (const Stopped&) { throw; } catch (const std::exception& e) { wrong(p, e); return; }  // this one part only
    try { p->put(n, b, stop); Lock l(m_); if (n[0] == 'p' && !p->extra && !anywhere(n)) r.fresh += b.size(); at_[p->id][n] = b.size(); } catch (const Stopped&) { throw; } catch (const std::exception& e) { wrong(p, e); std::lock_guard l(rm); failed.insert(p->id); }
  };
  /// A line for each place, so a slow one holds up no other. All of them have come to their end when this is over.
  auto lines = [&](const std::vector<std::function<void()>>& all) {
    if (oneLine_ || all.size() < 2) { for (auto& f : all) f(); return; }
    std::exception_ptr first; std::vector<std::thread> t; for (auto& f : all) t.emplace_back([&, f] { try { f(); } catch (...) { std::lock_guard l(rm); if (!first) first = std::current_exception(); } }); for (auto& x : t) x.join(); if (first) std::rethrow_exception(first);
  };
  { // Together they hold only so much in memory.
    std::mutex hm, tm; std::condition_variable left; uint64_t held = 0; std::vector<std::function<void()>> all;
    for (auto& p : firm) { std::vector<std::string> mine; for (auto& [q, n] : jobs) if (q == p) mine.push_back(n); if (mine.empty()) continue;
      all.push_back([&, p, mine] { for (auto& n : mine) { uint64_t size; { Lock l(m_); size = sizes_[n]; }
        { std::unique_lock l(hm); while (held && held + size > ROOM) { left.wait_for(l, std::chrono::milliseconds(200)); if (stop) stop->check(); } held += size; }
        auto done = [&] { { std::lock_guard l(hm); held -= size; } left.notify_all(); };
        try { { std::lock_guard l(tm); if (told) told(sentBytes, total); } send(p, n); } catch (...) { done(); throw; } done(); std::lock_guard l(tm); sentBytes += size; r.sent++; } }); }
    lines(all); }
  std::vector<std::string> go, own; { Lock l(m_); r.safe = std::all_of(packs.begin(), packs.end(), [&](auto& n) { return anywhere(n); });
    // Our own lists go out in the order they were made, up to the first that still waits for its contents.
    for (auto& n : known) { auto i = madeBy_.find(n); if (i != madeBy_.end() && i->second.first == dev_) own.push_back(n); else if (i != madeBy_.end() || r.safe) go.push_back(n); }
    std::sort(own.begin(), own.end(), [&](auto& a, auto& b) { return madeBy_[a].second < madeBy_[b].second; }); for (auto& n : own) { auto i = needs_.find(n); if (i != needs_.end()) { if (!anywhere(n) && !ready(i->second)) break; needs_.erase(i); } go.push_back(n); } }
  { std::vector<std::function<void()>> all; for (auto& p : firm) all.push_back([&, p] { for (auto& n : go) { if (bad(p)) break; bool yes; { Lock l(m_); yes = !has(p->id, n) && here_.count(n) && !covered(n); } if (yes) send(p, n); } }); lines(all); }
  // Optional destinations follow the ordinary copies and never establish safety.
  if (r.safe) for (auto& p : up) if (p->extra && !p->reads) {
    auto copy = [&](const std::string& n) {
      { Lock l(m_); if (has(p->id, n)) return; }
      send(p, n);
      Lock l(m_); if (!has(p->id, n)) failed.insert(p->id);
    };
    for (auto& n : packs) { if (failed.count(p->id)) break; copy(n); }
    for (auto& n : go) {
      if (failed.count(p->id)) break;
      { Lock l(m_); if (!here_.count(n) || covered(n)) continue; }
      copy(n);
    }
  }
  if (told) told(total, total); Lock l(m_); r.holes = holes(); return r;
}
bool Vault::tidy(int64_t grace, bool force, const Stop* stop) {
  std::lock_guard one(talk_); std::vector<std::string> drop, old; std::vector<PlacePtr> all = places(); std::string snap, said; Bytes box; bool keep = std::any_of(all.begin(), all.end(), [](auto& p) { return p->keepAll(); });  // asks the account, so not under our own lock
  { std::unique_lock l(m_); commit(); if (holes() || !missing_.empty()) return false; for (auto& p : tree_.packs()) if (!places_.empty() && !anywhere(p)) return false; auto need = tree_.needed(); std::vector<std::string> free; all = places_;
    // Retain every live chunk until a non-retiring replacement is present
    // at the required destinations. Never retire both sides of a duplicate.
    std::set<std::string> retiring;
    std::map<std::string, std::vector<PlacePtr>> verify;
    // Of two parts that hold the same, the one stays that holds more of what is needed, then the smaller one. Every app
    // chooses like this. If each device kept another one, both would be given up.
    std::map<std::string, uint64_t> live;
    auto of = [&](const std::string& n) {
      auto i = live.find(n); if (i != live.end()) return i->second;
      uint64_t k = 0; for (auto& [c, x] : tree_.inside(n)) if (need.count(c)) k += x.length;
      return live[n] = k;
    };
    auto beats = [&](const std::string& q, const std::string& p) {
      if (of(q) != of(p)) return of(q) > of(p);
      auto a = sizes_.find(q), b = sizes_.find(p);
      return a != sizes_.end() && b != sizes_.end() && a->second != b->second ? a->second < b->second : q < p;
    };
    auto coveredBy = [&](const std::string& old, const std::string& next) {
      if (old == next || tree_.idle(next) || retiring.count(next) || !beats(next, old)) return false;
      int count = 0;
      for (const auto& place : all) {
        if (place->reads) continue;
        if (has(place->id, old) && !has(place->id, next)) return false;
        if (!place->extra && has(place->id, next)) ++count;
      }
      if (count < std::max(1, copies_)) return false;
      if (auto at = tree_.idle(old); at && now_() - *at >= grace && !verify.count(next))
        for (auto& place : all) if (!place->reads && has(place->id, next)) verify[next].push_back(place);
      return true;
    };
    for (auto& p : tree_.packs()) {
      bool used = false;
      for (const auto& entry : tree_.inside(p)) if (need.count(entry.first)) {
        auto where = tree_.where(entry.first);
        if (std::none_of(where.begin(), where.end(), [&](auto& w) { return coveredBy(p, w.pack); })) {
          used = true;
          break;
        }
      }
      if (!used) { free.push_back(p); retiring.insert(p); }
    }
    // Reauthenticate the replacement at retirement, not just when it was
    // created. Keep every original if any destination changed in the meantime.
    if (!verify.empty()) {
      const auto before = tree_.stamp();
      const auto wanted = copies_;
      l.unlock();
      for (const auto& [name, providers] : verify) for (const auto& provider : providers) {
        if (stop) stop->check();
        auto data = provider->get(name, 0, UINT64_MAX, stop);
        openObject(view(keys_.obj), name, view(data));
      }
      l.lock();
      if (tree_.stamp() != before || wanted != copies_ || places_ != all || pendingCopies()) return false;
    }
    // First a part is only marked. It goes after two weeks, so a device that was away can still say it needs it.
    for (auto& p : free) if (!tree_.idle(p)) op({{"o", "idle"}, {"p", p}, {"t", tree_.tick().toJson()}}); if (!keep) for (auto& p : free) if (now_() - *tree_.idle(p) >= grace) drop.push_back(p); for (auto& p : drop) op({{"o", "drop"}, {"p", p}, {"t", tree_.tick().toJson()}}); said = commit();
    if (force || lists_ > SNAP_AFTER) { unsent_.clear(); json s = json::object(); for (auto& [d, n] : lastOf_) s[d] = n; auto t = json{{"v", 1}, {"snap", s}, {"ops", tree_.dump()}}.dump(-1, ' ', false, json::error_handler_t::replace); Bytes body = deflate(view(t)); if (body.size() <= MOST) { old.assign(seen_.begin(), seen_.end()); snap = make_('l'); box = seal(view(keys_.obj), snap, view(body)); store(snap, box); seen_.insert(snap); snap_ = lastOf_; } } }
  if (!snap.empty()) { for (auto& p : all) if (!p->reads) { p->put(snap, box, nullptr); Lock l(m_); at_[p->id][snap] = box.size(); } for (auto& n : old) { for (auto& p : all) { { Lock l(m_); if (!has(p->id, n)) continue; } if (p->remove(n, nullptr)) { Lock l(m_); at_[p->id].erase(n); } } local_->remove(n, nullptr); Lock l(m_); here_.erase(n); seen_.erase(n); } Lock l(m_); lists_ = seen_.size(); }
  // The list that says so goes first, so no other device looks for a part that is not there any more.
  if (!drop.empty() && !said.empty()) {
    Bytes b; { Lock l(m_); if (seen_.count(said)) b = local_->get(said, 0, UINT64_MAX, nullptr); }
    if (!b.empty()) for (auto& p : all) { { Lock l(m_); if (p->reads || has(p->id, said)) continue; } try { p->put(said, b, stop); Lock l(m_); at_[p->id][said] = b.size(); } catch (const Stopped&) { throw; } catch (const std::exception&) {} }
  }
  for (auto& n : drop) { for (auto& p : all) { { Lock l(m_); if (!has(p->id, n)) continue; } if (p->remove(n, nullptr)) { Lock l(m_); at_[p->id].erase(n); } } local_->remove(n, nullptr); Lock l(m_); here_.erase(n); }
  // A device that could not see a part at a place left it there when it gave it up.
  for (auto& p : all) if (!p->reads && !p->keepAll()) { std::vector<std::string> left; { Lock l(m_); for (auto& [n, z] : at_[p->id]) if (tree_.dropped(n)) left.push_back(n); } for (auto& n : left) if (p->remove(n, nullptr)) { Lock l(m_); at_[p->id].erase(n); } } return true;
}
std::vector<std::string> Vault::carryOn(const PlacePtr& from, const std::function<bool(const std::string&)>& kept, const Stop* stop) {
  std::lock_guard one(talk_); std::vector<std::string> theirs, stay; std::vector<PlacePtr> to; auto there = from->list(stop);
  // A part of our own that another device has just sent is named by a list that was read before.
  { Lock l(m_); for (auto& [n, z] : there) if (n[0] == 'p' && !tree_.knows(n) && !(kept && kept(n))) theirs.push_back(n); for (auto& p : places_) if (!p->extra && !p->reads && p->id != from->id) to.push_back(p); }
  if (theirs.empty()) return stay; std::map<std::string, std::map<std::string, uint64_t>> have; for (auto& p : to) try { have[p->id] = p->list(stop); } catch (const Stopped&) { throw; } catch (const std::exception&) {}
  for (auto& n : theirs) {
    int got = 0, want = std::max(1, std::min<int>(copies_, int(have.size()))); for (auto& [id, l] : have) got += l.count(n) > 0; Bytes b;
    for (auto& p : to) { if (got >= want) break; auto h = have.find(p->id); if (h == have.end() || h->second.count(n)) continue; if (stop) stop->check(); try { if (b.empty()) b = from->get(n, 0, UINT64_MAX, stop); p->put(n, b, stop); { Lock l(m_); at_[p->id][n] = b.size(); } got++; } catch (const Stopped&) { throw; } catch (const std::exception&) {} }
    if (!got) stay.push_back(n);
  }
  return stay;
}
void Vault::clearPlace(const PlacePtr& from, const std::vector<std::string>& shared, const Stop* stop) {
  std::lock_guard one(talk_); std::vector<std::string> mine; auto there = from->list(stop); { Lock l(m_); for (auto& [n, z] : there) if (n[0] == 'l' || (n[0] == 'p' && tree_.knows(n))) mine.push_back(n); } mine.insert(mine.end(), shared.begin(), shared.end());
  for (auto& n : mine) { if (stop) stop->check(); from->remove(n, stop); Lock l(m_); at_[from->id].erase(n); } from->finish(stop);
}
uint64_t Vault::makeRoom(uint64_t keep) { std::lock_guard one(talk_); Lock l(m_); uint64_t total = 0, freed = 0; std::vector<std::string> p; for (auto& n : here_) if (n[0] == 'p') { p.push_back(n); total += sizes_[n]; } int firm = 0; for (auto& x : places_) firm += !x->extra; for (auto& n : p) { if (total <= keep) break; int k = 0; for (auto& x : places_) k += !x->extra && has(x->id, n); if (k < std::max(1, std::min(copies_, firm))) continue; if (!local_->remove(n, nullptr)) continue; here_.erase(n); total -= sizes_[n]; freed += sizes_[n]; } return freed; }
// A prepared file can disappear from Sending before any destination has
// its content. Count missing regular copies and unpublished lists separately.
size_t Vault::pendingCopies() const {
  Lock l(m_);
  size_t pending = pack_ ? 1 : 0;
  if (!ops_.empty()) ++pending;
  int regular = 0;
  for (auto& p : places_) if (!p->extra && !p->reads) ++regular;
  const int required = std::max(1, std::min(copies_, regular));
  auto count = [&](const std::string& n) {
    int copies = 0;
    for (auto& p : places_) if (!p->extra && !p->reads && has(p->id, n)) ++copies;
    return copies;
  };
  for (auto& n : tree_.packs()) if (!tree_.idle(n) && count(n) < required) ++pending;
  for (auto& n : seen_) if (!covered(n) && here_.count(n) && count(n) < std::max(1, regular)) ++pending;
  return pending;
}
size_t Vault::waitingParts() const { Lock l(m_); size_t n = pack_ ? 1 : 0; for (auto& p : tree_.packs()) n += std::none_of(places_.begin(), places_.end(), [&](auto& x) { return has(x->id, p); }); return n; }
json Vault::usage(bool own) const { Lock l(m_); json o{{"places", json::object()}}; for (auto& p : places_) { uint64_t b = 0; size_t n = 0; auto i = at_.find(p->id); if (i != at_.end()) for (auto& [k, s] : i->second) if (!own || k[0] != 'p' || tree_.knows(k)) { b += s; n++; } o["places"][p->id] = {{"bytes", b}, {"parts", n}}; } uint64_t b = 0; for (auto& n : here_) { auto s = sizes_.find(n); b += s == sizes_.end() ? 0 : s->second; } o["here"] = {{"bytes", b}, {"parts", here_.size()}}; return o; }

/// Section 6: one file, locked with a key of its own that is only in the link, after the "#".
json Vault::share(const std::string& id, const std::string& page, const Stop* stop) {
  auto it = item(id); if (!it || it->folder) throw Fault("folder", "Pack a folder as a zip first, then share that."); if (it->size > MOST - 1000) throw Fault("large", "A shared file can have up to 64 MB. Export a larger one instead.");
  static const std::map<std::string, std::string> TYPES{{"pdf", "application/pdf"}, {"png", "image/png"}, {"jpg", "image/jpeg"}, {"jpeg", "image/jpeg"}, {"gif", "image/gif"}, {"webp", "image/webp"}, {"svg", "image/svg+xml"}, {"mp4", "video/mp4"}, {"mov", "video/quicktime"}, {"webm", "video/webm"}, {"mp3", "audio/mpeg"}, {"m4a", "audio/mp4"}, {"wav", "audio/wav"}, {"txt", "text/plain"}, {"md", "text/markdown"}, {"csv", "text/csv"}, {"json", "application/json"}, {"zip", "application/zip"}};
  auto dot = it->name.rfind('.'); auto ty = TYPES.find(dot == std::string::npos ? "" : lower(it->name.substr(dot + 1))); auto head = json{{"v", 1}, {"name", it->name}, {"type", ty == TYPES.end() ? "application/octet-stream" : ty->second}}.dump(); const uint8_t zero = 0; Bytes body = read(id, 0, UINT64_MAX, "", stop), key = random(32), box = sealWith(view(key), view(join({view(head), {&zero, 1}, view(body)}))); std::string name = newName('s'); std::exception_ptr last;
  for (auto& p : places()) try { json at = p->putShared(name, box, stop); if (at.is_null()) continue; auto w = at.at("where").dump(); return {{"id", name}, {"place", p->id}, {"link", at.value("page", page) + "#1." + b64(view(w)) + "." + name + "." + b64(view(key))}, {"name", it->name}, {"size", it->size}, {"item", id}}; } catch (const Stopped&) { throw; } catch (const std::exception&) { last = std::current_exception(); }
  if (last) std::rethrow_exception(last); throw Fault("place", "Connect GitHub or your own host first. A shared link needs one of them.");
}
}  // namespace ms
