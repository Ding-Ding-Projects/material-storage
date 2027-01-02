#include "format.h"
#include <set>
#include <cstring>

namespace ms {
static View V(std::string_view s) { return view(s); }
VaultKeys::VaultKeys(View vk) : obj(hash(32, vk, V("ms1 objects"))), id(hash(32, vk, V("ms1 chunks"))), rec(hash(32, vk, V("ms1 record"))) {}
std::string newId() { return nameOf(view(random(16))); }
std::string cleanEmail(std::string_view e) { return lower(trim(nfkc(e))); }
Kdf kdfFor(std::string_view email, uint64_t ops, uint64_t mem) { const uint8_t zero = 0; auto e = cleanEmail(email); return {ops, mem, b64(view(hash(16, {}, view(join({V("ms1 salt"), {&zero, 1}, V(e)})))))}; }
KeyPair passwordKeys(std::string_view password, const json& k) {
  auto num = [&](const char* n) -> uint64_t { auto i = k.find(n); return i != k.end() && i->is_number_integer() && i->get<int64_t>() > 0 ? i->get<uint64_t>() : 0; };
  uint64_t ops = num("ops"), mem = num("mem");
  if (!k.is_object() || k.value("alg", "") != "argon2id13" || ops < 2 || ops > 10 || mem < (64ull << 20) || mem > (1024ull << 20)) throw damaged("This storage was locked in a way this app does not know.");
  Bytes salt = unb64(k.value("salt", "")); if (salt.size() != 16) throw damaged();
  Bytes o = pwhash(64, nfkc(password), view(salt), ops, mem); KeyPair r{{o.begin(), o.begin() + 32}, b64({o.data() + 32, 32})}; wipe(o); return r;
}
KeyPair recoveryKeys(std::string_view sheet) { Bytes r; if (!fromSheet(sheet, r)) throw Fault("wrong-password", "That is not a whole recovery key. It has 8 groups of 4 letters and digits."); return {hash(32, {}, view(join({V("ms1 recovery"), view(r)}))), b64(view(hash(32, {}, view(join({V("ms1 recovery proof"), view(r)})))))}; }
std::string newRecovery() { return sheetText(view(random(20))); }
std::string weakness(std::string_view password, std::string_view email) {
  std::string p = nfkc(password), low = lower(p), me = cleanEmail(email); me = me.substr(0, me.find('@')); size_t n = letters(p);
  if (n < 12) return "Use at least 12 characters.";
  std::set<std::string> kinds; for (size_t i = 0; i < low.size();) { size_t k = 1; while (i + k < low.size() && (low[i + k] & 0xC0) == 0x80) k++; kinds.insert(low.substr(i, k)); i += k; } if (kinds.size() < 6) return "Use more different characters.";
  bool easy = low.rfind("0123", 0) == 0 || low.rfind("1234", 0) == 0 || low.rfind("abcd", 0) == 0; for (size_t k = 1; k <= 5 && !easy; k++) if (p.size() % k == 0 && p.size() > k) { bool all = true; for (size_t i = k; i < p.size() && all; i++) all = p[i] == p[i - k]; easy = all; } if (easy) return "That is easy to guess. Use one that only you know.";
  if (n < 20) for (auto w : {"password", "passwort", "qwerty", "letmein", "iloveyou", "welcome", "dragon", "monkey", "football", "abc123", "admin"}) if (low.find(w) != std::string::npos) return "That has a word everyone tries first. Use another one.";
  if (n < 20 && me.size() > 3 && low.find(me) != std::string::npos) return "Leave your own name out of it.";
  return "";
}
static std::string slotAd(std::string_view kind, std::string_view vault) { return "ms1 slot " + std::string(kind) + " " + std::string(vault); }
std::string makeSlot(std::string_view kind, std::string_view vault, View key, View vk) { Bytes n = random(24); auto ad = slotAd(kind, vault); return b64(view(join({view(n), view(lock(key, view(n), V(ad), vk))}))); }
Bytes openSlot(std::string_view kind, std::string_view vault, View key, std::string_view slot) {
  Bytes b = unb64(slot), vk(32); auto ad = slotAd(kind, vault);
  if (b.size() != 72 || !unlock(key, {b.data(), 24}, V(ad), {b.data() + 24, 48}, vk.data())) throw Fault("wrong-password", kind == "recovery" ? "That recovery key does not open this storage." : "That password does not open this storage.");
  return vk;
}

static std::string recAd(const json& r) { return "ms1 record " + r.at("vault").get<std::string>() + " " + std::to_string(r.at("rev").get<int64_t>()); }
static std::string sealData(View vk, const json& r, const json& data) { Bytes n = random(24); auto ad = recAd(r); auto text = data.dump(-1, ' ', false, json::error_handler_t::replace); return b64(view(join({view(n), view(lock(view(VaultKeys(vk).rec), view(n), V(ad), V(text)))}))); }
static const json& checked(const json& r) {
  if (!r.is_object() || r.value("v", 0) != 1) throw damaged("This storage was made by a newer version of the app.");
  auto v = r.value("vault", ""); bool ok = v.size() == 26; for (char c : v) ok = ok && ((c >= 'a' && c <= 'z') || (c >= '2' && c <= '7'));
  if (!ok || !r.contains("rev") || !r["rev"].is_number_integer() || r["rev"].get<int64_t>() < 1 || !r.contains("slots") || !r["slots"].is_object() || !r.contains("data")) throw damaged();
  return r;
}
json makeRecord(const std::string& vault, View vk, const Kdf& kdf, View pk, View rk, const json& data) { json r{{"v", 1}, {"vault", vault}, {"rev", 1}, {"kdf", kdf.toJson()}, {"slots", {{"password", makeSlot("password", vault, pk, vk)}, {"recovery", makeSlot("recovery", vault, rk, vk)}}}}; r["data"] = sealData(vk, r, data); return r; }
json readRecord(const json& r, View vk) { Bytes b = unb64(checked(r).at("data").get<std::string>()); if (b.size() < 40) throw damaged(); Bytes p(b.size() - 40); auto ad = recAd(r); if (!unlock(view(VaultKeys(vk).rec), {b.data(), 24}, V(ad), {b.data() + 24, b.size() - 24}, p.data())) throw damaged(); return parse(str(view(p))); }
json nextRecord(const json& r, View vk, const json* data, const Kdf* kdf, const Bytes* pk) { json n = r; json d = data ? *data : readRecord(r, vk); n["rev"] = r.at("rev").get<int64_t>() + 1; if (kdf) n["kdf"] = kdf->toJson(); if (pk) n["slots"]["password"] = makeSlot("password", r.at("vault").get<std::string>(), view(*pk), vk); n["data"] = sealData(vk, n, d); return n; }
static json withoutSignIns(const json& x) { if (x.is_array()) { json o = json::array(); for (auto& e : x) o.push_back(withoutSignIns(e)); return o; } if (!x.is_object()) return x; json o = json::object(); for (auto& [k, v] : x.items()) if (k != "token" && k != "secret" && k != "password" && k != "refresh" && k != "key") o[k] = withoutSignIns(v); return o; }
// A record that moved to another host counts from 1 again. "past" in its data is how far it had come, so the newest copy at a place always has the highest number.
json publicCopy(const json& r, View vk) { json data = readRecord(r, vk), n{{"v", 1}, {"vault", r.at("vault")}, {"rev", r.at("rev").get<int64_t>() + data.value("past", int64_t(0))}, {"slots", {{"recovery", r.at("slots").at("recovery")}}}}; n["data"] = sealData(vk, n, withoutSignIns(data)); return n; }

size_t fits(size_t n) { for (size_t s = 65536; s <= (size_t(64) << 20); s *= 2) if (s >= n + 8) return s; return 0; }
std::string newName(char kind) { return std::string(1, kind) + nameOf(view(random(16))); }
bool isName(std::string_view n) { if (n.size() != 27 || !std::strchr("plrs", n[0])) return false; for (char c : n.substr(1)) if (!((c >= 'a' && c <= 'z') || (c >= '2' && c <= '7'))) return false; return true; }
static const uint8_t MAGIC[8] = {0x4d, 0x53, 0x56, 0x31, 1, 0, 0, 0}, LAST = 1, MORE = 0;
static Bytes nonceOf(View salt, uint64_t i) { return join({salt, view(u64(i))}); }
Bytes sealWith(View key, View content) {
  size_t size = fits(content.size()); if (!size) throw std::length_error("That is too much for one object.");
  Bytes salt = random(16), plain(FRAME), out(HEAD + size + (size + FRAME - 1) / FRAME * TAG); std::memcpy(out.data(), MAGIC, 8); std::memcpy(out.data() + 8, salt.data(), 16); size_t frames = (size + FRAME - 1) / FRAME;
  for (size_t i = 0; i < frames; i++) {
    size_t n = std::min(FRAME, size - i * FRAME); std::fill(plain.begin(), plain.end(), uint8_t(0)); size_t at = 0; if (!i) { auto l = u64(content.size()); std::memcpy(plain.data(), l.data(), 8); at = 8; }
    size_t from = i * FRAME + at - 8; if (from < content.size()) std::memcpy(plain.data() + at, content.data() + from, std::min(n - at, content.size() - from));
    Bytes box = lock(key, view(nonceOf(view(salt), i)), {i + 1 == frames ? &LAST : &MORE, 1}, {plain.data(), n}); std::memcpy(out.data() + HEAD + i * (FRAME + TAG), box.data(), box.size());
  }
  return out;
}
static Bytes keyOf(View objKey, std::string_view name) { return hash(32, objKey, V(name)); }
Bytes seal(View objKey, std::string_view name, View content) { return sealWith(view(keyOf(objKey, name)), content); }
static View headOf(View b) { if (b.size() < HEAD || std::memcmp(b.data(), MAGIC, 8)) throw damaged("This is not something this app stored."); return b.substr(8, 16); }
Bytes openWith(View key, View b) {
  View salt = headOf(b); size_t body = b.size() - HEAD, frames = (body + FRAME + TAG - 1) / (FRAME + TAG), size = body > frames * TAG ? body - frames * TAG : 0; if (size < 65536 || size > (size_t(64) << 20) || (size & (size - 1))) throw damaged();
  Bytes plain(size); for (size_t i = 0; i < frames; i++) if (!unlock(key, view(nonceOf(salt, i)), {i + 1 == frames ? &LAST : &MORE, 1}, b.substr(HEAD + i * (FRAME + TAG), FRAME + TAG), plain.data() + i * FRAME)) throw damaged();
  uint64_t n = readU64(plain.data()); if (n > size - 8) throw damaged(); std::memmove(plain.data(), plain.data() + 8, size_t(n)); plain.resize(size_t(n)); return plain;
}
Bytes openObject(View objKey, std::string_view name, View stored) { return openWith(view(keyOf(objKey, name)), stored); }
Bytes openRange(View objKey, std::string_view name, uint64_t size, uint64_t from, uint64_t length, const Get& get) {
  if (!length) return {}; if (size <= HEAD) throw damaged();
  Bytes key = keyOf(objKey, name); uint64_t frames = (size - HEAD + FRAME + TAG - 1) / (FRAME + TAG), a = (from + 8) / FRAME, b = (from + 8 + length - 1) / FRAME; if (b >= frames) throw damaged();
  uint64_t start = HEAD + a * (FRAME + TAG), end = std::min(size, HEAD + (b + 1) * (FRAME + TAG));
  // The head comes along when the first frame is wanted, so that is one request and not two.
  Bytes first, part; if (a == 0) { part = get(0, end); if (part.size() != end) throw damaged(); first.assign(part.begin(), part.begin() + HEAD); part.erase(part.begin(), part.begin() + HEAD); } else { first = get(0, HEAD); part = get(start, end); }
  Bytes salt(16); { View s = headOf(view(first)); std::memcpy(salt.data(), s.data(), 16); } if (part.size() != end - start) throw damaged();
  Bytes plain(part.size() - size_t(b - a + 1) * TAG); for (uint64_t i = a; i <= b; i++) if (!unlock(view(key), view(nonceOf(view(salt), i)), {i + 1 == frames ? &LAST : &MORE, 1}, view(part).substr(size_t(i - a) * (FRAME + TAG), FRAME + TAG), plain.data() + size_t(i - a) * FRAME)) throw damaged();
  size_t at = size_t(from + 8 - a * FRAME); if (at + length > plain.size()) throw damaged(); return {plain.begin() + long(at), plain.begin() + long(at + length)};
}
}  // namespace ms
