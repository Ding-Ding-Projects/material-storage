#include "places.h"
#include <algorithm>
#include <condition_variable>
#include <cstdio>
#include <fstream>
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

struct Docker : Place {
  struct Tag { std::string tag, digest; uint64_t size = 0; }; struct Pass { std::string token; int64_t until = 0; };
  std::string user, token, name; DockerAt at; Talker t; std::mutex m; std::map<std::string, Tag> tags; std::map<std::string, Pass> passes; Tag rec; int64_t recRev = 0; bool emptyThere = false;
  Docker(Http& h, std::string u, const std::string& r, std::string k, DockerAt a) : user(std::move(u)), token(std::move(k)), name(lower(user.substr(0, user.find('+'))) + "/" + r),
      at(std::move(a)), t(h, at.quay ? "Quay.io" : "Docker Hub", at.gap) {
    id = (at.quay ? "quay " : "docker ") + name;
    kind = at.quay ? "quay" : "dockerhub";
  }
  std::map<std::string, int64_t> recent;
  std::string who() const { return at.quay ? "Quay.io" : "Docker Hub"; }
  static std::string origin(const std::string& u) { auto i = u.find("://"); auto e = u.find('/', i == std::string::npos ? 0 : i + 3); return lower(u.substr(0, e)); }
  bool pass(const std::string& challenge, const std::string& scope, const Stop* s) {
    std::map<std::string, std::string> k; static const std::regex f("(\\w+)=\"([^\"]*)\""); for (std::sregex_iterator i(challenge.begin(), challenge.end(), f), e; i != e; ++i) k[(*i)[1]] = (*i)[2]; if (k["realm"].empty()) return false;
    if (at.quay ? !k["realm"].starts_with(at.registry + "/") :
        (k["realm"].rfind("https:", 0) != 0 && at.registry.rfind("https:", 0) == 0))
      throw Fault("refused", who() + " could not be reached safely.");
    Request r; r.url = k["realm"] + (k["realm"].find('?') == std::string::npos ? "?" : "&") + (k["service"].empty() ? "" : "service=" + urlPart(k["service"]) + "&") + "scope=" + urlPart(scope); std::string both = user + ":" + token; if (!token.empty()) r.headers.emplace_back("authorization", "Basic " + b64plain(view(both)));
    json o = t.ask(r, {}, s).parsed(); std::lock_guard l(m); passes[scope] = {o.contains("token") ? o["token"].get<std::string>() : o.at("access_token").get<std::string>(), nowMs() + std::max<int64_t>(30, o.value("expires_in", 60) - 30) * 1000}; return true;
  }
  Response call(const std::string& method, const std::string& path, bool write, const Stop* s, Request q = {}, std::initializer_list<int> ok = {}) {
    std::string scope = "repository:" + name + (write ? ":pull,push" : ":pull"), url = path.rfind("http", 0) == 0 ? path : at.registry + "/v2/" + name + "/" + path; if (origin(url) != origin(at.registry)) throw Fault("refused", who() + " did not accept that.");
    for (int turn = 0;; turn++) {
      Request r = q; r.method = method; r.url = url; { std::lock_guard l(m); auto p = passes.find(scope); if (p != passes.end() && p->second.until > nowMs()) r.headers.emplace_back("authorization", "Bearer " + p->second.token); }
      Response a = method == "DELETE" ? t.ask(r, {401, 403, 404, 405}, s) : ok.size() == 0 ? t.ask(r, {401}, s) : t.ask(r, {401, *ok.begin()}, s); if (a.status != 401) return a;
      { std::lock_guard l(m); passes.erase(scope); } if (turn || !pass(a.header("www-authenticate"), scope, s)) throw Fault("sign-in", who() + " does not accept this sign-in any more. Connect it again.");
    }
  }
  void load(const Stop* s, bool checking = false) {
    std::set<std::string> all;
    std::string path = "tags/list?n=" + std::to_string(at.quay ? 30 + nowMs() / 6000 % 21 : 1000); static const std::regex next("<([^>]+)>;\\s*rel=\"?next");
    while (!path.empty()) { auto r = call("GET", path, false, s, {}, {404}); if (r.status == 404) break; json j = r.parsed(); if (j.contains("tags") && j["tags"].is_array()) for (auto& x : j["tags"]) all.insert(x.get<std::string>()); std::smatch k; std::string l = r.header("link"); path = std::regex_search(l, k, next) ? (k[1].str().rfind("http", 0) == 0 ? k[1].str() : at.registry + k[1].str()) : ""; }
    std::lock_guard l(m); tags.clear(); rec = {}; recRev = 0; static const std::regex shape("([a-z0-9-]+)\\.(\\d+)\\.([0-9a-f]{64})"), rv("record-(\\d+)");
    if (checking) for (auto& tag : all)
      if (!std::regex_match(tag, shape)) throw Fault("repo", "That repository holds other images. Choose another name.");
    for (auto i = recent.begin(); i != recent.end();) {
      if (std::abs(i->second) <= nowMs()) { i = recent.erase(i); continue; }
      if (i->second > 0) all.insert(i->first); else all.erase(i->first);
      ++i;
    }
    for (auto& x : all) { std::smatch k, v; if (!std::regex_match(x, k, shape)) continue; std::string n = k[1]; Tag g{x, k[3], std::stoull(k[2])}; if (isName(n)) tags[n] = g; else if (std::regex_match(n, v, rv) && std::stoll(v[1]) > recRev) { recRev = std::stoll(v[1]); rec = g; } }
  }
  void blob(const Bytes& b, const std::string& digest, const Stop* s) { auto a = call("POST", "blobs/uploads/", true, s); std::string u = a.header("location"); if (u.rfind("http", 0) != 0) u = at.registry + u; u += (u.find('?') == std::string::npos ? "?" : "&") + std::string("digest=") + urlPart("sha256:" + digest); Request r; r.body = b; r.hasBody = true; r.seconds = 7200; r.headers = {{"content-type", "application/octet-stream"}}; call("PUT", u, true, s, r); }
  Tag keep(const std::string& n, const Bytes& b, const Stop* s) {
    t.pace(s);
    Bytes layer;
    if (at.quay) layer = quayLayer(n, b);
    const auto& body = at.quay ? layer : b;
    Bytes none = bytes("{}"); std::string d = hex(view(sha256(view(body)))), e = hex(view(sha256(view(none)))), tag = n + "." + std::to_string(b.size()) + "." + d;
    if (!emptyThere) { if (call("HEAD", "blobs/sha256:" + e, true, s, {}, {404}).status == 404) blob(none, e, s); emptyThere = true; } blob(body, d, s);
    json mf{{"schemaVersion", 2}, {"mediaType", MANIFEST}, {"artifactType", "application/vnd.material-storage.part"}, {"config", {{"mediaType", at.quay ? "application/vnd.unknown.config.v1+json" : "application/vnd.oci.empty.v1+json"}, {"digest", "sha256:" + e}, {"size", 2}}}, {"layers", {{{"mediaType", at.quay ? "application/vnd.oci.image.layer.v1.tar" : "application/octet-stream"}, {"digest", "sha256:" + d}, {"size", body.size()}}}}};
    Request r; r.body = bytes(mf.dump()); r.hasBody = true; r.headers = {{"content-type", MANIFEST}}; call("PUT", "manifests/" + tag, true, s, r);
    if (at.quay) { std::lock_guard l(m); recent[tag] = nowMs() + 120000; }
    return {tag, d, b.size()};
  }
  Bytes fetch(const Tag& g, uint64_t a, uint64_t b, const Stop* s) { Request r; r.seconds = 7200; if (at.quay) { a += 512; b += 512; } if (a || b < g.size) r.headers = {{"range", range(a, b)}}; return cut(call("GET", "blobs/sha256:" + g.digest, false, s, r).body, a, b); }
  bool forget(const std::string& tag, const Stop* s) {
    if (at.quay) {
      auto drop = [&](const std::string& ref) { return call("DELETE", "manifests/" + ref, true, s).status; };
      int status = drop(tag);
      if (status == 405) {
        Request head;
        head.headers = {{"accept", "application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json"}};
        auto a = call("HEAD", "manifests/" + tag, false, s, head, {404});
        auto digest = a.header("docker-content-digest");
        if (a.status == 404) status = 404;
        else if (std::regex_match(digest, std::regex("sha256:[0-9a-f]{64}"))) status = drop(digest);
      }
      if (status == 403 || status == 405) return false;
      std::lock_guard l(m);
      recent[tag] = -(nowMs() + 120000);
      return true;
    }
    Request r; r.method = "POST"; r.url = at.hub + "/v2/auth/token"; r.headers = {{"content-type", "application/json"}}; r.body = bytes(json{{"identifier", user}, {"secret", token}}.dump()); r.hasBody = true; std::string a = t.ask(r, {}, s).parsed().at("access_token"); Request d; d.method = "DELETE"; d.url = at.hub + "/v2/repositories/" + name + "/tags/" + tag + "/"; d.headers = {{"authorization", "Bearer " + a}}; return t.ask(d, {403, 404}, s).status != 403; }
  std::map<std::string, uint64_t> list(const Stop* s) override { load(s); std::lock_guard l(m); std::map<std::string, uint64_t> o; for (auto& [n, g] : tags) o[n] = g.size; return o; }
  void put(const std::string& n, const Bytes& b, const Stop* s) override { Tag g = keep(n, b, s); std::lock_guard l(m); tags[n] = g; }
  Bytes get(const std::string& n, uint64_t a, uint64_t b, const Stop* s) override { Tag g; auto look = [&] { std::lock_guard l(m); auto i = tags.find(n); if (i == tags.end()) return false; g = i->second; return true; }; if (!look()) { load(s); if (!look()) throw missing(); } return fetch(g, a, std::min(b, g.size), s); }
  bool remove(const std::string& n, const Stop* s) override { Tag g; { std::lock_guard l(m); auto i = tags.find(n); if (i == tags.end()) return true; g = i->second; } bool ok = forget(g.tag, s); if (ok) { std::lock_guard l(m); tags.erase(n); } return ok; }
  json readRecord(const Stop* s) override { load(s); if (!recRev) return nullptr; return parse(str(view(fetch(rec, 0, rec.size, s)))); }
  void writeRecord(const json& r, const Stop* s) override { Tag old = rec; int64_t was = recRev, rev = r.at("rev"); auto text = r.dump(); Tag g = keep("record-" + std::to_string(rev), bytes(text), s); rec = g; recRev = rev; if (was && was != rev) try { forget(old.tag, s); } catch (const Fault&) {} }
  int64_t pausedUntil() const override { return t.pausedUntil(); }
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
PlacePtr dockerPlace(Http& h, const std::string& u, const std::string& r, const std::string& k, const DockerAt& a) { return std::make_shared<Docker>(h, u, r, k, a); }
DockerAt quayAt(const json& config) {
  auto q = config.value("quay", json::object());
  return {q.value("registry", "https://quay.io"), "", q.value("gap", 300), true};
}
void checkQuay(Http& h, const json& p, const DockerAt& at) {
  Docker d(h, p.at("user"), p.at("repo"), p.at("token"), at);
  Request r;
  r.url = at.registry + "/api/v1/repository/" + d.name;
  auto info = d.t.ask(r, {401, 403, 404});
  if (!info.ok() || !info.parsed().value("is_public", false))
    throw Fault("repo", "Create a public repository at Quay.io first.");
  d.load(nullptr, true);
  d.call("POST", "blobs/uploads/", true, nullptr);
}
PlacePtr radiclePlace(Http& h, const std::string& r, const std::vector<std::string>& s) { return std::make_shared<Radicle>(h, r, s); }
void checkDocker(Http& h, const std::string& u, const std::string& k, const DockerAt& a, const Stop* s) { static const std::regex ok("[a-z0-9]{3,39}"); if (!std::regex_match(u, ok)) throw Fault("refused", "That is not a Docker Hub user name."); Docker(h, u, "material-storage-files", k, a).call("POST", "blobs/uploads/", true, s); }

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
