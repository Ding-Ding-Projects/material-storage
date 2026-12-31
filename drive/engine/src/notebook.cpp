// The notebook of the mirror: small rows in an SQLite file, all of them in memory too.
#include "mirror.h"
#include <sqlite3.h>

namespace ms {
struct Statement { sqlite3_stmt* s = nullptr; Statement(sqlite3* db, const char* q) { if (sqlite3_prepare_v2(db, q, -1, &s, nullptr) != SQLITE_OK) throw std::runtime_error(std::string("notebook: ") + sqlite3_errmsg(db)); } ~Statement() { sqlite3_finalize(s); } void text(int i, const std::string& t) { sqlite3_bind_text(s, i, t.data(), int(t.size()), SQLITE_TRANSIENT); } void num(int i, int64_t n) { sqlite3_bind_int64(s, i, n); } std::string str(int i) { auto p = sqlite3_column_text(s, i); return p ? std::string(reinterpret_cast<const char*>(p), size_t(sqlite3_column_bytes(s, i))) : ""; } int64_t i64(int i) { return sqlite3_column_int64(s, i); } bool step(sqlite3* db) { int r = sqlite3_step(s); if (r == SQLITE_ROW) return true; if (r == SQLITE_DONE) return false; if (r == SQLITE_FULL) throw Fault("full", "The disk is full."); throw std::runtime_error(std::string("notebook: ") + sqlite3_errmsg(db)); } };

void Notebook::run(const char* q) { char* e = nullptr; int r = sqlite3_exec(db_, q, nullptr, nullptr, &e); std::string m = e ? e : ""; sqlite3_free(e); if (r == SQLITE_FULL) throw Fault("full", "The disk is full."); if (r != SQLITE_OK) throw std::runtime_error("notebook: " + m); }
Notebook::Notebook(const std::filesystem::path& p) {
  if (!p.parent_path().empty()) std::filesystem::create_directories(p.parent_path());
  if (sqlite3_open(textOf(p).c_str(), &db_) != SQLITE_OK) throw std::runtime_error("The notebook of the drive could not be opened."); sqlite3_busy_timeout(db_, 5000);
  run("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS rows(id TEXT PRIMARY KEY, parent TEXT, local TEXT, name TEXT, version TEXT, folder INT, pending INT, held INT, size INT, file INT, stamp INT) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS more(key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID;");
  Statement s(db_, "SELECT id,parent,local,name,version,folder,pending,held,size,file,stamp FROM rows"); while (s.step(db_)) { Row r; r.id = s.str(0); r.parent = s.str(1); r.local = s.str(2); r.name = s.str(3); r.version = s.str(4); r.folder = s.i64(5); r.pending = s.i64(6); r.held = s.i64(7); r.size = uint64_t(s.i64(8)); r.file = uint64_t(s.i64(9)); r.stamp = s.i64(10); if (r.file) files_[r.file] = r.id; kids_[r.parent].insert(r.id); rows_[r.id] = std::move(r); }
  Statement m(db_, "SELECT key,value FROM more"); while (m.step(db_)) values_[m.str(0)] = json::parse(m.str(1), nullptr, false);
}
Notebook::~Notebook() { if (deep_) sqlite3_exec(db_, "ROLLBACK", nullptr, nullptr, nullptr); sqlite3_close(db_); }
void Notebook::begin() { if (deep_++ == 0) run("BEGIN IMMEDIATE"); } void Notebook::commit() { if (deep_ && --deep_ == 0) run("COMMIT"); }
std::optional<Row> Notebook::byId(const std::string& id) const { auto i = rows_.find(id); if (i == rows_.end()) return {}; return i->second; }
std::optional<Row> Notebook::byFile(uint64_t f) const { auto i = files_.find(f); if (i == files_.end()) return {}; return byId(i->second); }
std::vector<Row> Notebook::kids(const std::string& p) const { std::vector<Row> o; auto i = kids_.find(p); if (i != kids_.end()) for (auto& k : i->second) o.push_back(rows_.at(k)); return o; }
void Notebook::put(const Row& r) {
  Statement s(db_, "INSERT OR REPLACE INTO rows VALUES(?,?,?,?,?,?,?,?,?,?,?)"); s.text(1, r.id); s.text(2, r.parent); s.text(3, r.local); s.text(4, r.name); s.text(5, r.version); s.num(6, r.folder); s.num(7, r.pending); s.num(8, r.held); s.num(9, int64_t(r.size)); s.num(10, int64_t(r.file)); s.num(11, r.stamp); s.step(db_);
  auto old = rows_.find(r.id); if (old != rows_.end()) { auto f = files_.find(old->second.file); if (f != files_.end() && f->second == r.id) files_.erase(f); kids_[old->second.parent].erase(r.id); } if (r.file) files_[r.file] = r.id; kids_[r.parent].insert(r.id); rows_[r.id] = r;
}
void Notebook::drop(const std::string& id) { auto old = rows_.find(id); if (old == rows_.end()) return; Statement s(db_, "DELETE FROM rows WHERE id=?"); s.text(1, id); s.step(db_); auto f = files_.find(old->second.file); if (f != files_.end() && f->second == id) files_.erase(f); kids_[old->second.parent].erase(id); rows_.erase(old); }
json Notebook::value(const std::string& k) const { auto i = values_.find(k); return i == values_.end() ? json() : i->second; }
void Notebook::value(const std::string& k, const json& v) { if (v.is_null()) { Statement s(db_, "DELETE FROM more WHERE key=?"); s.text(1, k); s.step(db_); values_.erase(k); return; } Statement s(db_, "INSERT OR REPLACE INTO more VALUES(?,?)"); s.text(1, k); s.text(2, v.dump()); s.step(db_); values_[k] = v; }
}  // namespace ms
