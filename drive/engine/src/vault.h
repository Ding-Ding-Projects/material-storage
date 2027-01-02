// A vault: files go in, are cut, squeezed, locked and packed, and come out again. Everything is kept on
// this computer first and then copied to the storage places. The same work as core/src/vault.js.
#pragma once
#include "places.h"
#include "tree.h"
#include <atomic>
#include <future>
#include <utility>
#include <shared_mutex>

namespace ms {
/// Something that can be read in pieces: a file on the disk, or bytes.
struct Source { uint64_t size = 0; std::function<Bytes(uint64_t from, uint64_t to)> read; };
Source bytesSource(Bytes b);
struct SyncResult { std::vector<std::pair<std::string, std::string>> errors; size_t sent = 0; uint64_t fresh = 0; bool changed = false, safe = false; size_t holes = 0; std::string firstCode; std::map<std::string, std::string> codes;  /* by place */ std::map<std::string, std::pair<std::string, int>> repos;  /* what is missing there */ int64_t until = 0; };  // fresh: bytes that were nowhere before
using Told = std::function<void(uint64_t done, uint64_t total)>;
std::string nameTrouble(const std::string& name);

class Vault {
 public:
  /// `make` gives the names of new parts.
  Vault(Bytes vk, std::string dev, PlacePtr local, Tree::Now now = nowMs, std::function<std::string(char)> make = newName);
  void load();
  void setPlaces(std::vector<PlacePtr> p, int copies);
  /// Each place has a line of its own. With a speed limit they go one after the other, since it is meant for all of them together.
  void oneLine(bool on) { oneLine_ = on; }
  std::vector<PlacePtr> places() const;
  std::function<void()> changed;

  // Looking. Each answer is a copy, so nobody holds the lock while the disk or the network is slow.
  template <class F> auto look(F f) const { std::lock_guard l(m_); return f(static_cast<const Tree&>(tree_)); }
  std::optional<Item> item(const std::string& id) const { return look([&](auto& t) { return t.item(id); }); }

  // Changing. `more`: several changes go into one list, which done() writes.
  std::string folder(const std::string& parent, const std::string& name, bool more = false);
  std::string add(const std::string& parent, const std::string& name, const Source& s, int64_t mtime, bool more = false, const Told& told = {}, const Stop* stop = nullptr);
  std::string write(const std::string& id, const Source& s, int64_t mtime, bool more = false, const Told& told = {}, const Stop* stop = nullptr);
  /// Cuts, squeezes and locks something without saying yet where it goes. Any thread may do this.
  struct Ready { uint64_t size = 0, cs = 0; json chunks; uint64_t got() const { return std::min(size, chunks.is_array() ? chunks.size() * cs : 0); } };
  Ready prepare(const Source& s, const Told& told = {}, const Stop* stop = nullptr);
  /// The same in steps: goes on where `r` stands until `upTo` bytes are in, and closes the last pack.
  void prepareMore(Ready& r, const Source& s, uint64_t upTo, const Told& told = {}, const Stop* stop = nullptr);
  std::string addReady(const std::string& parent, const std::string& name, const Ready& r, int64_t mtime, bool more = false);
  std::string writeReady(const std::string& id, const Ready& r, int64_t mtime, bool more = false);
  /// Whether a version holds exactly this content.
  bool sameContent(const std::string& id, const std::string& version, const Source& s) const;
  void rename(const std::string& id, const std::string& name, bool more = false);
  void move(const std::string& id, const std::string& parent, bool more = false);
  void trash(const std::vector<std::string>& ids, bool on, bool more = false);
  void mark(const std::string& id, const std::string& field, const json& value);
  void bringBack(const std::string& id, const std::string& version);
  std::string copy(const std::string& id, const std::string& parent, const std::string& name = "", bool more = false);
  void forget(const std::vector<std::string>& ids);  // for good
  void done();

  Bytes read(const std::string& id, uint64_t from, uint64_t length, const std::string& version = "", const Stop* stop = nullptr);
  /// Fetches the objects of a file whole, a few at once, so a long read needs few requests.
  void fetchAhead(const std::string& id, const std::string& version, uint64_t from, uint64_t length, const Stop* stop);
  bool hereWhole(const std::string& id, const std::string& version) const;
  /// How many firm places hold every part of a file, and how many places there are.
  /// Whether something was written down that no storage place knows yet, such as the name of a file that went up a moment ago.
  bool owes() const;
  std::pair<int, int> safe(const std::string& id, const std::string& version = "") const;
  std::map<std::string, bool> whereIs(const std::string& id) const;

