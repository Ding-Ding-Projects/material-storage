// Coalesce small, already published objects using the ordinary vault format.
// Readers on older devices understand the replacement and the retirement log.
#include "vault.h"
#include <algorithm>

namespace ms {
namespace {
constexpr uint64_t MiB = 1 << 20;
constexpr size_t maxSources = 16, minSources = 4;
constexpr uint64_t maxBody = 32 * MiB - 8;
struct SourcePack {
  std::string name;
  std::vector<std::pair<std::string, Piece>> pieces;
};
}

size_t Vault::combineSmall(const Stop* stop, const std::function<bool()>& quiet, const std::function<bool()>& claim) {
  std::lock_guard one(talk_);
  std::vector<SourcePack> selected;
  std::vector<PlacePtr> stores, targets;
  std::string replacement;
  uint64_t stamp = 0, total = 0;
  int copies;
  {
    std::lock_guard lock(m_);
    if (holes() || !missing_.empty() || pendingCopies() || pack_ || !ops_.empty()) return 0;
    stores = places_;
    copies = copies_;
    int firm = 0;
    auto registry = [](const PlacePtr& p) { return p->kind == "quay" || p->kind == "dockerhub"; };
    for (auto& p : stores) if (!p->extra && !p->reads) ++firm;
    if (copies < 1 || firm < copies || std::none_of(stores.begin(), stores.end(), registry)) return 0;
    auto packs = tree_.packs();
    std::sort(packs.begin(), packs.end());
    std::set<std::string> owners;
    const auto need = tree_.needed();
    for (const auto& name : packs) {
      if (tree_.idle(name) || !sizes_.count(name) || sizes_.at(name) > 8 * MiB + 1024) continue;
      bool tagged = false;
      for (auto& p : stores) if (registry(p) && has(p->id, name)) tagged = true;
      if (!tagged) continue;
      const auto& pieces = tree_.inside(name);
      uint64_t bytes = 0;
      // One that nobody needs goes by itself, and would only make the new one larger.
      bool eligible = std::any_of(pieces.begin(), pieces.end(), [&](auto& x) { return need.count(x.first) > 0; });
      for (auto& [id, part] : pieces) {
        // Skip duplicate locations, including a replacement still in its grace period.
        if (tree_.where(id).size() != 1 || !part.length || part.length > maxBody - bytes) { eligible = false; break; }
        bytes += part.length;
      }
      if (!eligible || bytes > maxBody - total) continue;
      for (auto& p : stores) if (!p->reads && has(p->id, name)) owners.insert(p->id);
      selected.push_back({name, pieces});
      total += bytes;
      if (selected.size() == maxSources) break;
    }
    if (selected.size() < minSources) return 0;
    for (auto& p : stores) if (owners.count(p->id)) targets.push_back(p);
    stamp = tree_.stamp();
    replacement = make_('p');
  }

  auto ready = [&] {
    if (stop) stop->check();
    if (quiet && !quiet()) return false;
    std::lock_guard lock(m_);
    return stamp == tree_.stamp() && copies == copies_ && stores == places_ && !pack_ && ops_.empty();
  };
  // Reserve the account only when there is an eligible batch.
  if (claim && !claim()) return 0;
  Bytes body;
  body.reserve(total);
  json pieces = json::array();
  for (const auto& old : selected) {
    if (!ready()) return 0;
    auto encrypted = whole(old.name, stores, stop);
    auto decoded = openObject(view(keys_.obj), old.name, view(encrypted));
    for (auto& [id, x] : old.pieces) {
      if (x.at > decoded.size() || x.length > decoded.size() - x.at || x.plain > MOST) throw damaged();
      auto stored = view(decoded).substr(x.at, x.length);
      Bytes unpacked;
      if (x.squeezed) unpacked = inflate(stored, x.plain + 1);
      auto plain = x.squeezed ? view(unpacked) : stored;
      if (plain.size() != x.plain || b64(view(hash(16, view(keys_.id), plain))) != id) throw damaged();
      pieces.push_back({id, body.size(), x.length, x.plain, x.squeezed ? 1 : 0});
      body.insert(body.end(), stored.begin(), stored.end());
    }
  }
  auto encrypted = seal(view(keys_.obj), replacement, view(body));
  // The original locations remain authoritative throughout the network phase.
  // Only this attempt's unique, unpublished object can be rolled back.
  std::vector<PlacePtr> written;
  auto rollback = [&] {
    for (auto& p : written) try { p->remove(replacement, stop); } catch (...) {}
  };
  try {
    for (auto& p : targets) {
      if (!ready()) { rollback(); return 0; }
      p->put(replacement, encrypted, stop);
      written.push_back(p);
      if (p->get(replacement, 0, encrypted.size(), stop) != encrypted) throw damaged();
    }
    if (!ready()) { rollback(); return 0; }
  } catch (...) { rollback(); throw; }

  {
    std::lock_guard lock(m_);
    if (stamp == tree_.stamp() && stores == places_ && copies == copies_ && !pack_ && ops_.empty()) {
      store(replacement, encrypted);
      for (auto& p : targets) at_[p->id][replacement] = encrypted.size();
      op({{"o", "pack"}, {"p", replacement}, {"c", std::move(pieces)}});
      for (const auto& old : selected) op({{"o", "idle"}, {"p", old.name}, {"t", tree_.tick().toJson()}});
      commit();
      return selected.size();
    }
  }
  rollback();
  return 0;
}
}  // namespace ms
