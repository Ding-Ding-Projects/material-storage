// Files that are saved one after the other each make a small part and a list of their own. Before any of that is offered to
// a place for the first time, the small parts become a few full ones and the lists become one. The same idea as gather() in
// core/src/vault.js. Nobody else has heard of what is replaced here, so it can simply be written anew.
#include "vault.h"
#include <algorithm>

namespace ms {
static constexpr uint64_t MIB = 1 << 20, FULL = 16 * MIB - 8, AT_ONCE = 128 * MIB, LISTS = 16 * MIB;
size_t portion(const std::vector<Bytes>& parts);

void Vault::gather(const Stop* stop) {
  struct Part { std::string name; std::vector<std::pair<std::string, Piece>> pieces; };
  std::vector<std::string> lists; std::vector<Part> small; int64_t first = 0;
  auto offered = [&](const std::string& n) { return std::any_of(places_.begin(), places_.end(), [&](auto& p) { return has(p->id, n); }); };
  // Whether these are still the newest lists of this device, one after the other, and nobody else knows them.
  auto alone = [&] {
    if (lists != unsent_ || lists.empty()) return false;
    int64_t n = first; for (auto& l : lists) { auto i = madeBy_.find(l); if (i == madeBy_.end() || i->second.second != n++ || !seen_.count(l) || !here_.count(l) || covered(l) || offered(l)) return false; }
    return n == seq_ + 1;
  };
  {
    std::lock_guard l(m_); commit(); lists = unsent_; if (lists.size() < 2) return;
    first = madeBy_[lists.front()].second; if (!alone()) return;
    uint64_t all = 0;
    for (auto& n : lists) if (auto i = needs_.find(n); i != needs_.end()) for (auto& p : i->second.packs) {
      auto& in = tree_.inside(p); uint64_t size = 0; for (auto& [id, x] : in) size = std::max(size, x.at + x.length);
      if (in.empty() || size > FULL / 2 || all + size > AT_ONCE || tree_.idle(p) || tree_.dropped(p) || !here_.count(p) || offered(p)) continue;
      small.push_back({p, in}); all += size;
    }
  }
  json packs = json::array(), ops = json::array(); std::vector<std::pair<std::string, uint64_t>> made; std::set<std::string> gone; std::string list; Bytes box;
  auto undo = [&] { for (auto& [n, s] : made) local_->remove(n, nullptr); if (!list.empty()) local_->remove(list, nullptr); };
  try {
    json said = json::array(); uint64_t text = 0;
    for (auto& n : lists) { auto t = str(view(inflate(view(openObject(view(keys_.obj), n, view(local_->get(n, 0, UINT64_MAX, stop))))))); if ((text += t.size()) > LISTS) return; json j = parse(t); for (auto& o : j.at("ops")) said.push_back(std::move(o)); }
    for (size_t at = 0; at < small.size();) {
      if (stop) stop->check();
      size_t from = at; uint64_t size = 0; std::vector<Bytes> parts; std::vector<std::pair<std::string, Piece>> what; std::set<std::string> had;
      for (; at < small.size(); at++) {
        Bytes b = openObject(view(keys_.obj), small[at].name, view(local_->get(small[at].name, 0, UINT64_MAX, stop)));
        if (size && size + b.size() > FULL) break;
        for (auto& [id, x] : small[at].pieces) if (had.insert(id).second) { if (x.at > b.size() || x.length > b.size() - x.at) throw damaged(); parts.emplace_back(b.begin() + long(x.at), b.begin() + long(x.at + x.length)); what.emplace_back(id, x); }
        size += b.size();
      }
      if (at - from < 2) continue;
      std::vector<std::pair<json, Bytes>> next; for (size_t k = 0; k < parts.size();) {
        std::vector<Bytes> rest(std::make_move_iterator(parts.begin() + long(k)), std::make_move_iterator(parts.end())); size_t n = portion(rest); Bytes body; json c = json::array();
        for (size_t i = 0; i < n; i++) { auto& [id, x] = what[k + i]; c.push_back({id, body.size(), x.length, x.plain, x.squeezed ? 1 : 0}); body.insert(body.end(), rest[i].begin(), rest[i].end()); }
        std::move(rest.begin(), rest.end(), parts.begin() + long(k)); k += n; next.emplace_back(std::move(c), std::move(body));
      }
      if (next.size() >= at - from) continue;  // nothing is won
      for (auto& [c, body] : next) { auto name = make_('p'); Bytes b = seal(view(keys_.obj), name, view(body)); made.emplace_back(name, b.size()); local_->put(name, b, stop); packs.push_back({{"o", "pack"}, {"p", name}, {"c", std::move(c)}}); }
      for (size_t i = from; i < at; i++) gone.insert(small[i].name);
    }
    ops = packs; for (auto& o : said) if (o.value("o", "") != "pack" || !gone.count(o.at("p").get<std::string>())) ops.push_back(std::move(o));
    list = make_('l'); json j{{"v", 1}, {"dev", dev_}, {"seq", first}, {"ops", ops}}; auto t = j.dump(-1, ' ', false, json::error_handler_t::replace); box = seal(view(keys_.obj), list, view(deflate(view(t)))); local_->put(list, box, stop);
  } catch (const Stopped&) { undo(); throw; } catch (const std::exception&) { undo(); return; }  // then they go out as they are
  {
    std::lock_guard l(m_);
    if (!alone()) { undo(); return; }  // something new was written meanwhile. It is put together another time
    for (auto& [n, s] : made) { sizes_[n] = s; here_.insert(n); } for (auto& o : packs) tree_.apply(o); for (auto& p : gone) { tree_.unpack(p); here_.erase(p); sizes_.erase(p); }
    auto& got = got_[dev_]; for (auto& n : lists) { got.erase(madeBy_[n].second); seen_.erase(n); here_.erase(n); sizes_.erase(n); madeBy_.erase(n); needs_.erase(n); lists_--; }
    sizes_[list] = box.size(); here_.insert(list); seen_.insert(list); madeBy_[list] = {dev_, first}; got.insert(first); seq_ = lastOf_[dev_] = first; lists_++; needsOf(list, ops); unsent_ = {list};
  }
  // The newest list goes first and the parts go last. Wherever this ends, no number is skipped and no list speaks of a part that is gone.
  for (auto i = lists.rbegin(); i != lists.rend(); ++i) if (!local_->remove(*i, nullptr)) return;
  for (auto& p : gone) local_->remove(p, nullptr);
}
}  // namespace ms