  /// Versions of others that came after a newer one was written here without knowing of them: { file, version }.
  struct Clash { std::string id, version, dev; }; std::vector<Clash> clashes() { std::lock_guard l(m_); return std::exchange(clash_, {}); }
  SyncResult sync(const Told& told = {}, const Stop* stop = nullptr);
  size_t combineSmall(const Stop* stop = nullptr, const std::function<bool()>& quiet = {}, const std::function<bool()>& claim = {});
  bool tidy(int64_t grace = 14ll * 86400000, bool force = false, const Stop* stop = nullptr);
  /// Lets go of contents on this computer that are safe elsewhere. Gives the bytes freed.
  uint64_t makeRoom(uint64_t keep = 0);
  /// Parts at a place that no list of ours names. They belong to a part of the account that is locked on its own
  /// (docs/PRIVATE-VAULT.md, section 2), so nothing here deletes them or speaks of them. Before a place is let go they are
  /// copied as they are to as many others as everything else. `kept` says which ones somebody else looks after there. Gives the
  /// names that no other place could take.
  std::vector<std::string> carryOn(const PlacePtr& from, const std::function<bool(const std::string&)>& kept = {}, const Stop* stop = nullptr);
  /// Erases what is ours at a place, with the shared files named here, and nothing else.
  void clearPlace(const PlacePtr& from, const std::vector<std::string>& shared, const Stop* stop = nullptr);
  /** With `own`, only what the lists here name. */
  json usage(bool own = false) const;
  size_t pendingCopies() const;
  size_t waitingParts() const;  // contents that no place holds yet
  json share(const std::string& id, const std::string& page, const Stop* stop = nullptr);
  const VaultKeys& keys() const { return keys_; }

 private:
  struct Pack { std::vector<std::pair<std::string, Piece>> list; std::vector<Bytes> parts; uint64_t size = 0; };
  void piece(Ready& r, const Source& s, const Told& told, const Stop* stop);
  void learn(const std::string& name, const Bytes& stored);
  void store(const std::string& name, const Bytes& b);
  /// What was written down since the last talk goes out as a few full parts with one list.
  void gather(const Stop* stop);
  std::vector<std::string> unsent_;  // our lists that no place was offered yet, in order. Only of this run
  std::atomic<bool> oneLine_{false};
  std::string commit(); void flush(); void op(json o); void set(const std::string& n, const char* f, json x);
  std::string putChunk(View plain); std::string node(const std::string& parent, const std::string& name, bool folder);
  void version(const std::string& id, const Ready& r, int64_t mtime);
  Bytes readObject(const std::string& name, uint64_t from, uint64_t length, const Stop* stop);
  Bytes readChunk(const std::string& id, const Stop* stop); Bytes readOnce(const std::string& id, const Stop* stop); bool covered(const std::string& list) const; size_t holes() const; void heal(); Bytes whole(const std::string& name, const std::vector<PlacePtr>& from, const Stop* stop);
  void lookFor(const std::string& name, const Stop* stop); std::mutex askM_; std::set<std::string> asked_;
  bool has(const std::string& place, const std::string& name) const { auto i = at_.find(place); return i != at_.end() && i->second.count(name); }

  mutable std::recursive_mutex m_; std::mutex talk_;  // m_: what is known; talk_: one talk with the places at a time
  std::function<std::string(char)> make_; Bytes vk_; VaultKeys keys_; std::string dev_; PlacePtr local_; Tree tree_; Tree::Now now_; std::vector<PlacePtr> places_; int copies_ = 2;
  std::set<std::string> seen_, here_, missing_; std::map<std::string, uint64_t> sizes_; std::map<std::string, std::map<std::string, uint64_t>> at_;
  int64_t seq_ = 0; std::map<std::string, int64_t> snap_, lastOf_; std::map<std::string, std::set<int64_t>> got_; std::map<std::string, std::pair<std::string, int64_t>> madeBy_; size_t lists_ = 0;
  struct Needs { std::vector<std::string> packs, chunks; }; std::map<std::string, Needs> needs_;  // our own lists that may still wait for their contents
  std::map<std::string, std::string> named_;  // which of our own lists names a version. Without that list nobody else knows the file
  void needsOf(const std::string& list, const json& ops); bool ready(const Needs& n) const; bool anywhere(const std::string& name) const;
  std::vector<Clash> clash_; void meet(const json& ops);
  json ops_ = json::array(); std::unique_ptr<Pack> pack_; std::map<std::string, uint64_t> waiting_;
  std::mutex cacheM_; std::map<std::string, std::pair<Bytes, int64_t>> cache_; uint64_t cacheSize_ = 0; std::set<std::string> fetching_; std::condition_variable_any fetched_;  // whole objects read lately
};
}  // namespace ms
