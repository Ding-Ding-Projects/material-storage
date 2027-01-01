// Someone's own words in what the program says outside its pages: the icon beside the clock and the messages of Windows.
// The pages use ui/src/vocab.ts, and wording.test.mjs holds the two together.
#pragma once
#include "base.h"

namespace ms {
class Wording {
 public:
  Wording() = default;
  /// The pairs of the person's file, original to own. Anything else leaves the program's words as they are.
  explicit Wording(const json& entries);
  /// A whole word, or its simple plural, becomes the person's. The longest one wins. What follows a colon is a name or
  /// a path and is never touched.
  std::string operator()(std::string_view text) const;
 private:
  struct Pair { std::string from, to; }; std::map<char, std::vector<Pair>> by_; std::map<std::string, std::string, std::less<>> exact_;
};
}  // namespace ms
