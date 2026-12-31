#include "backup.h"
#include <algorithm>
#include <chrono>
#include <fstream>

namespace ms {
namespace fs = std::filesystem;
#ifdef _MSC_VER  // its file clock counts from 1601 and has no way to the other clocks but this
static constexpr int64_t EPOCH = 11644473600000; static int64_t msOf(fs::file_time_type t) { return std::chrono::duration_cast<std::chrono::milliseconds>(t.time_since_epoch()).count() - EPOCH; }
static fs::file_time_type timeOf(int64_t ms) { return fs::file_time_type(std::chrono::duration_cast<fs::file_time_type::duration>(std::chrono::milliseconds(ms + EPOCH))); }
#else
static int64_t msOf(fs::file_time_type t) { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::file_clock::to_sys(t).time_since_epoch()).count(); }
static fs::file_time_type timeOf(int64_t ms) { return std::chrono::file_clock::from_sys(std::chrono::sys_time<std::chrono::milliseconds>(std::chrono::milliseconds(ms))); }
#endif
static std::string both(const std::string& a, const std::string& b) { return a.empty() ? b : a + "/" + b; }

void PlainDisk::ready() { std::error_code e; if (!fs::is_directory(root_, e)) throw Fault("root", "The folder is not there."); }
static std::optional<Entry> entryOf(const fs::directory_entry& x) {
  std::error_code e; auto s = x.symlink_status(e); if (e || fs::is_symlink(s)) return {}; Entry r; r.name = textOf(x.path().filename()); r.folder = fs::is_directory(s); if (!r.folder && !fs::is_regular_file(s)) return {}; if (!r.folder) { r.size = x.file_size(e); if (e) return {}; } r.mtime = msOf(x.last_write_time(e)); r.stamp = r.mtime; return r;
}
std::vector<Entry> PlainDisk::list(const std::string& dir) { std::error_code e; fs::directory_iterator i(root_ / pathOf(dir), e), end; if (e) throw Fault("busy", "That folder cannot be read right now.", true); std::vector<Entry> o; while (i != end) { if (auto x = entryOf(*i)) { x->file = std::hash<std::string>{}(both(dir, x->name)) | 1; o.push_back(*x); } i.increment(e); if (e) throw Fault("busy", "That folder cannot be read right now.", true); } return o; }
std::optional<Entry> PlainDisk::look(const std::string& p) { std::error_code e; fs::directory_entry x(root_ / pathOf(p), e); if (e || !x.exists(e)) return {}; auto r = entryOf(x); if (r) r->file = std::hash<std::string>{}(p) | 1; return r; }
Source PlainDisk::open(const std::string& p, const Seen& seen) {
  auto f = std::make_shared<std::ifstream>(root_ / pathOf(p), std::ios::binary); if (!*f) throw Fault("busy", "It is open in another program.", true); auto at = root_ / pathOf(p); auto now = [at] { std::error_code e; return Seen{fs::file_size(at, e), msOf(fs::last_write_time(at, e))}; }; auto n = now(); if (n.size != seen.size || n.stamp != seen.stamp) throw Fault("moving", "The file changed while it was read.", true);
  return {seen.size, [f, now, seen](uint64_t a, uint64_t b) { Bytes o(size_t(b - a)); f->clear(); f->seekg(std::streamoff(a)); f->read(reinterpret_cast<char*>(o.data()), std::streamsize(o.size())); if (uint64_t(f->gcount()) != b - a) throw Fault("moving", "The file changed while it was read.", true); if (b == seen.size) { auto n = now(); if (n.size != seen.size || n.stamp != seen.stamp) throw Fault("moving", "The file changed while it was read.", true); } return o; }};
}

