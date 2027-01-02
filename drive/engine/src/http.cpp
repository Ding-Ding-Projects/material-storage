#include "http.h"
#include <algorithm>
#include <cstring>
#include <curl/curl.h>
#include <thread>
#ifndef _WIN32
#include <arpa/inet.h>
#include <netdb.h>
#include <unistd.h>
#endif

namespace ms {
static thread_local const Lane* lane = nullptr;
InLane::InLane(const Lane& l) : was_(lane) { lane = &l; } InLane::~InLane() { lane = was_; } BesideLane::BesideLane() : was_(lane) { lane = nullptr; } BesideLane::~BesideLane() { lane = was_; }
static bool privateV4(const uint8_t* a) { return a[0] == 10 || a[0] == 127 || (a[0] == 192 && a[1] == 168) || (a[0] == 169 && a[1] == 254) || (a[0] == 172 && a[1] >= 16 && a[1] < 32); }
static bool privateV6(const uint8_t* a) { static const uint8_t ONE[16] = {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1}, FOUR[12] = {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xFF, 0xFF}; if (!std::memcmp(a, FOUR, 12)) return privateV4(a + 12); return !std::memcmp(a, ONE, 16) || (a[0] & 0xFE) == 0xFC || (a[0] == 0xFE && (a[1] & 0xC0) == 0x80); }
static bool privateAt(const sockaddr* s) { if (s->sa_family == AF_INET) return privateV4(reinterpret_cast<const uint8_t*>(&reinterpret_cast<const sockaddr_in*>(s)->sin_addr)); return s->sa_family == AF_INET6 && privateV6(reinterpret_cast<const uint8_t*>(&reinterpret_cast<const sockaddr_in6*>(s)->sin6_addr)); }
bool privateIp(const std::string& address) { std::string a = address; if (a.size() > 1 && a[0] == '[' && a.back() == ']') a = a.substr(1, a.size() - 2); a = a.substr(0, a.find('%')); uint8_t b[16]; if (inet_pton(AF_INET, a.c_str(), b) == 1) return privateV4(b); return inet_pton(AF_INET6, a.c_str(), b) == 1 && privateV6(b); }
std::string hostOf(const std::string& url) { CURLU* u = curl_url(); char* h = nullptr; std::string r; if (u && url.find("://") != std::string::npos && !curl_url_set(u, CURLUPART_URL, url.c_str(), 0) && !curl_url_get(u, CURLUPART_HOST, &h, 0) && h) r = lower(h); curl_free(h); curl_url_cleanup(u); if (r.size() > 1 && r[0] == '[' && r.back() == ']') r = r.substr(1, r.size() - 2); if (!r.empty() && r.back() == '.') r.pop_back(); return r; }
std::vector<std::string> addressesOf(const std::string& name) {
  static std::once_flag once; std::call_once(once, [] { curl_global_init(CURL_GLOBAL_ALL); }); addrinfo want{}, *all = nullptr; want.ai_socktype = SOCK_STREAM; if (getaddrinfo(name.c_str(), nullptr, &want, &all)) throw Unreached("Nobody has that name."); std::vector<std::string> o; char b[INET6_ADDRSTRLEN];
  for (auto* i = all; i; i = i->ai_next) { const void* p = i->ai_family == AF_INET ? static_cast<const void*>(&reinterpret_cast<sockaddr_in*>(i->ai_addr)->sin_addr) : i->ai_family == AF_INET6 ? static_cast<const void*>(&reinterpret_cast<sockaddr_in6*>(i->ai_addr)->sin6_addr) : nullptr; if (p && inet_ntop(i->ai_family, p, b, sizeof b)) o.push_back(b); else o.push_back("?"); } freeaddrinfo(all); return o;
}
static std::mutex shareLocks[CURL_LOCK_DATA_LAST];
Http::Http() { static std::once_flag once; std::call_once(once, [] { curl_global_init(CURL_GLOBAL_ALL); }); auto s = curl_share_init(); curl_share_setopt(s, CURLSHOPT_LOCKFUNC, +[](CURL*, curl_lock_data d, curl_lock_access, void*) { shareLocks[d].lock(); }); curl_share_setopt(s, CURLSHOPT_UNLOCKFUNC, +[](CURL*, curl_lock_data d, void*) { shareLocks[d].unlock(); }); curl_share_setopt(s, CURLSHOPT_SHARE, CURL_LOCK_DATA_DNS); curl_share_setopt(s, CURLSHOPT_SHARE, CURL_LOCK_DATA_SSL_SESSION); share_ = s; }
Http::~Http() { for (auto* l : {&free_, &freeHome_}) for (auto h : *l) curl_easy_cleanup(h); curl_share_cleanup(static_cast<CURLSH*>(share_)); }
void* Http::take(bool home) { std::lock_guard l(m_); auto& f = home ? freeHome_ : free_; if (!f.empty()) { auto h = f.back(); f.pop_back(); return h; } return curl_easy_init(); }
void Http::give(void* h, bool home) { curl_easy_reset(h); std::lock_guard l(m_); auto& f = home ? freeHome_ : free_; if (f.size() < 8) f.push_back(h); else curl_easy_cleanup(h); }

struct Transfer { const Request& r; Response& out; const Stop* stop; Http& http; size_t at = 0; curl_off_t up = 0, down = 0; bool home = false, outside = false; void* h = nullptr; };
static Fault readable() { return Fault("open", "That address has no https, so the sign-in could be read on the way. Nothing was sent. Use its https address, or its address in your own network."); }
static bool isPlain(const char* url) { return url && lower(std::string(url).substr(0, 5)) == "http:"; }
Response Http::send(const Request& r, const Stop* stop) {
  if (stop) stop->check(); Response out; Transfer t{r, out, stop, *this}; const bool plain = isPlain(r.url.c_str()) && !r.open, home = (lane && lane->home) || (plain && !lane); if (plain && !home) throw readable(); t.home = lane && lane->home; auto h = static_cast<CURL*>(take(home)); if (!h) throw std::bad_alloc(); curl_slist* list = nullptr;
  for (auto& [k, v] : r.headers) list = curl_slist_append(list, (k + ": " + v).c_str()); list = curl_slist_append(list, "Expect:");
  curl_easy_setopt(h, CURLOPT_URL, r.url.c_str()); curl_easy_setopt(h, CURLOPT_HTTPHEADER, list); curl_easy_setopt(h, CURLOPT_SHARE, share_); curl_easy_setopt(h, CURLOPT_NOSIGNAL, 1L); curl_easy_setopt(h, CURLOPT_USERAGENT, "Material-Storage-Drive");
  t.h = h; curl_easy_setopt(h, CURLOPT_SSLVERSION, long(CURL_SSLVERSION_TLSv1_2)); curl_easy_setopt(h, CURLOPT_PROTOCOLS_STR, "http,https"); curl_easy_setopt(h, CURLOPT_REDIR_PROTOCOLS_STR, r.url.rfind("https:", 0) == 0 ? "https" : "http,https"); curl_easy_setopt(h, CURLOPT_FOLLOWLOCATION, r.method == "GET" ? 1L : 0L); curl_easy_setopt(h, CURLOPT_MAXREDIRS, 5L);
#ifdef _WIN32
  // Windows asks the makers of certificates by itself whether one was taken back, and that would go out beside a VPN.
  curl_easy_setopt(h, CURLOPT_SSL_OPTIONS, long(lane ? CURLSSLOPT_NO_REVOKE : CURLSSLOPT_REVOKE_BEST_EFFORT));
#endif
  if (home) {
    // Asked at the moment of connecting, for every address and after every redirect. A proxy would hide where it leads, so there is none.
    curl_easy_setopt(h, CURLOPT_PROXY, ""); curl_easy_setopt(h, CURLOPT_OPENSOCKETDATA, &t); curl_easy_setopt(h, CURLOPT_OPENSOCKETFUNCTION, +[](void* u, curlsocktype, curl_sockaddr* a) -> curl_socket_t { auto& t = *static_cast<Transfer*>(u); char* now = nullptr; if (!privateAt(&a->addr) && (t.home || curl_easy_getinfo(static_cast<CURL*>(t.h), CURLINFO_EFFECTIVE_URL, &now) || isPlain(now))) { t.outside = true; return CURL_SOCKET_BAD; } return ::socket(a->family, a->socktype, a->protocol); });
  } else if (lane) { std::string who = "storage:" + lane->word; curl_easy_setopt(h, CURLOPT_PROXY, lane->proxy.c_str()); curl_easy_setopt(h, CURLOPT_NOPROXY, ""); curl_easy_setopt(h, CURLOPT_HTTPPROXYTUNNEL, 1L); curl_easy_setopt(h, CURLOPT_PROXYAUTH, long(CURLAUTH_BASIC)); curl_easy_setopt(h, CURLOPT_PROXYUSERPWD, who.c_str()); curl_easy_setopt(h, CURLOPT_SUPPRESS_CONNECT_HEADERS, 1L); }
  else { std::lock_guard l(m_); if (!proxy_.empty()) curl_easy_setopt(h, CURLOPT_PROXY, proxy_.c_str()); }
  curl_easy_setopt(h, CURLOPT_CONNECTTIMEOUT, 20L); curl_easy_setopt(h, CURLOPT_TIMEOUT, long(r.seconds)); curl_easy_setopt(h, CURLOPT_LOW_SPEED_LIMIT, 1L); curl_easy_setopt(h, CURLOPT_LOW_SPEED_TIME, 60L); curl_easy_setopt(h, CURLOPT_UPLOAD_BUFFERSIZE, 524288L); curl_easy_setopt(h, CURLOPT_BUFFERSIZE, 262144L);
  if (up_) curl_easy_setopt(h, CURLOPT_MAX_SEND_SPEED_LARGE, curl_off_t(up_)); if (down_) curl_easy_setopt(h, CURLOPT_MAX_RECV_SPEED_LARGE, curl_off_t(down_));
  if (r.method == "HEAD") curl_easy_setopt(h, CURLOPT_NOBODY, 1L); else if (r.method != "GET") curl_easy_setopt(h, CURLOPT_CUSTOMREQUEST, r.method.c_str());
  if (r.hasBody || r.method == "POST" || r.method == "PUT" || r.method == "PATCH") { curl_easy_setopt(h, CURLOPT_POSTFIELDS, r.body.empty() ? "" : reinterpret_cast<const char*>(r.body.data())); curl_easy_setopt(h, CURLOPT_POSTFIELDSIZE_LARGE, curl_off_t(r.body.size())); curl_easy_setopt(h, CURLOPT_CUSTOMREQUEST, r.method.c_str()); }
  curl_easy_setopt(h, CURLOPT_WRITEFUNCTION, +[](char* p, size_t, size_t n, void* u) -> size_t { auto& o = static_cast<Transfer*>(u)->out; if (o.body.size() + n > (size_t(256) << 20)) return 0; o.body.insert(o.body.end(), p, p + n); return n; }); curl_easy_setopt(h, CURLOPT_WRITEDATA, &t);
  curl_easy_setopt(h, CURLOPT_HEADERFUNCTION, +[](char* p, size_t, size_t n, void* u) -> size_t { auto& o = static_cast<Transfer*>(u)->out; std::string s(p, n); if (s.rfind("HTTP/", 0) == 0) { o.headers.clear(); o.body.clear(); } auto c = s.find(':'); if (c != std::string::npos) o.headers[lower(s.substr(0, c))] = trim(s.substr(c + 1)); return n; }); curl_easy_setopt(h, CURLOPT_HEADERDATA, &t);
  curl_easy_setopt(h, CURLOPT_NOPROGRESS, 0L); curl_easy_setopt(h, CURLOPT_XFERINFODATA, &t);
  curl_easy_setopt(h, CURLOPT_XFERINFOFUNCTION, +[](void* u, curl_off_t, curl_off_t down, curl_off_t, curl_off_t up) -> int { auto& t = *static_cast<Transfer*>(u); if (up > t.up) t.http.sent_ += uint64_t(up - t.up); if (down > t.down) t.http.received_ += uint64_t(down - t.down); t.up = up; t.down = down; return t.stop && t.stop->on ? 1 : 0; });
  CURLcode c = curl_easy_perform(h); long status = 0; curl_easy_getinfo(h, CURLINFO_RESPONSE_CODE, &status); curl_slist_free_all(list); std::string why = curl_easy_strerror(c); give(h, home);
  if (stop) stop->check(); if (c != CURLE_OK && t.outside && !t.home) throw readable(); if (c != CURLE_OK && t.outside) throw Fault("outside", "That address is not in your own network, so nothing was sent there beside the VPN."); if (c != CURLE_OK) throw Unreached(why); out.status = int(status); return out;
}

void rest(int64_t ms, const Stop* stop) { for (int64_t end = nowMs() + ms; nowMs() < end;) { if (stop) stop->check(); std::this_thread::sleep_for(std::chrono::milliseconds(std::min<int64_t>(100, std::max<int64_t>(1, end - nowMs())))); } }
void Talker::pace(const Stop* stop) { int64_t at; { std::lock_guard l(m_); at = std::max(next_, nowMs()); next_ = at + gap_; } rest(at - nowMs(), stop); }
Response Talker::ask(Request r, std::initializer_list<int> ok, const Stop* stop) {
  auto pause = [&] { Fault f("pause", who_ + " asked for a pause.", true); f.until = paused_; return f; };
  if (paused_ > nowMs()) throw pause(); Response a;
  try { a = http_.send(r, stop); } catch (const Unreached&) { throw Fault("offline", who_ + " could not be reached. Check the connection.", true); }
  if (a.ok() || std::find(ok.begin(), ok.end(), a.status) != ok.end()) return a;
  int64_t after = std::atoll(a.header("retry-after").c_str()), reset = a.header("x-ratelimit-remaining") == "0" || a.header("ratelimit-remaining").rfind("0", 0) == 0 ? std::atoll(a.header("x-ratelimit-reset").c_str()) * 1000 : 0; std::string said = lower(str(view(a.body)).substr(0, 4000));
  auto fault = [&](const char* c, const std::string& m, bool again = false) { Fault f(c, m, again); f.status = a.status; return f; };
  if (a.status == 429 || (a.status == 403 && (after || reset || said.find("rate limit") != std::string::npos || said.find("abuse") != std::string::npos))) { paused_ = after ? nowMs() + after * 1000 : reset > nowMs() ? reset : nowMs() + 60000; throw pause(); }
  if (a.status == 401) throw fault("sign-in", who_ + " does not accept this sign-in any more. Connect it again.");
  if (a.status == 403) throw fault("sign-in", "This sign-in may not do that at " + who_ + "."); if (a.status == 404) throw fault("missing", who_ + " has nothing there.");
  if (a.status >= 500) throw fault("trouble", who_ + " has a problem of its own right now.", true); throw fault("refused", who_ + " did not accept that.");
}
std::string urlPart(std::string_view s) { std::string o; static const char* H = "0123456789ABCDEF"; for (unsigned char c : s) if (std::isalnum(c) || c == '-' || c == '_' || c == '.' || c == '~') o += char(c); else { o += '%'; o += H[c >> 4]; o += H[c & 15]; } return o; }
}  // namespace ms
