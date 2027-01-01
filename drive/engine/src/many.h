// The drives of an account on this computer, looking like one from outside: docs/DRIVES.md, section 4. Each has a folder of
// its own, its own key and its own work. What only the account knows goes to the first one.
#pragma once
#include "drive.h"

namespace ms {
class Drives {
 public:
  using P = std::shared_ptr<Drive>;
  Drives(Machine m, Drive::Emit emit); ~Drives();
  /// One request of a window. `in` names a drive, otherwise it is the one that is shown.
  json call(const std::string& op, const json& o);
  Bytes content(const std::string& id, const std::string& version, uint64_t from, uint64_t length, const Stop* stop);  // of whichever drive has it
  json now(); void lookAll(int64_t in = 0); bool quiet(); Http& http() { return first_->http(); }
  Drive& first() { return *first_; } std::vector<P> all() const; P at(const std::string& id) const;  // null while it is not open here
  /// Whose folder holds this path of the computer, and the path inside of it. null when none does.
  P whose(const std::filesystem::path& p, std::string* inside = nullptr) const; std::vector<std::filesystem::path> roots() const;
  std::filesystem::path root() const { return shownOne()->root(); }
  void settle();  // takes in what changed in the account, right now

 private:
  P shownOne() const; P route(const std::string& op, const json& o); json state(); json rows(); json row(const json& d, bool first, const std::map<std::string, int>& used); json must(const std::string& id, json* all = nullptr) const; json list() const;
  json drives(const std::string& op, const json& o); void edit(const std::function<void(json&)>& f, bool grows = false); void heard(const std::string& id, const std::string& name, const json& v); void loop(); void learn(); void shut(const std::string& id, const char* how, bool wipe = false); P openOne(const json& d, bool folder);
  json usual() const, known() const; json apart(const json& p, const std::string& slug); json give(const std::string& id, json p); bool wanted(const json& d, size_t open) const;
  Machine pc_; Drive::Emit emit_; P first_; mutable std::recursive_mutex m_; std::map<std::string, P> open_; std::map<std::string, json> works_, facts_; std::map<std::string, std::string> trouble_; std::string shown_; std::mutex learning_;
  std::mutex q_; std::condition_variable go_; std::atomic<bool> ready_{false}; bool look_ = true, push_ = false, say_ = false, files_ = false, end_ = false; std::thread t_; Work work_;
};
}  // namespace ms
