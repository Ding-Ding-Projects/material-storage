#include "tree.h"
#include <algorithm>

namespace ms {
int later(const Time& a, const Time& b) { return a.ms != b.ms ? (a.ms > b.ms ? 1 : -1) : a.n != b.n ? (a.n > b.n ? 1 : -1) : a.dev < b.dev ? -1 : a.dev > b.dev ? 1 : 0; }
static bool readTime(const json& op, Time& t) { auto i = op.find("t"); if (i == op.end() || !i->is_array() || i->size() != 3 || !(*i)[0].is_number_integer() || !(*i)[1].is_number_integer() || !(*i)[2].is_string()) return false; t = {(*i)[0], (*i)[1], (*i)[2]}; return true; }
static std::string text(const json& o, const char* k) { auto i = o.find(k); return i != o.end() && i->is_string() ? i->get<std::string>() : std::string(); }
static int64_t number(const json& o, const char* k) { auto i = o.find(k); if (i == o.end() || !i->is_number()) return 0; return i->is_number_integer() ? i->get<int64_t>() : int64_t(i->get<double>()); }
static bool truth(const json* j) { return j && !(j->is_null() || (j->is_boolean() && !j->get<bool>()) || (j->is_number() && j->get<double>() == 0) || (j->is_string() && j->get_ref<const std::string&>().empty())); }

Time Tree::tick() { int64_t n = now_(); clock_ = n > clock_.ms ? Time{n, 0, dev_} : Time{clock_.ms, clock_.n + 1, dev_}; return clock_; }
const json* Tree::get(const std::string& id, const char* f) const { auto n = nodes_.find(id); if (n == nodes_.end()) return nullptr; auto i = n->second.f.find(f); return i == n->second.f.end() ? nullptr : &i->second.x; }

void Tree::unpack(const std::string& p) {
  auto i = packs_.find(p); if (i == packs_.end()) return;
  for (auto& [id, x] : i->second) if (auto c = chunks_.find(id); c != chunks_.end()) { std::erase_if(c->second, [&](auto& y) { return y.pack == p; }); if (c->second.empty()) chunks_.erase(c); }
  packs_.erase(i); idle_.erase(p); stamp_++;
}
void Tree::apply(const json& op) {
  static const std::set<std::string> FIELDS{"parent", "name", "kind", "trash", "star", "color", "note", "tags", "cur"};
  if (!op.is_object()) return; Time t; bool timed = readTime(op, t);
  if (op.contains("t") && !op["t"].is_null()) { if (!timed) return; if (later(t, clock_) > 0) clock_ = {t.ms, t.n, dev_}; }
  std::string o = text(op, "o"), n = text(op, "n"), p = text(op, "p");
  if (o == "set") { std::string f = text(op, "f"); if (!FIELDS.count(f) || !timed || n == ROOT || n.empty()) return; auto& at = nodes_[n].f; auto old = at.find(f); if (old == at.end() || later(t, old->second.t) > 0) at[f] = {op.value("x", json()), t}; }
  else if (o == "ver") { if (!timed || !op.contains("c") || !op["c"].is_array() || n.empty()) return; Version v; v.id = text(op, "id"); v.size = uint64_t(std::max<int64_t>(0, number(op, "size"))); v.mtime = number(op, "mtime"); v.cs = uint64_t(std::max<int64_t>(0, number(op, "cs"))); v.t = t; for (auto& c : op["c"]) v.c.push_back(c.is_string() ? c.get<std::string>() : ""); nodes_[n].vers[v.id] = std::move(v); }
  else if (o == "pack") { if (packs_.count(p) || !op.contains("c") || !op["c"].is_array()) return; auto& l = packs_[p]; for (auto& c : op["c"]) if (c.is_array() && c.size() >= 5 && c[0].is_string()) { Piece x{p, c[1], c[2], c[3], c[4].is_number() ? c[4].get<int>() != 0 : false}; l.emplace_back(c[0].get<std::string>(), x); chunks_[l.back().first].push_back(x); } }
  else if (o == "idle") { auto i = idle_.find(p); if (i == idle_.end() || later(t, i->second) > 0) idle_[p] = t; /* the newest one counts, in whatever order they come */ } else if (o == "drop") gone_[p] = t; else if (o == "forget") dead_[n] = t; else return;  // from a newer version: not understood here
  stamp_++;
  // Content and version changes do not affect the directory layout.
  if (o == "forget" || (o == "set" && (op["f"] == "kind" || op["f"] == "parent" || op["f"] == "name" || op["f"] == "trash")))
    sight_.reset();
}

// Appending a new file with a fresh timestamp and an unused name cannot
// change any existing paths. Merges, folder moves and collisions still rebuild.
void Tree::insertLocal(const std::string& id, const std::string& parent, const std::string& name, bool folder, json& ops) {
  auto folded = lower(nfc(name));
  auto prior = std::move(sight_);
  auto field = [&](const char* f, const std::string& value) {
    json record{{"o", "set"}, {"n", id}, {"f", f}, {"x", value}, {"t", tick().toJson()}};
    apply(record);
    ops.push_back(std::move(record));
  };
  field("kind", folder ? "folder" : "file");
  field("name", name);
  if (parent != ROOT) field("parent", parent);
  if (!prior || folder || prior->byName[parent].count(folded)) return;
  prior->byName[parent][folded] = id;
  prior->names[id] = name;
  prior->parent[id] = parent;
  prior->kids[parent].push_back(id);
  sight_ = std::move(prior);
}

const Tree::Sight& Tree::see() const {
  if (sight_) return *sight_;
  auto s = std::make_unique<Sight>(); s->kids[ROOT]; std::vector<std::string> ids; std::set<std::string> alive;
  for (auto& [id, n] : nodes_) if (!dead_.count(id) && truth(get(id, "kind")) && get(id, "name") && get(id, "name")->is_string()) { ids.push_back(id); alive.insert(id); }
  auto isFolder = [&](const std::string& id) { auto k = get(id, "kind"); return k && *k == "folder"; };
  for (auto& id : ids) { auto p = get(id, "parent"); std::string v = p && p->is_string() ? p->get<std::string>() : ""; s->parent[id] = v != id && alive.count(v) && isFolder(v) ? v : ROOT; }
  // Folders that moved into each other on two devices: smallest id first, so every device opens the loop at the same place.
  std::set<std::string> fine;
  for (auto& id : ids) { std::set<std::string> path; std::string at = id; while (at != ROOT && !path.count(at) && !fine.count(at)) { path.insert(at); at = s->parent[at]; } if (at != ROOT && !fine.count(at)) { std::string least = at; for (std::string x = s->parent[at]; x != at; x = s->parent[x]) least = std::min(least, x); s->parent[least] = ROOT; } fine.insert(path.begin(), path.end()); }
  for (auto& id : ids) s->kids[s->parent[id]].push_back(id);
  for (auto& [dir, list] : s->kids) {
    (void)dir; std::sort(list.begin(), list.end(), [&](auto& a, auto& b) { int c = later(nodes_.at(a).f.at("name").t, nodes_.at(b).f.at("name").t); return c ? c < 0 : a < b; });
    std::set<std::string> used, taken; for (auto& id : list) used.insert(lower(get(id, "name")->get<std::string>()));
    for (auto& id : list) {
      std::string n = get(id, "name")->get<std::string>();
      if (taken.count(lower(n))) { size_t dot = isFolder(id) ? std::string::npos : n.rfind('.'); if (dot == 0) dot = std::string::npos; std::string a = n.substr(0, dot), b = dot == std::string::npos ? "" : n.substr(dot); for (int i = 2;; i++) { n = a + " (" + std::to_string(i) + ")" + b; if (!used.count(lower(n))) break; } used.insert(lower(n)); }
      taken.insert(lower(n)); s->names[id] = n;
      auto& found = s->byName[dir][lower(nfc(n))];
      if (found.empty()) found = id; else found = ROOT; // ambiguous normalization needs the original search
    }
  }
  sight_ = std::move(s); return *sight_;
}
std::optional<Item> Tree::item(const std::string& id) const {
  if (id == ROOT) { Item r; r.id = ROOT; r.folder = true; return r; }
  auto& v = see(); auto nm = v.names.find(id); if (nm == v.names.end()) return {};
  auto& n = nodes_.at(id); Item r; r.id = id; r.name = nm->second; r.parent = v.parent.at(id); r.folder = *get(id, "kind") == "folder"; r.trash = truth(get(id, "trash")); r.star = truth(get(id, "star")); if (auto c = get(id, "color"); c && c->is_string()) r.color = *c; if (auto c = get(id, "note"); c && c->is_string()) r.note = *c; if (auto c = get(id, "tags"); c && c->is_array()) r.tags = *c; r.versions = n.vers.size(); r.mtime = n.f.at("name").t.ms;
  if (auto c = version(id)) { r.size = c->size; r.mtime = c->mtime ? c->mtime : r.mtime; r.version = c->id; } return r;
}
std::vector<Version> Tree::versions(const std::string& id) const { std::vector<Version> o; auto n = nodes_.find(id); if (n == nodes_.end()) return o; for (auto& [k, v] : n->second.vers) o.push_back(v); std::sort(o.begin(), o.end(), [](auto& a, auto& b) { return later(a.t, b.t) > 0; }); return o; }
std::optional<Version> Tree::version(const std::string& id, const std::string& ver) const {
  auto n = nodes_.find(id); if (n == nodes_.end() || n->second.vers.empty()) return {}; auto& vs = n->second.vers;
  if (!ver.empty()) { auto i = vs.find(ver); if (i == vs.end()) return {}; return i->second; }
  auto cur = get(id, "cur"); if (cur && cur->is_string()) { auto i = vs.find(cur->get<std::string>()); if (i != vs.end()) return i->second; }
  return std::max_element(vs.begin(), vs.end(), [](auto& a, auto& b) { return later(a.second.t, b.second.t) < 0; })->second;
}
std::vector<std::string> Tree::kids(const std::string& id) const { auto& k = see().kids; auto i = k.find(id); return i == k.end() ? std::vector<std::string>{} : i->second; }
std::vector<std::string> Tree::under(const std::string& id) const { std::vector<std::string> o, w{id}; while (!w.empty()) { auto x = w.back(); w.pop_back(); for (auto& k : kids(x)) { o.push_back(k); w.push_back(k); } } return o; }
std::vector<std::string> Tree::all() const { std::vector<std::string> o; for (auto& [k, v] : see().names) o.push_back(k); return o; }
std::string Tree::parentOf(const std::string& id) const { auto& p = see().parent; auto i = p.find(id); return i == p.end() ? "" : i->second; }
bool Tree::inTrash(const std::string& id) const { for (std::string at = id; !at.empty() && at != ROOT; at = parentOf(at)) if (truth(get(at, "trash"))) return true; return false; }
std::string Tree::find(const std::string& parent, const std::string& name) const { auto low = lower(nfc(name));
  const auto& index = see().byName;
  auto folder = index.find(parent);
  if (folder == index.end()) return "";
  auto found = folder->second.find(low);
  if (found == folder->second.end()) return "";
  if (found->second != ROOT) return truth(get(found->second, "trash")) ? "" : found->second;
  std::string near; for (auto& k : kids(parent)) { if (truth(get(k, "trash"))) continue; auto& n = see().names.at(k); if (n == name) return k; if (near.empty() && lower(nfc(n)) == low) near = k; } return near; }
std::vector<Piece> Tree::where(const std::string& c) const { std::vector<Piece> o; auto i = chunks_.find(c); if (i != chunks_.end()) for (auto& p : i->second) if (!gone_.count(p.pack)) o.push_back(p); return o; }
std::optional<int64_t> Tree::idle(const std::string& p) const { auto i = idle_.find(p); if (i == idle_.end()) return {}; return i->second.ms; }
std::vector<std::string> Tree::packs() const { std::vector<std::string> o; for (auto& [p, c] : packs_) if (!gone_.count(p)) o.push_back(p); return o; }
const std::vector<std::pair<std::string, Piece>>& Tree::inside(const std::string& p) const { static const std::vector<std::pair<std::string, Piece>> none; auto i = packs_.find(p); return i == packs_.end() ? none : i->second; }
std::set<std::string> Tree::needed() const { std::set<std::string> o; for (auto& [id, n] : nodes_) if (!dead_.count(id)) for (auto& [k, v] : n.vers) o.insert(v.c.begin(), v.c.end()); return o; }
json Tree::dump() const {
  json o = json::array();
  for (auto& [p, l] : packs_) if (!gone_.count(p)) { json c = json::array(); for (auto& [id, x] : l) c.push_back({id, x.at, x.length, x.plain, x.squeezed ? 1 : 0}); o.push_back({{"o", "pack"}, {"p", p}, {"c", c}}); }
  for (auto& [p, t] : idle_) if (!gone_.count(p)) o.push_back({{"o", "idle"}, {"p", p}, {"t", t.toJson()}});
  for (auto& [p, t] : gone_) o.push_back({{"o", "drop"}, {"p", p}, {"t", t.toJson()}});
  for (auto& [n, t] : dead_) o.push_back({{"o", "forget"}, {"n", n}, {"t", t.toJson()}});
  for (auto& [n, x] : nodes_) if (!dead_.count(n)) { for (auto& [f, v] : x.f) o.push_back({{"o", "set"}, {"n", n}, {"f", f}, {"x", v.x}, {"t", v.t.toJson()}}); for (auto& [k, v] : x.vers) o.push_back({{"o", "ver"}, {"n", n}, {"id", v.id}, {"size", v.size}, {"mtime", v.mtime}, {"cs", v.cs}, {"c", v.c}, {"t", v.t.toJson()}}); }
  return o;
}
Time Tree::born(const std::string& id) const { auto n = nodes_.find(id); if (n == nodes_.end()) return {}; auto k = n->second.f.find("kind"); return k == n->second.f.end() ? Time{} : k->second.t; }
}  // namespace ms
