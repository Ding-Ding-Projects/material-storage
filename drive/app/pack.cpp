#include "host.h"
#include <fstream>
#include <zlib.h>

namespace ms {
void Pack::open(const fs::path& exe) {
  file_ = exe; std::ifstream f(exe, std::ios::binary | std::ios::ate); int64_t end = f.tellg(); if (end < 24) return; uint8_t t[24]; f.seekg(end - 24); f.read(reinterpret_cast<char*>(t), 24); if (!f || std::memcmp(t + 16, "MSDRIVE1", 8)) return;
  uint64_t from = readU64(t), n = readU64(t + 8); if (from + n > uint64_t(end)) return; std::string j(size_t(n), 0); f.seekg(std::streamoff(from)); f.read(j.data(), std::streamsize(n)); json x = json::parse(j, nullptr, false); if (!x.is_object()) return; about = x.value("about", json::object()); for (auto& [k, v] : x["files"].items()) at_[k] = {v[0], v[1], v[2]};
}
Bytes Pack::read(const std::string& name) const {
  auto i = at_.find(name); if (i == at_.end()) throw missing(); auto& p = i->second; Bytes in(size_t(p.stored)), out(size_t(p.size)); std::ifstream f(file_, std::ios::binary); f.seekg(std::streamoff(p.from)); f.read(reinterpret_cast<char*>(in.data()), std::streamsize(in.size())); if (!f) throw damaged(); if (p.stored == p.size) return in; uLongf n = uLongf(out.size()); if (uncompress(out.data(), &n, in.data(), uLong(in.size())) != Z_OK || n != out.size()) throw damaged(); return out;
}
void Pack::put(const std::string& name, const fs::path& to) const { fs::create_directories(to.parent_path()); auto b = read(name); std::ofstream f(to, std::ios::binary | std::ios::trunc); f.write(reinterpret_cast<const char*>(b.data()), std::streamsize(b.size())); f.close(); if (!f) throw Fault("full", "The disk is full."); }
}  // namespace ms
