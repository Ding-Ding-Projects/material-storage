// Requests, with a time limit, a brake for people who share their line, and refusals turned into words.
#pragma once
#include "base.h"
#include <atomic>
#include <mutex>

namespace ms {
/// Set from anywhere to end what is going on.
struct Stop { std::atomic<bool> on{false}; void check() const { if (on) throw Stopped(); } };
using StopPtr = std::shared_ptr<Stop>;

struct Request { std::string method = "GET", url; std::vector<std::pair<std::string, std::string>> headers; Bytes body; bool hasBody = false; int seconds = 60; bool open = false;  /* nothing in it is a secret, so http will do */ };
struct Response { int status = 0; std::map<std::string, std::string> headers; Bytes body; bool ok() const { return status >= 200 && status < 300; } std::string header(const std::string& n) const { auto i = headers.find(n); return i == headers.end() ? "" : i->second; } json parsed() const { return parse(str(view(body))); } };
struct Unreached : std::runtime_error { using std::runtime_error::runtime_error; };

/// The host of an address, read by the same code that connects: 0x7f.1, 2130706433 and 127.0.0.1 are one. "" when it has none.
std::string hostOf(const std::string& url);
/// Whether an address, and only an address, belongs to this computer or its own network. A name never does.
bool privateIp(const std::string& address);
/// Every address behind a name, as this computer finds them. Throws when there is none.
std::vector<std::string> addressesOf(const std::string& name);

/// Which way the requests of one thread go while a VPN is in use (vpn.h): into its proxy, or with `home` straight to an
/// address of the own network. Both are kept to by the request itself, whatever a name or a redirect leads to.
struct Lane { std::string proxy, word; bool home = false; };
struct InLane { explicit InLane(const Lane& l); ~InLane(); InLane(const InLane&) = delete; private: const Lane* was_; };
/// The host of the account is asked as always, also from inside a transfer that goes through the VPN.
struct BesideLane { BesideLane(); ~BesideLane(); BesideLane(const BesideLane&) = delete; private: const Lane* was_; };

/// What is sent over http:// can be read by whoever is on the way, so that only goes to an address of the own network, and
/// never through a VPN, which ends at a stranger's computer.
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
  void* take(bool home); void give(void* h, bool home);
  std::mutex m_; std::vector<void*> free_, freeHome_;  /* a line that is open already is only used again for the same way */ std::string proxy_; void* share_ = nullptr;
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
