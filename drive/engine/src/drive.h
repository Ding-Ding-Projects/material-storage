// The whole drive behind its windows: the account, the vault, the folder, the folders that are backed up, and
// the work going on. What only the computer can do comes in through Machine, so all of this runs in tests too.
#pragma once
#include "account.h"
#include "backup.h"
#include "drives.h"
#include "vpn.h"
#include "work.h"
#include "telegram.h"

namespace ms {
class Drive;
struct Machine {
  std::filesystem::path dir; std::string name = "This computer", kind = "windows"; json can = json::object(), config = json::object();
  std::function<Bytes(View)> seal, open;                                   // only this person on this computer can open it
  std::string key, title;                                                  // another drive of the account: its id and its name
  std::function<std::unique_ptr<Disk>(const std::filesystem::path& root, Drive& of, const Machine& m)> disk;
  std::function<void(const std::filesystem::path& root, const Machine& m)> leave;  // the folder is an ordinary one again
  struct Held { size_t here = 0, online = 0, notUp = 0; }; std::function<Held(const std::filesystem::path& root)> count;  // what is in the folder, for whoever is about to leave it
  std::function<json()> facts;                                            // battery, metered, encrypted, free
  std::function<std::filesystem::path(const std::string& name)> known;    // home, Desktop, Documents, ...
  std::function<json(const std::string& what, const json& o)> shell;      // open a folder, pick one
  std::function<void(const std::string& kind, const json& o)> notice;
  std::function<std::filesystem::path(const std::string& kind)> vpn;      // the small program for a kind of VPN file
};
class Drive {
 public:
  using Emit = std::function<void(const std::string& name, const json& value)>;
  Drive(Machine m, Emit emit); ~Drive();
  /// Another drive of the account that `first` holds. It shares the connection, the VPN and most settings with that one.
  Drive(Machine m, Emit emit, Drive& first, const std::string& id);
  /// What is the same for every drive on this computer: settings, the name of the computer, a pause.
  json common() const; json common_(const char* k) const; static bool own(const std::string& k); GithubAt githubAt() const; void follow(const json& c); std::function<void()> told;  // something of that changed here
  Outer outer(); json data() const; bool open() const; std::string vault() const; bool holds(const std::string& id) const; void nudge(int64_t in = 0) { poke(in); lookAll(in); }
  /// One request of a window. Any thread, and it may take a while.
  json call(const std::string& op, const json& o);
  /// Part of a file that Windows wants now.
  Bytes content(const std::string& id, const std::string& version, uint64_t from, uint64_t length, const Stop* stop);
  void touched(const std::vector<std::string>& dirs);  // relative folders in which something happened
  void lookAll(int64_t in = 0);                        // everything again
  bool quiet() const;                                  // nothing to do right now, for the tests
  json now();                                          // what the small window shows
  std::filesystem::path root() const; std::string pathOf(const std::string& id); std::string idAt(const std::string& path);
  Http& http() { return http_; }

 private:
  struct Unit { std::string name; std::filesystem::path path; std::unique_ptr<PlainDisk> d; std::unique_ptr<Notebook> n; std::unique_ptr<Sending> out; int64_t at = 0; size_t waiting = 0; std::string trouble; };
  struct Session {
    std::atomic<uint64_t> scanned{0};
    std::atomic<bool> scanning{false}, combining{false};
    int64_t combineAfter = 0; bool combined = false;
    BotPairing botPair; std::mutex botLock; std::unique_ptr<Vault> v; std::unique_ptr<Notebook> n; std::unique_ptr<Disk> d; std::unique_ptr<Mirror> m; std::unique_ptr<Sending> out; std::vector<std::shared_ptr<Unit>> units; std::filesystem::path root; Stop stop; };
  using S = std::shared_ptr<Session>;
  // drive.cpp
  void start(); friend class Drives; PlacePtr raw(const json& p, std::string& base); PlacePtr placeOf(const json& p, std::shared_ptr<const HiddenNames> n); json brief(); std::pair<json, uint64_t> counted_{json(), UINT64_MAX}; bool renew(int64_t within = 0); int64_t copyTo(const PlacePtr& p, const Stop* stop); void keyed(const PlacePtr& p, const std::string& id, const Stop* stop); void knows(); bool known_ = false;
  void begin(Account a); void openIt(); void close(); S need() const; S have() const; void change(const std::function<json(json)>& f); void usePlaces(); PlacePtr make(const json& p); HostPtr hostOf(const json& h); void moveHost(const std::string& base); void toHttps(); void remember(); void wake(); void say(const char* name); void saveSettings(); void units(const S& s);
  void passLoop(); void talkLoop(); void finish(); void bringLoop(); void backupLoop(); void tellLoop(); void talk(const S& s); void poke(int64_t in = 0); void post(std::function<void(const S&)> f); std::string pausedWhy(Way w = Way::any); void useVpn(); json vpnState(); json vpnOp(const std::string& op, const json& o); void cleanFolder(const S& s, bool all);
  json put(const std::string& name, const json& v); json get(const std::string& name);
  // ops.cpp
  json pairTelegram(const std::string& op, const json& o, const S& s);
  json op(const std::string& op, const json& o); json files(const std::string& op, const json& o, const S& s); json placesOp(const std::string& op, const json& o); json drive(const std::string& op, const json& o); json state(); json dress(const S& s, const Item& it); json path(const S& s, const std::string& id); json addPlace(json p); std::vector<HiddenNames> othersAt(const std::string& place); json safety(const S& s); json share(const S& s, const json& o); json opened(const std::string& link, Bytes* out); void putBackAll(); void letGo(S& s); json moveTo(const std::string& where);

  Machine pc_; std::function<void(const std::string&, const json&)> emit_; Drive* first_ = nullptr; std::unique_ptr<Http> ownHttp_; Http& http_; std::unique_ptr<Vpn> ownVpn_; Vpn& vpn_; std::vector<PlacePtr> on_;  /* the places in use */ Work work_; Kdf* cost_ = nullptr; std::optional<Outer> outer_; std::shared_ptr<HiddenNames> names_;  // the account and the names of parts, when this is not its first drive
  std::mutex pool_; std::map<std::string, std::weak_ptr<Place>> pooled_; int64_t renewed_ = 0; bool missed_ = false;  // one object for a place, however many drives use it
  mutable std::recursive_mutex m_; std::mutex writing_; std::optional<Account> me_; json meRow_, device_, settings_; bool hold_ = false; S s_; std::vector<std::pair<json, PlacePtr>> places_; std::map<std::string, json> trouble_; std::map<std::string, int64_t> copied_; std::string hostId_, tried_;
  json sync_; int64_t looked_ = 0; json questions_ = json::array(); std::map<std::string, std::string> issues_; int64_t pausedUntil_ = 0; std::string why_; json safe_; int64_t safeAt_ = 0; uint64_t safeStamp_ = 0; json bringing_; struct Soon { uint64_t size; int64_t mtime; }; std::map<std::string, Soon> soon_;  /* wanted online only, as soon as they are stored */ std::map<std::string, std::string> recent_; std::deque<json> lately_;
  std::mutex q_; std::condition_variable go_, goTalk_, goBring_, goBack_, goTell_; std::vector<std::function<void(const S&)>> tasks_; std::set<std::string> dirs_; bool tell_ = false, full_ = false, end_ = false, passing_ = false, talking_ = false, bringing2_ = false, backing_ = false; int64_t passAt_ = 0, talkAt_ = 0, bringAt_ = 0, backAt_ = 0; Stop stop_; std::vector<std::thread> t_;
  friend struct DriveTest;
};
}  // namespace ms
