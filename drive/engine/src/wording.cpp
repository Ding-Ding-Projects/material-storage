#include "wording.h"
#include <algorithm>

namespace ms {
static char low(char c) { return c >= 'A' && c <= 'Z' ? char(c + 32) : c; }
static std::string low(std::string s) { for (char& c : s) c = low(c); return s; }
static bool letter(char c) { return (low(c) >= 'a' && low(c) <= 'z') || (c >= '0' && c <= '9') || c == '_'; }
Wording::Wording(const json& entries) {
  if (!entries.is_object()) return;
  std::map<std::string, std::string> all;
  for (auto& [k, v] : entries.items()) if (v.is_string() && !trim(k).empty() && !v.get_ref<const std::string&>().empty()) { exact_[k] = v; all.emplace(low(k), v); }
  for (auto& [k, v] : all) { auto own = exact_.find(k); by_[k[0]].push_back({k, own == exact_.end() ? v : own->second}); }
  for (auto& [c, l] : by_) std::stable_sort(l.begin(), l.end(), [](auto& a, auto& b) { return a.from.size() > b.from.size(); });
}
std::string Wording::operator()(std::string_view text) const {
  if (by_.empty()) return std::string(text);
  std::string o; size_t i = 0, names = text.find(": "), end = names == std::string_view::npos ? text.size() : names + 1;
  auto edge = [&](size_t at, char c) { return !letter(c) || at >= end || !letter(text[at]); };
  while (i < end) {
    auto l = by_.find(low(text[i])); size_t took = 0;
    if (l != by_.end()) for (auto& p : l->second) {
      size_t n = p.from.size(); if (i + n > end || (letter(p.from[0]) && i && letter(text[i - 1]))) continue;
      size_t k = 0; while (k < n && low(text[i + k]) == p.from[k]) k++; if (k < n) continue;
      auto tail = [&](std::string_view s) { if (!letter(p.from.back()) || i + n + s.size() > end) return false; for (size_t j = 0; j < s.size(); j++) if (low(text[i + n + j]) != s[j]) return false; return edge(i + n + s.size(), 's'); };
      size_t more = tail("s") ? 1 : tail("es") ? 2 : 0; if (!more && !edge(i + n, p.from.back())) continue;
      auto own = exact_.find(text.substr(i, n)); std::string to = own == exact_.end() ? p.to : own->second;
      if (own == exact_.end() && text[i] >= 'A' && text[i] <= 'Z' && to[0] >= 'a' && to[0] <= 'z') to[0] = char(to[0] - 32);
      o += to; if (more) o += 's'; took = n + more; break;
    }
    if (took) i += took; else o += text[i++];
  }
  return o.append(text.substr(end));
}
}  // namespace ms
