// docs/VAULT-FORMAT.md, section 5: files and folders, worked out from lists of changes. The same lists
// give the same tree in whatever order they arrive, here and in every other app of this storage.
#pragma once
#include "base.h"
#include <optional>
#include <set>
#include <unordered_map>

namespace ms {
struct Time { int64_t ms = 0, n = 0; std::string dev; json toJson() const { return json::array({ms, n, dev}); } };
int later(const Time& a, const Time& b);  // above 0 when a is later
struct Version { std::string id; uint64_t size = 0; int64_t mtime = 0; uint64_t cs = 0; std::vector<std::string> c; Time t; };
struct Item { std::string id, name, parent, version, color, note; json tags = json::array(); bool folder = false, trash = false, star = false; uint64_t size = 0; int64_t mtime = 0; size_t versions = 0; };
struct Piece { std::string pack; uint64_t at = 0, length = 0, plain = 0; bool squeezed = false; };

class Tree {
 public:
  using Now = std::function<int64_t()>;
  explicit Tree(std::string dev, Now now = nowMs) : dev_(std::move(dev)), now_(std::move(now)), clock_{0, 0, dev_} {}
  void apply(const json& op);
  void insertLocal(const std::string& id, const std::string& parent, const std::string& name, bool folder, json& ops);
  Time tick();
  /// Forgets a part that another one stands in for. Only for one that nobody else ever heard of.
  void unpack(const std::string& pack);
  std::optional<Item> item(const std::string& id) const;
  std::vector<std::string> kids(const std::string& id) const;
  std::vector<std::string> under(const std::string& id) const;
  std::vector<std::string> all() const;
  std::string parentOf(const std::string& id) const;
  bool inTrash(const std::string& id) const;
  std::string find(const std::string& parent, const std::string& name) const;
  std::vector<Version> versions(const std::string& id) const;
  std::optional<Version> version(const std::string& id, const std::string& ver = "") const;
  Time born(const std::string& id) const;  // when it was made
  std::vector<Piece> where(const std::string& chunk) const;
  std::optional<int64_t> idle(const std::string& pack) const;
  bool dropped(const std::string& pack) const { return gone_.count(pack) > 0; }
  std::vector<std::string> packs() const; bool knows(const std::string& pack) const { return packs_.count(pack) || gone_.count(pack); }
  const std::vector<std::pair<std::string, Piece>>& inside(const std::string& pack) const;
  std::set<std::string> needed() const;
  json dump() const;
  uint64_t stamp() const { return stamp_; }
  static constexpr const char* ROOT = "root";

 private:
  struct Field { json x; Time t; };
  struct Node { std::map<std::string, Field> f; std::map<std::string, Version> vers; };
  struct Sight { std::unordered_map<std::string, std::unordered_map<std::string, std::string>> byName; std::unordered_map<std::string, std::vector<std::string>> kids; std::unordered_map<std::string, std::string> parent, names; };
  const Sight& see() const;
  const json* get(const std::string& id, const char* f) const;
  std::string dev_; Now now_; Time clock_; uint64_t stamp_ = 0;
  std::map<std::string, Node> nodes_;
  std::map<std::string, std::vector<std::pair<std::string, Piece>>> packs_;
  std::unordered_map<std::string, std::vector<Piece>> chunks_;
  std::map<std::string, Time> gone_, idle_, dead_;
  mutable std::unique_ptr<Sight> sight_;
};
}  // namespace ms
