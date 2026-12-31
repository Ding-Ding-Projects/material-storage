// docs/VAULT-FORMAT.md, sections 1 to 3: keys, the account record and stored objects.
#pragma once
#include "base.h"

namespace ms {
struct Kdf { uint64_t ops = 3, mem = 256ull << 20; std::string salt; json toJson() const { return {{"alg", "argon2id13"}, {"ops", ops}, {"mem", mem}, {"salt", salt}}; } };
struct KeyPair { Bytes key; std::string proof; };
struct VaultKeys { Bytes obj, id, rec; explicit VaultKeys(View vk); };

std::string newId();
std::string cleanEmail(std::string_view e);
Kdf kdfFor(std::string_view email, uint64_t ops = 3, uint64_t mem = 256ull << 20);
KeyPair passwordKeys(std::string_view password, const json& kdf);
KeyPair recoveryKeys(std::string_view sheet);
std::string newRecovery();
/// Why a password is too weak, or "".
std::string weakness(std::string_view password, std::string_view email);
std::string makeSlot(std::string_view kind, std::string_view vault, View key, View vk);
Bytes openSlot(std::string_view kind, std::string_view vault, View key, std::string_view slot);

json makeRecord(const std::string& vault, View vk, const Kdf& kdf, View passwordKey, View recoveryKey, const json& data);
json readRecord(const json& r, View vk);
json nextRecord(const json& r, View vk, const json* data, const Kdf* kdf = nullptr, const Bytes* passwordKey = nullptr);
json publicCopy(const json& r, View vk);

constexpr size_t FRAME = 262144, TAG = 16, HEAD = 24, MOST = (size_t(64) << 20) - 8;
size_t fits(size_t n);
std::string newName(char kind);
bool isName(std::string_view n);
Bytes seal(View objKey, std::string_view name, View content);
Bytes sealWith(View key, View content);
Bytes openObject(View objKey, std::string_view name, View stored);
Bytes openWith(View key, View stored);
using Get = std::function<Bytes(uint64_t from, uint64_t to)>;
Bytes openRange(View objKey, std::string_view name, uint64_t size, uint64_t from, uint64_t length, const Get& get);
}  // namespace ms
