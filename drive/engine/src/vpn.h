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
/// addressesOf(), remembered for some seconds, since it is asked for every request. An old answer lets nothing out: the
/// way home looks again at the moment of connecting.
std::vector<std::string> knownAddresses(const std::string& name);
/// Whether it really leads into the own network, where a VPN does not go. A private address does. A name that is only used
/// at home does when every address behind it is private. Any other name goes through the VPN and is not even looked up
/// here, since that alone would tell of it.
bool atHome(const std::string& url, const std::function<std::vector<std::string>(const std::string&)>& lookup = knownAddresses);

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
  /// The same for an address that may be in the own network. It is asked straight then, and only there.
  template <class F> auto runTo(const std::string& url, Way w, int64_t wait, const Stop* stop, F f) -> decltype(f()) {
    if (url.empty() || !through(w) || !atHome(url)) return run(w, wait, stop, f); Lane home; home.home = true; InLane in(home); return f();
  }
  /// The same place, whose requests go through the VPN. A folder is left alone. A host has an address, `base`.
  PlacePtr guard(PlacePtr p, const std::string& base = "");
  /// Whether this place waits for the VPN when that is away. A folder and a host at home don't.
  static bool leads(const PlacePtr& p);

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
