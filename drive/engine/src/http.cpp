#include "http.h"
#include <algorithm>
#include <cstring>
#include <curl/curl.h>
#include <thread>

namespace ms {
static thread_local const Lane* lane = nullptr;
InLane::InLane(const Lane& l) : was_(lane) { lane = &l; } InLane::~InLane() { lane = was_; }
static std::mutex shareLocks[CURL_LOCK_DATA_LAST];
Http::Http() { static std::once_flag once; std::call_once(once, [] { curl_global_init(CURL_GLOBAL_ALL); }); auto s = curl_share_init(); curl_share_setopt(s, CURLSHOPT_LOCKFUNC, +[](CURL*, curl_lock_data d, curl_lock_access, void*) { shareLocks[d].lock(); }); curl_share_setopt(s, CURLSHOPT_UNLOCKFUNC, +[](CURL*, curl_lock_data d, void*) { shareLocks[d].unlock(); }); curl_share_setopt(s, CURLSHOPT_SHARE, CURL_LOCK_DATA_DNS); curl_share_setopt(s, CURLSHOPT_SHARE, CURL_LOCK_DATA_SSL_SESSION); share_ = s; }
Http::~Http() { for (auto h : free_) curl_easy_cleanup(h); curl_share_cleanup(static_cast<CURLSH*>(share_)); }
void* Http::take() { std::lock_guard l(m_); if (!free_.empty()) { auto h = free_.back(); free_.pop_back(); return h; } return curl_easy_init(); }
void Http::give(void* h) { curl_easy_reset(h); std::lock_guard l(m_); if (free_.size() < 8) free_.push_back(h); else curl_easy_cleanup(h); }

struct Transfer { const Request& r; Response& out; const Stop* stop; Http& http; size_t at = 0; curl_off_t up = 0, down = 0; };
Response Http::send(const Request& r, const Stop* stop) {
  if (stop) stop->check(); Response out; Transfer t{r, out, stop, *this}; auto h = static_cast<CURL*>(take()); if (!h) throw std::bad_alloc(); curl_slist* list = nullptr;
  for (auto& [k, v] : r.headers) list = curl_slist_append(list, (k + ": " + v).c_str()); list = curl_slist_append(list, "Expect:");
  curl_easy_setopt(h, CURLOPT_URL, r.url.c_str()); curl_easy_setopt(h, CURLOPT_HTTPHEADER, list); curl_easy_setopt(h, CURLOPT_SHARE, share_); curl_easy_setopt(h, CURLOPT_NOSIGNAL, 1L); curl_easy_setopt(h, CURLOPT_USERAGENT, "Material-Storage-Drive");
  curl_easy_setopt(h, CURLOPT_PROTOCOLS_STR, "http,https"); curl_easy_setopt(h, CURLOPT_REDIR_PROTOCOLS_STR, r.url.rfind("https:", 0) == 0 ? "https" : "http,https"); curl_easy_setopt(h, CURLOPT_FOLLOWLOCATION, r.method == "GET" ? 1L : 0L); curl_easy_setopt(h, CURLOPT_MAXREDIRS, 5L);
#ifdef _WIN32
  // Windows asks the makers of certificates by itself whether one was taken back, and that would go out beside a VPN.
  curl_easy_setopt(h, CURLOPT_SSL_OPTIONS, long(lane ? CURLSSLOPT_NO_REVOKE : CURLSSLOPT_REVOKE_BEST_EFFORT));
#endif
  if (lane) { std::string who = "storage:" + lane->word; curl_easy_setopt(h, CURLOPT_PROXY, lane->proxy.c_str()); curl_easy_setopt(h, CURLOPT_NOPROXY, ""); curl_easy_setopt(h, CURLOPT_HTTPPROXYTUNNEL, 1L); curl_easy_setopt(h, CURLOPT_PROXYAUTH, long(CURLAUTH_BASIC)); curl_easy_setopt(h, CURLOPT_PROXYUSERPWD, who.c_str()); curl_easy_setopt(h, CURLOPT_SUPPRESS_CONNECT_HEADERS, 1L); }
  else { std::lock_guard l(m_); if (!proxy_.empty()) curl_easy_setopt(h, CURLOPT_PROXY, proxy_.c_str()); }
  curl_easy_setopt(h, CURLOPT_CONNECTTIMEOUT, 20L); curl_easy_setopt(h, CURLOPT_TIMEOUT, long(r.seconds)); curl_easy_setopt(h, CURLOPT_LOW_SPEED_LIMIT, 1L); curl_easy_setopt(h, CURLOPT_LOW_SPEED_TIME, 60L); curl_easy_setopt(h, CURLOPT_UPLOAD_BUFFERSIZE, 524288L); curl_easy_setopt(h, CURLOPT_BUFFERSIZE, 262144L);
  if (up_) curl_easy_setopt(h, CURLOPT_MAX_SEND_SPEED_LARGE, curl_off_t(up_)); if (down_) curl_easy_setopt(h, CURLOPT_MAX_RECV_SPEED_LARGE, curl_off_t(down_));
  if (r.method == "HEAD") curl_easy_setopt(h, CURLOPT_NOBODY, 1L); else if (r.method != "GET") curl_easy_setopt(h, CURLOPT_CUSTOMREQUEST, r.method.c_str());
  if (r.hasBody || r.method == "POST" || r.method == "PUT" || r.method == "PATCH") { curl_easy_setopt(h, CURLOPT_POSTFIELDS, r.body.empty() ? "" : reinterpret_cast<const char*>(r.body.data())); curl_easy_setopt(h, CURLOPT_POSTFIELDSIZE_LARGE, curl_off_t(r.body.size())); curl_easy_setopt(h, CURLOPT_CUSTOMREQUEST, r.method.c_str()); }
  curl_easy_setopt(h, CURLOPT_WRITEFUNCTION, +[](char* p, size_t, size_t n, void* u) -> size_t { auto& o = static_cast<Transfer*>(u)->out; if (o.body.size() + n > (size_t(256) << 20)) return 0; o.body.insert(o.body.end(), p, p + n); return n; }); curl_easy_setopt(h, CURLOPT_WRITEDATA, &t);
  curl_easy_setopt(h, CURLOPT_HEADERFUNCTION, +[](char* p, size_t, size_t n, void* u) -> size_t { auto& o = static_cast<Transfer*>(u)->out; std::string s(p, n); if (s.rfind("HTTP/", 0) == 0) { o.headers.clear(); o.body.clear(); } auto c = s.find(':'); if (c != std::string::npos) o.headers[lower(s.substr(0, c))] = trim(s.substr(c + 1)); return n; }); curl_easy_setopt(h, CURLOPT_HEADERDATA, &t);
  curl_easy_setopt(h, CURLOPT_NOPROGRESS, 0L); curl_easy_setopt(h, CURLOPT_XFERINFODATA, &t);
  curl_easy_setopt(h, CURLOPT_XFERINFOFUNCTION, +[](void* u, curl_off_t, curl_off_t down, curl_off_t, curl_off_t up) -> int { auto& t = *static_cast<Transfer*>(u); if (up > t.up) t.http.sent_ += uint64_t(up - t.up); if (down > t.down) t.http.received_ += uint64_t(down - t.down); t.up = up; t.down = down; return t.stop && t.stop->on ? 1 : 0; });
  CURLcode c = curl_easy_perform(h); long status = 0; curl_easy_getinfo(h, CURLINFO_RESPONSE_CODE, &status); curl_slist_free_all(list); std::string why = curl_easy_strerror(c); give(h);
  if (stop) stop->check(); if (c != CURLE_OK) throw Unreached(why); out.status = int(status); return out;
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
