#include "base.h"
#include <chrono>
#include <cstring>
#include <sodium.h>
#include <utf8proc.h>
#include <zlib.h>

namespace ms {
Bytes join(std::initializer_list<View> parts) { size_t n = 0; for (auto p : parts) n += p.size(); Bytes o; o.reserve(n); for (auto p : parts) o.insert(o.end(), p.begin(), p.end()); return o; }
Bytes u64(uint64_t n) { Bytes b(8); for (int i = 0; i < 8; i++) b[i] = uint8_t(n >> (8 * i)); return b; }
uint64_t readU64(const uint8_t* p) { uint64_t n = 0; for (int i = 7; i >= 0; i--) n = n << 8 | p[i]; return n; }

static std::string base64(View b, int variant) { std::string s(sodium_base64_encoded_len(b.size(), variant), 0); sodium_bin2base64(s.data(), s.size(), b.data(), b.size(), variant); s.resize(std::strlen(s.c_str())); return s; }
std::string b64(View b) { return base64(b, sodium_base64_VARIANT_URLSAFE_NO_PADDING); }
std::string b64plain(View b) { return base64(b, sodium_base64_VARIANT_ORIGINAL); }
Bytes unb64(std::string_view s) {
  Bytes o(s.size() * 3 / 4 + 3); size_t n = 0; const char* end = nullptr;
  if (sodium_base642bin(o.data(), o.size(), s.data(), s.size(), nullptr, &n, &end, sodium_base64_VARIANT_URLSAFE_NO_PADDING) != 0 || end != s.data() + s.size()) throw damaged("That is not base64url text.");
  o.resize(n); return o;
}
std::string hex(View b) { std::string s(b.size() * 2 + 1, 0); sodium_bin2hex(s.data(), s.size(), b.data(), b.size()); s.pop_back(); return s; }
static std::string base32(View b, const char* set) { std::string o; uint32_t v = 0; int bits = 0; for (uint8_t x : b) { v = v << 8 | x; bits += 8; while (bits >= 5) { bits -= 5; o += set[v >> bits & 31]; } v &= (1u << bits) - 1; } if (bits) o += set[v << (5 - bits) & 31]; return o; }
std::string nameOf(View b) { return base32(b, "abcdefghijklmnopqrstuvwxyz234567"); }
static const char* SHEET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";  // no 0, 1, I or O
std::string sheetText(View b) { std::string s = base32(b, SHEET), o; for (size_t i = 0; i < s.size(); i++) { if (i && i % 4 == 0) o += ' '; o += s[i]; } return o; }
bool fromSheet(std::string_view s, Bytes& out) {
  out.clear(); uint32_t v = 0; int bits = 0, n = 0;
  for (char c : s) { if (c == ' ' || c == '-' || c == '\t' || c == '\r' || c == '\n') continue; if (c >= 'a' && c <= 'z') c = char(c - 32); const char* p = c ? std::strchr(SHEET, c) : nullptr; if (!p) return false; n++; v = v << 5 | uint32_t(p - SHEET); bits += 5; if (bits >= 8) { bits -= 8; out.push_back(uint8_t(v >> bits)); v &= (1u << bits) - 1; } }
  return n == 32;
}

static std::string mapText(std::string_view s, int options) { utf8proc_uint8_t* r = nullptr; auto n = utf8proc_map(reinterpret_cast<const utf8proc_uint8_t*>(s.data()), utf8proc_ssize_t(s.size()), &r, utf8proc_option_t(options)); if (n < 0) return std::string(s); std::string o(reinterpret_cast<char*>(r), size_t(n)); std::free(r); return o; }
std::string nfc(std::string_view s) { return mapText(s, UTF8PROC_STABLE | UTF8PROC_COMPOSE); }
std::string nfkc(std::string_view s) { return mapText(s, UTF8PROC_STABLE | UTF8PROC_COMPOSE | UTF8PROC_COMPAT); }
std::string lower(std::string_view s) {
  std::string o; const auto* p = reinterpret_cast<const utf8proc_uint8_t*>(s.data()); auto left = utf8proc_ssize_t(s.size());
  while (left > 0) { utf8proc_int32_t c; auto n = utf8proc_iterate(p, left, &c); if (n < 1) { o += char(*p); n = 1; } else if (c == 0x130) o += "i\xCC\x87"; else { utf8proc_uint8_t b[4]; auto k = utf8proc_encode_char(utf8proc_tolower(c), b); o.append(reinterpret_cast<char*>(b), size_t(k)); } p += n; left -= n; }
  return o;
}
std::string trim(std::string s) {
  static const char* const ws[] = {" ", "\t", "\n", "\r", "\v", "\f", "\xC2\xA0", "\xE3\x80\x80", "\xEF\xBB\xBF", "\xE2\x80\xA8", "\xE2\x80\xA9"};
  for (bool more = true; more;) { more = false; for (auto w : ws) { size_t n = std::strlen(w); if (s.size() >= n && s.compare(0, n, w) == 0) { s.erase(0, n); more = true; } if (s.size() >= n && s.compare(s.size() - n, n, w) == 0) { s.erase(s.size() - n); more = true; } } }
  return s;
}
size_t letters(std::string_view s) { size_t n = 0; for (char c : s) n += (c & 0xC0) != 0x80; return n; }
bool goodUtf8(std::string_view s) { const auto* p = reinterpret_cast<const utf8proc_uint8_t*>(s.data()); auto left = utf8proc_ssize_t(s.size()); while (left > 0) { utf8proc_int32_t c; auto n = utf8proc_iterate(p, left, &c); if (n < 1) return false; p += n; left -= n; } return true; }
json parse(std::string_view s) {
  json j = json::parse(s, nullptr, false); if (!j.is_discarded()) return j;
  std::string t(s); auto half = [&](size_t i) { if (i + 6 > t.size() || t[i] != '\\' || t[i + 1] != 'u') return 0; int v = int(std::strtol(t.substr(i + 2, 4).c_str(), nullptr, 16)); return v >= 0xD800 && v < 0xDC00 ? 1 : v >= 0xDC00 && v < 0xE000 ? 2 : 0; };
  for (size_t i = 0; i + 1 < t.size(); i++) if (t[i] == '\\') { int h = half(i); if (h == 1 && half(i + 6) == 2) i += 11; else if (h) { t.replace(i, 6, "\\ufffd"); i += 5; } else i++; }
  j = json::parse(t, nullptr, false); if (j.is_discarded()) throw damaged(); return j;
}

void startCrypto() { if (sodium_init() < 0) throw std::runtime_error("libsodium did not start."); }
Bytes random(size_t n) { Bytes b(n); randombytes_buf(b.data(), n); return b; }
Bytes hash(size_t n, View key, View data) { Bytes o(n); if (crypto_generichash(o.data(), n, data.data(), data.size(), key.empty() ? nullptr : key.data(), key.size())) throw std::runtime_error("hash"); return o; }
Bytes sha256(View d) { Bytes o(32); crypto_hash_sha256(o.data(), d.data(), d.size()); return o; }
Bytes lock(View key, View nonce, View ad, View plain) { Bytes o(plain.size() + 16); unsigned long long n; crypto_aead_xchacha20poly1305_ietf_encrypt(o.data(), &n, plain.data(), plain.size(), ad.data(), ad.size(), nullptr, nonce.data(), key.data()); return o; }
bool unlock(View key, View nonce, View ad, View box, uint8_t* out) { if (box.size() < 16) return false; unsigned long long n; return crypto_aead_xchacha20poly1305_ietf_decrypt(out, &n, nullptr, box.data(), box.size(), ad.data(), ad.size(), nonce.data(), key.data()) == 0; }
Bytes pwhash(size_t n, const std::string& password, View salt, uint64_t ops, uint64_t mem) { Bytes o(n); if (crypto_pwhash(o.data(), n, password.data(), password.size(), salt.data(), ops, size_t(mem), crypto_pwhash_ALG_ARGON2ID13)) throw Fault("memory", "There is not enough free memory to open this. Close something and try again.", true); return o; }
void wipe(Bytes& b) { if (!b.empty()) sodium_memzero(b.data(), b.size()); b.clear(); }

Bytes deflate(View b) {
  z_stream z{}; if (deflateInit2(&z, 6, Z_DEFLATED, -15, 8, Z_DEFAULT_STRATEGY) != Z_OK) throw std::bad_alloc();
  Bytes o(deflateBound(&z, uLong(b.size()))); z.next_in = const_cast<Bytef*>(b.data()); z.avail_in = uInt(b.size()); z.next_out = o.data(); z.avail_out = uInt(o.size()); int r = ::deflate(&z, Z_FINISH); o.resize(z.total_out); deflateEnd(&z); if (r != Z_STREAM_END) throw std::runtime_error("deflate"); return o;
}
Bytes inflate(View b, size_t most) {
  z_stream z{}; if (inflateInit2(&z, -15) != Z_OK) throw std::bad_alloc();
  Bytes o(std::max<size_t>(65536, b.size() * 3)); z.next_in = const_cast<Bytef*>(b.data()); z.avail_in = uInt(b.size()); int r;
  do { if (z.total_out == o.size()) { if (o.size() >= most) { inflateEnd(&z); throw damaged(); } o.resize(std::min(most, o.size() * 2)); } z.next_out = o.data() + z.total_out; z.avail_out = uInt(std::min<size_t>(o.size() - z.total_out, 1u << 30)); r = ::inflate(&z, Z_NO_FLUSH); } while (r == Z_OK);
  o.resize(z.total_out); inflateEnd(&z); if (r != Z_STREAM_END) throw damaged(); return o;
}
int64_t nowMs() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count(); }
}  // namespace ms
