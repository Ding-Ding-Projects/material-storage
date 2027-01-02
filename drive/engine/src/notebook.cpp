// The notebook of the mirror: small rows in an SQLite file, all of them in memory too.
#include "mirror.h"
#include <sqlite3.h>

namespace ms {
struct Statement {
  sqlite3_stmt* s = nullptr;
  Statement(sqlite3* db, const char* q) { if (sqlite3_prepare_v2(db, q, -1, &s, nullptr) != SQLITE_OK) throw std::runtime_error(std::string("notebook: ") + sqlite3_errmsg(db)); }
  ~Statement() { sqlite3_finalize(s); }
  void text(int i, const std::string& t) { sqlite3_bind_text(s, i, t.data(), int(t.size()), SQLITE_TRANSIENT); }
  void data(int i, const Bytes& b) { sqlite3_bind_blob(s, i, b.data(), int(b.size()), SQLITE_TRANSIENT); }
  std::string str(int i) { auto p = sqlite3_column_text(s, i); return p ? std::string(reinterpret_cast<const char*>(p), size_t(sqlite3_column_bytes(s, i))) : ""; }
  Bytes blob(int i) { auto p = static_cast<const uint8_t*>(sqlite3_column_blob(s, i)); return p ? Bytes(p, p + sqlite3_column_bytes(s, i)) : Bytes(); }
  bool step(sqlite3* db) { int r = sqlite3_step(s); if (r == SQLITE_ROW) return true; if (r == SQLITE_DONE) return false; if (r == SQLITE_FULL) throw Fault("full", "The disk is full."); throw std::runtime_error(std::string("notebook: ") + sqlite3_errmsg(db)); }
};

void Notebook::run(const char* q) { char* e = nullptr; int r = sqlite3_exec(db_, q, nullptr, nullptr, &e); std::string m = e ? e : ""; sqlite3_free(e); if (r == SQLITE_FULL) throw Fault("full", "The disk is full."); if (r != SQLITE_OK) throw std::runtime_error("notebook: " + m); }
/// Every row is locked, so a lost disk tells nobody the names, sizes and dates in it.
Bytes Notebook::shut(const std::string& key, const json& v) const { auto t = v.dump(-1, ' ', false, json::error_handler_t::replace); Bytes n = random(24), b = lock(view(key_), view(n), view(key), view(t)); return join({view(n), view(b)}); }
json Notebook::undo(const std::string& key, const Bytes& b) const { Bytes out(b.size() < 40 ? 0 : b.size() - 40); if (b.size() < 40 || !unlock(view(key_), View(b.data(), 24), view(key), View(b.data() + 24, b.size() - 24), out.data())) throw damaged("The notebook of the drive could not be opened."); return json::parse(out.begin(), out.end()); }
Notebook::Notebook(const std::filesystem::path& p, Bytes key) : key_(std::move(key)) {
  if (!p.parent_path().empty()) std::filesystem::create_directories(p.parent_path());
  if (sqlite3_open(textOf(p).c_str(), &db_) != SQLITE_OK) throw std::runtime_error("The notebook of the drive could not be opened."); sqlite3_busy_timeout(db_, 5000);
  run("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS rows(id TEXT PRIMARY KEY, box BLOB) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS more(id TEXT PRIMARY KEY, box BLOB) WITHOUT ROWID;");
  Statement s(db_, "SELECT id,box FROM rows"); while (s.step(db_)) { Row r; r.id = s.str(0); json j = undo("r" + r.id, s.blob(1)); r.parent = j[0]; r.local = j[1]; r.name = j[2]; r.version = j[3]; r.folder = j[4]; r.pending = j[5]; r.held = j[6]; r.size = j[7]; r.file = j[8]; r.stamp = j[9]; if (r.file) files_[r.file] = r.id; kids_[r.parent].insert(r.id); byName_[{r.parent, lower(r.local)}].insert(r.id); rows_[r.id] = std::move(r); }
  Statement m(db_, "SELECT id,box FROM more"); while (m.step(db_)) values_[m.str(0)] = undo("m" + m.str(0), m.blob(1));
}
Notebook::~Notebook() { if (deep_) sqlite3_exec(db_, "ROLLBACK", nullptr, nullptr, nullptr); sqlite3_close(db_); }
void Notebook::begin() { std::lock_guard l(m_); if (deep_++ == 0) run("BEGIN IMMEDIATE"); } void Notebook::commit() { std::lock_guard l(m_); if (deep_ && --deep_ == 0) run("COMMIT"); }
std::optional<Row> Notebook::byId(const std::string& id) const { std::lock_guard l(m_); auto i = rows_.find(id); if (i == rows_.end()) return {}; return i->second; }
std::optional<Row> Notebook::byFile(uint64_t f) const { std::lock_guard l(m_); auto i = files_.find(f); if (i == files_.end()) return {}; return byId(i->second); }
std::vector<Row> Notebook::matching(const std::string& parent, const std::string& local) const {
  std::lock_guard l(m_);
  std::vector<Row> result;
  auto found = byName_.find({parent, lower(local)});
  if (found != byName_.end()) for (auto& id : found->second) result.push_back(rows_.at(id));
  return result;
}
std::vector<Row> Notebook::kids(const std::string& p) const { std::lock_guard l(m_); std::vector<Row> o; auto i = kids_.find(p); if (i != kids_.end()) for (auto& k : i->second) o.push_back(rows_.at(k)); return o; }
void Notebook::put(const Row& r) { std::lock_guard l(m_);
  Statement s(db_, "INSERT OR REPLACE INTO rows VALUES(?,?)"); s.text(1, r.id); s.data(2, shut("r" + r.id, json::array({r.parent, r.local, r.name, r.version, r.folder, r.pending, r.held, r.size, r.file, r.stamp}))); s.step(db_);
  auto old = rows_.find(r.id); if (old != rows_.end()) { auto f = files_.find(old->second.file); if (f != files_.end() && f->second == r.id) files_.erase(f); byName_[{old->second.parent, lower(old->second.local)}].erase(old->second.id); kids_[old->second.parent].erase(r.id); } if (r.file) files_[r.file] = r.id; kids_[r.parent].insert(r.id); byName_[{r.parent, lower(r.local)}].insert(r.id); rows_[r.id] = r;
}
void Notebook::drop(const std::string& id) { std::lock_guard l(m_); auto old = rows_.find(id); if (old == rows_.end()) return; Statement s(db_, "DELETE FROM rows WHERE id=?"); s.text(1, id); s.step(db_); auto f = files_.find(old->second.file); if (f != files_.end() && f->second == id) files_.erase(f); byName_[{old->second.parent, lower(old->second.local)}].erase(old->second.id); kids_[old->second.parent].erase(id); rows_.erase(old); }
json Notebook::value(const std::string& k) const { std::lock_guard l(m_); auto i = values_.find(k); return i == values_.end() ? json() : i->second; }
void Notebook::value(const std::string& k, const json& v) { std::lock_guard l(m_); if (v.is_null()) { Statement s(db_, "DELETE FROM more WHERE id=?"); s.text(1, k); s.step(db_); values_.erase(k); return; } Statement s(db_, "INSERT OR REPLACE INTO more VALUES(?,?)"); s.text(1, k); s.data(2, shut("m" + k, v)); s.step(db_); values_[k] = v; }
/// What someone chose for files that have not gone up stays: it goes by their paths.
void Notebook::clear() { std::lock_guard l(m_); json s = value("sending"); if (s.is_object()) for (auto& r : s["rules"]) r["file"] = r["got"] = 0; run("DELETE FROM rows; DELETE FROM more"); rows_.clear(); files_.clear(); kids_.clear(); byName_.clear(); values_.clear(); if (s.is_object()) value("sending", s); }
}  // namespace ms
