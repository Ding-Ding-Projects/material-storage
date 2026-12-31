// Reads an OpenVPN file that a person was given, and lets through only what is known.
// The file is not trusted: anything that runs something, loads something, or reads or writes another file ends here.
#pragma once
#include <algorithm>
#include <map>
#include <set>
#include <stdexcept>
#include <string>
#include <vector>

namespace msv {

struct ProfileError : std::runtime_error { using std::runtime_error::runtime_error; };

struct Profile {
  std::string text;          // only the options that are used, written anew
  std::string first;         // the first server, for the status
  int remotes = 0;
  bool wantsPassword = false;
  bool stub = false;         // the file names compression, which only sets the shape of a packet here
  bool older = false;        // the file names a CBC lock, so one is accepted if the server has nothing newer
};

namespace detail {
inline std::string lower(std::string s) { std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) { return char(std::tolower(c)); }); return s; }
/** A name from the file, short and harmless enough to be shown. */
inline std::string shown(const std::string &s) { std::string o; for (unsigned char c : s) { if (o.size() >= 40) break; o += (std::isalnum(c) || c == '-' || c == '_' || c == '.') ? char(c) : '?'; } return o; }

inline std::vector<std::string> words(const std::string &line) {
  std::vector<std::string> out; std::string w; bool in = false; char q = 0;
  for (size_t i = 0; i < line.size(); i++) {
    const char c = line[i];
    if (q) { if (c == q) q = 0; else if (c == '\\' && q == '"' && i + 1 < line.size()) w += line[++i]; else w += c; continue; }
    if (c == '"' || c == '\'') { q = c; in = true; continue; }
    if (c == '\\' && i + 1 < line.size()) { w += line[++i]; in = true; continue; }
    if (c == ' ' || c == '\t') { if (in) out.push_back(w); w.clear(); in = false; continue; }
    if ((c == '#' || c == ';') && !in) break;
    w += c; in = true;
  }
  if (q) throw ProfileError("A line in the file has a quote that never ends.");
  if (in) out.push_back(w);
  return out;
}
inline std::string line(const std::vector<std::string> &w) {
  std::string o = w[0];
  for (size_t i = 1; i < w.size(); i++) { o += " \""; for (char c : w[i]) { if (c == '"' || c == '\\') o += '\\'; o += c; } o += '"'; }
  return o + "\n";
}
inline int number(const std::string &s, int low, int high, const char *what) {
  if (s.empty() || s.size() > 9 || s.find_first_not_of("0123456789") != std::string::npos || std::stoi(s) < low || std::stoi(s) > high) throw ProfileError(std::string("The file has a wrong number for ") + what + ".");
  return std::stoi(s);
}
inline std::string proto(const std::string &p) {
  static const std::set<std::string> OK{"udp", "udp4", "udp6", "tcp", "tcp4", "tcp6", "tcp-client", "tcp4-client", "tcp6-client"};
  if (!OK.count(p)) throw ProfileError("The file asks for a kind of connection that isn't known: " + shown(p) + ".");
  return p;
}
} // namespace detail

