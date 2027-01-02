#include "names.h"
#include <array>
#include <chrono>

namespace ms {
static Bytes unname(std::string_view s) { Bytes o; uint32_t v = 0; int bits = 0; for (char c : s) { v = (v << 5) | uint32_t(c >= 'a' ? c - 'a' : c - '2' + 26); bits += 5; if (bits >= 8 && o.size() < 16) { bits -= 8; o.push_back(uint8_t(v >> bits)); v &= (1u << bits) - 1; } } return o; }
HiddenNames::HiddenNames(View vk) : key_(hash(32, vk, view("ms1 hidden names"))) {}
std::array<uint8_t, 8> HiddenNames::mark(char kind, View r) const { Bytes b{uint8_t(kind)}; b.insert(b.end(), r.begin(), r.end()); Bytes h = hash(16, view(key_), view(b)); std::array<uint8_t, 8> o; std::copy_n(h.begin(), 8, o.begin()); return o; }
std::string HiddenNames::make(char kind) const { Bytes r = random(8); auto m = mark(kind, view(r)); r.insert(r.end(), m.begin(), m.end()); return std::string(1, kind) + nameOf(view(r)); }
std::string HiddenNames::read(const std::string& n) const {
  if (n.size() != 27 || n[0] != 'p') return ""; for (size_t i = 1; i < n.size(); i++) if (!((n[i] >= 'a' && n[i] <= 'z') || (n[i] >= '2' && n[i] <= '7'))) return ""; Bytes b = unname(std::string_view(n).substr(1)); if (b.size() != 16 || nameOf(view(b)) != n.substr(1)) return "";
  for (char k : {'p', 'l'}) { auto m = mark(k, {b.data(), 8}); uint8_t d = 0; for (size_t i = 0; i < 8; i++) d |= m[i] ^ b[8 + i]; if (!d) return k == 'p' ? n : "l" + n.substr(1); } return "";
}
struct Hidden : Place {
  PlacePtr p; std::shared_ptr<const HiddenNames> n; std::mutex m; std::map<std::string, std::string> met;  // reading a name costs two hashes, and a place may hold a hundred thousand
  std::function<void(const Stop*)> before; std::mutex b_; int64_t sure = 0;
  Hidden(PlacePtr a, std::shared_ptr<const HiddenNames> b, std::function<void(const Stop*)> c) : p(std::move(a)), n(std::move(b)), before(std::move(c)) { id = p->id; kind = p->kind; extra = p->extra; reads = p->reads; last = p->last; }
  std::map<std::string, uint64_t> list(const Stop* s) override { auto all = p->list(s); std::map<std::string, uint64_t> o; std::lock_guard l(m); for (auto& [x, z] : all) { auto i = met.find(x); if (i == met.end()) i = met.emplace(x, n->read(x)).first; if (!i->second.empty()) o[i->second] = z; } return o; }
  void put(const std::string& x, const Bytes& b, const Stop* s) override { first(s); if (x[0] == 'l') p->putList(HiddenNames::out(x), b, s); else p->put(x, b, s); } void first(const Stop* s) { std::lock_guard l(b_); if (!before || (sure && nowMs() - sure < SURE)) return; before(s); sure = nowMs(); } static constexpr int64_t SURE = 10 * 60000;  // another device may have put something else there since
  Bytes get(const std::string& x, uint64_t a, uint64_t b, const Stop* s) override { return p->get(HiddenNames::out(x), a, b, s); } bool remove(const std::string& x, const Stop* s) override { return p->remove(HiddenNames::out(x), s); }
  json readRecord(const Stop* s) override { return p->readRecord(s); } void writeRecord(const json& r, const Stop* s) override { p->writeRecord(r, s); } int64_t pausedUntil() const override { return p->pausedUntil(); } json putShared(const std::string& x, const Bytes& b, const Stop* s) override { first(s); return p->putShared(x, b, s); }
  json repos() const override { return p->repos(); } void look(const Stop* s) override { p->look(s); } void home(const Stop* s) override { p->home(s); } void finish(const Stop* s) override { p->finish(s); } void without(int k, const Stop* s) override { p->without(k, s); } bool keepAll() const override { return p->keepAll(); }
};
/// One after the other: two drives that talk with one repository at the same moment would choose the same room in it.
struct Turns : Place {
  PlacePtr p; std::timed_mutex m; explicit Turns(PlacePtr a) : p(std::move(a)) { id = p->id; kind = p->kind; extra = p->extra; reads = p->reads; last = p->last; }
  std::unique_lock<std::timed_mutex> turn(const Stop* s) { std::unique_lock l(m, std::defer_lock); while (!l.try_lock_for(std::chrono::milliseconds(100))) if (s) s->check(); return l; }
  std::map<std::string, uint64_t> list(const Stop* s) override { auto l = turn(s); return p->list(s); } void put(const std::string& n, const Bytes& b, const Stop* s) override { auto l = turn(s); p->put(n, b, s); } Bytes get(const std::string& n, uint64_t a, uint64_t b, const Stop* s) override { return p->get(n, a, b, s); } bool remove(const std::string& n, const Stop* s) override { auto l = turn(s); return p->remove(n, s); }
  json readRecord(const Stop* s) override { return p->readRecord(s); } void writeRecord(const json& r, const Stop* s) override { auto l = turn(s); p->writeRecord(r, s); } int64_t pausedUntil() const override { return p->pausedUntil(); } json putShared(const std::string& n, const Bytes& b, const Stop* s) override { auto l = turn(s); return p->putShared(n, b, s); }
  void putList(const std::string& n, const Bytes& b, const Stop* s) override { auto l = turn(s); p->putList(n, b, s); } json repos() const override { return p->repos(); } void look(const Stop* s) override { auto l = turn(s); p->look(s); } void home(const Stop* s) override { auto l = turn(s); p->home(s); } void finish(const Stop* s) override { auto l = turn(s); p->finish(s); } void without(int k, const Stop* s) override { auto l = turn(s); p->without(k, s); } bool keepAll() const override { return p->keepAll(); }
};
PlacePtr inTurns(PlacePtr p) { return p ? std::make_shared<Turns>(std::move(p)) : p; }
PlacePtr hiddenPlace(PlacePtr p, std::shared_ptr<const HiddenNames> n, std::function<void(const Stop*)> before) { return p && n ? std::make_shared<Hidden>(std::move(p), std::move(n), std::move(before)) : p; }
}  // namespace ms
