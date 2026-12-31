// The drive's own transfers through a VPN, with the connection file the person's VPN gave them.
// A small program (vpn/ in this repository) connects and opens a proxy for this drive alone. Requests of a storage
// place go into that proxy, or they wait. They never go out beside it. The rest of the computer stays as it was.
#pragma once
#include "places.h"
#include <condition_variable>
#include <thread>

namespace ms {
/// Tells by itself which kind of file it is, and what of it can be used. The same answers as core/src/vpn.js.
json readVpnFile(const std::string& name, const std::string& content);
/// An address of the own network, such as a host at home. A VPN does not lead there, and nobody outside sees it.
bool nearHome(const std::string& url);

enum class Way { up, down, any };
class Vpn {
 public:
  struct Told { std::function<void()> changed, back; std::function<void(const json&)> counts; };
  /// `program` gives the small program for "openvpn" or "wireguard". Without it no file can be used here.
  Vpn(std::function<std::filesystem::path(const std::string& kind)> program, Told told);
  ~Vpn();
  bool can() const { return !!program_; }
  /// What was chosen on this device: { use, up, down }, and the file of the account behind `use`, or null.
  void use(const json& set, const json& file);
  void again();
  void end();  // for good, before the drive goes
  bool through(Way w) const; bool open() const; json now() const;
  /// Runs `f` with its requests in the VPN. After the way closed it waits this long for it, and then says so at once,
  /// so a program that opens a file never hangs for long. When the way closed under it, it is asked for again. Without a file, or with the switch off, `f` just runs.
  template <class F> auto run(Way w, int64_t wait, const Stop* stop, F f) -> decltype(f()) {
    for (int i = 0;; i++) {
      Lane lane; int turn = 0; if (!enter(w, wait, stop, lane, turn)) return f();
      try { InLane in(lane); return f(); } catch (const Fault& e) { if (e.code != "offline" || i > 20 || !dropped(turn, stop)) throw; }
    }
  }
  /// The same place, whose requests go through the VPN. A folder and a host at home are left alone.
  PlacePtr guard(PlacePtr p, const std::string& base = ""); static bool guards(const PlacePtr& p);

 private:
  struct Program;
  bool wanted() const { return can() && (up_ || down_) && file_.is_object(); }  // under m_
  bool enter(Way w, int64_t wait, const Stop* stop, Lane& lane, int& turn); bool dropped(int turn, const Stop* stop);
  void loop(); void hear(int mine, const std::string& word, const std::string& line); void over(int mine, json last);
  std::function<std::filesystem::path(const std::string&)> program_; Told told_;
  mutable std::mutex m_; std::condition_variable go_, way_; std::string use_; bool up_ = true, down_ = true; json file_;
  std::string state_ = "off", why_, code_, server_, ip_; int64_t since_ = 0, retryAt_ = 0, closed_ = 0; uint64_t sent_ = 0, got_ = 0; Lane lane_; int at_ = 0, turns_ = 0, tries_ = 0; bool end_ = false; std::thread t_;
};
}  // namespace ms
