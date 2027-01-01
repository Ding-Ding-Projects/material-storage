#include "names.h"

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
  Hidden(PlacePtr a, std::shared_ptr<const HiddenNames> b) : p(std::move(a)), n(std::move(b)) { id = p->id; kind = p->kind; extra = p->extra; reads = p->reads; last = p->last; }
  std::map<std::string, uint64_t> list(const Stop* s) override { auto all = p->list(s); std::map<std::string, uint64_t> o; std::lock_guard l(m); for (auto& [x, z] : all) { auto i = met.find(x); if (i == met.end()) i = met.emplace(x, n->read(x)).first; if (!i->second.empty()) o[i->second] = z; } return o; }
  void put(const std::string& x, const Bytes& b, const Stop* s) override { p->put(HiddenNames::out(x), b, s); } Bytes get(const std::string& x, uint64_t a, uint64_t b, const Stop* s) override { return p->get(HiddenNames::out(x), a, b, s); } bool remove(const std::string& x, const Stop* s) override { return p->remove(HiddenNames::out(x), s); }
  // The copy of the record at a place is that of the whole account. Only the account writes it.
  json readRecord(const Stop* s) override { return p->readRecord(s); } int64_t pausedUntil() const override { return p->pausedUntil(); } json putShared(const std::string& x, const Bytes& b, const Stop* s) override { return p->putShared(x, b, s); }
};
PlacePtr hiddenPlace(PlacePtr p, std::shared_ptr<const HiddenNames> n) { return p && n ? std::make_shared<Hidden>(std::move(p), std::move(n)) : p; }
}  // namespace ms
