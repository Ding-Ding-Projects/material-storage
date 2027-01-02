#pragma once
#include "places.h"

namespace ms {
/// Bot tokens never enter the account record. Only the paired chat and bot IDs do.
struct BotPairing {
  std::string challenge, fingerprint, username;
  int64_t expires = 0, bot = 0;
};
BotPairing beginBot(Http& h, const std::string& token, const json& config, const Stop* stop);
json finishBot(Http& h, const std::string& token, const BotPairing& pairing, const json& config, const Stop* stop);
void connectBot(Http& h, const json& p, const std::string& token, View vaultKey, const json& config, bool existing, const Stop* stop);
PlacePtr botPlace(Http& h, const json& p, const std::string& token, View vaultKey, const json& config);
std::string botDrawer(const std::string& vault, const std::string& id);
}  // namespace ms
