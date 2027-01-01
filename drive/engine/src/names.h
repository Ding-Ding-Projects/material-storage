// Names that only the key of a drive can tell from others: docs/DRIVES.md, section 3. Every drive but the first uses them.
#pragma once
#include "places.h"
#include <array>
#include <mutex>

namespace ms {
class HiddenNames {
 public:
  explicit HiddenNames(View vk); std::string make(char kind) const;
  static std::string out(const std::string& name) { return !name.empty() && name[0] == 'l' ? "p" + name.substr(1) : name; }
  /// The name behind one that a place shows, or "" when it belongs to somebody else.
  std::string read(const std::string& seen) const;
 private:
  std::array<uint8_t, 8> mark(char kind, View r) const; Bytes key_;
};
/// A storage place as one drive sees it: its own parts alone, under the names it knows them by.
/// The same place for several drives, which then take turns.
PlacePtr inTurns(PlacePtr p);
/// `before` runs once, before the first part goes there.
PlacePtr hiddenPlace(PlacePtr p, std::shared_ptr<const HiddenNames> names, std::function<void(const Stop*)> before = {});
}  // namespace ms
