#include "vpn.h"
#include <algorithm>
#include <cstring>
#include <set>
#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#else
#include <csignal>
#include <fcntl.h>
#include <spawn.h>
#include <sys/wait.h>
#include <unistd.h>
extern char** environ;
#endif

namespace ms {
namespace fs = std::filesystem;
// ---- The file ----
static std::set<std::string> words(const char* s) { std::set<std::string> o; std::string w; for (; ; s++) { if (*s && *s != ' ') w += *s; else { if (!w.empty()) o.insert(w); w.clear(); if (!*s) return o; } } }
static std::vector<std::string> split(const std::string& s) { std::vector<std::string> o; std::string w; for (char c : s) if (std::isspace(static_cast<unsigned char>(c))) { if (!w.empty()) o.push_back(w); w.clear(); } else w += c; if (!w.empty()) o.push_back(w); return o; }
static std::vector<std::string> linesOf(const std::string& t) { std::vector<std::string> o(1); for (size_t i = 0; i < t.size(); i++) if (t[i] == '\n' || t[i] == '\r') { if (t[i] == '\r' && i + 1 < t.size() && t[i + 1] == '\n') i++; o.emplace_back(); } else o.back() += t[i]; return o; }
static std::string low(std::string s) { for (auto& c : s) if (c >= 'A' && c <= 'Z') c += 32; return s; }
/// At most so many characters, never half of one.
static std::string cut(const std::string& s, size_t n) { size_t i = 0; for (; i < s.size() && n; n--) { i++; while (i < s.size() && (static_cast<unsigned char>(s[i]) & 0xC0) == 0x80) i++; } return s.substr(0, i); }
static bool begins(const std::string& s, const char* w) { return s.rfind(w, 0) == 0; }
static bool ends(const std::string& s, const std::string& w) { return s.size() >= w.size() && s.compare(s.size() - w.size(), w.size(), w) == 0; }
static json no(const std::string& why) { return {{"ok", false}, {"why", why}}; }
static void leave(json& left, const std::string& n) { if (std::find(left.begin(), left.end(), json(n)) == left.end()) left.push_back(n); }
static bool wordy(const std::string& s, bool dash) { return !s.empty() && std::all_of(s.begin(), s.end(), [&](unsigned char c) { return (c < 128 && std::isalnum(c)) || c == '_' || (dash && c == '-'); }); }

static json openvpnFile(const std::string& text) {
  static const auto KEEP = words("client dev dev-type proto remote port rport remote-random remote-random-hostname tun-mtu mssfix comp-lzo compress cipher auth key-direction verify-x509-name remote-cert-tls remote-cert-eku remote-cert-ku ns-cert-type tls-version-min tls-cipher tls-ciphersuites tls-groups tls-cert-profile auth-user-pass reneg-sec hand-window tran-window server-poll-timeout dhcp-option");
  static const auto QUIET = words("pull tls-client nobind float persist-key persist-tun resolv-retry tun-mtu-extra link-mtu udp-mtu ping ping-restart ping-exit ping-timer-rem keepalive reneg-bytes reneg-pkts auth-nocache auth-retry verb mute mute-replay-warnings fast-io data-ciphers ncp-ciphers data-ciphers-fallback ncp-disable tls-version-max sndbuf rcvbuf socket-flags tcp-nodelay txqueuelen explicit-exit-notify connect-retry connect-retry-max connect-timeout redirect-gateway redirect-private route route-ipv6 route-gateway route-delay route-method route-metric route-nopull max-routes block-outside-dns block-ipv6 register-dns ip-win32 topology replay-window mtu-disc push-peer-info allow-compression disable-dco disable-occ ecdh-curve tun-ipv6 allow-recursive-routing suppress-timestamps lport windows-driver pull-filter setenv");
  static const auto INSIDE = words("ca cert key extra-certs tls-auth tls-crypt tls-crypt-v2 peer-fingerprint");
  auto lines = linesOf(text); std::string out, server, proto = "UDP", port = "1194"; json left = json::array(); bool user = false, ca = false, group = false; auto put = [&](const std::string& l) { out += l + "\n"; };
  for (size_t i = 0; i < lines.size(); i++) {
    std::string l = trim(lines[i]); if (l.empty() || l[0] == '#' || l[0] == ';') continue; if (l == "<connection>" || l == "</connection>") { group = l[1] != '/'; put(l); continue; }
    if (l.size() > 2 && l[0] == '<' && l.back() == '>' && wordy(l.substr(1, l.size() - 2), true)) {
      std::string tag = l.substr(1, l.size() - 2); size_t e = i + 1; while (e < lines.size() && trim(lines[e]) != "</" + tag + ">") e++; if (e == lines.size()) return no("A part of the file never ends. Download it again.");
      if (INSIDE.count(tag)) { put(l); for (size_t k = i + 1; k < e; k++) { std::string x = lines[k]; while (!x.empty() && std::isspace(static_cast<unsigned char>(x.back()))) x.pop_back(); if (!x.empty()) put(x); } put("</" + tag + ">"); if (tag == "ca" || tag == "peer-fingerprint") ca = true; } else leave(left, tag);
      i = e; continue;
    }
    auto a = split(l); std::string n = cut(begins(a[0], "--") ? a[0].substr(2) : a[0], 40); a.erase(a.begin()); auto arg = [&](size_t k) { return k < a.size() ? a[k] : std::string(); };
    if (INSIDE.count(n) && n != "peer-fingerprint") return no("The file points at another file for “" + n + "”. Download the kind that has everything inside."); if (QUIET.count(n)) continue; if (!KEEP.count(n)) { leave(left, n); continue; }
    if ((n == "dev" || n == "dev-type") && !begins(arg(0), "tun")) return no("The file is for a kind of network this app cannot use. Only files with “dev tun” work."); if (n == "auth-user-pass") { user = true; put(n); continue; }
    if (n == "proto") proto = begins(arg(0), "tcp") ? "TCP" : "UDP"; if (n == "port" || n == "rport") port = arg(0); if (n == "remote" && server.empty()) { server = arg(0); if (!arg(1).empty()) port = arg(1); if (!arg(2).empty()) proto = begins(arg(2), "tcp") ? "TCP" : "UDP"; } put(l);
  }
  if (group) return no("A part of the file never ends. Download it again."); if (server.empty()) return no("The file names no server."); if (!ca) return no("The file has no certificate, so nobody could tell whether the server is the right one.");
  return {{"ok", true}, {"kind", "openvpn"}, {"proto", proto}, {"server", server + ":" + port}, {"user", user}, {"left", left}, {"text", out}};
}
static json wireguardFile(const std::string& text) {
  static const std::map<std::string, std::map<std::string, std::string>> WG{{"interface", {{"privatekey", "PrivateKey"}, {"address", "Address"}, {"dns", "DNS"}, {"mtu", "MTU"}}}, {"peer", {{"publickey", "PublicKey"}, {"presharedkey", "PresharedKey"}, {"allowedips", "AllowedIPs"}, {"endpoint", "Endpoint"}, {"persistentkeepalive", "PersistentKeepalive"}}}}; static const auto QUIET = words("listenport table fwmark saveconfig");
  std::string out, part; json left = json::array(); std::map<std::string, std::string> got; int peers = 0;
  for (auto& raw : linesOf(text)) {
    std::string l = trim(raw.substr(0, raw.find_first_of("#;"))); if (l.empty()) continue;
    if (l.size() > 2 && l[0] == '[' && l.back() == ']' && wordy(l.substr(1, l.size() - 2), false)) { part = low(l.substr(1, l.size() - 2)); if (part == "peer" && ++peers > 1) return no("The file names more than one server."); if (WG.count(part)) out += part == "peer" ? "[Peer]\n" : "[Interface]\n"; else left.push_back(part); continue; }
    auto at = l.find('='); std::string k = trim(at == std::string::npos ? cut(l, 40) : l.substr(0, at)), v = at == std::string::npos ? "" : trim(l.substr(at + 1)), key; auto p = WG.find(part); if (at != std::string::npos && p != WG.end()) { auto f = p->second.find(low(k)); if (f != p->second.end()) key = f->second; }
    if (key.empty()) { if (!QUIET.count(low(k)) && std::find(left.begin(), left.end(), json(k)) == left.end()) left.push_back(cut(k, 40)); continue; }
    if (ends(low(key), "key") && !(v.size() == 44 && v.back() == '=' && std::all_of(v.begin(), v.end() - 1, [](unsigned char c) { return (c < 128 && std::isalnum(c)) || c == '+' || c == '/'; }))) return no("A key in the file is not whole. Download it again."); got[key] = v; out += key + " = " + v + "\n";
  }
  if (got["PrivateKey"].empty()) return no("The file has no private key."); if (got["PublicKey"].empty() || got["Endpoint"].empty()) return no("The file names no server."); if (got["Address"].empty()) return no("The file gives no address."); if (got["DNS"].empty()) return no("The file names no DNS server, so no name could be looked up behind the VPN.");
  return {{"ok", true}, {"kind", "wireguard"}, {"proto", "UDP"}, {"server", got["Endpoint"]}, {"user", false}, {"left", left}, {"text", out}};
}
json readVpnFile(const std::string& name, const std::string& content) {
  std::string leaf = name.substr(name.find_last_of("/\\") + 1), plain = low(leaf), label; for (auto x : {".conf", ".ovpn", ".txt"}) if (ends(plain, x)) { leaf.resize(leaf.size() - std::strlen(x)); break; }
  for (size_t i = 0; i < leaf.size(); i++) { bool gap = leaf[i] == '.' || leaf[i] == '_'; if (!gap) label += leaf[i]; else if (!i || (leaf[i - 1] != '.' && leaf[i - 1] != '_')) label += ' '; } label = cut(trim(label), 80); if (label.empty()) label = "VPN";
  auto done = [&](json r) { r["file"] = cut(name, 200); r["name"] = label; return r; }; const char* NOT = "This is not a connection file.";
  for (auto x : {".der", ".cer", ".crt", ".pem", ".p12", ".pfx", ".mobileconfig", ".sswan", ".pbk"}) if (ends(plain, x)) return done(no("This belongs to IKEv2. That way of connecting is a setting of the whole computer, so it cannot be kept to this app. Take the WireGuard or OpenVPN file instead."));
  if (ends(plain, ".zip")) return done(no("Open the zip first, then add the files that are in it.")); if (content.size() > (256u << 10)) return done(no("This is too large for a connection file.")); if (!goodUtf8(content) || content.find('\0') != std::string::npos) return done(no(NOT));
  std::string text = begins(content, "\xEF\xBB\xBF") ? content.substr(3) : content; bool wg = false, ov = false;
  for (auto& raw : linesOf(text)) { std::string l = trim(raw); wg = wg || begins(low(l), "[interface]"); if (begins(l, "--")) l = l.substr(2); for (std::string w : {"remote", "client", "dev"}) ov = ov || (begins(l, w.c_str()) && (l.size() == w.size() || !wordy(l.substr(w.size(), 1), false))); }
  return done(wg ? wireguardFile(text) : ov ? openvpnFile(text) : no("This is not a connection file. A WireGuard file ends in .conf, an OpenVPN file in .ovpn."));
}
std::vector<std::string> knownAddresses(const std::string& name) {
  struct Known { std::vector<std::string> l; bool none; int64_t until; }; static std::mutex m; static std::map<std::string, Known> all; { std::lock_guard g(m); auto i = all.find(name); if (i != all.end() && i->second.until > nowMs()) { if (i->second.none) throw Unreached("Nobody has that name."); return i->second.l; } }
  Known k{{}, false, 0}; try { k.l = addressesOf(name); } catch (const Unreached&) { k.none = true; } k.until = nowMs() + 10000; { std::lock_guard g(m); if (all.size() > 200) all.clear(); all[name] = k; } if (k.none) throw Unreached("Nobody has that name."); return k.l;
}
bool atHome(const std::string& url, const std::function<std::vector<std::string>(const std::string&)>& lookup) {
  std::string h = hostOf(url); if (h.empty()) return false; bool digits = std::all_of(h.begin(), h.end(), [](unsigned char c) { return std::isdigit(c) || c == '.'; }); if (digits || h.find(':') != std::string::npos) return privateIp(h);
  bool home = h.find('.') == std::string::npos; for (auto x : {".local", ".lan", ".home", ".internal", ".localhost", ".home.arpa"}) home = home || ends(h, x); if (!home) return false;
  try { auto l = lookup(h); return !l.empty() && std::all_of(l.begin(), l.end(), privateIp); } catch (const std::exception&) { return true; }  // nobody has that name, so nothing can go out to it either
}

// ---- The small program ----
/// It gets the file by its first line, never on the command line, and it ends when its input is closed.
struct Vpn::Program {
  std::thread reader; std::mutex w;
#ifdef _WIN32
  HANDLE in = nullptr, out = nullptr, p = nullptr;
  Program(const fs::path& exe) {
    SECURITY_ATTRIBUTES sa{sizeof sa, nullptr, TRUE}; HANDLE ci = nullptr, co = nullptr, nul = CreateFileW(L"NUL", GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, OPEN_EXISTING, 0, nullptr); bool ok = CreatePipe(&ci, &in, &sa, 1 << 16) && CreatePipe(&out, &co, &sa, 1 << 16); SetHandleInformation(in, HANDLE_FLAG_INHERIT, 0); SetHandleInformation(out, HANDLE_FLAG_INHERIT, 0);
    // Only these three handles go along, whatever else is open in the drive at this moment.
    STARTUPINFOEXW s{}; s.StartupInfo.cb = sizeof s; s.StartupInfo.dwFlags = STARTF_USESTDHANDLES; s.StartupInfo.hStdInput = ci; s.StartupInfo.hStdOutput = co; s.StartupInfo.hStdError = nul; HANDLE give[] = {ci, co, nul}; SIZE_T n = 0; InitializeProcThreadAttributeList(nullptr, 1, 0, &n); std::vector<char> room(n); s.lpAttributeList = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(room.data()); PROCESS_INFORMATION i{}; std::wstring line = L"\"" + exe.wstring() + L"\"";
    ok = ok && InitializeProcThreadAttributeList(s.lpAttributeList, 1, 0, &n); if (ok) { ok = UpdateProcThreadAttribute(s.lpAttributeList, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, give, sizeof give, nullptr, nullptr) && CreateProcessW(exe.c_str(), line.data(), nullptr, nullptr, TRUE, CREATE_NO_WINDOW | EXTENDED_STARTUPINFO_PRESENT, nullptr, exe.parent_path().c_str(), &s.StartupInfo, &i); DeleteProcThreadAttributeList(s.lpAttributeList); }
    for (HANDLE h : {ci, co, nul}) if (h && h != INVALID_HANDLE_VALUE) CloseHandle(h); if (!ok) { for (HANDLE h : {in, out}) if (h) CloseHandle(h); throw Fault("other", "The program for VPN files could not be started."); } CloseHandle(i.hThread); p = i.hProcess;
  }
  void write(const std::string& s) { std::lock_guard l(w); for (size_t at = 0; in && at < s.size();) { DWORD n = 0; if (!WriteFile(in, s.data() + at, DWORD(s.size() - at), &n, nullptr)) return; at += n; } }
  size_t read(char* b, size_t n) { DWORD g = 0; return ReadFile(out, b, DWORD(n), &g, nullptr) ? g : 0; }
  ~Program() { write("{\"op\":\"stop\"}\n"); { std::lock_guard l(w); CloseHandle(in); in = nullptr; } if (WaitForSingleObject(p, 3000) != WAIT_OBJECT_0) TerminateProcess(p, 1); if (reader.joinable()) reader.join(); CloseHandle(out); CloseHandle(p); }
#else
  int in = -1, out = -1; pid_t p = 0;
  Program(const fs::path& exe) {
    static std::once_flag once; std::call_once(once, [] { std::signal(SIGPIPE, SIG_IGN); }); int a[2], b[2]; if (pipe2(a, O_CLOEXEC)) throw Fault("other", "The program for VPN files could not be started."); if (pipe2(b, O_CLOEXEC)) { ::close(a[0]); ::close(a[1]); throw Fault("other", "The program for VPN files could not be started."); }
    posix_spawn_file_actions_t f; posix_spawn_file_actions_init(&f); posix_spawn_file_actions_adddup2(&f, a[0], 0); posix_spawn_file_actions_adddup2(&f, b[1], 1); posix_spawn_file_actions_addopen(&f, 2, "/dev/null", O_WRONLY, 0); std::string e = exe.string(); char* v[] = {e.data(), nullptr}; int bad = posix_spawn(&p, e.c_str(), &f, nullptr, v, environ); posix_spawn_file_actions_destroy(&f); ::close(a[0]); ::close(b[1]); in = a[1]; out = b[0]; if (bad) { ::close(in); ::close(out); throw Fault("other", "The program for VPN files could not be started."); }
  }
  void write(const std::string& s) { std::lock_guard l(w); for (size_t at = 0; in >= 0 && at < s.size();) { auto n = ::write(in, s.data() + at, s.size() - at); if (n <= 0) return; at += size_t(n); } }
  size_t read(char* b, size_t n) { auto g = ::read(out, b, n); return g > 0 ? size_t(g) : 0; }
  ~Program() { write("{\"op\":\"stop\"}\n"); { std::lock_guard l(w); ::close(in); in = -1; } int st; bool gone = false; for (int i = 0; i < 150 && !(gone = waitpid(p, &st, WNOHANG) == p); i++) std::this_thread::sleep_for(std::chrono::milliseconds(20)); if (!gone) { kill(p, SIGKILL); waitpid(p, &st, 0); } if (reader.joinable()) reader.join(); ::close(out); }
#endif
};

// ---- Which way is open ----
Vpn::Vpn(std::function<fs::path(const std::string&)> p, Told t) : program_(std::move(p)), told_(std::move(t)) { if (program_) t_ = std::thread([this] { loop(); }); }
Vpn::~Vpn() { end(); }
void Vpn::end() { { std::lock_guard l(m_); end_ = true; } go_.notify_all(); way_.notify_all(); if (t_.joinable()) t_.join(); }
bool Vpn::through(Way w) const { std::lock_guard l(m_); return wanted() && (w == Way::any || (w == Way::up ? up_ : down_)); }
bool Vpn::open() const { std::lock_guard l(m_); return state_ == "connected"; }
json Vpn::now() const { std::lock_guard l(m_); return {{"state", state_}, {"why", why_}, {"code", code_}, {"server", server_}, {"ip", ip_}, {"since", since_}, {"sent", sent_}, {"got", got_}}; }
void Vpn::use(const json& set, const json& file) {
  if (!can()) return; { std::lock_guard l(m_); std::string id = set.value("use", json()).is_string() ? set["use"].get<std::string>() : ""; auto what = [](const json& f) { return f.is_object() ? json{f.value("text", ""), f.value("user", ""), f.value("password", "")} : json(); };
    bool was = wanted(), a = set.value("up", true), b = set.value("down", true), other = id != use_ || what(file) != what(file_); if (!other && a == up_ && b == down_) return; use_ = id; up_ = a; down_ = b; file_ = file; if (other || was != wanted()) { at_++; turns_++; retryAt_ = tries_ = 0; lane_ = {}; state_ = wanted() ? "connecting" : "off"; closed_ = nowMs(); why_ = code_ = ip_ = ""; server_ = file_.is_object() ? file_.value("server", "") : ""; since_ = 0; sent_ = got_ = 0; } }
  go_.notify_all(); way_.notify_all(); told_.changed();
}
void Vpn::again() { { std::lock_guard l(m_); if (!wanted()) return; at_++; turns_++; retryAt_ = tries_ = 0; lane_ = {}; state_ = "connecting"; closed_ = nowMs(); why_ = code_ = ""; since_ = 0; } go_.notify_all(); told_.changed(); }
void Vpn::over(int mine, json s) {
  { std::lock_guard l(m_); if (mine != at_ || lane_.word.empty()) return; if (state_ == "connected") closed_ = nowMs(); turns_++; lane_ = {}; since_ = 0; code_ = s.value("code", "other"); why_ = s.value("why", ""); ip_ = "";
    // Only a wrong password, a wrong server or a file that cannot be used is final. A server that does not answer is asked again.
    if (code_ == "auth" || code_ == "profile" || code_ == "tls") { state_ = "failed"; retryAt_ = 0; } else { state_ = "reconnecting"; static const int WAIT[] = {5, 15, 60}; retryAt_ = nowMs() + WAIT[std::min(tries_++, 2)] * 1000; } }
  go_.notify_all(); way_.notify_all(); told_.changed();
}
void Vpn::hear(int mine, const std::string& word, const std::string& line) {
  json s = json::parse(line, nullptr, false); if (!s.is_object()) return; if (s.contains("up")) { json n; { std::lock_guard l(m_); if (mine != at_) return; uint64_t a = s.value("up", uint64_t(0)), b = s.value("down", uint64_t(0)); if (a == sent_ && b == got_) return; sent_ = a; got_ = b; } told_.counts(now()); return; }
  std::string st = s.value("state", ""); if (st == "failed" || st == "stopped") { over(mine, s); return; } bool back = false;
  { std::lock_guard l(m_); if (mine != at_) return; turns_++; back = st == "connected" && state_ != "connected"; if (state_ == "connected" && !back && st != "connected") closed_ = nowMs(); state_ = st; why_ = s.value("why", ""); code_ = s.value("code", ""); server_ = s.value("server", server_); ip_ = s.value("ip", ""); since_ = st == "connected" ? nowMs() : 0; if (back) tries_ = 0; int port = s.value("proxy", 0); if (port) lane_.proxy = "http://127.0.0.1:" + std::to_string(port); lane_.word = word; }
  way_.notify_all(); told_.changed(); if (back) told_.back();
}
/// One program at a time. The old one is gone before the next begins.
void Vpn::loop() {
  std::unique_ptr<Program> p; int mine = -1;
  for (;;) {
    json f; { std::unique_lock l(m_); auto due = [&] { return end_ || at_ != mine || (retryAt_ && nowMs() >= retryAt_); }; while (!due()) go_.wait_for(l, std::chrono::milliseconds(retryAt_ ? std::clamp<int64_t>(retryAt_ - nowMs(), 5, 20000) : 20000)); if (retryAt_ && at_ == mine) at_++; retryAt_ = 0; mine = at_; if (!end_ && wanted()) f = file_; }
    p.reset(); { std::lock_guard l(m_); if (end_) return; if (mine != at_) { mine = -1; continue; } } if (!f.is_object()) continue; std::string word = hex(view(random(24))); { std::lock_guard l(m_); if (mine == at_) { lane_ = {}; lane_.word = word; } }
    try { fs::path exe = program_(f.value("kind", "")); std::error_code e; if (exe.empty() || !fs::exists(exe, e)) throw Fault("profile", "This version of the app came without the program for VPN files."); p = std::make_unique<Program>(exe); } catch (const Fault& x) { over(mine, {{"code", x.code == "full" ? "other" : x.code}, {"why", x.what()}}); continue; } catch (const std::exception&) { over(mine, {{"code", "other"}, {"why", "The program for VPN files could not be started."}}); continue; }
    p->write(json{{"profile", f.value("text", "")}, {"username", f.value("user", "")}, {"password", f.value("password", "")}, {"token", word}}.dump() + "\n");
    p->reader = std::thread([this, q = p.get(), mine, word] { std::string rest; char b[4096]; while (size_t n = q->read(b, sizeof b)) { rest.append(b, n); for (size_t e; (e = rest.find('\n')) != std::string::npos; rest.erase(0, e + 1)) try { hear(mine, word, rest.substr(0, e)); } catch (const std::exception&) {} if (rest.size() > (1u << 20)) rest.clear(); } over(mine, {{"code", "other"}, {"why", "The program for VPN files stopped."}}); });
  }
}
bool Vpn::enter(Way w, int64_t wait, const Stop* stop, Lane& lane, int& turn) {
  std::unique_lock l(m_); for (;;) {
    if (stop) stop->check(); if (!wanted() || (w == Way::up && !up_) || (w == Way::down && !down_)) return false; if (state_ == "connected" && !lane_.proxy.empty()) { lane = lane_; turn = turns_; return true; }
    if (state_ == "failed") throw Fault("vpn", trim("The VPN is not connected, so nothing goes out. " + why_), true); int64_t left = closed_ + wait - nowMs(); if (left <= 0 || end_) throw Fault("vpn", "The VPN is not connected yet, so this waits.", true); way_.wait_for(l, std::chrono::milliseconds(std::min<int64_t>(left, 100)));
  }
}
/// The way may have closed under a request, which is told a moment later.
bool Vpn::dropped(int turn, const Stop* stop) { auto is = [&] { std::lock_guard l(m_); return state_ != "connected" || turns_ != turn; }; if (!is()) rest(400, stop); return is(); }

namespace {
struct Guarded : Place {
  static constexpr int64_t OPENING = 20000;  // Windows and the program that opens a file wait for this one
  PlacePtr in; std::string base; Vpn& v; Guarded(PlacePtr p, std::string b, Vpn& x) : in(std::move(p)), base(std::move(b)), v(x) { id = in->id; kind = in->kind; extra = in->extra; reads = in->reads; last = in->last; }
  std::map<std::string, uint64_t> list(const Stop* s) override { return v.runTo(base, Way::any, 0, s, [&] { return in->list(s); }); }
  void put(const std::string& n, const Bytes& b, const Stop* s) override { v.runTo(base, Way::up, 0, s, [&] { in->put(n, b, s); }); }
  Bytes get(const std::string& n, uint64_t a, uint64_t b, const Stop* s) override { return v.runTo(base, Way::down, OPENING, s, [&] { return in->get(n, a, b, s); }); }
  bool remove(const std::string& n, const Stop* s) override { return v.runTo(base, Way::any, 0, s, [&] { return in->remove(n, s); }); }
  json readRecord(const Stop* s) override { return v.runTo(base, Way::any, 0, s, [&] { return in->readRecord(s); }); }
  void writeRecord(const json& r, const Stop* s) override { v.runTo(base, Way::any, 0, s, [&] { in->writeRecord(r, s); }); }
  int64_t pausedUntil() const override { return in->pausedUntil(); }
  json putShared(const std::string& n, const Bytes& b, const Stop* s) override { return v.runTo(base, Way::up, OPENING, s, [&] { return in->putShared(n, b, s); }); }
  void putList(const std::string& n, const Bytes& b, const Stop* s) override { v.runTo(base, Way::up, 0, s, [&] { in->putList(n, b, s); }); }
  json repos() const override { return in->repos(); } bool keepAll() const override { return in->keepAll(); }
  void look(const Stop* s) override { v.runTo(base, Way::any, 0, s, [&] { in->look(s); }); }
  void home(const Stop* s) override { v.runTo(base, Way::any, 0, s, [&] { in->home(s); }); }
  void finish(const Stop* s) override { v.runTo(base, Way::any, 0, s, [&] { in->finish(s); }); }
  void without(int k, const Stop* s) override { v.runTo(base, Way::any, 0, s, [&] { in->without(k, s); }); }
};
}  // namespace
bool Vpn::leads(const PlacePtr& p) { auto g = dynamic_cast<Guarded*>(p.get()); return g && (g->base.empty() || !atHome(g->base)); }
PlacePtr Vpn::guard(PlacePtr p, const std::string& base) { if (!p || !can() || p->kind == "folder") return p; return std::make_shared<Guarded>(std::move(p), p->kind == "host" ? base : "", *this); }
}  // namespace ms