BackupResult backUp(Vault& v, Disk& d, Notebook& n, Sending& out, const std::string& home, const MirrorRules& rules, bool bin, const Stop* stop) {
  BackupResult r; Mirror names(v, d, n); names.rules = rules; d.ready(); n.begin(); out.begin();
  std::function<void(const std::string&, const std::string&, const std::string&)> go = [&](const std::string& dir, const std::string& row, const std::string& id) {
    if (stop) stop->check(); std::vector<Entry> list; try { list = d.list(dir); } catch (const Fault& f) { if (f.code == "root") throw; r.later.emplace_back(dir, f.what()); return; }
    std::map<std::string, Row> had; for (auto& k : n.kids(row)) had[k.local] = k;
    for (auto& e : list) {
      if (names.leftOut(e.name)) continue; std::string path = both(dir, e.name), name = nfc(e.name); auto i = had.find(e.name); std::optional<Row> k; if (i != had.end()) { k = i->second; had.erase(i); if (k->folder != e.folder) { had["\n" + e.name] = *k; k.reset(); } } auto there = k ? v.item(k->id) : std::nullopt;
      try {
        if (!nameTrouble(name).empty()) throw Fault("name", nameTrouble(name));
        // What was thrown out of the storage by hand comes back only when it changes here.
        if (e.folder) { if (!k || !there) { auto f = v.look([&](auto& t) { return t.find(id, name); }); auto it = f.empty() ? std::nullopt : v.item(f); Row x; x.id = it && it->folder ? f : v.folder(id, name, true); x.parent = row; x.local = e.name; x.name = name; x.folder = true; x.stamp = 1; if (k) n.drop(k->id); n.put(x); k = x; } go(path, k->id, k->id); continue; }
        if (k && there && k->size == e.size && k->stamp == e.stamp) continue; Source s = d.open(path, {e.size, e.stamp});
        if (k && there && v.sameContent(k->id, there->version, s)) { k->size = e.size; k->stamp = e.stamp; n.put(*k); continue; }
        if (!k) { auto f = v.look([&](auto& t) { return t.find(id, name); }); auto it = f.empty() ? std::nullopt : v.item(f); if (it && !it->folder && !n.byId(f) && v.sameContent(f, it->version, s)) { Row x; x.id = f; x.parent = row; x.local = e.name; x.name = name; x.version = it->version; x.size = e.size; x.stamp = e.stamp; n.put(x); continue; } if (it && !it->folder && !n.byId(f)) { Row x; x.id = f; x.parent = row; x.local = e.name; x.name = name; k = x; there = it; } }
        auto ready = out.ask(path, e, s); if (!ready) { r.waiting++; continue; } Row x = k.value_or(Row{}); if (k && there) x.version = v.writeReady(k->id, *ready, e.mtime, true); else { if (k) n.drop(k->id); x = {}; x.id = v.addReady(id, name, *ready, e.mtime, true); x.version = v.item(x.id)->version; x.parent = row; x.local = e.name; x.name = name; } x.size = e.size; x.stamp = e.stamp; n.put(x); r.up++;
      } catch (const Fault& f) { if (f.code == "stopped" || f.code == "root" || f.code == "full") throw; r.later.emplace_back(path, f.what()); }
    }
    std::vector<std::string> gone; std::function<void(const std::string&)> drop = [&](const std::string& x) { for (auto& k : n.kids(x)) drop(k.id); n.drop(x); }; for (auto& [l, k] : had) { if (bin && v.item(k.id)) { gone.push_back(k.id); r.binned++; } drop(k.id); } if (!gone.empty()) v.trash(gone, true, true);
  };
  try { go("", home, home); v.done(); n.commit(); } catch (const Fault&) { try { v.done(); n.commit(); } catch (...) {} out.end(false); throw; } out.end(true); return r;
}

BackResult putBack(Vault& v, const std::string& from, const fs::path& to, const std::string& note, const std::function<void(uint64_t, const std::string&)>& told, const Stop* stop) {
  BackResult r; uint64_t done = 0;
  auto same = [&](const fs::path& p, const Item& it) { std::error_code e; if (!fs::is_regular_file(p, e) || fs::file_size(p, e) != it.size) return false; if (std::abs(msOf(fs::last_write_time(p, e)) - it.mtime) < 2000) return true; auto f = std::make_shared<std::ifstream>(p, std::ios::binary); if (!*f) return false; return v.sameContent(it.id, it.version, {it.size, [f](uint64_t a, uint64_t b) { Bytes o(size_t(b - a)); f->clear(); f->seekg(std::streamoff(a)); f->read(reinterpret_cast<char*>(o.data()), std::streamsize(o.size())); o.resize(size_t(f->gcount())); return o; }}); };
  std::function<void(const std::string&, const fs::path&)> go = [&](const std::string& id, const fs::path& dir) {
    std::error_code e; fs::create_directories(dir, e); if (e && !fs::is_directory(dir)) throw Fault("busy", "That folder cannot be made.", true); auto kids = v.look([&](auto& t) { std::vector<Item> o; for (auto& k : t.kids(id)) { auto i = t.item(k); if (i && !i->trash) o.push_back(*i); } return o; });
    for (auto& it : kids) {
      if (stop) stop->check(); std::string name = Mirror::legal(it.name); if (it.folder) { auto at = dir / pathOf(name); if (fs::exists(at, e) && !fs::is_directory(at, e)) at = dir / pathOf(name + " (" + note + ")"); go(it.id, at); continue; }
      auto dot = name.rfind('.'); std::string a = dot == std::string::npos || dot == 0 ? name : name.substr(0, dot), b = name.substr(a.size()); fs::path at = dir / pathOf(name); bool had = false; int k = 1; while (fs::exists(at, e)) { if (same(at, it)) { had = true; break; } at = dir / pathOf(a + " (" + note + (k > 1 ? " " + std::to_string(k) : "") + ")" + b); k++; }
      if (had) { r.had++; done += it.size; if (told) told(done, it.name); continue; } if (k > 1) r.beside++;
      fs::path part = at; part += ".part"; { std::ofstream f(part, std::ios::binary | std::ios::trunc); if (!f) throw Fault("busy", "That folder cannot be written to.", true); constexpr uint64_t STEP = 8ull << 20; for (uint64_t i = 0; i < it.size; i += STEP) { if (i % (STEP * 4) == 0) v.fetchAhead(it.id, it.version, i, STEP * 4, stop); Bytes x = v.read(it.id, i, STEP, it.version, stop); f.write(reinterpret_cast<const char*>(x.data()), std::streamsize(x.size())); if (!f) { f.close(); fs::remove(part, e); throw Fault("full", "The disk is full."); } if (told) told(done + i + x.size(), it.name); } f.close(); if (!f) { fs::remove(part, e); throw Fault("full", "The disk is full."); } }
      fs::last_write_time(part, timeOf(it.mtime), e); fs::rename(part, at, e); if (e) throw Fault("busy", "That file cannot be put there right now.", true); r.files++; done += it.size;
    } };
  go(from, to); return r;
}
}  // namespace ms