inline Profile readProfile(std::string text) {
  using namespace detail;
  // Used by the connection.
  static const std::set<std::string> KEEP{"client", "dev", "dev-type", "proto", "remote", "port", "rport", "remote-random", "remote-random-hostname", "tun-mtu", "mssfix", "comp-lzo", "compress", "cipher", "auth", "key-direction", "verify-x509-name", "remote-cert-tls", "remote-cert-eku", "remote-cert-ku", "ns-cert-type", "tls-version-min", "tls-cipher", "tls-ciphersuites", "tls-groups", "tls-cert-profile", "auth-user-pass", "reneg-sec", "hand-window", "tran-window", "server-poll-timeout", "dhcp-option", "setenv", "peer-fingerprint"};
  // Harmless, and either always done here or of no meaning for a network that lives inside this program.
  static const std::set<std::string> DROP{"pull", "tls-client", "nobind", "float", "persist-key", "persist-tun", "resolv-retry", "tun-mtu-extra", "link-mtu", "udp-mtu", "ping", "ping-restart", "ping-exit", "ping-timer-rem", "keepalive", "reneg-bytes", "reneg-pkts", "auth-nocache", "auth-retry", "verb", "mute", "mute-replay-warnings", "fast-io", "data-ciphers", "ncp-ciphers", "data-ciphers-fallback", "ncp-disable", "tls-version-max", "sndbuf", "rcvbuf", "socket-flags", "tcp-nodelay", "txqueuelen", "explicit-exit-notify", "connect-retry", "connect-retry-max", "connect-timeout", "redirect-gateway", "redirect-private", "route", "route-ipv6", "route-gateway", "route-delay", "route-method", "route-metric", "route-nopull", "max-routes", "block-outside-dns", "block-ipv6", "register-dns", "ip-win32", "topology", "replay-window", "mtu-disc", "push-peer-info", "allow-compression", "disable-dco", "disable-occ", "ecdh-curve", "tun-ipv6", "allow-recursive-routing", "suppress-timestamps", "lport", "windows-driver", "pull-filter"};
  // Named on their own, so that the person reads what the file tried.
  static const std::set<std::string> RUNS{"up", "down", "down-pre", "up-delay", "up-restart", "route-up", "route-pre-down", "ipchange", "tls-verify", "auth-user-pass-verify", "client-connect", "client-disconnect", "client-crresponse", "learn-address", "tls-crypt-v2-verify", "script-security", "plugin", "iproute", "engine", "providers", "tls-export-cert", "dns-updown"};
  static const std::set<std::string> FILES{"config", "cd", "chroot", "askpass", "capath", "crl-verify", "log", "log-append", "status", "writepid", "tmp-dir", "replay-persist", "secret", "pkcs12", "dh", "http-proxy-user-pass", "daemon", "management", "management-client", "management-hold", "management-query-passwords", "management-external-key", "management-external-cert", "management-up-down", "cryptoapicert", "pkcs11-id", "pkcs11-providers", "pkcs11-id-management", "socks-proxy", "http-proxy", "http-proxy-option"};
  static const std::set<std::string> INSIDE{"ca", "cert", "key", "extra-certs", "tls-auth", "tls-crypt", "tls-crypt-v2", "peer-fingerprint"};
  static const std::set<std::string> CIPHERS{"aes-128-gcm", "aes-192-gcm", "aes-256-gcm", "chacha20-poly1305", "aes-128-cbc", "aes-192-cbc", "aes-256-cbc"}, HASHES{"sha1", "sha224", "sha256", "sha384", "sha512", "rsa-sha1", "rsa-sha256", "rsa-sha384", "rsa-sha512"};

  if (text.size() > 256 * 1024) throw ProfileError("The file is too large for a connection file.");
  if (text.rfind("\xEF\xBB\xBF", 0) == 0) text.erase(0, 3);
  if (text.find('\0') != std::string::npos) throw ProfileError("This isn't a connection file: it isn't text.");
  Profile p; std::string out = "client\ndev tun\n"; std::set<std::string> have; bool client = false, ca = false; std::string port;
  std::vector<std::string> lines; { std::string l; char was = 0; for (char c : text) { if (c == '\n' && was == '\r') { was = c; continue; } was = c; if (c == '\n' || c == '\r') { lines.push_back(l); l.clear(); } else l += c; } lines.push_back(l); }
  bool group = false;
  for (size_t i = 0; i < lines.size(); i++) {
    std::string l = lines[i]; l.erase(0, l.find_first_not_of(" \t")); while (!l.empty() && (l.back() == ' ' || l.back() == '\t')) l.pop_back();
    if (l.empty() || l[0] == '#' || l[0] == ';') continue;
    for (unsigned char c : l) if (c < 0x20 && c != '\t') throw ProfileError("The file has signs in it that don't belong into a connection file.");
    if (l[0] == '<') {
      if (l == "<connection>" && !group) { group = true; out += l + "\n"; continue; }
      if (l == "</connection>" && group) { group = false; out += l + "\n"; continue; }
      if (l.back() != '>' || group) throw ProfileError("The file has a part that isn't closed.");
      const std::string tag = l.substr(1, l.size() - 2);
      if (!INSIDE.count(tag)) throw ProfileError("The file has a part that isn't allowed here: " + shown(tag) + ".");
      if (!have.insert(tag).second) throw ProfileError("The file has the part " + tag + " twice.");
      std::string body; bool end = false;
      while (++i < lines.size()) {
        std::string b = lines[i]; while (!b.empty() && (b.back() == ' ' || b.back() == '\t')) b.pop_back();
        if (b == "</" + tag + ">") { end = true; break; }
        if (b.empty()) continue;
        for (unsigned char c : b) if ((c < 0x20 && c != '\t') || c == '<') throw ProfileError("The part " + tag + " of the file is damaged.");
        body += b + "\n";
      }
      if (!end) throw ProfileError("The part " + tag + " of the file never ends.");
      if (tag == "ca" || tag == "peer-fingerprint") ca = true;
      out += "<" + tag + ">\n" + body + "</" + tag + ">\n"; continue;
    }
    auto w = words(l); if (w.empty()) continue;
    if (w[0].rfind("--", 0) == 0) w[0].erase(0, 2);
    const std::string &n = w[0]; const size_t args = w.size() - 1;
    if (RUNS.count(n)) throw ProfileError("The file wants to run or load another program (" + n + "). That is never done.");
    if (FILES.count(n)) throw ProfileError("The file wants to read or write other files, or be steered from outside (" + n + "). That is never done.");
    if (INSIDE.count(n) && n != "peer-fingerprint") throw ProfileError("The file points at another file for \"" + n + "\". Only files that carry everything inside can be used.");
    if (DROP.count(n)) { client = client || n == "tls-client"; continue; }
    if (!KEEP.count(n)) throw ProfileError("The file has an option that isn't known here: " + shown(n) + ".");
    if (args > 8) throw ProfileError("The option " + n + " of the file is damaged.");
    if (group && n != "remote" && n != "proto" && n != "port" && n != "rport") throw ProfileError("The file has " + n + " inside a server's own part, which isn't used here.");
    if (n == "client") { client = true; continue; }
    if (n == "dev" || n == "dev-type") { if (args != 1 || w[1].rfind("tun", 0) != 0) throw ProfileError("The file is for another kind of network (" + shown(args ? w[1] : "") + "). Only \"dev tun\" works."); continue; }
    if (n == "proto") { if (args != 1) throw ProfileError("The option proto of the file is damaged."); proto(w[1]); }
    if (n == "port" || n == "rport") { if (args != 1) throw ProfileError("The option port of the file is damaged."); port = std::to_string(number(w[1], 1, 65535, "the port")); w[0] = "port"; }
    if (n == "remote") {
      if (args < 1 || args > 3 || w[1].empty() || w[1].size() > 253 || w[1].find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-:_") != std::string::npos) throw ProfileError("A server in the file is written in a way that can't be read.");
      if (args > 1) number(w[2], 1, 65535, "the port");
      if (args > 2) proto(w[3]);
      if (++p.remotes > 256) throw ProfileError("The file names too many servers.");
      if (p.first.empty()) p.first = w[1] + ":" + (args > 1 ? w[2] : port.empty() ? "1194" : port);
    }
    if (n == "auth-user-pass") { if (args) throw ProfileError("The file points at another file for the user name and password. Only files that ask for them can be used."); p.wantsPassword = true; }
    if (n == "cipher" && (args != 1 || !CIPHERS.count(lower(w[1])))) throw ProfileError("The file asks for a lock that is too weak or isn't known: " + shown(args ? w[1] : "") + ".");
    if (n == "auth" && (args != 1 || !HASHES.count(lower(w[1])))) throw ProfileError("The file asks for a check that is too weak or isn't known: " + shown(args ? w[1] : "") + ".");
    if (n == "comp-lzo" || n == "compress") { static const std::set<std::string> OK{"no", "stub", "stub-v2", "migrate"}; if (args > 1 || (args && !OK.count(w[1]))) throw ProfileError("The file asks for compression, which makes a VPN less safe and isn't used here."); p.stub = true; }
    if (n == "cipher") p.older = lower(w[1]).find("cbc") != std::string::npos;
    if (n == "tun-mtu") number(args ? w[1] : "", 576, 9000, "the packet size");
    if (n == "dhcp-option") { if (args != 2 || (w[1] != "DNS" && w[1] != "DOMAIN" && w[1] != "DOMAIN-SEARCH")) continue; }
    if (n == "setenv") { if (args >= 2 && w[1] == "opt" && RUNS.count(w[2])) throw ProfileError("The file wants to run or load another program (" + w[2] + "). That is never done."); continue; }
    for (const auto &x : w) if (x.size() > 1024) throw ProfileError("The option " + n + " of the file is too long.");
    if (n != "remote" && n != "proto" && n != "port" && n != "dhcp-option" && !have.insert("-" + n).second) throw ProfileError("The file has " + n + " twice.");
    out += line(w);
  }
  if (group) throw ProfileError("The file has a part that isn't closed.");
  if (!p.remotes) throw ProfileError("The file names no server.");
  if (!client) throw ProfileError("This isn't a file for connecting: it lacks the word \"client\".");
  if (!ca) throw ProfileError("The file has no certificate to know the server by (ca), so a false server couldn't be told from the real one.");
  if (have.count("cert") != have.count("key")) throw ProfileError("The file has only one half of its own certificate and key.");
  if (!have.count("cert") && !p.wantsPassword) throw ProfileError("The file has neither a certificate of its own nor asks for a user name.");
  p.text = out + (have.count("cert") ? "" : "setenv CLIENT_CERT 0\n") + "tcp-queue-limit 4096\n";
  return p;
}

} // namespace msv
