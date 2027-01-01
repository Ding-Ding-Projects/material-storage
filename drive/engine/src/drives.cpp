#include "drives.h"

namespace ms {
static const char* const SECRETS[] = {"token", "secret", "password", "refresh", "key"};
// What belongs to the account and not to one of its drives. A drive sees it as its own.
static const char* const COMMON[] = {"devices", "settings", "vpns"};
static std::string text(const json& j) { return j.dump(-1, ' ', false, json::error_handler_t::replace); }
static Fault gone() { return {"gone", "That drive is not there any more."}; }

static json opened(const json& x, const json& ins) {
  if (x.is_array()) { json o = json::array(); for (auto& e : x) o.push_back(opened(e, ins)); return o; } if (!x.is_object()) return x; json o = json::object(); for (auto& [k, v] : x.items()) if (k != "$" && k != "$k") o[k] = opened(v, ins);
  auto r = x.find("$"); if (r != x.end() && r->is_string() && ins.is_object()) { auto i = ins.find(r->get<std::string>()); if (i != ins.end() && i->is_object()) o.update(*i); } if (x.contains("$k") && x.contains("link")) o["key"] = x["link"]; return o;
}
json unpackDrives(const json& data) {
  json none{{"v", 1}, {"list", json::array()}, {"gone", json::array()}}; if (!data.is_object()) return none; auto i = data.find("drives"); if (i == data.end() || !i->is_string() || i->get_ref<const std::string&>().empty()) return none;
  json d = parse(str(view(inflate(view(unb64(i->get<std::string>())), size_t(64) << 20)))); if (!d.is_object() || d.value("v", 0) != 1) throw Fault("newer", "The drives of this account were changed by a newer version of the app. Update this one.");
  json ins = data.value("signIns", json::object()), l = json::array(); for (auto& x : d.value("list", json::array())) if (x.is_object() && x.contains("id") && x["id"].is_string()) { json y = x; y["data"] = opened(x.value("data", json::object()), ins); l.push_back(y); } d["list"] = l; if (!d.contains("gone") || !d["gone"].is_array()) d["gone"] = json::array(); return d;
}
void packDrives(json& data, const json& drives) {
  std::map<std::string, std::string> old; json was = data.value("signIns", json::object()), ins = json::object(); if (was.is_object()) for (auto& [k, v] : was.items()) old[text(v)] = k;
  std::function<json(const json&)> go = [&](const json& x) -> json {
    if (x.is_array()) { json o = json::array(); for (auto& e : x) o.push_back(go(e)); return o; } if (!x.is_object()) return x; json o = json::object(), hid = json::object(); bool link = x.contains("link") && x.contains("key") && x["key"] == x["link"];
    for (auto& [k, v] : x.items()) { bool secret = v.is_string() && std::find_if(std::begin(SECRETS), std::end(SECRETS), [&](auto s) { return k == s; }) != std::end(SECRETS); if (!secret) o[k] = go(v); else if (!(link && k == "key")) hid[k] = v; }
    if (link) o["$k"] = 1; if (hid.empty()) return o; auto t = text(hid); auto r = old.find(t); if (r == old.end()) r = old.emplace(t, b64(view(random(6)))).first; ins[r->second] = hid; o["$"] = r->second; return o; };
  json l = json::array(); for (auto& d : drives["list"]) { json y = d; y["data"] = go(d.value("data", json::object())); l.push_back(y); }
  json all = drives; all["v"] = 1; all["list"] = l; if (l.empty() && all.value("gone", json::array()).empty()) data.erase("drives"); else { auto t = text(all); data["drives"] = b64(view(deflate(view(t)))); } if (ins.empty()) data.erase("signIns"); else data["signIns"] = ins;
}
json* driveIn(json& d, const std::string& id) { for (auto& x : d["list"]) if (x["id"] == id) return &x; return nullptr; }

struct Inner : AccountHost {
  Outer o; std::string id; Inner(Outer a, std::string b) : o(std::move(a)), id(std::move(b)) {}
  json facts() const override { return {{"kind", "drive"}, {"id", id}}; }
  [[noreturn]] static void no() { throw Fault("refused", "The drive cannot do that."); } json create(const std::string&, const std::string&, const std::string&, const json&, const std::string&) override { no(); } json signIn(const std::string&, const std::string&) override { no(); }
  static std::string mark(const json& d) { return hex(view(hash(8, View{}, view(text(d))))); }
  /// The record of a drive is made here from that of the account. Nobody else ever gets it.
  json record(const json& data, int64_t rev) const {
    json all = unpackDrives(data); json* x = driveIn(all, id); if (!x || x->contains("leaving")) throw gone(); json d = (*x)["data"]; if (!d.is_object()) d = json::object(); for (auto k : COMMON) if (data.contains(k)) d[k] = data[k]; else d.erase(k);
    Bytes vk = unb64(x->at("vk").get<std::string>()); if (vk.size() != 32) throw gone(); json r{{"v", 1}, {"vault", id}, {"rev", std::max<int64_t>(1, rev)}, {"slots", json::object()}, {"data", ""}}; r = nextRecord(r, view(vk), &d); r["mark"] = mark(d); return r;
  }
  // The number only tells a changed record from one that is known already: another device counts on its own.
  json load(json& s) override { o.refresh(s.value("behind", false)); s.erase("behind"); json r = record(o.data(), s.value("rev", int64_t(0))); if (r["mark"] == s.value("mark", "")) return s.value("record", r); s["mark"] = r["mark"]; s["rev"] = r["rev"]; s["record"] = r; return r; }
  void save(json& s, const json& r) override {
    json now; o.change([&](json data) {
      json all = unpackDrives(data); json* x = driveIn(all, id); if (!x || x->contains("leaving")) throw gone(); Bytes vk = unb64(x->at("vk").get<std::string>()); json have = record(data, 1); if (have["mark"] != s.value("mark", "")) { s["behind"] = true; throw Fault("behind", "Another device changed the account a moment ago.", true); }
      json d = readRecord(r, view(vk)); now = d; for (auto k : COMMON) { if (d.contains(k)) data[k] = d[k]; d.erase(k); } (*x)["data"] = d; packDrives(data, all); return data; });
    json k = r; k["mark"] = mark(now); s["mark"] = k["mark"]; s["rev"] = r["rev"]; s["record"] = k;
  }
};
HostPtr driveHost(const Outer& o, const std::string& id) { return std::make_shared<Inner>(o, id); }
Account driveAccount(const Outer& o, const std::string& id, const std::string& email) {
  json all = unpackDrives(o.data()); json* x = driveIn(all, id); if (!x) throw gone(); auto h = std::make_shared<Inner>(o, id); Account a; a.host = h; a.email = email; a.vault = id; a.vk = unb64(x->at("vk").get<std::string>()); a.record = h->record(o.data(), 1); a.session = {{"mark", a.record["mark"]}, {"rev", a.record["rev"]}, {"record", a.record}}; a.data = readRecord(a.record, view(a.vk)); return a;
}
}  // namespace ms
