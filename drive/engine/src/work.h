// Work that takes a while: it can be paused and stopped, and a few pieces go on beside each other.
#pragma once
#include "http.h"
#include <condition_variable>
#include <deque>
#include <thread>

namespace ms {
class Work {
 public:
  struct Job { std::string id, kind, title, state = "waiting", item, error, code, unit = "bytes"; uint64_t done = 0, total = 0, items = 0, itemsDone = 0; int64_t started = 0, ended = 0, speed = 0; json more; Stop stop; bool held = false; std::function<void(Job&)> run; int64_t at = 0; uint64_t from = 0; Work* w = nullptr;
    /// Says how far it is, and waits here while the work is paused.
    void step(uint64_t d, const std::string& name = ""); };
  explicit Work(std::function<void(const json&)> emit, int side = 3); ~Work();
  std::string start(const std::string& kind, const std::string& title, uint64_t total, const json& more, std::function<void(Job&)> run);
  json list() const; void pause(const std::string& id, bool on); void stop(const std::string& id); void clear(); void stopAll(); bool busy() const;
 private:
  void loop(); void tell(bool now = false); std::function<void(const json&)> emit_; mutable std::mutex m_; std::condition_variable go_; std::map<int, std::shared_ptr<Job>> all_; std::deque<std::shared_ptr<Job>> wait_; std::vector<std::thread> t_; bool end_ = false; int n_ = 0; int64_t told_ = 0;
};
}  // namespace ms
