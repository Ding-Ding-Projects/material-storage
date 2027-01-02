#pragma once
#include "base.h"

namespace ms {
// Match the joining record and clock-skew limit used in core/src/storage.js.
inline constexpr int64_t JOIN_TURN = 20 * 60000;
inline int64_t joiningUntil(const json& account, const std::string& device) {
  auto it = account.find("joining");
  if (it == account.end() || !it->is_object() || it->value("dev", "") != device) return 0;
  return it->value("until", int64_t(0));
}
inline bool busyJoining(const json& account, const std::string& device, int64_t now) {
  auto it = account.find("joining");
  if (it == account.end() || !it->is_object() || it->value("dev", "") == device) return false;
  auto until = it->value("until", int64_t(0));
  return until > now && until < now + 2 * JOIN_TURN;
}
}  // namespace ms
