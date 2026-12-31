#include "work.h"
#include <algorithm>

namespace ms {
Work::Work(std::function<void(const json&)> e, int side) : emit_(std::move(e)) { for (int i = 0; i < side; i++) t_.emplace_back([this] { loop(); }); }
Work::~Work() { stopAll(); { std::lock_guard l(m_); end_ = true; } go_.notify_all(); for (auto& t : t_) t.join(); }
void Work::tell(bool now) { { std::lock_guard l(m_); if (!now && nowMs() - told_ < 200) return; told_ = nowMs(); } if (emit_) emit_(list()); }
void Work::loop() {
  for (;;) { std::shared_ptr<Job> j; { std::unique_lock l(m_); go_.wait(l, [&] { return end_ || std::any_of(wait_.begin(), wait_.end(), [](auto& x) { return !x->held; }); }); if (end_) return; auto i = std::find_if(wait_.begin(), wait_.end(), [](auto& x) { return !x->held; }); j = *i; wait_.erase(i); j->state = "running"; j->started = nowMs(); } tell(true);
    std::string state = "done", error, code; try { j->stop.check(); j->run(*j); } catch (const Stopped&) { state = "stopped"; } catch (const Fault& f) { state = "failed"; error = f.what(); code = f.code; } catch (const std::exception& e) { state = "failed"; error = e.what(); }
    j->run = nullptr;  // what it held on to, such as the folder of someone who signs out now, is let go
    { std::lock_guard l(m_); j->state = state; j->error = error; j->code = code; j->ended = nowMs(); j->speed = 0; if (state == "done" && j->total) j->done = j->total; size_t ended = 0; for (auto& [k, x] : all_) ended += x->ended > 0; for (auto i = all_.begin(); i != all_.end() && ended > 60;) if (i->second->ended) { i = all_.erase(i); ended--; } else ++i; } tell(true); }
}
void Work::Job::step(uint64_t d, const std::string& name) {
  stop.check(); { std::unique_lock l(w->m_); done = d; if (!name.empty()) item = name; int64_t t = nowMs(); if (!at) { at = t; from = d; } else if (t - at > 1500) { speed = int64_t(double(d - std::min(d, from)) * 1000 / double(t - at)); at = t; from = d; }
    if (held) { state = "paused"; speed = 0; l.unlock(); w->tell(true); l.lock(); w->go_.wait(l, [&] { return !held || stop.on; }); state = "running"; at = 0; } } w->tell(); stop.check();
}
std::string Work::start(const std::string& kind, const std::string& title, uint64_t total, const json& more, std::function<void(Job&)> run) { auto j = std::make_shared<Job>(); { std::lock_guard l(m_); int n = ++n_; j->id = "w" + std::to_string(n); j->kind = kind; j->title = title; j->total = total; j->more = more; j->run = std::move(run); j->w = this; if (more.is_object()) { j->items = more.value("items", uint64_t(0)); j->unit = more.value("unit", std::string("bytes")); } all_[n] = j; wait_.push_back(j); } go_.notify_all(); tell(true); return j->id; }
json Work::list() const { std::lock_guard l(m_); json a = json::array(); for (auto& [n, j] : all_) { json o{{"id", j->id}, {"kind", j->kind}, {"title", j->title}, {"state", j->held && !j->ended ? "paused" : j->state}, {"done", j->done}, {"total", j->total}, {"unit", j->unit}, {"started", j->started}, {"more", j->more}}; if (j->ended) o["ended"] = j->ended; if (!j->item.empty()) o["item"] = j->item; if (!j->error.empty()) { o["error"] = j->error; o["code"] = j->code; } if (j->speed) o["speed"] = j->speed; if (j->items) o["items"] = {{"done", j->itemsDone}, {"total", j->items}}; a.push_back(o); } return a; }
void Work::pause(const std::string& id, bool on) { { std::lock_guard l(m_); for (auto& [n, j] : all_) if (j->id == id && !j->ended) j->held = on; } go_.notify_all(); tell(true); }
void Work::stop(const std::string& id) { { std::lock_guard l(m_); for (auto& [n, j] : all_) if (j->id == id && !j->ended) { j->stop.on = true; j->held = false; } } go_.notify_all(); tell(true); }
void Work::stopAll() { std::vector<std::string> ids; { std::lock_guard l(m_); for (auto& [n, j] : all_) if (!j->ended) ids.push_back(j->id); } for (auto& i : ids) stop(i); }
void Work::clear() { { std::lock_guard l(m_); for (auto i = all_.begin(); i != all_.end();) i = i->second->ended ? all_.erase(i) : std::next(i); } tell(true); }
bool Work::busy() const { std::lock_guard l(m_); for (auto& [n, j] : all_) if (!j->ended && !j->held) return true; return false; }
}  // namespace ms
