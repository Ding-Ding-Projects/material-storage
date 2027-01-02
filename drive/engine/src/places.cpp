#include "places.h"
#include <algorithm>
#include <condition_variable>
#include <cstdio>
#include <fstream>
#include <optional>
#include <regex>
#include <set>
#ifdef _WIN32
#define NOMINMAX
#include <windows.h>
#else
#include <fcntl.h>
#include <unistd.h>
#endif

namespace ms {
namespace fs = std::filesystem;
fs::path pathOf(std::string_view s) { return fs::path(std::u8string(s.begin(), s.end())); }
std::string textOf(const fs::path& p) { auto u = p.u8string(); return {u.begin(), u.end()}; }
static Fault full() { return {"full", "The disk is full."}; }

void saveFile(const fs::path& p, View b) {
  fs::create_directories(p.parent_path()); fs::path t = p; t += "." + hex(view(random(4))) + ".part"; std::error_code e;
#ifdef _WIN32
  HANDLE h = CreateFileW(t.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr); if (h == INVALID_HANDLE_VALUE) { if (GetLastError() == ERROR_DISK_FULL) throw full(); throw std::runtime_error("The disk refused a file."); }
  bool ok = true; DWORD why = 0; for (size_t at = 0; ok && at < b.size();) { DWORD n = 0; ok = WriteFile(h, b.data() + at, DWORD(std::min<size_t>(b.size() - at, 1 << 26)), &n, nullptr); why = GetLastError(); at += n; } if (ok && !FlushFileBuffers(h)) { ok = false; why = GetLastError(); } CloseHandle(h);
  if (!ok) { fs::remove(t, e); if (why == ERROR_DISK_FULL || why == ERROR_HANDLE_DISK_FULL) throw full(); throw std::runtime_error("The disk refused a file."); }
  // A virus scanner or another reader may still have the old file open, so that is tried again.
  for (int i = 0;; i++) { if (MoveFileExW(t.c_str(), p.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) return; if (i >= 9) { fs::remove(t, e); throw std::runtime_error("The disk refused a file."); } Sleep(15u << std::min(i, 5)); }
#else
  int f = ::open(t.c_str(), O_WRONLY | O_CREAT | O_EXCL, 0600); if (f < 0) { if (errno == ENOSPC) throw full(); throw std::runtime_error("The disk refused a file."); }
  bool ok = true; for (size_t at = 0; ok && at < b.size();) { auto n = ::write(f, b.data() + at, b.size() - at); if (n < 0) ok = false; else at += size_t(n); } int why = errno; if (ok && fsync(f)) { ok = false; why = errno; } ::close(f);
  if (!ok) { fs::remove(t, e); if (why == ENOSPC) throw full(); throw std::runtime_error("The disk refused a file."); } fs::rename(t, p);
#endif
}
Bytes readFile(const fs::path& p) { std::ifstream f(p, std::ios::binary | std::ios::ate); if (!f) throw missing(); Bytes b(size_t(f.tellg())); f.seekg(0); if (!b.empty() && !f.read(reinterpret_cast<char*>(b.data()), std::streamsize(b.size()))) throw std::runtime_error("A file could not be read."); return b; }

namespace {
struct Folder : Place {
  fs::path dir; explicit Folder(fs::path d, std::string i) : dir(std::move(d)) { id = std::move(i); kind = "folder"; }
  fs::path at(const std::string& n) const { if (!isName(n)) throw Fault("refused", "That is not a name of ours."); return dir / n.substr(1, 2) / n; }
  std::map<std::string, uint64_t> list(const Stop*) override { std::map<std::string, uint64_t> o; std::error_code e; if (!fs::is_directory(dir, e)) { if (id != "here" && !fs::exists(dir.parent_path(), e)) throw Fault("offline", "That folder is not there right now.", true); return o; } for (auto& d : fs::directory_iterator(dir, e)) if (d.is_directory(e) && d.path().filename().native().size() == 2) for (auto& f : fs::directory_iterator(d.path(), e)) { auto n = textOf(f.path().filename()); if (isName(n)) o[n] = f.file_size(e); } return o; }
  void put(const std::string& n, const Bytes& b, const Stop*) override { saveFile(at(n), view(b)); }
  Bytes get(const std::string& n, uint64_t from, uint64_t to, const Stop*) override { std::ifstream f(at(n), std::ios::binary | std::ios::ate); if (!f) throw missing(); uint64_t end = std::min<uint64_t>(to, uint64_t(f.tellg())); Bytes b(size_t(end > from ? end - from : 0)); f.seekg(std::streamoff(from)); if (!b.empty() && !f.read(reinterpret_cast<char*>(b.data()), std::streamsize(b.size()))) throw std::runtime_error("A file could not be read."); return b; }
  bool remove(const std::string& n, const Stop*) override { std::error_code e; fs::remove(at(n), e); return !e; }
  json readRecord(const Stop*) override { try { return parse(str(view(readFile(dir / "record.json")))); } catch (const Fault& f) { if (f.code == "missing") return nullptr; throw; } }
  void writeRecord(const json& r, const Stop*) override { auto t = r.dump(); saveFile(dir / "record.json", view(t)); }
};
struct Memory : Place {
  std::mutex m; std::map<std::string, Bytes> all; json rec; explicit Memory(std::string i) { id = std::move(i); kind = "memory"; }
  std::map<std::string, uint64_t> list(const Stop*) override { std::lock_guard l(m); std::map<std::string, uint64_t> o; for (auto& [k, v] : all) o[k] = v.size(); return o; }
  void put(const std::string& n, const Bytes& b, const Stop*) override { std::lock_guard l(m); all[n] = b; }
  Bytes get(const std::string& n, uint64_t a, uint64_t b, const Stop*) override { std::lock_guard l(m); auto i = all.find(n); if (i == all.end()) throw missing(); b = std::min<uint64_t>(b, i->second.size()); return {i->second.begin() + long(std::min(a, b)), i->second.begin() + long(b)}; }
  bool remove(const std::string& n, const Stop*) override { std::lock_guard l(m); all.erase(n); return true; }
  json readRecord(const Stop*) override { return rec; } void writeRecord(const json& r, const Stop*) override { rec = r; }
};
struct Host : Place {
  Http& http; std::string base; std::function<std::string()> token; Host(Http& h, std::string b, std::function<std::string()> t, std::string i) : http(h), base(std::move(b)), token(std::move(t)) { id = std::move(i); kind = "host"; }
  Response call(const std::string& method, const std::string& path, const Stop* s, Request r = {}) {
    r.method = method; r.url = base + "/api/v1/" + path; r.headers.emplace_back("authorization", "Bearer " + token()); r.seconds = 1800; Response a;
    try { a = http.send(r, s); } catch (const Unreached&) { throw Fault("offline", "Your own host does not answer.", true); }
    if (a.ok()) return a; if (a.status == 404) throw missing(); if (a.status == 401) throw Fault("sign-in", "Sign in at your own host again."); if (a.status == 507) throw Fault("full", "Your own host is full."); throw Fault("refused", "Your own host did not accept that.", a.status >= 500);
  }
  std::map<std::string, uint64_t> list(const Stop* s) override { std::map<std::string, uint64_t> o; json j = call("GET", "parts", s).parsed(); for (auto& [k, v] : j.at("parts").items()) if (isName(k)) o[k] = v.get<uint64_t>(); return o; }
  void put(const std::string& n, const Bytes& b, const Stop* s) override { Request r; r.body = b; r.hasBody = true; r.headers = {{"content-type", "application/octet-stream"}}; call("PUT", "parts/" + n, s, r); }
  Bytes get(const std::string& n, uint64_t a, uint64_t b, const Stop* s) override { Request r; if (a || b != UINT64_MAX) r.headers = {{"range", "bytes=" + std::to_string(a) + "-" + (b == UINT64_MAX ? "" : std::to_string(b - 1))}}; return call("GET", "parts/" + n, s, r).body; }
  bool remove(const std::string& n, const Stop* s) override { call("DELETE", "parts/" + n, s); return true; }
  json putShared(const std::string& n, const Bytes& b, const Stop* s) override { put(n, b, s); return {{"where", {{"h", base}}}, {"page", base + "/open"}}; }
};

std::string range(uint64_t a, uint64_t b) { return "bytes=" + std::to_string(a) + "-" + std::to_string(b - 1); }
Bytes cut(Bytes b, uint64_t from, uint64_t end) { if (b.size() == end - from) return b; if (b.size() < end) throw damaged(); return {b.begin() + long(from), b.begin() + long(end)}; }  // a server that ignores the range sends all of it

struct Github : Place {
  struct Rel { int64_t id; int n; size_t count; std::vector<int64_t> broken; }; struct Part { int64_t id; uint64_t size; int release; };
  std::string owner, repo, token; GithubAt at; Talker t; std::mutex m, loading; std::map<std::string, Part> parts; std::vector<Rel> rels; bool loaded = false;
  Github(Http& h, std::string o, std::string r, std::string k, GithubAt a) : owner(std::move(o)), repo(std::move(r)), token(std::move(k)), at(std::move(a)), t(h, "GitHub", at.gap) { id = "github " + owner + "/" + repo; kind = "github"; }
  std::string base() const { return at.api + "/repos/" + owner + "/" + repo; }
  Request rq(const std::string& method, const std::string& url, const char* accept = "application/vnd.github+json") const { Request r; r.method = method; r.url = url; r.headers = {{"accept", accept}, {"x-github-api-version", "2022-11-28"}}; if (!token.empty()) r.headers.emplace_back("authorization", "Bearer " + token); return r; }
  Request rq(const std::string& method, const std::string& url, const json& body) const { auto r = rq(method, url); r.body = bytes(body.dump()); r.hasBody = true; r.headers.emplace_back("content-type", "application/json"); return r; }
  json pages(const std::string& url, const Stop* s) { json out = json::array(); for (int p = 1;; p++) { json l = t.ask(rq("GET", url + "?per_page=100&page=" + std::to_string(p)), {}, s).parsed(); for (auto& x : l) out.push_back(x); if (l.size() < 100) return out; } }
  void load(const Stop* s) {
    std::lock_guard one(loading); std::map<std::string, Part> found; std::vector<Rel> rs; static const std::regex tag("parts-(\\d+)");
    for (auto& r : pages(base() + "/releases", s)) { std::smatch k; std::string n = r.value("tag_name", ""); if (std::regex_match(n, k, tag) && std::stoi(k[1])) rs.push_back({r.at("id"), std::stoi(k[1]), 0, {}}); }
    for (auto& r : rs) { json l = pages(base() + "/releases/" + std::to_string(r.id) + "/assets", s); r.count = l.size(); for (auto& a : l) { std::string n = a.at("name"); if (n.size() > 4 && n.compare(n.size() - 4, 4, ".bin") == 0) n.resize(n.size() - 4); if (isName(n)) { if (a.value("state", "") == "uploaded") found[n] = {a.at("id"), a.at("size"), r.n}; else r.broken.push_back(a.at("id")); } } }
    std::sort(rs.begin(), rs.end(), [](auto& a, auto& b) { return a.n < b.n; });
    // What a broken upload left behind takes up a name, so it goes.
    if (!token.empty()) for (auto& r : rs) for (auto i : r.broken) { t.ask(rq("DELETE", base() + "/releases/assets/" + std::to_string(i)), {404}, s); r.count--; }
    std::lock_guard l(m); parts = std::move(found); rels = std::move(rs); loaded = true;
  }
  Rel room(const Stop* s) {
    if (!loaded) load(s); int next = 1; { std::lock_guard l(m); for (auto& r : rels) if (r.count < at.perRelease) return r; if (!rels.empty()) next = rels.back().n + 1; } t.pace(s);
    std::string n = std::to_string(next); json made = t.ask(rq("POST", base() + "/releases", json{{"tag_name", "parts-" + n}, {"name", "Locked parts " + n}, {"body", "Locked files. They cannot be opened without a key that is not here."}, {"make_latest", "false"}}), {}, s).parsed();
    Rel r{made.at("id"), next, 0, {}}; std::lock_guard l(m); rels.push_back(r); return r;
  }
  std::map<std::string, uint64_t> list(const Stop* s) override { load(s); std::lock_guard l(m); std::map<std::string, uint64_t> o; for (auto& [n, p] : parts) o[n] = p.size; return o; }
  void put(const std::string& n, const Bytes& b, const Stop* s) override {
    Rel r = room(s); t.pace(s); auto send = [&] { auto q = rq("POST", at.uploads + "/repos/" + owner + "/" + repo + "/releases/" + std::to_string(r.id) + "/assets?name=" + n + ".bin"); q.headers.emplace_back("content-type", "application/octet-stream"); q.body = b; q.hasBody = true; q.seconds = 7200; return t.ask(q, {422}, s); };
    auto a = send();
    if (a.status == 422) { load(s); { std::unique_lock l(m); auto i = parts.find(n); if (i != parts.end()) { if (i->second.size == b.size()) return; l.unlock(); remove(n, s); } } a = send(); if (a.status == 422) throw Fault("refused", "GitHub did not accept that."); }
    json j = a.parsed(); if (j.at("size").get<uint64_t>() != b.size()) { t.ask(rq("DELETE", base() + "/releases/assets/" + std::to_string(j.at("id").get<int64_t>())), {404}, s); throw Fault("half", "GitHub kept only a part of it. It is sent again.", true); }
    std::lock_guard l(m); parts[n] = {j.at("id"), b.size(), r.n}; for (auto& x : rels) if (x.n == r.n) x.count++;
  }
  Part need(const std::string& n, const Stop* s) { { std::lock_guard l(m); auto i = parts.find(n); if (i != parts.end()) return i->second; } load(s); std::lock_guard l(m); auto i = parts.find(n); if (i == parts.end()) throw missing(); return i->second; }
  Bytes get(const std::string& n, uint64_t a, uint64_t b, const Stop* s) override { Part p = need(n, s); b = std::min(b, p.size); auto q = rq("GET", base() + "/releases/assets/" + std::to_string(p.id), "application/octet-stream"); if (a || b < p.size) q.headers.emplace_back("range", range(a, b)); q.seconds = 7200; return cut(t.ask(q, {}, s).body, a, b); }
  bool remove(const std::string& n, const Stop* s) override {
    Part p{}; { std::lock_guard l(m); auto i = parts.find(n); if (i != parts.end()) p = i->second; }
    if (!p.id) { if (n[0] == 's') { auto path = base() + "/contents/" + n + ".bin"; auto f = t.ask(rq("GET", path + "?ref=shared"), {404}, s); if (f.ok()) t.ask(rq("DELETE", path, json{{"message", "Stop sharing"}, {"branch", "shared"}, {"sha", f.parsed().at("sha")}}), {}, s); } return true; }
    t.ask(rq("DELETE", base() + "/releases/assets/" + std::to_string(p.id)), {404}, s); std::lock_guard l(m); parts.erase(n); for (auto& x : rels) if (x.n == p.release && x.count) x.count--; return true;
  }
  json putShared(const std::string& n, const Bytes& b, const Stop* s) override {
    if (b.size() > (size_t(20) << 20)) { put(n, b, s); return {{"where", {{"a", {owner, repo, std::to_string(need(n, s).release)}}}}}; }
    auto send = [&] { auto q = rq("PUT", base() + "/contents/" + n + ".bin", json{{"message", "Share a locked file"}, {"branch", "shared"}, {"content", b64plain(view(b))}}); q.seconds = 600; return t.ask(q, {404, 422}, s); }; t.pace(s); auto r = send();
    if (!r.ok()) { auto make = [&](const char* what, const json& j) { return t.ask(rq("POST", base() + "/git/" + what, j), {}, s).parsed(); }; json tree = make("trees", {{"tree", {{{"path", "README.md"}, {"mode", "100644"}, {"type", "blob"}, {"content", "Locked files that someone shared with a link.\n"}}}}}); json c = make("commits", {{"message", "Shared files"}, {"tree", tree.at("sha")}, {"parents", json::array()}}); make("refs", {{"ref", "refs/heads/shared"}, {"sha", c.at("sha")}}); if (!(r = send()).ok()) throw Fault("refused", "GitHub did not accept that."); }
    return {{"where", {{"g", {owner, repo}}}}};
  }
  json readRecord(const Stop* s) override { auto a = t.ask(rq("GET", base() + "/contents/record.json", "application/vnd.github.raw+json"), {404}, s); return a.status == 404 ? json(nullptr) : a.parsed(); }
  void writeRecord(const json& r, const Stop* s) override { auto old = t.ask(rq("GET", base() + "/contents/record.json"), {404}, s); auto text = r.dump(); json b{{"message", "Update the locked record"}, {"content", b64plain(view(text))}}; if (old.ok()) b["sha"] = old.parsed().at("sha"); t.pace(s); t.ask(rq("PUT", base() + "/contents/record.json", b), {}, s); }
  int64_t pausedUntil() const override { return t.pausedUntil(); }
};

const char* MANIFEST = "application/vnd.oci.image.manifest.v1+json";
Bytes quayLayer(const std::string& n, const Bytes& data) {
  Bytes b(1536 + (data.size() + 511) / 512 * 512);
  auto field = [&](size_t off) { return reinterpret_cast<char*>(b.data() + off); };
  std::snprintf(field(0), 100, "locked/%s", n.c_str());
  std::snprintf(field(100), 8, "%07o", 0444);
  for (auto i : {108, 116}) std::snprintf(field(i), 8, "%07o", 0);
  std::snprintf(field(124), 12, "%011zo", data.size());
  std::snprintf(field(136), 12, "%011o", 0);
  std::fill_n(b.begin() + 148, 8, ' ');
  b[156] = '0';
  std::copy_n("ustar\00000", 8, b.begin() + 257);
  unsigned sum = 0;
  for (int i = 0; i < 512; ++i) sum += b[i];
  std::snprintf(field(148), 7, "%06o", sum);
  std::copy(data.begin(), data.end(), b.begin() + 512);
  return b;
}

/// What the repositories of one place share: the line to the registry, and where it gives out passes.
struct Desk { Talker t; std::recursive_mutex m; std::string office; Desk(Http& h, const std::string& who, int gap) : t(h, who, gap) {} };
using Held = std::lock_guard<std::recursive_mutex>;
/// What a tag says: "name.size.digest". `more` is the number of a repository that follows, `follows` says whose one it is.
struct Tag { std::string tag, name, digest; uint64_t size = 0; int64_t rev = 0; int more = 0; bool part = false, follows = false; };
std::optional<Tag> readTag(const std::string& x) {
  static const std::regex shape("([a-z0-9-]+)\\.(\\d{1,15})\\.([0-9a-f]{64})"), rv("record-(\\d{1,15})"), mv("more-([2-9]|[1-9]\\d{1,5})"); std::smatch k, v; if (!std::regex_match(x, k, shape)) return {};
  Tag g; g.tag = x; g.name = k[1]; g.size = std::stoull(k[2]); g.digest = k[3]; if (isName(g.name)) g.part = true; else if (std::regex_match(g.name, v, rv)) g.rev = std::stoll(v[1]); else if (std::regex_match(g.name, v, mv)) g.more = std::stoi(v[1]); else if (g.name == "follows") g.follows = true; else return {}; return g;
}

/// One repository of a place at Docker Hub or Quay.io. Number 1 is the one the person knows, the others follow it.
struct Docker {
  struct Pass { std::string token; int64_t until = 0; };
  std::string user, token, name; DockerAt at; std::shared_ptr<Desk> desk; Talker& t; std::recursive_mutex& m; std::map<std::string, Pass> passes; bool emptyThere = false; int n;
  std::set<std::string> tags, saw; bool there = false, swept = false; int64_t read = 0, looked = 0, sure = 0; size_t since = 0, busy = 0; std::optional<bool> open;
  Docker(std::string u, const std::string& r, std::string k, DockerAt a, std::shared_ptr<Desk> d, int i = 1) : user(std::move(u)), token(std::move(k)), name(lower(user.substr(0, user.find('+'))) + "/" + r), at(std::move(a)), desk(std::move(d)), t(desk->t), m(desk->m), n(i) {}
  std::map<std::string, int64_t> recent; std::set<std::map<std::string, bool>*> lists;
  std::string who() const { return at.quay ? "Quay.io" : "Docker Hub"; }
  static std::string origin(const std::string& u) { auto i = u.find("://"); auto e = u.find('/', i == std::string::npos ? 0 : i + 3); return lower(u.substr(0, e)); }
  bool pass(const std::string& challenge, const std::string& scope, const Stop* s, bool anyone) {
    std::map<std::string, std::string> k; static const std::regex f("(\\w+)=\"([^\"]*)\""); for (std::sregex_iterator i(challenge.begin(), challenge.end(), f), e; i != e; ++i) k[(*i)[1]] = (*i)[2]; if (k["realm"].empty()) return false;
    if (at.quay ? !k["realm"].starts_with(at.registry + "/") :
        (k["realm"].rfind("https:", 0) != 0 && at.registry.rfind("https:", 0) == 0))
      throw Fault("refused", who() + " could not be reached safely.");
    Request r; r.url = k["realm"] + (k["realm"].find('?') == std::string::npos ? "?" : "&") + (k["service"].empty() ? "" : "service=" + urlPart(k["service"]) + "&") + "scope=" + urlPart(scope); std::string both = user + ":" + token; if (!token.empty() && !anyone) r.headers.emplace_back("authorization", "Basic " + b64plain(view(both)));
    json o = t.ask(r, {}, s).parsed(); Held l(m); desk->office = challenge; passes[(anyone ? "open " : "") + scope] = {o.contains("token") ? o["token"].get<std::string>() : o.at("access_token").get<std::string>(), nowMs() + std::max<int64_t>(30, o.value("expires_in", 60) - 30) * 1000}; return true;
  }
  /// `anyone`: asks like somebody without a sign-in.
  Response call(const std::string& method, const std::string& path, bool write, const Stop* s, Request q = {}, std::initializer_list<int> ok = {}, bool anyone = false) {
    std::string scope = "repository:" + name + (write ? ":pull,push" : ":pull"), key = (anyone ? "open " : "") + scope, url = path.rfind("http", 0) == 0 ? path : at.registry + "/v2/" + name + "/" + path; if (origin(url) != origin(at.registry)) throw Fault("refused", who() + " did not accept that.");
    { std::string office; { Held l(m); auto p = passes.find(key); if (p == passes.end() || p->second.until <= nowMs()) office = desk->office; } if (!office.empty()) pass(office, scope, s, anyone); }
    for (int turn = 0;; turn++) {
      Request r = q; r.method = method; r.url = url; { Held l(m); auto p = passes.find(key); if (p != passes.end() && p->second.until > nowMs()) r.headers.emplace_back("authorization", "Bearer " + p->second.token); }
      Response a = method == "DELETE" ? t.ask(r, {401, 403, 404, 405}, s) : ok.size() == 0 ? t.ask(r, {401}, s) : t.ask(r, {401, *ok.begin()}, s); if (a.status != 401) return a;
      { Held l(m); passes.erase(key); } if (turn || !pass(a.header("www-authenticate"), scope, s, anyone)) { Fault f("sign-in", who() + " does not accept this sign-in any more. Connect it again."); f.status = 401; throw f; }
    }
  }
  /// What is sent or taken away while a list is on its way counts as well.
  void note(const std::string& tag, bool yes) { Held l(m); for (auto* x : lists) (*x)[tag] = yes; if (yes) { tags.insert(tag); there = true; since++; } else { tags.erase(tag); saw.erase(tag); } }
  bool has(const std::string& tag, const Stop* s) { Request q; q.headers = {{"accept", "application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json"}}; return call("HEAD", "manifests/" + tag, true, s, q, {404}).status != 404; }
  bool holds() { Held l(m); return std::any_of(tags.begin(), tags.end(), [](auto& x) { auto g = readTag(x); return g && g->part; }); }
  /// Every tag that is there. false when there is no such repository. Anything else that goes wrong is an error and changes nothing here.
  bool load(const Stop* s) {
    std::set<std::string> all; std::map<std::string, bool> news; { Held l(m); lists.insert(&news); } struct Off { Docker& d; std::map<std::string, bool>* n; ~Off() { Held l(d.m); d.lists.erase(n); } } off{*this, &news};
    bool is = true; std::string path = "tags/list?n=" + std::to_string(at.quay ? 30 + nowMs() / 6000 % 21 : 1000); static const std::regex next("<([^>]+)>;\\s*rel=\"?next");
    while (!path.empty()) { auto r = call("GET", path, false, s, {}, {404}); if (r.status == 404) { if (!all.empty()) throw Fault("trouble", who() + " did not give the whole list.", true); is = false; break; } json j = r.parsed(); if (j.contains("tags") && j["tags"].is_array()) for (auto& x : j["tags"]) all.insert(x.get<std::string>()); std::smatch k; std::string l = r.header("link"); path = std::regex_search(l, k, next) ? (k[1].str().rfind("http", 0) == 0 ? k[1].str() : at.registry + k[1].str()) : ""; }
    Held l(m);
    for (auto i = recent.begin(); i != recent.end();) {
      if (std::abs(i->second) <= nowMs()) { i = recent.erase(i); continue; }
      if (i->second > 0) all.insert(i->first); else all.erase(i->first);
      ++i;
    }
    for (auto& [x, yes] : news) if (yes) { all.insert(x); is = true; } else all.erase(x);
    // Not one tag of the last list is there any more: it may have been deleted and made again, so nothing that was sent before is there either.
    if (!saw.empty() && std::none_of(saw.begin(), saw.end(), [&](auto& x) { return all.count(x) > 0; })) swept = true;
    if (!is || swept) emptyThere = false;
    saw = all; tags = std::move(all); there = is; read = nowMs(); since = 0; return is;
  }
  void blob(const Bytes& b, const std::string& digest, const Stop* s) { auto a = call("POST", "blobs/uploads/", true, s); std::string u = a.header("location"); if (u.rfind("http", 0) != 0) u = at.registry + u; u += (u.find('?') == std::string::npos ? "?" : "&") + std::string("digest=") + urlPart("sha256:" + digest); Request r; r.body = b; r.hasBody = true; r.seconds = 7200; r.headers = {{"content-type", "application/octet-stream"}}; call("PUT", u, true, s, r); }
  Tag keep(const std::string& nm, const Bytes& b, const Stop* s) {
    t.pace(s);
    Bytes layer;
    if (at.quay) layer = quayLayer(nm, b);
    const auto& body = at.quay ? layer : b;
    Bytes none = bytes("{}"); std::string d = hex(view(sha256(view(body)))), e = hex(view(sha256(view(none)))), tag = nm + "." + std::to_string(b.size()) + "." + d;
    if (!emptyThere) { if (call("HEAD", "blobs/sha256:" + e, true, s, {}, {404}).status == 404) blob(none, e, s); emptyThere = true; } blob(body, d, s);
    json mf{{"schemaVersion", 2}, {"mediaType", MANIFEST}, {"artifactType", "application/vnd.material-storage.part"}, {"config", {{"mediaType", at.quay ? "application/vnd.unknown.config.v1+json" : "application/vnd.oci.empty.v1+json"}, {"digest", "sha256:" + e}, {"size", 2}}}, {"layers", {{{"mediaType", at.quay ? "application/vnd.oci.image.layer.v1.tar" : "application/octet-stream"}, {"digest", "sha256:" + d}, {"size", body.size()}}}}};
    Request r; r.body = bytes(mf.dump()); r.hasBody = true; r.headers = {{"content-type", MANIFEST}}; call("PUT", "manifests/" + tag, true, s, r);
    if (at.quay) { Held l(m); recent[tag] = nowMs() + 120000; } note(tag, true);
    Tag g; g.tag = tag; g.name = nm; g.digest = d; g.size = b.size(); g.part = isName(nm); return g;
  }
  Bytes fetch(const Tag& g, uint64_t a, uint64_t b, const Stop* s) { Request r; r.seconds = 7200; if (at.quay) { a += 512; b += 512; } if (a || b < g.size) r.headers = {{"range", range(a, b)}}; return cut(call("GET", "blobs/sha256:" + g.digest, false, s, r).body, a, b); }
  /// At Docker Hub the site has its own address for what is no transfer, and its own pass.
  Request site(const std::string& method, const std::string& path, const json& body, const Stop* s) { Request r; r.method = "POST"; r.url = at.hub + "/v2/auth/token"; r.headers = {{"content-type", "application/json"}}; r.body = bytes(json{{"identifier", user}, {"secret", token}}.dump()); r.hasBody = true; std::string a = t.ask(r, {}, s).parsed().at("access_token"); Request d; d.method = method; d.url = at.hub + path; d.headers = {{"authorization", "Bearer " + a}}; if (!body.is_null()) { d.headers.emplace_back("content-type", "application/json"); d.body = bytes(body.dump()); d.hasBody = true; } return d; }
  bool forget(const std::string& tag, const Stop* s) { bool gone = drop(tag, s); if (gone) note(tag, false); return gone; }
  bool drop(const std::string& tag, const Stop* s) {
    if (at.quay) {
      auto away = [&](const std::string& ref) { return call("DELETE", "manifests/" + ref, true, s).status; };
      int status = away(tag);
      if (status == 405) {
        Request head;
        head.headers = {{"accept", "application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json"}};
        auto a = call("HEAD", "manifests/" + tag, false, s, head, {404});
        auto digest = a.header("docker-content-digest");
        if (a.status == 404) status = 404;
        else if (std::regex_match(digest, std::regex("sha256:[0-9a-f]{64}"))) status = away(digest);
      }
      if (status == 403 || status == 405) return false;
      Held l(m);
      recent[tag] = -(nowMs() + 120000);
      return true;
    }
    return t.ask(site("DELETE", "/v2/repositories/" + name + "/tags/" + tag + "/", nullptr, s), {403, 404}, s).status != 403; }
};
using Repo = std::shared_ptr<Docker>;

/// A place at a registry. When its repository has nearly 1000 tags, the next parts go to one beside it, "name_more-2", and so on.
/// The first one names every other with a tag of its own before a part goes there, so one list of the first says what else has to be
/// read. Lists of changes and the record stay in the first. Somebody may delete either one by hand, and then the next thing that is sent
/// there makes it again, without what it said. So one only counts while both say so, and it is asked again around what is sent. The same work as core/src/places/dockerhub.js, and the same bytes.
struct Registry : Place {
  std::string user, token, repo; DockerAt at; std::shared_ptr<Desk> desk; Repo first; std::map<int, Repo> others; std::map<std::string, std::vector<std::pair<Repo, Tag>>> parts; std::optional<Tag> record; bool loaded = false, searched = false, unsure = false; std::optional<Fault> blocked; int64_t blockedTo = 0;
  Registry(Http& h, std::string u, std::string r, std::string k, DockerAt a) : user(std::move(u)), token(std::move(k)), repo(std::move(r)), at(std::move(a)), desk(std::make_shared<Desk>(h, at.quay ? "Quay.io" : "Docker Hub", at.gap)), first(make(1)) { id = (at.quay ? "quay " : "docker ") + first->name; kind = at.quay ? "quay" : "dockerhub"; }
  Repo make(int n) const { return std::make_shared<Docker>(user, n == 1 ? repo : repo + "_more-" + std::to_string(n), token, at, desk, n); }
  Repo known(int n) { Held l(desk->m); auto i = others.find(n); return i == others.end() ? make(n) : i->second; }
  size_t spare() const { return std::max<size_t>(2, (at.limit + 4) / 5); } size_t room() const { return at.limit - std::min(at.limit, spare()); }
  json older() const { return at.older && !at.quay ? at.older() : json::array(); }
  Bytes words(int n) const { return bytes("material-storage more " + first->name + " " + std::to_string(n)); }
  std::string mark(const std::string& what, int n) const { Bytes b = words(n); return what + "." + std::to_string(b.size()) + "." + hex(view(sha256(view(b)))); } std::string more(int n) const { return mark("more-" + std::to_string(n), n); }
  bool mine(const Repo& r) { Held l(desk->m); return r->tags.count(mark("follows", r->n)) > 0; } bool full(const Repo& r) { Held l(desk->m); return r->tags.size() + r->busy >= room(); } bool foreign(const Repo& r) { Held l(desk->m); return std::any_of(r->tags.begin(), r->tags.end(), [](auto& x) { return !readTag(x); }); }
  std::vector<Repo> all() const { Held l(desk->m); std::vector<Repo> o{first}; for (auto& [n, r] : others) o.push_back(r); return o; }
  void sort() { Held l(desk->m); parts.clear(); record.reset(); for (auto& r : all()) for (auto& x : r->tags) { auto g = readTag(x); if (!g) continue; if (g->part) parts[g->name].emplace_back(r, *g); else if (r == first && g->rev && (!record || g->rev > record->rev)) record = g; } }
  Fault lost(const Repo& r) const { Fault f("repo-missing", "The repository " + r->name + " is missing at Docker Hub. The parts that lay there cannot be read."); f.repo = r->name; f.n = r->n; return f; }
  Fault lost(const Repo& r, bool again) const { Fault f = lost(r); return again ? about(f, "The repository " + r->name + " was deleted at Docker Hub and made again. The parts that lay there cannot be read.") : f; }
  static Fault about(const Fault& f, const std::string& text) { Fault o(f.code, text, f.again); o.repo = f.repo; o.n = f.n; o.status = f.status; return o; }
  Fault lostFirst(const Repo& r) { bool there; { Held l(desk->m); there = first->there; } Fault f("repo-missing", there ? "The repository " + first->name + " was deleted at Docker Hub and made again, and it no longer names " + r->name + "." : "The repository " + first->name + " is missing at Docker Hub, and " + r->name + " is still there."); f.repo = first->name; f.n = 1; return f; }
  /// The numbers that the first repository names.
  std::set<int> named() { Held l(desk->m); std::set<int> o; for (auto& x : first->tags) if (auto g = readTag(x); g && g->more && x == more(g->more)) o.insert(g->more); return o; }
  /// The numbers of what is called like a follower, from the person's list at Docker Hub. It may hold back private ones without a word, and it may say nothing.
  std::set<int> listed(const Stop* s) {
    std::set<int> o; std::string base = repo + "_more-", who = first->name.substr(0, first->name.find('/')); static const std::regex digits("[2-9]|[1-9]\\d{1,5}");
    try {
      for (int page = 1;; page++) {
        std::string path = "/v2/namespaces/" + who + "/repositories?page_size=100&page=" + std::to_string(page) + "&name=" + urlPart(base); Request q; q.method = "GET"; q.url = at.hub + path;
        if (!token.empty()) try { q = first->site("GET", path, nullptr, s); } catch (const Stopped&) { throw; } catch (const Fault& f) { if (f.until) throw; }
        auto a = t().ask(q, {400, 401, 403, 404, 405}, s); if (!a.ok()) return o; json j = a.parsed();
        for (auto& y : j.value("results", json::array())) { std::string n = y.value("name", ""); if (!n.starts_with(base)) continue; n = n.substr(base.size()); if (std::regex_match(n, digits)) o.insert(std::stoi(n)); }
        if (!j.contains("next") || !j["next"].is_string()) return o;
      }
    } catch (const Stopped&) { throw; } catch (const Fault& f) { if (f.until) throw; return o; } catch (const std::exception&) { return o; }
  }
  /// Repositories that say they follow the first one and hold parts, without being named there. There are none unless the first one was deleted.
  /// The numbers may have gaps, of somebody's own images or of what was given up, so the search ends after three that are not there.
  std::vector<Repo> search(const std::set<int>& skip, const Stop* s) {
    std::map<int, Repo> found; std::map<int, bool> tried;
    auto look = [&](int n) { if (skip.count(n)) return true; if (auto i = tried.find(n); i != tried.end()) return i->second; if (s) s->check(); auto r = known(n); bool is = false; try { is = r->load(s); } catch (const Fault& f) { if (!token.empty() || f.code != "sign-in") throw; } if (is && r->holds() && mine(r)) found[n] = r; return tried[n] = is; };
    for (int n : listed(s)) look(n); for (int n = 2, gone = 0; gone < 3; n++) gone = look(n) ? 0 : gone + 1;
    std::vector<Repo> o; for (auto& [n, r] : found) o.push_back(r); return o;
  }
  /// Everything, or an error: a list that is not whole is never given. One after the other, so each keeps to the way of this thread (vpn.h).
  void load(const Stop* s) { { Held l(desk->m); unsure = true; } for (int turn = 0; !listAll(s, turn >= 3); turn++) {} Held l(desk->m); unsure = false; }
  bool listAll(const Stop* s, bool final) {
    std::set<int> had; { Held l(desk->m); for (auto& [n, r] : others) had.insert(n); } first->load(s); auto names = named(); std::map<int, Repo> got;
    if (!at.quay) {
      auto ask = names; ask.insert(had.begin(), had.end());
      for (int n : ask) { if (s) s->check(); auto r = known(n); try { r->load(s); } catch (const Fault& f) { if (token.empty() && f.code == "sign-in") { Fault p("repo-private", "The repository " + r->name + " at Docker Hub is private, so nobody can read it without the sign-in."); p.repo = r->name; throw p; } throw; } got[n] = r; }
      // One that is not named is looked for once, and again whenever the first one may have been made anew.
      bool look; { Held l(desk->m); look = !searched || first->swept || first->tags.empty(); } if (look) { std::set<int> skip; for (auto& [n, r] : got) skip.insert(n); for (auto& r : search(skip, s)) got[r->n] = r; searched = true; }
      // Another device may have made or finished one in the meantime. It does so in an order that one more look at the first one settles.
      auto odd = [&]() -> Repo { for (auto& [n, r] : got) { bool there; { Held l(desk->m); there = r->there; } if (names.count(n) ? !there || !mine(r) : there && r->holds() && mine(r)) return r; } return nullptr; };
      if (odd()) { first->load(s); names = named(); if (!final && std::any_of(names.begin(), names.end(), [&](int n) { return !got.count(n); })) return false; if (auto r = odd()) { bool there; { Held l(desk->m); there = r->there; } throw names.count(r->n) ? lost(r, there) : lostFirst(r); } }
    }
    Held l(desk->m); first->swept = false; for (int n : had) others.erase(n); for (auto& [n, r] : got) if (names.count(n)) others[n] = r; sort(); loaded = true; for (auto& r : all()) r->sure = nowMs(); return true;
  }
  /// Whether a repository that was just listed is still what it was: one that follows says so, and the first one names all the others.
  bool sound(const Repo& r) { Held l(desk->m); if (r != first) return r->there && mine(r); auto names = named(); return !first->swept && names.size() == others.size() && std::all_of(others.begin(), others.end(), [&](auto& x) { return names.count(x.first) > 0; }); }
  /// One small question instead of a list: whether it says so this very moment.
  bool still(const Repo& r, const Stop* s) { std::string tag; { Held l(desk->m); if (at.quay || (r == first && others.empty())) return true; tag = r == first ? more(others.begin()->first) : mark("follows", r->n); } bool yes = r->has(tag, s); Held l(desk->m); r->sure = yes ? nowMs() : 0; return yes; }
  /// Sends something to a repository that is still what it was. Had it been deleted on the way, it was just made again without what it said,
  /// so what was sent is taken back. Everything is listed anew then, which says what is missing, and there is no answer.
  std::optional<Tag> send(const Repo& r, const std::string& n, const Bytes& b, const Stop* s) {
    bool first_, again, old; { Held l(desk->m); first_ = !at.quay && !loaded; } if (first_) load(s);  // whoever has not looked yet does not know whether something is missing
    { Held l(desk->m); again = unsure; old = r->sure < nowMs() - 10000; } if (again || (old && !still(r, s))) { load(s); return {}; }
    Tag g = r->keep(n, b, s); if (still(r, s)) return g;
    try { r->forget(g.tag, s); } catch (const Stopped&) { throw; } catch (const Fault& f) { if (f.until) throw; } load(s); return {};
  }
  // Where no next repository can be made, those that are there are filled further, with less room left and looked at more often.
  size_t brim() const { return at.limit - std::max<size_t>(1, (at.limit + 49) / 50); } size_t often(size_t top) const { return std::max<size_t>(1, (at.limit - top) / (top == room() ? 8 : 4)); }
  static Fault halfList() { return Fault("trouble", "Docker Hub did not give the whole list.", true); }
  Repo free(size_t top, const Stop* s) {
    auto full = [&](const Repo& r) { Held l(desk->m); return r->tags.size() + r->busy >= top; };
    for (int turn = 0;; turn++) {
      if (turn > 4) throw halfList(); bool anew = false;
      for (auto& r : all()) { if (full(r) || (r != first && foreign(r))) continue; bool again; { Held l(desk->m); again = r->since >= often(top) || r->read < nowMs() - 60000; } if (again) { r->load(s); if (!sound(r)) { load(s); anew = true; break; } sort(); } if (!full(r)) return r; }
      if (!anew) return nullptr;
    }
  }
  /// Where the next part goes: the first repository that has room, counted anew while others may be sending too. While the account has
  /// a device whose app sees the first one only, everything goes on into that, or that app would take the parts for missing.
  Repo choose(const Stop* s) {
    if (at.quay || !older().empty()) return first; bool look; { Held l(desk->m); look = !loaded || unsure; } if (look) load(s); if (auto r = free(room(), s)) return r;
    bool may; { Held l(desk->m); may = !blocked || blockedTo <= nowMs(); } if (may) try { auto r = next(s); Held l(desk->m); blocked.reset(); return r; } catch (const Fault& f) { if (f.code != "repo-more") throw; Held l(desk->m); blocked = f; blockedTo = nowMs() + 600000; }
    if (auto r = free(brim(), s)) return r; Held l(desk->m); if (blocked) throw Fault(*blocked); throw halfList();
  }
  /// Makes the next repository. Two devices may do so at the same moment: both write the same there.
  Repo next(const Stop* s) {
    for (int n = 2;; n++) {
      { Held l(desk->m); if (others.count(n)) continue; } auto r = make(n); bool there = r->load(s); if (there && !r->tags.empty() && !mine(r)) continue;  // somebody's own images: never touched
      if (!there) create(r, s);
      for (int turn = 0;; turn++) try { if (!mine(r)) r->keep("follows", words(n), s); break; } catch (const Stopped&) { throw; } catch (const Fault& f) {
        if (f.until) throw; if (turn < 2 && f.code != "sign-in") { try { r->load(s); } catch (const Stopped&) { throw; } catch (const std::exception&) {} continue; }
        if (f.code == "sign-in" || f.status) { Fault x("repo-more", first->name + " is nearly full, and Docker Hub did not let this app make " + r->name + ". A free account may have one private repository only. Make " + r->name + " there by yourself, and choose Public."); x.repo = r->name; x.status = f.status; throw x; } throw;
      }
      if (!send(first, "more-" + std::to_string(n), words(n), s)) { n = 1; continue; } { Held l(desk->m); others[n] = r; } try { seen(r, s); } catch (const Stopped&) { throw; } catch (const std::exception&) {} if (!full(r)) return r;
    }
  }
  /// Docker Hub's own address makes a public one when the token may do that. Otherwise the first thing sent there makes it, public or private as the person set it.
  void create(const Repo& r, const Stop* s) {
    auto slash = r->name.find('/'); try { t().ask(r->site("POST", "/v2/namespaces/" + r->name.substr(0, slash) + "/repositories", json{{"name", r->name.substr(slash + 1)}, {"namespace", r->name.substr(0, slash)}, {"description", "Locked files of Material Storage."}, {"registry", "docker.io"}, {"is_private", false}}, s), {400, 401, 403, 404, 405, 409}, s); } catch (const Stopped&) { throw; } catch (const Fault& f) { if (f.until) throw; }
  }
  Talker& t() const { return desk->t; }
  /// Whether somebody without a sign-in can read it.
  void seen(const Repo& r, const Stop* s) { { Held l(desk->m); r->looked = nowMs(); } bool yes = false; try { yes = r->call("GET", "tags/list?n=1", false, s, {}, {404}, true).ok(); } catch (const Fault& f) { if (f.code != "sign-in") throw; } Held l(desk->m); r->open = yes; }

  std::map<std::string, uint64_t> list(const Stop* s) override { load(s); Held l(desk->m); std::map<std::string, uint64_t> o; for (auto& [n, g] : parts) o[n] = g[0].second.size; return o; }
  bool store(const std::string& n, const Bytes& b, const Repo& r, const Stop* s) {
    struct Busy { Docker& d; explicit Busy(Docker& x) : d(x) { Held l(d.m); d.busy++; } ~Busy() { Held l(d.m); d.busy--; } } busy(*r); auto g = send(r, n, b, s); if (!g) return false; Held l(desk->m); auto& v = parts[n]; std::erase_if(v, [&](auto& x) { return x.first->n == r->n && x.second.tag == g->tag; }); v.emplace_back(r, *g); return true;
  }
  void put(const std::string& n, const Bytes& b, const Stop* s) override { for (int turn = 0; !store(n, b, n[0] == 'p' ? choose(s) : first, s); turn++) if (turn > 2) throw halfList(); }
  void putList(const std::string& n, const Bytes& b, const Stop* s) override { for (int turn = 0; !store(n, b, first, s); turn++) if (turn > 2) throw halfList(); }
  Bytes get(const std::string& n, uint64_t a, uint64_t b, const Stop* s) override {
    auto find = [&] { Held l(desk->m); auto i = parts.find(n); return i == parts.end() ? std::vector<std::pair<Repo, Tag>>() : i->second; }; auto v = find(); if (v.empty()) { load(s); v = find(); } if (v.empty()) throw missing(); std::exception_ptr last;
    for (auto& [r, g] : v) try { return r->fetch(g, a, std::min(b, g.size), s); } catch (const Stopped&) { throw; } catch (const std::exception&) { last = std::current_exception(); } std::rethrow_exception(last);
  }
  bool remove(const std::string& n, const Stop* s) override {
    std::vector<std::pair<Repo, Tag>> v; { Held l(desk->m); auto i = parts.find(n); if (i == parts.end()) return true; v = i->second; }
    for (auto& [r, g] : v) { if (!r->forget(g.tag, s)) return false; Held l(desk->m); auto i = parts.find(n); if (i == parts.end()) continue; std::erase_if(i->second, [&](auto& x) { return x.first->n == r->n && x.second.tag == g.tag; }); if (i->second.empty()) parts.erase(i); } return true;
  }
  json readRecord(const Stop* s) override {
    first->load(s); sort(); std::optional<Tag> g; { Held l(desk->m); g = record; } if (!g) { load(s); Held l(desk->m); g = record; }  // no record is a new place, unless other repositories show that the first one was deleted
    if (!g) return nullptr; return parse(str(view(first->fetch(*g, 0, g->size, s)))); }
  void writeRecord(const json& r, const Stop* s) override {
    std::optional<Tag> old; { Held l(desk->m); old = record; } int64_t rev = r.at("rev"); if (old && old->rev > rev) rev = old->rev + 1;  // at a new account host the count began anew, and the highest one is what is read
    auto text = r.dump(); std::optional<Tag> g; for (int turn = 0; !g; turn++) { if (turn > 1) throw halfList(); g = send(first, "record-" + std::to_string(rev), bytes(text), s); } g->rev = rev; { Held l(desk->m); record = g; }
    if (old && old->rev != rev) try { first->forget(old->tag, s); } catch (const Stopped&) { throw; } catch (const Fault&) {}
  }
  int64_t pausedUntil() const override { return desk->t.pausedUntil(); }
  json repos() const override {
    json w = older(); Held l(desk->m); if (!loaded) return nullptr; json a = json::array(); for (auto& r : all()) { size_t n = 0; for (auto& x : r->tags) { auto g = readTag(x); n += g && g->part; } json o{{"name", r->name}, {"web", (at.quay ? "https://quay.io/repository/" : "https://hub.docker.com/r/") + r->name}, {"tags", r->tags.size()}, {"parts", n}}; if (r->open) o["open"] = *r->open; if (!at.quay) o["settings"] = "https://hub.docker.com/repository/docker/" + r->name + "/settings"; a.push_back(o); }
    json o{{"list", a}, {"waits", w}}; if (!at.quay) { int n = 2; while (others.count(n)) n++; o["limit"] = at.limit; o["from"] = room(); o["next"] = first->name + "_more-" + std::to_string(n); if (blocked) o["blocked"] = {{"name", blocked->repo}, {"web", "https://hub.docker.com/repositories/" + first->name.substr(0, first->name.find('/'))}, {"to", brim()}}; } return o;
  }
  void look(const Stop* s) override { if (at.quay || !loaded) return; for (auto& r : all()) { { Held l(desk->m); if (!r->there || r->open == true || r->looked >= nowMs() - 600000) continue; } seen(r, s); } }
  bool keepAll() const override { { Held l(desk->m); if (std::none_of(parts.begin(), parts.end(), [&](auto& x) { return away(x.second); })) return false; } return !older().empty(); }
  bool away(const std::vector<std::pair<Repo, Tag>>& v) const { return std::none_of(v.begin(), v.end(), [&](auto& x) { return x.first == first; }); }
  /// An older app came into the account after there were more repositories: what it cannot see is copied into the first one, a few at a time.
  void home(const Stop* s) override {
    if (at.quay || token.empty() || !loaded || older().empty()) return; std::vector<std::pair<Repo, Tag>> todo; { Held l(desk->m); for (auto& [n, v] : parts) if (away(v) && todo.size() < 40) todo.push_back(v[0]); } for (auto& [r, g] : todo) if (!store(g.name, r->fetch(g, 0, g.size, s), first, s)) return;
  }
  void finish(const Stop* s) override {
    if (at.quay || token.empty()) return; load(s); { Held l(desk->m); if (!parts.empty()) return; }
    for (auto& r : all()) {
      if (r == first || !first->forget(more(r->n), s)) continue; r->load(s); if (!r->holds()) { r->forget(mark("follows", r->n), s); r->load(s); }
      // Another device sent something there just now, and it saw the mark. So the repository stays.
      if (r->holds()) { if (!mine(r)) r->keep("follows", words(r->n), s); first->keep("more-" + std::to_string(r->n), words(r->n), s); } else { Held l(desk->m); others.erase(r->n); }
    }
  }
  /// The person says that a repository was taken away and will not come back. Only its mark goes, and only when it is really not there.
  void without(int n, const Stop* s) override {
    if (at.quay) return; first->load(s); if (n == 1) { for (auto& r : search(named(), s)) first->keep("more-" + std::to_string(r->n), words(r->n), s); Held l(desk->m); first->swept = false; return; }
    { Held l(desk->m); if (!first->tags.count(more(n))) return; } auto r = make(n);
    if (r->load(s) && mine(r)) throw Fault("refused", "The repository " + r->name + " is there again."); if (!first->forget(more(n), s)) throw Fault("sign-in", "This sign-in may not do that at Docker Hub."); Held l(desk->m); others.erase(n);
  }
};

struct Radicle : Place {
  static constexpr uint64_t PIECE = 3 * 1024 * 1024; Http& http; std::string rid; std::vector<std::string> seeds; std::mutex m; std::map<std::string, uint64_t> index; bool loaded = false;
  Radicle(Http& h, std::string r, std::vector<std::string> s) : http(h), rid(std::move(r)), seeds(std::move(s)) { static const std::regex ok("rad:z[1-9A-HJ-NP-Za-km-z]{20,60}"); if (!std::regex_match(rid, ok)) throw Fault("refused", "That is not a Radicle repository."); id = "radicle " + rid; kind = "radicle"; extra = last = reads = true; }
  Bytes raw(const std::string& path, const Stop* s) { bool gone = false; for (auto& x : seeds) try { Request r; r.url = x + "/raw/" + rid + "/head/" + path; auto a = http.send(r, s); if (a.ok()) return a.body; gone = gone || a.status == 404; } catch (const Unreached&) {} if (gone) throw missing("Radicle has nothing there."); throw Fault("offline", "No Radicle server answers right now.", true); }
  std::map<std::string, uint64_t> list(const Stop* s) override { json j = parse(str(view(raw("index.json", s)))); std::lock_guard l(m); index.clear(); for (auto& [k, v] : j.at("parts").items()) if (isName(k) && v.is_number_integer() && v.get<int64_t>() > 0) index[k] = v; loaded = true; return index; }
  void put(const std::string&, const Bytes&, const Stop*) override { throw Fault("only", "Only the computer that connected Radicle can send there."); }
  Bytes get(const std::string& n, uint64_t a, uint64_t b, const Stop* s) override { if (!loaded) list(s); uint64_t size; { std::lock_guard l(m); auto i = index.find(n); if (i == index.end()) throw missing(); size = i->second; } b = std::min(b, size); Bytes o; for (uint64_t i = a / PIECE; i * PIECE < b; i++) { Bytes p = raw("parts/" + n + "/" + std::to_string(i), s); uint64_t at = i * PIECE; if (p.size() != std::min(PIECE, size - at)) throw damaged("This part is damaged at Radicle."); o.insert(o.end(), p.begin() + long(a > at ? a - at : 0), p.begin() + long(std::min<uint64_t>(p.size(), b - at))); } return o; }
  bool remove(const std::string&, const Stop*) override { return false; }
  json readRecord(const Stop* s) override { try { return parse(str(view(raw("record.json", s)))); } catch (const Fault& f) { if (f.code == "missing") return nullptr; throw; } }
};
}  // namespace

PlacePtr folderPlace(const fs::path& d, const std::string& i) { return std::make_shared<Folder>(d, i); }
PlacePtr memoryPlace(const std::string& i) { return std::make_shared<Memory>(i); }
PlacePtr hostPlace(Http& h, const std::string& b, std::function<std::string()> t, const std::string& i) { return std::make_shared<Host>(h, b, std::move(t), i); }
PlacePtr githubPlace(Http& h, const std::string& o, const std::string& r, const std::string& k, const GithubAt& a) { return std::make_shared<Github>(h, o, r, k, a); }
PlacePtr dockerPlace(Http& h, const std::string& u, const std::string& r, const std::string& k, const DockerAt& a) { return std::make_shared<Registry>(h, u, r, k, a); }
DockerAt dockerAt(const json& config) { DockerAt a; json d = config.is_object() ? config.value("docker", json()) : json(); if (d.is_object()) { a.registry = d.value("registry", a.registry); a.hub = d.value("hub", a.hub); a.gap = d.value("gap", a.gap); a.limit = d.value("limit", a.limit); } return a; }
DockerAt quayAt(const json& config) {
  auto q = config.value("quay", json::object());
  return {q.value("registry", "https://quay.io"), "", q.value("gap", 300), true};
}
void checkQuay(Http& h, const json& p, const DockerAt& at) {
  Docker d(p.at("user"), p.at("repo"), p.at("token"), at, std::make_shared<Desk>(h, "Quay.io", at.gap));
  Request r;
  r.url = at.registry + "/api/v1/repository/" + d.name;
  auto info = d.t.ask(r, {401, 403, 404});
  if (!info.ok() || !info.parsed().value("is_public", false))
    throw Fault("repo", "Create a public repository at Quay.io first.");
  static const std::regex ours("[a-z0-9-]+\\.\\d+\\.[0-9a-f]{64}"); d.load(nullptr); for (auto& x : d.tags) if (!std::regex_match(x, ours)) throw Fault("repo", "That repository holds other images. Choose another name.");
  d.call("POST", "blobs/uploads/", true, nullptr);
}
PlacePtr radiclePlace(Http& h, const std::string& r, const std::vector<std::string>& s) { return std::make_shared<Radicle>(h, r, s); }
void checkDocker(Http& h, const std::string& u, const std::string& k, const DockerAt& a, const Stop* s) { static const std::regex ok("[a-z0-9]{3,39}"); if (!std::regex_match(u, ok)) throw Fault("refused", "That is not a Docker Hub user name."); Docker(u, "material-storage-files", k, a, std::make_shared<Desk>(h, "Docker Hub", a.gap)).call("POST", "blobs/uploads/", true, s); }

static const char* README = "# Locked files\n\nThese are the locked files of someone who uses [Material Storage](https://github.com/Ding-Ding-Projects/material-storage).\nThey are attached to the releases of this repository, under random names. They cannot be opened without a key\nthat is not here. Changing or deleting something here can lose files of that person.\n";
json prepareGithub(Http& h, const std::string& token, bool make, const GithubAt& at, const Stop* s, const std::string& repo) {
  Github g(h, "", repo, token, at); g.owner = g.t.ask(g.rq("GET", at.api + "/user"), {}, s).parsed().at("login"); auto have = g.t.ask(g.rq("GET", g.base()), {404}, s);
  if (have.status == 404) {
    if (!make) throw missing("There is no storage of this app at that place.");
    g.t.ask(g.rq("POST", at.api + "/user/repos", json{{"name", repo}, {"private", false}, {"auto_init", false}, {"has_issues", false}, {"has_wiki", false}, {"has_projects", false}, {"description", "Locked files of Material Storage. They open only with their owner\xE2\x80\x99s key."}}), {}, s);
    g.t.ask(g.rq("PUT", g.base() + "/contents/README.md", json{{"message", "Say what this is"}, {"content", b64plain(view(std::string_view(README)))}}), {}, s);
  } else { json r = have.parsed(); if (r.value("private", false)) throw Fault("private", "Your repository " + repo + " is private. Rename it or make it public, then connect again."); if (!r.contains("permissions") || !r["permissions"].value("push", false)) throw Fault("sign-in", "This sign-in may not write there."); }
  return {{"kind", "github"}, {"owner", g.owner}, {"repo", repo}, {"token", token}};
}
}  // namespace ms
