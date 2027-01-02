#include "mirror.h"
#include <algorithm>
#include <regex>

namespace ms {
static const std::string ROOT = Tree::ROOT, ASIDE = ".~moving ";
static std::string join(const std::string& a, const std::string& b) { return a.empty() ? b : a + "/" + b; }
static std::pair<std::string, std::string> cutExt(const std::string& n) { auto d = n.rfind('.'); if (d == std::string::npos || d == 0) return {n, ""}; return {n.substr(0, d), n.substr(d)}; }

/// Two devices can put two folders into each other at once. The vault has decided then, and this disk follows.
static void put(Vault& v, const std::string& id, const std::string& parent) { try { v.move(id, parent, true); } catch (const Fault& f) { if (f.code != "loop") throw; } }
struct Mirror::Work { PassResult r; bool all = true; std::set<uint64_t> here; std::vector<std::string> missing; std::set<std::string> leave; };

std::string Mirror::legal(const std::string& name) {
  std::string s; for (unsigned char c : name) s += c < 32 || std::strchr("<>:\"|?*\\/", char(c)) ? '_' : char(c); while (!s.empty() && (s.back() == '.' || s.back() == ' ')) s.pop_back(); if (s.empty()) s = "_";
  static const std::regex reserved("(con|prn|aux|nul|com[0-9]|lpt[0-9])(\\..*)?", std::regex::icase); if (std::regex_match(s, reserved)) s = "_" + s; return s;
}
static bool fits(const std::string& pattern, const std::string& name) {  // * and ?, or /a regular expression/
  if (pattern.size() > 2 && pattern[0] == '/' && pattern.back() == '/') try { return std::regex_search(name, std::regex(pattern.substr(1, pattern.size() - 2), std::regex::icase)); } catch (const std::regex_error&) { return false; }
  std::string p = lower(pattern), n = lower(name); size_t i = 0, k = 0, star = std::string::npos, from = 0; while (k < n.size()) { if (i < p.size() && (p[i] == '?' || p[i] == n[k])) { i++; k++; } else if (i < p.size() && p[i] == '*') { star = i++; from = k; } else if (star != std::string::npos) { i = star + 1; k = ++from; } else return false; } while (i < p.size() && p[i] == '*') i++; return i == p.size();
}
static bool junk(const std::string& n) { auto l = lower(n); return l == "desktop.ini" || l == "thumbs.db" || l == ".ds_store"; }
bool Mirror::leftOut(const std::string& n) const { if (junk(n)) return true; for (auto p : {"~$*", "*.tmp", "~*.tmp", ".~*", "*.part", "*.crdownload", "*.partial"}) if (fits(p, n)) return true; for (auto& p : rules.leaveOut) if (fits(p, n)) return true; return false; }
std::string Mirror::pathOf(const std::string& id) const { std::string p; for (std::string at = id; at != ROOT;) { auto r = n_.byId(at); if (!r) return ""; p = p.empty() ? r->local : r->local + "/" + p; at = r->parent; } return p; }
std::string Mirror::idAt(const std::string& path) const { std::string at = ROOT; for (size_t i = 0; i < path.size();) { size_t e = path.find('/', i); if (e == std::string::npos) e = path.size(); std::string n = lower(path.substr(i, e - i)), next; for (auto& k : n_.kids(at)) if (lower(k.local) == n) next = k.id; if (next.empty()) return ""; at = next; i = e + 1; } return at; }
bool Mirror::hidden(const std::string& id) const { if (rules.hidden.empty()) return false; return v_.look([&](auto& t) { for (std::string at = id; !at.empty() && at != ROOT; at = t.parentOf(at)) if (rules.hidden.count(at)) return true; return false; }); }
bool Mirror::goneFromVault(const std::string& id) const { return v_.look([&](auto& t) { return !t.item(id) || t.inTrash(id); }); }
void Mirror::dropTree(const std::string& id) { for (auto& k : n_.kids(id)) dropTree(k.id); n_.drop(id); }
std::string Mirror::freeName(const std::string& dir, const std::string& parent, const std::string& want, const std::string& self) {
  std::set<std::string> used; for (auto& k : n_.kids(parent)) if (k.id != self) used.insert(lower(k.local)); auto free = [&](const std::string& n) { if (used.count(lower(n))) return false; auto e = d_.look(join(dir, n)); if (!e) return true; auto r = n_.byFile(e->file); return r && r->id == self; };
  if (free(want)) return want; auto [a, b] = cutExt(want); for (int i = 2;; i++) { auto n = a + " (" + std::to_string(i) + ")" + b; if (free(n)) return n; }
}

// ---- From the disk into the vault ----
void Mirror::look(const std::string& dir, const std::string& id, Work& w) {
  std::vector<Entry> list; try { list = d_.list(dir); } catch (const Fault& f) { if (f.code == "root") throw; w.leave.insert(id); w.r.again = true; return; }  // a folder that cannot be read is not an empty one
  for (auto& e : list) {
    if (examined) examined();
    bool aside = e.name.rfind(ASIDE, 0) == 0; if (e.skip || (!aside && leftOut(e.name))) continue; std::string path = join(dir, e.name); auto r = e.file ? n_.byFile(e.file) : std::nullopt; if (r && r->folder != e.folder) r.reset(); if (e.file && !w.here.insert(e.file).second) continue;
    try {
      if (!r) { takeIn(dir, id, e, w); continue; }
      if (r->held) { r->held = false; n_.put(*r); }
      if (aside) { if (r->parent != id || r->local != e.name || !r->name.empty()) { r->parent = id; r->local = e.name; r->name.clear(); n_.put(*r); } }  // the power went while two names changed over
      else if (r->parent != id || r->local != e.name) {  // moved or renamed here
        auto it = v_.item(r->id); std::string name = nfc(e.name); bool renamed = r->local != e.name;
        if (it && !goneFromVault(r->id)) { if (renamed && it->name != name) { auto t = nameTrouble(name); if (!t.empty()) throw Fault("name", t); v_.rename(r->id, name, true); } if (r->parent != id && it->parent != id) put(v_, r->id, id); w.r.moved++; note("moved", path, r->id); }
        r->parent = id; r->local = e.name; if (renamed) r->name = v_.item(r->id) ? v_.item(r->id)->name : name; n_.put(*r);
      }
      if (e.folder) { if (w.all) look(path, r->id, w); }
      else if (e.size != r->size || e.stamp != r->stamp || (!r->pending && !e.inSync)) changedHere(path, *r, e, w);
    } catch (const Fault& f) { if (f.code == "stopped" || f.code == "root" || f.code == "full") throw; w.r.later.emplace_back(path, f.what()); if (r) w.leave.insert(r->id); if (f.again) w.r.again = true; }
  }
  for (auto& k : n_.kids(id)) if (!w.here.count(k.file)) w.missing.push_back(k.id);
}
static Vault::Ready readied(const std::optional<Vault::Ready>& r) { if (!r) throw Fault("waiting", "This one is being read.", false); return *r; }

void Mirror::takeIn(const std::string& dir, const std::string& parent, const Entry& e, Work& w) {
  bool aside = e.name.rfind(ASIDE, 0) == 0; std::string path = join(dir, e.name), name = nfc(aside ? "Recovered " + e.name.substr(ASIDE.size()) : e.name); Seen seen{e.size, e.stamp};
  if (e.ours) if (auto i = d_.identity(path)) {  // back from the recycle bin, or the notebook is older than the disk
    auto it = v_.item(i->id); auto other = n_.byId(i->id); bool twice = other && other->file != e.file && (w.here.count(other->file) || d_.where(other->file));
    if (it && it->folder == e.folder && !twice && !hidden(i->id)) {
      if (goneFromVault(i->id)) { std::vector<std::string> up; v_.look([&](auto& t) { for (std::string at = i->id; at != ROOT && !at.empty(); at = t.parentOf(at)) if (t.item(at) && t.item(at)->trash) up.push_back(at); return 0; }); v_.trash(up, false, true); }
      Row r; r.id = i->id; r.parent = parent; r.local = e.name; r.name = aside ? "" : legal(it->name) == e.name ? it->name : name; r.folder = e.folder; r.file = e.file; r.version = i->version; r.size = e.size; r.stamp = e.inSync ? e.stamp : e.stamp - 1; r.pending = !e.folder && !e.inSync; n_.put(r);
      if (e.folder) look(path, r.id, w); else if (!e.inSync) changedHere(path, r, e, w); return;
    }
  }
  if (auto t = nameTrouble(name); !t.empty()) throw Fault("name", t);
  Row r; r.parent = parent; r.local = e.name; r.name = name; r.folder = e.folder; r.file = e.file;
  // Many programs save by writing a new file and giving it the old name. That is the same file with a new version.
  for (auto& k : n_.matching(parent, e.name)) if (k.folder == e.folder && k.file != e.file && !w.here.count(k.file)) { auto at = d_.where(k.file); if (at && !leftOut(at->substr(at->rfind('/') == std::string::npos ? 0 : at->rfind('/') + 1))) continue; if (goneFromVault(k.id)) continue; k.file = e.file; k.local = e.name; k.held = false; if (e.folder) { n_.put(k); d_.adopt(path, {k.id, ""}, seen, true); look(path, k.id, w); } else { k.stamp = e.stamp - 1; k.pending = false; n_.put(k); changedHere(path, k, e, w); } return; }
  auto have = v_.look([&](auto& t) { return t.find(parent, name); }); bool known = !have.empty() && (n_.byId(have) || hidden(have)); auto it = have.empty() ? std::nullopt : v_.item(have);
  if (e.folder) {
    r.id = it && it->folder && !known ? have : v_.folder(parent, name, true); r.name = v_.item(r.id)->name; auto n = d_.adopt(path, {r.id, ""}, seen, true); r.file = n.file; r.stamp = n.stamp; n_.put(r); if (w.r.kept == 0) note("folder", path, r.id); look(path, r.id, w); return;
  }
  Source s = d_.open(path, seen);
  if (it && !it->folder && !known) {
    if (v_.sameContent(have, it->version, s)) { r.id = have; r.name = it->name; r.version = it->version; r.size = e.size; r.stamp = e.stamp; r.pending = true; n_.put(r); auto n = d_.adopt(path, {r.id, r.version}, seen, false); r.stamp = n.stamp; r.file = n.file; n_.put(r); return; }
    std::string free = freeName(dir, parent, cutExt(e.name).first + " (" + legal(rules.device) + ")" + cutExt(e.name).second, ""); s = {}; d_.move(path, join(dir, free)); path = join(dir, free); r.local = free; r.name = name = nfc(free); w.r.kept++; s = d_.open(path, seen);
  }
  auto ready = readied(prepare ? prepare(path, e, s) : v_.prepare(s)); s = {}; r.id = v_.addReady(parent, name, ready, e.mtime, true); auto now = *v_.item(r.id); r.name = now.name; r.version = now.version; r.size = e.size; r.stamp = e.stamp; r.pending = true; n_.put(r);
  try { auto n = d_.adopt(path, {r.id, r.version}, seen, false); r.stamp = n.stamp; r.file = n.file; n_.put(r); } catch (const Fault&) { r.stamp--; n_.put(r); w.r.again = true; } w.r.up++; note("up", path, r.id);
}
void Mirror::changedHere(const std::string& path, Row r, const Entry& e, Work& w) {
  Seen seen{e.size, e.stamp}; auto it = v_.item(r.id);
  if (e.inSync || e.online) if (auto i = d_.identity(path); i && i->id == r.id) {
    // Windows leaves a file in step when only its date changes. The date goes up all the same.
    if (e.inSync && it && it->version == i->version && std::abs(e.mtime - it->mtime) >= 2000 && !goneFromVault(r.id)) if (auto x = v_.look([&](auto& tr) { return tr.version(r.id); })) { r.version = v_.writeReady(r.id, {x->size, x->cs, json(x->c)}, e.mtime, true); r.pending = !e.online; n_.put(r); auto n = d_.adopt(path, {r.id, r.version}, seen, e.online); r.size = e.size; r.stamp = n.stamp; r.file = n.file; n_.put(r); return; }
    r.version = i->version; r.size = e.size; r.stamp = e.stamp; r.pending = false; if (!e.inSync) { auto n = d_.adopt(path, *i, seen, true); r.stamp = n.stamp; r.file = n.file; } n_.put(r); return; }  // only its date, or our own doing before a power cut
  Source s = d_.open(path, seen);
  // The same bytes with another date: the date goes up too, as a version that shares every part with the one before.
  if (it && v_.sameContent(r.id, it->version, s)) { s = {}; std::string at = it->version; if (std::abs(e.mtime - it->mtime) >= 2000) if (auto x = v_.look([&](auto& tr) { return tr.version(r.id); })) at = v_.writeReady(r.id, {x->size, x->cs, json(x->c)}, e.mtime, true); r.version = at; r.size = e.size; r.pending = true; auto n = d_.adopt(path, {r.id, r.version}, seen, false); r.stamp = n.stamp; r.file = n.file; n_.put(r); return; }
  auto ready = readied(prepare ? prepare(path, e, s) : v_.prepare(s)); s = {};
  if (!it) { n_.drop(r.id); w.r.again = true; return; }  // gone for good elsewhere, changed here: it comes in as new
  if (goneFromVault(r.id)) { std::vector<std::string> up; v_.look([&](auto& t) { for (std::string at = r.id; at != ROOT && !at.empty(); at = t.parentOf(at)) if (t.item(at)->trash) up.push_back(at); return 0; }); v_.trash(up, false, true); }
  if (it->version != r.version) { keepBoth(path, r, e, ready, w); return; }
  r.version = v_.writeReady(r.id, ready, e.mtime, true); r.pending = true; n_.put(r);  // first noted, so a change that comes now is not taken for someone else's
  auto n = d_.adopt(path, {r.id, r.version}, seen, false); r.size = e.size; r.stamp = n.stamp; r.file = n.file; n_.put(r); w.r.up++; note("up", path, r.id);
}
/// The content from here gets a name of its own beside the other one. Nobody has to choose at once.
void Mirror::keepBoth(const std::string& path, const Row& r, const Entry& e, const Vault::Ready& ready, Work& w) {
  auto slash = path.rfind('/'); std::string dir = slash == std::string::npos ? "" : path.substr(0, slash), parent = r.parent; auto [a, b] = cutExt(r.local); std::string free = freeName(dir, parent, a + " (" + legal(rules.device) + ")" + b, "");
  Row c; c.id = v_.addReady(parent, nfc(free), ready, e.mtime, true); auto now = *v_.item(c.id); c.parent = parent; c.local = free; c.name = now.name; c.version = now.version; c.size = e.size; c.stamp = e.stamp; c.file = e.file; c.pending = true;
  d_.move(path, join(dir, free)); n_.drop(r.id); n_.put(c); auto n = d_.adopt(join(dir, free), {c.id, c.version}, {e.size, e.stamp}, false); c.stamp = n.stamp; c.file = n.file; n_.put(c);
  json q = n_.value("two"); if (!q.is_array()) q = json::array(); q.push_back({{"id", r.id}, {"copy", c.id}, {"name", r.name}, {"mine", e.mtime}, {"at", nowMs()}}); n_.value("two", q); w.r.kept++; note("two", join(dir, free), c.id);
}

/// Someone else changed a file while we did, and ours was the newer one. Theirs gets a name of its own.
void Mirror::clashes() {
  for (auto& c : v_.clashes()) { auto it = v_.item(c.id); auto x = v_.look([&](auto& t) { return t.version(c.id, c.version); }); if (!it || !x || goneFromVault(c.id)) continue; std::string who = legal(rules.nameOf ? rules.nameOf(c.dev) : c.dev); auto [a, b] = cutExt(it->name); std::string name = a + " (" + who + ")" + b; for (int i = 2; v_.look([&](auto& t) { return !t.find(it->parent, name).empty(); }); i++) name = a + " (" + who + " " + std::to_string(i) + ")" + b;
    std::string copy = v_.addReady(it->parent, name, {x->size, x->cs, json(x->c)}, x->mtime, true); json q = n_.value("two"); if (!q.is_array()) q = json::array(); q.push_back({{"id", c.id}, {"copy", copy}, {"name", it->name}, {"theirs", true}, {"who", who}, {"mine", it->mtime}, {"other", x->mtime}, {"at", nowMs()}}); n_.value("two", q); note("two", name, copy); }
}

/// What is no longer where it was: moved somewhere else, or deleted here.
void Mirror::vanished(Work& w) {
  std::vector<Row> gone; std::vector<std::string> todo = w.missing; std::set<std::string> done;
  for (size_t i = 0; i < todo.size(); i++) {
    if (!done.insert(todo[i]).second) continue; auto r = n_.byId(todo[i]); if (!r || w.here.count(r->file)) continue; bool out = false; for (std::string at = r->parent; at != ROOT; ) { if (w.leave.count(at)) out = true; auto p = n_.byId(at); if (!p) break; at = p->parent; } if (out || w.leave.count(ROOT) || w.leave.count(r->id)) continue;
    if (auto at = d_.where(r->file)) {  // only this look has not been there
      auto slash = at->rfind('/'); std::string dir = slash == std::string::npos ? "" : at->substr(0, slash), name = slash == std::string::npos ? *at : at->substr(slash + 1), pid = idAt(dir);
      if (name.rfind(ASIDE, 0) == 0) continue; if (leftOut(name)) { gone.push_back(*r); continue; } if (pid.empty() || (r->parent == pid && r->local == name)) { w.r.again = true; continue; } w.here.insert(r->file); std::string clean = nfc(name);
      if (!goneFromVault(r->id)) { if (r->local != name) v_.rename(r->id, clean, true); if (r->parent != pid) put(v_, r->id, pid); w.r.moved++; } r->parent = pid; if (r->local != name) r->name = clean; r->local = name; n_.put(*r); continue;
    }
    if (r->folder) for (auto& k : n_.kids(r->id)) todo.push_back(k.id); gone.push_back(*r);  // what was in it may have moved out before
  }
  if (gone.empty()) return; size_t files = 0; std::vector<Row> real; for (auto& r : gone) { if (hidden(r.id) || goneFromVault(r.id)) { if (!r.folder || n_.kids(r.id).empty()) n_.drop(r.id); continue; } real.push_back(r); files += !r.folder; }
  json ok = n_.value("vanished-ok"); bool said = ok.is_boolean() && ok.get<bool>();
  if (files >= rules.manyFiles && !said) { size_t before = 0; json ids = json::array(); for (auto& r : real) { if (r.held) before++; else { r.held = true; n_.put(r); } ids.push_back(r.id); } auto at = v_.item(real[0].id); n_.value("vanished", {{"ids", ids}, {"count", files}, {"name", at ? at->name : ""}, {"at", nowMs()}}); if (before != real.size()) note("vanished", real[0].local, real[0].id); return; }
  if (said) { n_.value("vanished-ok", nullptr); } n_.value("vanished", nullptr);
  // A folder goes to the bin whole only when nothing in it is news to this computer. Otherwise only what was here goes.
  std::set<std::string> ids; for (auto& r : real) ids.insert(r.id); std::vector<std::string> bin;
  std::function<bool(const Row&)> clean = [&](const Row& r) { auto it = v_.item(r.id); if (!r.folder) return it && it->version == r.version; auto kids = v_.look([&](auto& t) { std::vector<std::string> o; for (auto& k : t.kids(r.id)) if (!t.item(k)->trash) o.push_back(k); return o; }); for (auto& k : kids) { auto x = n_.byId(k); if (!x || !ids.count(k) || !clean(*x)) return false; } return true; };
  std::function<void(const Row&)> take = [&](const Row& r) { if (clean(r)) { bin.push_back(r.id); w.r.binned++; note("bin", pathOf(r.id), r.id); dropTree(r.id); return; } if (r.folder) for (auto& k : n_.kids(r.id)) if (ids.count(k.id)) take(k); n_.drop(r.id); };  // with news: it comes back by itself
  for (auto& r : real) if (!ids.count(r.parent) && n_.byId(r.id)) take(r); if (!bin.empty()) v_.trash(bin, true, true);
}

// ---- From the vault onto the disk ----
void Mirror::bringDown(Work& w) {
  std::function<void(const std::string&, const std::string&)> go = [&](const std::string& id, const std::string& dir) {
    auto kids = v_.look([&](auto& t) { std::vector<Item> o; for (auto& k : t.kids(id)) { auto i = t.item(k); if (i && !i->trash) o.push_back(*i); } return o; });
    // Two things with one name, made on two devices. The older one keeps it, and every device decides the same.
    { std::map<std::string, std::vector<Item*>> same; for (auto& it : kids) same[lower(legal(it.name))].push_back(&it); for (auto& [n, l] : same) { if (l.size() < 2) continue; std::sort(l.begin(), l.end(), [&](Item* a, Item* b) { return v_.look([&](auto& t) { return later(t.born(a->id), t.born(b->id)); }) < 0; });
        for (size_t i = 1; i < l.size(); i++) { auto [a, b] = l[i]->folder ? std::pair{l[i]->name, std::string()} : cutExt(l[i]->name); for (int k = 2;; k++) { std::string name = a + " (" + std::to_string(k) + ")" + b; if (same.count(lower(legal(name)))) continue; auto taken = std::any_of(kids.begin(), kids.end(), [&](Item& o) { return lower(legal(o.name)) == lower(legal(name)); }); if (taken) continue; v_.rename(l[i]->id, name, true); l[i]->name = name; break; } } } }
    for (auto& it : kids) {
      if (rules.hidden.count(it.id) || w.leave.count(it.id)) continue; auto r = n_.byId(it.id); if (r && r->held) continue; std::string want = legal(it.name);
      try {
        // Someone who still has this name but is about to get another one steps aside first.
        for (auto& k : n_.kids(id)) if (k.id != it.id && lower(k.local) == lower(want) && !k.held && !w.leave.count(k.id)) { auto x = v_.item(k.id); if (x && !goneFromVault(k.id) && (x->parent != id || lower(legal(x->name)) != lower(k.local))) { std::string aside = ASIDE + k.id; d_.move(join(dir, k.local), join(dir, aside)); k.local = aside; k.name = ""; n_.put(k); } }
        if (!r) {
          std::string local = freeName(dir, id, want, ""); if (local != want) if (auto e = d_.look(join(dir, want)); e && !n_.byFile(e->file)) { w.r.again = true; continue; }  // something new is there: it is taken in first
          Entry e = it.folder ? d_.makeFolder(join(dir, local), {it.id, ""}) : d_.makeFile(join(dir, local), {it.id, it.version}, it.size, it.mtime); Row n; n.id = it.id; n.parent = id; n.local = local; n.name = it.name; n.folder = it.folder; n.version = it.version; n.size = it.size; n.file = e.file; n.stamp = e.stamp; n_.put(n); r = n; w.r.down++; if (!it.folder) note("down", join(dir, local), it.id);
        } else if (r->parent != id || r->name != it.name || (r->local != want && freeName(dir, id, want, it.id) == want)) {
          std::string from = pathOf(it.id), local = freeName(dir, id, want, it.id), to = join(dir, local); if (from != to) { d_.move(from, to); w.r.moved++; } r->parent = id; r->local = local; r->name = it.name; n_.put(*r);
        }
        std::string path = join(dir, r->local);
        if (!it.folder && r->version != it.version) {
          auto e = d_.look(path); if (!e || e->size != r->size || e->stamp != r->stamp || (!r->pending && !e->inSync)) { w.r.again = true; continue; } bool had = !e->online;
          auto n = d_.update(path, {it.id, it.version}, it.size, it.mtime, {r->size, r->stamp}); r->version = it.version; r->size = it.size; r->stamp = n.stamp; r->file = n.file; r->pending = false; n_.put(*r); w.r.down++; note(had ? "again" : "down", path, it.id);
        }
        if (it.folder) go(it.id, path);
      } catch (const Fault& f) { if (f.code == "stopped" || f.code == "root" || f.code == "full") throw; w.r.later.emplace_back(join(dir, want), f.what()); w.r.again = w.r.again || f.again; }
    }
  };
  go(ROOT, "");
  // What the vault no longer has, or what is not wanted on this computer. Only what is unchanged here goes.
  std::function<void(const std::string&, bool)> sweep = [&](const std::string& id, bool leaving) {
    for (auto& k : n_.kids(id)) {
      if (k.held || w.leave.count(k.id)) continue; bool go2 = leaving || rules.hidden.count(k.id) || goneFromVault(k.id); if (k.folder) sweep(k.id, go2); if (!go2) continue; std::string path = pathOf(k.id);
      try {
        auto e = d_.look(path); if (!e || e->file != k.file) { if (!k.folder || n_.kids(k.id).empty()) n_.drop(k.id); continue; }
        if (!k.folder) { if (k.pending && (leaving || !goneFromVault(k.id))) { w.r.again = true; continue; } if (e->size != k.size || e->stamp != k.stamp || (!k.pending && !e->inSync)) { w.r.again = true; continue; } d_.removeFile(path, {k.size, k.stamp}); n_.drop(k.id); w.r.down++; note("gone", path, k.id); }
        else if (n_.kids(k.id).empty()) { for (auto& x : d_.list(path)) if (junk(x.name)) d_.removeFile(join(path, x.name), {x.size, x.stamp}); if (d_.removeFolder(path)) { n_.drop(k.id); w.r.down++; } else { n_.drop(k.id); w.r.again = !leaving && !hidden(k.id); } }
      } catch (const Fault& f) { if (f.code == "stopped" || f.code == "root" || f.code == "full") throw; w.r.later.emplace_back(path, f.what()); w.r.again = w.r.again || f.again; }
    }
  };
  sweep(ROOT, false);
}

PassResult Mirror::pass(const std::set<std::string>* dirs) {
  d_.ready(); Work w; w.all = !dirs; n_.begin();
  try {
    if (!dirs) look("", ROOT, w); else for (auto& p : *dirs) { std::string id = p.empty() ? ROOT : idAt(p); if (!id.empty()) look(p, id, w); }
    vanished(w); clashes(); v_.done();  // the vault first, the notebook after it: the other way round a power cut could look like a deletion
    n_.commit(); n_.begin(); bringDown(w); v_.done(); n_.commit();
  } catch (const Fault&) { try { v_.done(); n_.commit(); } catch (...) {} throw; }  // after anything else, open the notebook and the vault again
  return w.r;
}
size_t Mirror::settle() {
  size_t left = 0; std::vector<Row> wait; n_.each([&](const Row& r) { if (r.pending && !r.folder) wait.push_back(r); }); n_.begin();
  for (auto& r : wait) { auto [n, firm] = v_.safe(r.id, r.version); if (firm && n < 1) { left++; continue; } try { std::string p = pathOf(r.id); auto e = d_.look(p); if (!e || e->file != r.file || e->size != r.size || e->stamp != r.stamp) { left++; continue; } auto x = d_.adopt(p, {r.id, r.version}, {r.size, r.stamp}, true); r.stamp = x.stamp; r.file = x.file; r.pending = false; n_.put(r); } catch (const Fault&) { left++; } } n_.commit(); return left;
}
std::vector<Question> Mirror::questions() const { std::vector<Question> o; json v = n_.value("vanished"); if (v.is_object()) o.push_back({"vanished", "vanished", v}); json t = n_.value("two"); if (t.is_array()) for (auto& q : t) o.push_back({q.at("copy"), "two", q}); return o; }
void Mirror::answer(const std::string& id, const std::string& what) {
  n_.begin();
  if (id == "vanished") { json q = n_.value("vanished"); if (q.is_object()) { if (what == "bin") n_.value("vanished-ok", true); else for (auto& x : q.at("ids")) { auto r = n_.byId(x.get<std::string>()); if (r && r->held) n_.drop(r->id); } n_.value("vanished", nullptr); } }
  else { json t = n_.value("two"), rest = json::array(); if (t.is_array()) for (auto& q : t) { if (q.at("copy") != id) { rest.push_back(q); continue; }
      // Both versions stay in the history of the one that keeps the name.
      std::string a = q.at("id"), c = q.at("copy"); auto x = v_.look([&](auto& tr) { return tr.version(c); }); bool theirs = q.value("theirs", false); if ((what == "mine") != theirs && what != "both" && x && v_.item(a)) { Vault::Ready r{x->size, x->cs, json(x->c)}; v_.writeReady(a, r, x->mtime, true); v_.trash({c}, true, true); } else if (what != "both" && v_.item(c)) v_.trash({c}, true, true); } n_.value("two", rest.empty() ? json() : rest); v_.done(); }
  n_.commit();
}
}  // namespace ms
