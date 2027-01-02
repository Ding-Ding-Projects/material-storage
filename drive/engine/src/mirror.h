// Keeps an ordinary folder and a vault the same, both ways. It knows three things about every file: what
// is on the disk, what is in the vault, and what both agreed on last time (the notebook). Whoever moved away
// from that agreement has changed something. When both did, both are kept.
//
// The disk is behind an interface, so the rules can be tried a hundred thousand times without Windows.
#pragma once
#include "vault.h"

struct sqlite3;
namespace ms {
/// One thing in a folder, as the disk shows it. `stamp` changes whenever the content does.
struct Entry { std::string name; bool folder = false; uint64_t size = 0; int64_t stamp = 0, mtime = 0, used = 0; uint64_t file = 0; bool ours = false, inSync = false, online = false, pinned = false, unpinned = false, skip = false; };
/// What a placeholder says about itself.
struct Identity { std::string id, version; };
struct Seen { uint64_t size = 0; int64_t stamp = 0; };

class Disk {
 public:
  virtual ~Disk() = default;
  /// Throws Fault("root") when the folder itself is not there, which never counts as everything being deleted.
  virtual void ready() = 0;
  /// Says which folder this is, so a new empty one with the same path is not taken for the old one.
  virtual std::string mark() { return ""; }
  virtual std::vector<Entry> list(const std::string& dir) = 0;
  virtual std::optional<Entry> look(const std::string& path) = 0;
  /// Where something is now: a path inside the folder, or nothing when it left or is gone.
  virtual std::optional<std::string> where(uint64_t file) = 0;
  virtual std::optional<Identity> identity(const std::string& path) = 0;
  virtual Entry makeFolder(const std::string& path, const Identity& i) = 0;
  virtual Entry makeFile(const std::string& path, const Identity& i, uint64_t size, int64_t mtime) = 0;
  /// Makes an ordinary file or folder ours, or says that a new version of it was taken in. Its content stays.
  /// Everything with `seen` refuses with Fault("moving") when the file changed since.
  virtual Entry adopt(const std::string& path, const Identity& i, const Seen& seen, bool inSync) = 0;
  /// A newer version came from elsewhere: the old content goes, the new one comes when it is opened.
  virtual Entry update(const std::string& path, const Identity& i, uint64_t size, int64_t mtime, const Seen& seen) = 0;
  virtual void move(const std::string& from, const std::string& to) = 0;
  virtual void removeFile(const std::string& path, const Seen& seen) = 0;
  /// Only an empty folder goes. false when something is still in it.
  virtual bool removeFolder(const std::string& path) = 0;
  virtual Source open(const std::string& path, const Seen& seen) = 0;
  virtual void bring(const std::string& path) = 0;  // download now
  virtual void free(const std::string& path) = 0;   // keep it online only
  virtual void pin(const std::string&, bool) {}     // always keep it here, with what is in it
};

/// What both sides agreed on, on the disk of this computer.
struct Row { std::string id, parent, local, name, version; bool folder = false, pending = false, held = false; uint64_t size = 0, file = 0; int64_t stamp = 0; };
class Notebook {  // any thread may ask it something
 public:
  /// `key`: 32 bytes. Everything in the file is locked with it.
  Notebook(const std::filesystem::path& p, Bytes key); ~Notebook();
  std::vector<Row> matching(const std::string& parent, const std::string& local) const;
  std::optional<Row> byId(const std::string& id) const; std::optional<Row> byFile(uint64_t file) const; std::vector<Row> kids(const std::string& parent) const;
  void put(const Row& r); void drop(const std::string& id); size_t count() const { std::lock_guard l(m_); return rows_.size(); } void clear();
  template <class F> void each(F f) const { std::lock_guard l(m_); for (auto& [k, v] : rows_) f(v); }
  json value(const std::string& key) const; void value(const std::string& key, const json& v);
  void begin(); void commit();
 private:
  mutable std::recursive_mutex m_; void run(const char* sql); Bytes shut(const std::string& key, const json& v) const; json undo(const std::string& key, const Bytes& b) const; Bytes key_; sqlite3* db_ = nullptr; std::unordered_map<std::string, Row> rows_; std::unordered_map<uint64_t, std::string> files_; std::unordered_map<std::string, std::set<std::string>> kids_; std::map<std::pair<std::string, std::string>, std::set<std::string>> byName_; std::map<std::string, json> values_; int deep_ = 0;
};

struct Question { std::string id, kind; json more; };  // kind: "vanished" or "two"
struct PassResult { size_t up = 0, down = 0, moved = 0, binned = 0, kept = 0; std::vector<std::pair<std::string, std::string>> later; bool again = false; };
struct MirrorRules { size_t manyFiles = 50; bool keepNew = false; std::vector<std::string> leaveOut; std::set<std::string> hidden; std::string device = "this computer"; std::function<std::string(const std::string& dev)> nameOf; };

class Mirror {
 public:
  Mirror(Vault& v, Disk& d, Notebook& n) : v_(v), d_(d), n_(n) {}
  MirrorRules rules;
  /// Something was taken in or came along: { what, path, id }.
  std::function<void()> examined;
  std::function<void(const std::string& what, const std::string& path, const std::string& id)> told;
  /// When set, large files are prepared by someone else. It gives the result, or nothing while it is not ready.
  std::function<std::optional<Vault::Ready>(const std::string& path, const Entry& e, const Source& s)> prepare;
  /// One look at everything, or only at these folders.
  PassResult pass(const std::set<std::string>* dirs = nullptr);
  /// After a talk with the places: what is safe there now is marked so. Gives how many still wait.
  size_t settle();
  std::vector<Question> questions() const;
  void answer(const std::string& id, const std::string& what);
  std::string pathOf(const std::string& id) const;  // "" when it is not on this computer
  std::string idAt(const std::string& path) const;
  bool leftOut(const std::string& name) const;
  static std::string legal(const std::string& name);  // a name this disk takes

 private:
  struct Work; void look(const std::string& dir, const std::string& id, Work& w); void takeIn(const std::string& dir, const std::string& parent, const Entry& e, Work& w); void changedHere(const std::string& path, Row r, const Entry& e, Work& w); void clashes(); void vanished(Work& w); void bringDown(Work& w); void keepBoth(const std::string& path, const Row& r, const Entry& e, const Vault::Ready& ready, Work& w);
  std::string freeName(const std::string& dir, const std::string& parent, const std::string& want, const std::string& self); void dropTree(const std::string& id); bool goneFromVault(const std::string& id) const; bool hidden(const std::string& id) const;
  void note(const std::string& w, const std::string& p, const std::string& i) { if (told) told(w, p, i); }
  Vault& v_; Disk& d_; Notebook& n_;
};
}  // namespace ms
