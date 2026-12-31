// Requests, with a time limit, a brake for people who share their line, and refusals turned into words.
#pragma once
#include "base.h"
#include <atomic>
#include <mutex>

namespace ms {
/// Set from anywhere to end what is going on.
struct Stop { std::atomic<bool> on{false}; void check() const { if (on) throw Stopped(); } };
using StopPtr = std::shared_ptr<Stop>;

struct Request { std::string method = "GET", url; std::vector<std::pair<std::string, std::string>> headers; Bytes body; bool hasBody = false; int seconds = 60; };
struct Response { int status = 0; std::map<std::string, std::string> headers; Bytes body; bool ok() const { return status >= 200 && status < 300; } std::string header(const std::string& n) const { auto i = headers.find(n); return i == headers.end() ? "" : i->second; } json parsed() const { return parse(str(view(body))); } };
struct Unreached : std::runtime_error { using std::runtime_error::runtime_error; };

/// The proxy of a VPN, for the requests of one thread (vpn.h). Nothing goes out beside it.
struct Lane { std::string proxy, word; };
struct InLane { explicit InLane(const Lane& l); ~InLane(); InLane(const InLane&) = delete; private: const Lane* was_; };

class Http {
 public:
  Http(); ~Http();
  /// Throws Unreached when no answer came, Stopped when `stop` was set.
  Response send(const Request& r, const Stop* stop = nullptr);
  void limits(uint64_t up, uint64_t down) { up_ = up; down_ = down; }  // bytes a second, 0: none
  void proxy(const std::string& p) { std::lock_guard l(m_); proxy_ = p; }
  uint64_t sent() const { return sent_; } uint64_t received() const { return received_; }
 private:
  friend struct Transfer;
  void* take(); void give(void* h);
  std::mutex m_; std::vector<void*> free_; std::string proxy_; void* share_ = nullptr;
  std::atomic<uint64_t> up_{0}, down_{0}, sent_{0}, received_{0};
};

/// What GitHub and Docker Hub have in common. A place that asks for a pause gets one.
class Talker {
 public:
  Talker(Http& http, std::string who, int gapMs) : http_(http), who_(std::move(who)), gap_(gapMs) {}
  Response ask(Request r, std::initializer_list<int> ok = {}, const Stop* stop = nullptr);
  void pace(const Stop* stop);  // waits for its turn before something new is made there
  int64_t pausedUntil() const { return paused_; }
 private:
  Http& http_; std::string who_; int gap_; std::mutex m_; int64_t next_ = 0; std::atomic<int64_t> paused_{0};
};
void rest(int64_t ms, const Stop* stop);
std::string urlPart(std::string_view s);
}  // namespace ms
