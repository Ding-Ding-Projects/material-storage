// Bytes, text, keys of libsodium and errors: what everything else in the drive is written with.
#pragma once
#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <nlohmann/json.hpp>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

namespace ms {
using Bytes = std::vector<uint8_t>;
using View = std::basic_string_view<uint8_t>;
using json = nlohmann::json;
inline bool operator==(const std::string& a, const json& b) { return b.is_string() && b.get_ref<const std::string&>() == a; }
inline View view(const Bytes& b) { return {b.data(), b.size()}; }
inline View view(std::string_view s) { return {reinterpret_cast<const uint8_t*>(s.data()), s.size()}; }
inline Bytes bytes(std::string_view s) { return {s.begin(), s.end()}; }
inline std::string str(View v) { return {v.begin(), v.end()}; }

/// What went wrong, in words for a person. `code` is for the program.
struct Fault : std::runtime_error {
  std::string code; bool again = false; int64_t until = 0; int status = 0; std::string repo; int n = 0;  // a repository it is about
  Fault(std::string c, const std::string& m, bool a = false) : std::runtime_error(m), code(std::move(c)), again(a) {}
};
inline Fault damaged(const char* m = "This was changed or damaged, so it was not opened.") { return {"damaged", m}; }
inline Fault missing(const char* m = "This part is not there.") { return {"missing", m}; }
/// Thrown when someone stopped the work.
struct Stopped : Fault { Stopped() : Fault("stopped", "Stopped.") {} };

Bytes join(std::initializer_list<View> parts);
Bytes u64(uint64_t n);
uint64_t readU64(const uint8_t* p);
std::string b64(View b);            // base64url, no padding
std::string b64plain(View b);       // ordinary base64
Bytes unb64(std::string_view s);
std::string hex(View b);
std::string nameOf(View b);         // base32, small letters
std::string sheetText(View b);      // the recovery key on paper
bool fromSheet(std::string_view s, Bytes& out);

// Text. Names are compared the way every app of this storage does.
std::string nfc(std::string_view s);
std::string nfkc(std::string_view s);
std::string lower(std::string_view s);
std::string trim(std::string s);
size_t letters(std::string_view s);
bool goodUtf8(std::string_view s);
/// JSON from outside. Half a surrogate pair, which some programs write, does not spoil a whole list.
json parse(std::string_view s);

// Everything secret is done by libsodium.
void startCrypto();
Bytes random(size_t n);
Bytes hash(size_t n, View key, View data);
Bytes sha256(View data);
Bytes lock(View key, View nonce, View ad, View plain);
bool unlock(View key, View nonce, View ad, View box, uint8_t* out);
Bytes pwhash(size_t n, const std::string& password, View salt, uint64_t ops, uint64_t mem);
void wipe(Bytes& b);

Bytes deflate(View b);
Bytes inflate(View b, size_t most = size_t(1) << 31);

int64_t nowMs();
}  // namespace ms
