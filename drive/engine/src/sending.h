// What goes up, when, and how much of it. A file waits here in its own folder until it may go: only then is
// it read into the vault. So a file that waits is never half seen by another device and never lost.
#pragma once
#include "mirror.h"

namespace ms {
/// One amount for all files together. It is off until someone wants it.
struct SendLimit { bool on = false; uint64_t bytes = 10ull * 1000 * 1000 * 1000, used = 0; std::string then = "hold"; int64_t since = 0; };  // then: hold, day, week, month
class Sending {
 public:
  /// `with`: another folder of this computer. Both count toward the same amount.
  Sending(Vault& v, Disk& d, Notebook& n, std::function<int64_t()> now = nowMs, Sending* with = nullptr);
  // ---- For the thread that owns the notebook ----
  /// The mirror asks here before anything is read into the vault.
  std::optional<Vault::Ready> ask(const std::string& path, const Entry& e, const Source& s);
  void begin(); void end(bool all);  // around a pass: what was not asked for any more is forgotten
  void save();
  void later(const std::vector<std::string>& paths, bool on); void pause(const std::vector<std::string>& paths, bool on); void first(const std::vector<std::string>& paths);
  void amount(const std::string& path, uint64_t bytes);  // how much of one file for now. Its size or more: all of it.
  void limit(bool on, uint64_t bytes, const std::string& then); void goOn();
  void pauseAll(bool on) { std::lock_guard l(s_->m); s_->all = on; }
  json list() const; SendLimit limit() const { std::lock_guard l(s_->m); return s_->limit; }
  // ---- For any thread ----
  /// Reads the next piece of the next large file into the vault. false when nothing may go now.
  bool step(const Stop* stop = nullptr, uint64_t piece = 128ull << 20);
  /// After a talk with the places: this many bytes were sent that no place had before.
  void sent(uint64_t bytes);
  /// Whether a file is whole now, so a pass should come.
  bool whole() const;
  static constexpr uint64_t SMALL = 8ull << 20;

 private:
  struct Rule { std::string path; uint64_t file = 0, upTo = UINT64_MAX, got = 0; bool later = false, paused = false; int64_t first = 0; bool plain() const { return !later && !paused && !first && upTo == UINT64_MAX; } };
  struct Work { std::string path; Entry e; Vault::Ready r; bool here = true, busy = false; int64_t since = 0; };
  Rule* rule(const std::string& path, uint64_t file); const Rule* inherited(const std::string& path) const; Rule& make(const std::string& path); void roll(); uint64_t room() const; std::string state(const Work& w, const Rule* r) const; void change(const std::vector<std::string>& paths, const std::function<void(Rule&)>& f);
  struct Shared { std::mutex m; SendLimit limit; bool all = false; uint64_t pending = 0; }; std::shared_ptr<Shared> s_; bool own_; Vault& v_; Disk& d_; Notebook& n_; std::function<int64_t()> now_; std::vector<Rule> rules_; std::map<uint64_t, Work> work_; bool dirty_ = false;
};
}  // namespace ms
