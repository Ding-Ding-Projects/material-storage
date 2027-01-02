// The whole drive with two computers, a folder as the storage place and an account host that is a file or a
// real own host (HOST=http://...). A folder in memory stands in for the one of Windows.
//   drive-test
#include "many.h"
#include <fstream>
#include <iostream>

using namespace ms;
namespace fs = std::filesystem;
static std::function<void()> more;  // what the drives say about themselves
static int fail(const std::string& s) { std::cout << "FAILED " << s << std::endl; if (auto f = std::exchange(more, nullptr)) try { f(); } catch (const std::exception& e) { std::cout << e.what() << std::endl; } std::_Exit(1); }
#define OK(x) do { if (!(x)) fail(std::string("line ") + std::to_string(__LINE__) + ": " #x); } while (0)

#ifdef _WIN32
#include "disk.h"
using TheDisk = WinDisk;  // the real thing
#else
/// A real folder where every file is whole, with a list beside it of what is ours. Online-only files are empty files with a mark.
struct RealDisk : Disk {
  struct Note { Identity id; bool sync = false, online = false, pinned = false, unpinned = false; uint64_t size = 0; }; struct Kept { std::map<uint64_t, Note> notes; std::string tag = newId(); }; fs::path root; std::map<uint64_t, Note>& notes; std::string& tag; std::recursive_mutex m; std::function<Bytes(const Identity&, uint64_t)> fetch;
  using G = std::lock_guard<std::recursive_mutex>;
  static uint64_t num(const fs::path& p) { return std::hash<std::string>{}(readFile(p / ".n").empty() ? "" : str(view(readFile(p / ".n")))); }
  RealDisk(fs::path r, Kept& k) : root(std::move(r)), notes(k.notes), tag(k.tag) { fs::create_directories(root); }
  fs::path at(const std::string& p) const { return root / pathOf(p); }
  uint64_t inode(const fs::path& p) const;
  std::optional<Entry> entry(const fs::path& p) { std::error_code e; if (!fs::exists(p, e)) return {}; Entry r; r.name = p.filename().string(); r.folder = fs::is_directory(p); r.file = inode(p); auto t = fs::last_write_time(p); r.stamp = t.time_since_epoch().count(); r.mtime = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::file_clock::to_sys(t).time_since_epoch()).count(); r.size = r.folder ? 0 : fs::file_size(p); auto n = notes.find(r.file); if (n != notes.end()) { r.ours = true; r.inSync = n->second.sync; r.online = n->second.online; r.pinned = n->second.pinned; r.unpinned = n->second.unpinned; if (r.online) { if (r.size) { r.online = n->second.online = false; r.inSync = n->second.sync = false; } else r.size = n->second.size; } } return r; }
  void ready() override { if (!fs::is_directory(root)) throw Fault("root", "The folder is not there."); } std::string mark() override { return tag; }
  std::vector<Entry> list(const std::string& d) override { G g(m); ready(); std::vector<Entry> o; if (!fs::is_directory(at(d))) throw Fault("busy", "no folder", true); for (auto& x : fs::directory_iterator(at(d))) if (auto e = entry(x.path())) o.push_back(*e); return o; }
  std::optional<Entry> look(const std::string& p) override { G g(m); return entry(at(p)); }
  std::optional<std::string> where(uint64_t f) override { G g(m); for (auto& x : fs::recursive_directory_iterator(root)) if (inode(x.path()) == f) return x.path().lexically_relative(root).string(); return {}; }
  std::optional<Identity> identity(const std::string& p) override { G g(m); auto n = notes.find(inode(at(p))); if (n == notes.end()) return {}; return n->second.id; }
  Entry makeFolder(const std::string& p, const Identity& i) override { G g(m); if (fs::exists(at(p)) || !fs::create_directory(at(p))) throw Fault("taken", "taken", true); notes[inode(at(p))] = {i, true}; return *entry(at(p)); }
  static void date(const fs::path& p, int64_t t) { fs::last_write_time(p, std::chrono::file_clock::from_sys(std::chrono::sys_time<std::chrono::milliseconds>(std::chrono::milliseconds(t)))); }
  Entry makeFile(const std::string& p, const Identity& i, uint64_t size, int64_t t) override { G g(m); if (fs::exists(at(p))) throw Fault("taken", "taken", true); std::ofstream(at(p)).close(); date(at(p), t); notes[inode(at(p))] = {i, true, size > 0, false, false, size}; return *entry(at(p)); }
  void same(const std::string& p, const Seen& s) { auto e = entry(at(p)); if (!e || e->size != s.size || e->stamp != s.stamp) throw Fault("moving", "moving", true); }
  Entry adopt(const std::string& p, const Identity& i, const Seen& s, bool sync) override { G g(m); if (!fs::is_directory(at(p))) same(p, s); auto& n = notes[inode(at(p))]; n.id = i; n.sync = sync; return *entry(at(p)); }
  Entry update(const std::string& p, const Identity& i, uint64_t size, int64_t t, const Seen& s) override { G g(m); same(p, s); std::ofstream(at(p), std::ios::trunc).close(); date(at(p), t); auto& n = notes[inode(at(p))]; n = {i, true, size > 0, n.pinned, false, size}; return *entry(at(p)); }
  void move(const std::string& a, const std::string& b) override { G g(m); if (fs::exists(at(b))) throw Fault("taken", "taken", true); fs::rename(at(a), at(b)); }
  void removeFile(const std::string& p, const Seen& s) override { G g(m); same(p, s); notes.erase(inode(at(p))); fs::remove(at(p)); } bool removeFolder(const std::string& p) override { G g(m); if (!fs::is_empty(at(p))) return false; notes.erase(inode(at(p))); fs::remove(at(p)); return true; }
  Source open(const std::string& p, const Seen& s) override { G g(m); same(p, s); return bytesSource(readFile(at(p))); }
  void bring(const std::string& p) override { Note n; { G g(m); n = notes[inode(at(p))]; } if (!n.online) return; Bytes b = fetch(n.id, n.size); G g(m); auto t = fs::last_write_time(at(p)); bool whole; { std::ofstream f(at(p), std::ios::binary); f.write(reinterpret_cast<char*>(b.data()), long(b.size())); f.flush(); whole = bool(f); } if (!whole) { std::ofstream(at(p), std::ios::trunc).close(); fs::last_write_time(at(p), t); throw Fault("full", "The disk is full."); } fs::last_write_time(at(p), t); notes[inode(at(p))].online = false; }
  void free(const std::string& p) override { G g(m); auto& n = notes[inode(at(p))]; if (!n.sync) throw Fault("refused", "not in sync"); auto t = fs::last_write_time(at(p)); n.size = fs::file_size(at(p)); std::ofstream(at(p), std::ios::trunc).close(); fs::last_write_time(at(p), t); n.online = n.size > 0; }
  void pin(const std::string& p, bool on) override { G g(m); std::function<void(const fs::path&)> go = [&](const fs::path& x) { auto& n = notes[inode(x)]; n.pinned = on; n.unpinned = !on; if (fs::is_directory(x)) for (auto& k : fs::directory_iterator(x)) go(k.path()); }; go(at(p)); }
};
#include <sys/stat.h>
uint64_t RealDisk::inode(const fs::path& p) const { struct stat s; return ::stat(p.c_str(), &s) ? 0 : uint64_t(s.st_ino) * 1000003 ^ uint64_t(s.st_ctim.tv_sec * 0); }

using TheDisk = RealDisk;
#endif

struct Box { std::string name; fs::path home; TheDisk* disk = nullptr; std::map<std::string, TheDisk*> disks; std::unique_ptr<Drives> d; json facts = json::object(); std::vector<std::string> notices; json config;
#ifndef _WIN32
  std::map<std::string, std::shared_ptr<RealDisk::Kept>> kept;
#endif
  void start() { Machine m; m.dir = home / "app"; m.name = name; m.config = config; m.facts = [this] { return facts; }; m.seal = [](View v) { return Bytes(v.rbegin(), v.rend()); }; m.open = m.seal; m.known = [this](const std::string& n) { return n == "home" ? home : home / n; }; m.shell = [](auto&, auto&) { return json(); }; m.notice = [this](auto& k, auto&) { notices.push_back(k); }; if (auto v = std::getenv("VPN_PROGRAMS")) m.vpn = [v = fs::path(v)](const std::string& k) { auto p = v / (k == "openvpn" ? "material-storage-vpn" : "material-storage-wireguard"); if (fs::exists(p.string() + ".exe")) p += ".exe"; return p; };
#ifdef _WIN32
    auto who = [this](const Machine& k) { return hex(view(sha256(view(textOf(home))))).substr(0, 16) + k.key; };
    m.disk = [this, who](const fs::path& r, Drive& of, const Machine& k) { auto x = std::make_unique<WinDisk>(r, who(k), k.title, [&of](auto& i, auto& v, uint64_t a, uint64_t n, const Stop* st) { return of.content(i, v, a, n, st); }, [&of](auto& l) { of.touched(l); }); disks[k.key] = x.get(); if (k.key.empty()) disk = x.get(); return x; }; m.leave = [who](const fs::path& r, const Machine& k) { WinDisk::leave(r, who(k)); };
#else
    m.disk = [this](const fs::path& r, Drive& of, const Machine& k) { auto& had = kept[k.key]; if (!had) had = std::make_shared<RealDisk::Kept>(); auto x = std::make_unique<RealDisk>(r, *had); disks[k.key] = x.get(); if (k.key.empty()) disk = x.get(); x->fetch = [&of](const Identity& i, uint64_t n) { return of.content(i.id, i.version, 0, n, nullptr); }; return x; };
    m.leave = [this](const fs::path& r, const Machine& k) { auto& had = kept[k.key]; if (!had) had = std::make_shared<RealDisk::Kept>(); RealDisk x(r, *had); std::function<void(const std::string&)> go = [&](const std::string& p) { for (auto& e : x.list(p)) { auto q = p.empty() ? e.name : p + "/" + e.name; if (e.folder) { go(q); if (e.ours) x.removeFolder(q); } else if (e.online && e.inSync) fs::remove(x.at(q)); } }; go(""); had->notes.clear(); };
#endif
    d.reset(); d = std::make_unique<Drives>(std::move(m), [](auto&, auto&) {}); }
  fs::path at; fs::path root() const { return at.empty() ? home / "Material Storage" : at; } void write(const std::string& p, const std::string& t) { auto x = root() / p; fs::create_directories(x.parent_path()); std::ofstream(x, std::ios::binary) << t; d->lookAll(0); } std::string read(const std::string& p) { std::string t; auto e = disk->look(p); if (!e) return "(none)"; 
#ifndef _WIN32
    if (e->online) disk->bring(p);  // Windows does this by itself when someone reads
#endif
    return str(view(readFile(root() / pathOf(p)))); }
  bool has(const std::string& p) { return disk->look(p).has_value(); } bool online(const std::string& p) { auto e = disk->look(p); return e && e->online; } };
static void until(const char* what, const std::function<bool()>& f, int secs = 15) { for (int i = 0; i < secs * 50; i++) { try { if (f()) { std::cout << "good: " << what << std::endl; return; } } catch (const std::exception&) {} std::this_thread::sleep_for(std::chrono::milliseconds(20)); } fail(std::string("never came: ") + what); }

/// SMALL is a folder on a disk with about 60 MB free. Two files of 40 MB cannot both be there.
static void smallDisk(const fs::path& base, const fs::path& there, const json& config, const json& host) {
  Box a; a.name = "Desk"; a.home = base / "a"; a.config = config; Box b; b.name = "Little"; b.home = there / "b"; b.config = config; more = [&] { if (b.d) std::cout << b.d->now().dump().substr(0, 3000) << std::endl; }; a.start(); 
  auto sheet = a.d->call("create", {{"email", "sam@example.com"}, {"password", "three small boats at noon"}, {"host", host}, {"invite", ""}})["sheet"].get<std::string>(); auto cloud = (base / "cloud").string(); a.d->call("place.folder", {{"dir", cloud}});
  std::map<std::string, std::string> all; for (auto n : {"one.bin", "two.bin"}) { auto r = random(40 << 20); all[n] = str(view(r)); a.write(n, all[n]); } until("two large files are up", [&] { return a.d->now()["uploads"].empty() && a.has("two.bin") && a.disk->look("one.bin")->inSync && a.disk->look("two.bin")->inSync; }, 40); a.d.reset();
  b.start(); b.d->call("fromPlace", {{"email", "sam@example.com"}, {"sheet", sheet}, {"password", "a new password for this one"}, {"host", host}, {"place", {{"kind", "folder"}, {"dir", cloud}}}}); until("both show on the small disk", [&] { return b.online("one.bin") && b.online("two.bin"); });
  auto here = [&] { return int(!b.online("one.bin")) + int(!b.online("two.bin")); }; b.d->call("drive.everything", {{"on", true}}); until("the disk is full after one of them, and it says so", [&] { return here() == 1 && !b.d->now()["issues"].empty(); }, 60); std::cout << b.d->now()["issues"].dump() << std::endl;
  std::string got = b.online("one.bin") ? "two.bin" : "one.bin", rest = got == "one.bin" ? "two.bin" : "one.bin"; OK(b.read(got) == all[got]); b.d->call("drive.everything", {{"on", false}});
  // A program that opens the other one hears soon that it cannot have it, or gets it whole: Windows may let go of the
  // first one by itself to make room, since nobody asked to keep it. Never half a file, and the file stays what it was.
  auto began = nowMs(); Bytes x; bool heard = false; try { x = readFile(b.root() / rest); } catch (const std::exception&) { heard = true; } OK(heard || str(view(x)) == all[rest]); std::cout << (heard ? "a program heard it after " : "Windows made room, and a program had it after ") << nowMs() - began << " ms, " << here() << " of 2 are here" << std::endl; OK(nowMs() - began < 50000); OK(b.disk->look(rest)->size == all[rest].size());
  // What someone writes there now is theirs, and the drive does not touch it. With room again everything goes on.
  { std::ofstream f(b.root() / "note.txt", std::ios::binary); f << "small"; } b.d->lookAll(0); b.d->call("drive.free", {{"paths", {got}}}); OK(b.online(got)); until("with room again the other one comes down", [&] { return b.read(rest) == all[rest]; }, 40); until("and the new file goes up", [&] { return b.disk->look("note.txt")->inSync; }, 30); b.d->call("drive.free", {{"paths", {rest}}}); until("nothing was lost", [&] { return b.read(got) == all[got]; }, 40);
  b.d.reset(); std::error_code e; fs::remove_all(base, e); std::cout << "small disk: good" << std::endl; std::_Exit(0);
}

/// MANY: several drives in one account, each with a folder of its own, on two computers.
static void manyDrives(const fs::path& base, const json& config, const json& host) {
  std::string pw = "three small boats at noon"; Box a; a.name = "Desk"; a.home = base / "a"; a.config = config; Box b; b.name = "Laptop"; b.home = base / "b"; b.config = config; more = [&] { for (auto* x : {&a, &b}) if (x->d) for (auto& q : x->d->all()) std::cout << q->now().dump().substr(0, 1800) << std::endl; for (auto* x : {&a, &b}) if (x->d) std::cout << x->name << " " << x->d->call("drives", {}).dump() << " " << x->d->call("state", {})["sync"].dump() << std::endl; };
  auto put = [](const fs::path& p, const std::string& t) { fs::create_directories(p.parent_path()); std::ofstream(p, std::ios::binary) << t; }; auto get = [](Box& x, const std::string& id, const std::string& p) { auto r = x.d->at(id)->root() / pathOf(p); auto* d = x.disks[id]; if (!d->look(p)) return std::string("(none)");
#ifndef _WIN32
    if (d->look(p)->online) d->bring(p);
#endif
    return str(view(readFile(r))); };
  auto ids = [](Box& x) { std::vector<std::string> l; for (auto& d : x.d->call("drives", {})) l.push_back(d["name"]); return l; }; auto sent = [](Box& x, const std::string& id, const std::string& p) { return [&x, id, p] { auto e = x.disks[id]->look(p); return e && e->inSync; }; };
  a.start(); auto sheet = a.d->call("create", {{"email", "sam@example.com"}, {"password", pw}, {"host", host}, {"invite", ""}})["sheet"].get<std::string>(); auto cloud = base / "cloud"; a.d->call("place.folder", {{"dir", textOf(cloud)}}); a.write("first.txt", "of the first"); until("the first drive works as before", sent(a, "", "first.txt")); OK(ids(a).size() == 1);
  // A new drive in the same place: its own folder, and the copy of the record with its key is there before any file of it.
  auto house = a.d->call("drives.add", {{"name", "House: papers"}, {"color", "teal"}, {"icon", "home"}})["id"].get<std::string>(); auto h = a.d->at(house); OK(h); auto at = h->root(); OK(at.parent_path() == a.home && textOf(at.filename()).rfind("Material Storage - House", 0) == 0); OK(a.d->call("state", {})["drive"] == house);
  put(at / "deed.txt", "of the house"); h->lookAll(0); until("a file of the second drive goes up", sent(a, house, "deed.txt")); { auto rec = json::parse(str(view(readFile(cloud / "record.json")))); auto vk = openSlot("recovery", rec["vault"].get<std::string>(), view(recoveryKeys(sheet).key), rec["slots"]["recovery"].get<std::string>()); OK(unpackDrives(readRecord(rec, view(vk)))["list"][0]["id"] == house); }
  OK(!a.has("deed.txt") && !a.disks[house]->look("first.txt")); auto list = a.d->call("list", {}); OK(list["items"].size() == 1 && list["items"][0]["name"] == "deed.txt" && list["drive"] == house); OK(a.d->call("list", {{"in", "first"}})["items"][0]["name"] == "first.txt"); auto deed = list["items"][0]["id"]; a.d->call("drives.show", {{"id", "first"}}); OK(a.d->call("item", {{"id", deed}})["name"] == "deed.txt");
  std::string in; OK(a.d->whose(at / "x" / "y.txt", &in) == h && in == "x/y.txt"); OK(a.d->whose(a.root() / "first.txt", &in) == a.d->at("") && in == "first.txt"); OK(!a.d->whose(a.home / "elsewhere.txt"));
  bool no = false; try { a.d->call("drives.add", {{"name", "HOUSE: papers "}}); } catch (const Fault&) { no = true; } OK(no); auto work = a.d->call("drives.add", {{"name", "Work"}, {"use", "own"}, {"show", false}})["id"].get<std::string>(); OK(a.d->at(work)->root() != at); put(a.d->at(work)->root() / "plan.txt", "of the work"); a.d->at(work)->lookAll(0); until("the third has a place of its own", sent(a, work, "plan.txt")); auto w = a.d->call("drives", {})[2]; { int own = 0; for (auto& x : w["places"]) own += x["shared"] == false && x["kind"] == "folder"; OK(own == 1); }
  // A setting of this computer holds for all of them, and a pause too.
  a.d->call("drive.set", {{"leaveOut", {"*.tmp"}}}); until("settings reach every drive", [&] { return a.d->at(house)->now()["settings"]["leaveOut"][0] == "*.tmp"; }); a.d->call("drive.hold", {}); OK(a.d->at(work)->now()["paused"]["why"] == "you"); a.d->call("drive.resume", {}); h.reset();
  // A restart brings every folder back. The one that was shown last is shown again.
  a.d->call("drives.show", {{"id", work}}); a.start(); until("all are there after a restart", [&] { return a.d->at(house) && a.d->at(work) && a.disks[house]->look("deed.txt"); }); OK(a.d->call("state", {})["drive"] == work); OK(get(a, house, "deed.txt") == "of the house");
  put(a.d->at(house)->root() / "deed.txt", "changed while it ran again");
#ifndef _WIN32
  { auto* k = a.disks[house]; RealDisk::G g(k->m); k->notes[k->inode(k->at("deed.txt"))].sync = false; }  // Windows does this by itself when someone writes
#endif
  a.d->lookAll(0); until("and goes on", [&] { auto e = a.disks[house]->look("deed.txt"); auto l = a.d->call("list", {{"in", house}})["items"]; return e->inSync && l[0]["size"] == 26; });
  // Another computer: with the recovery key and any one place every drive is there.
  b.start(); if (host["kind"] == "device") b.d->call("fromPlace", {{"place", {{"kind", "folder"}, {"dir", textOf(cloud)}}}, {"email", "sam@example.com"}, {"sheet", sheet}, {"password", pw}}); else b.d->call("signIn", {{"email", "sam@example.com"}, {"password", pw}, {"host", host}});
  until("the other computer has the drives", [&] { return b.d->at(house) && b.d->at(work); }); if (host["kind"] == "device") b.d->call("place.folder", {{"in", house}, {"dir", textOf(cloud)}}); else b.d->call("place.folder", {{"in", house}, {"dir", textOf(cloud)}}); until("with its files", [&] { b.d->lookAll(0); return get(b, house, "deed.txt") == "changed while it ran again" && b.read("first.txt") == "of the first"; }, 30);
  // Turned off on one computer, its folder is an ordinary one, and turned on again it is as before.
  put(a.d->at(house)->root() / "stay.txt", "stays"); a.d->at(house)->lookAll(0); until("one more", sent(a, house, "stay.txt")); auto r = a.d->at(house)->root(); a.d->call("drive.off", {{"in", house}}); OK(fs::exists(r / "stay.txt")); OK(!a.d->at(house) || a.d->at(house)->root().empty()); a.d->call("drive.on", {{"in", house}}); OK(a.d->at(house)->root() == r); until("on again", sent(a, house, "stay.txt"));
  // Moving in with the others, then a copy into the first, then gone for good: nothing of the others is touched.
  a.d->call("drives.move", {{"id", work}, {"own", false}}); w = a.d->call("drives", {})[2]; for (auto& x : w["places"]) OK(x["shared"] == true); a.d->call("drives.send", {{"ids", {a.d->call("list", {{"in", work}})["items"][0]["id"]}}, {"from", work}, {"to", "first"}}); until("a copy in the first drive", [&] { return a.has("plan.txt"); });
  no = false; try { a.d->call("drives.remove", {{"id", work}, {"name", "Wrk"}}); } catch (const Fault&) { no = true; } OK(no && a.d->at(work)); json list3 = unpackDrives(a.d->at("")->data()); HiddenNames its(view(unb64((*driveIn(list3, work))["vk"].get<std::string>()))); auto count = [&] { auto l = folderPlace(cloud, "x")->list(nullptr); return std::count_if(l.begin(), l.end(), [&](auto& x) { return !its.read(x.first).empty(); }); }; a.d->at(house)->call("sync", {}); auto before = count(); auto gone = a.d->at(work)->root(); auto q = a.d->call("drives.remove", {{"id", work}, {"name", "work"}}); OK(q["left"].empty() && q["own"].empty()); OK(!a.d->at(work) && fs::exists(gone / "plan.txt")); auto after = count(); OK(before > 0 && after == 0);
  OK(get(a, house, "stay.txt") == "stays"); OK(ids(a).size() == 2); if (host["kind"] != "device") until("the other computer hears it", [&] { b.d->lookAll(0); b.d->at("")->call("sync", {}); return !b.d->at(work); }, 30);
  // Set aside it is open nowhere, and comes back whole. Signing out leaves every folder.
  until("all of the house is up", [&] { return a.d->at(house)->quiet() || a.d->call("drives", {})[1]["waiting"] == 0; }); a.d->call("drives.aside", {{"id", house}}); OK(!a.d->at(house)); a.d->call("drives.aside", {{"id", house}, {"on", false}}); until("back from aside", [&] { auto p = a.d->at(house); return p && a.disks[house]->look("stay.txt"); }); OK(get(a, house, "deed.txt") == "changed while it ran again");
  // The account moves right after the other computer made a drive. That one and its key move along, and a slip in the password moves nothing.
  if (host["kind"] == "own") {
    b.d->call("drives.add", {{"name", "Garden"}, {"show", false}}); json to{{"email", "pat@example.com"}, {"password", "another one by mistake"}, {"host", host}, {"invite", ""}}; no = false; try { a.d->call("rehost", to); } catch (const Fault& f) { no = f.code == "wrong"; } OK(no);
    to["password"] = pw; a.d->call("rehost", to); auto l = ids(a); OK(std::count(l.begin(), l.end(), "Garden") == 1); OK(a.d->at("")->data()["past"].get<int64_t>() > 0); until("the house is there after the move", [&] { auto p = a.d->at(house); return p && a.disks[house]->look("deed.txt"); });
  }
  // The copy of another account at a place stays as it is.
  { auto there = base / "theirs"; json x{{"v", 1}, {"vault", "somebody else"}, {"rev", 3}}; put(there / "record.json", x.dump()); a.d->call("place.folder", {{"in", "first"}, {"dir", textOf(there)}}); a.d->at("")->call("sync", {}); std::this_thread::sleep_for(std::chrono::milliseconds(700)); OK(json::parse(str(view(readFile(there / "record.json")))) == x); }
  a.d->call("lock", {}); OK(a.d->all().size() == 1); a.d->call("unlock", {{"password", pw}}); until("unlocked, with every drive", [&] { auto p = a.d->at(house); return p && a.disks[house]->look("deed.txt"); }); a.d->call("signOut", {}); OK(a.d->all().size() == 1);
  a.d.reset(); b.d.reset(); std::error_code e; fs::remove_all(base, e); std::cout << "many drives: good" << std::endl; std::_Exit(0);
}

/// TALK is a folder: one drive that takes a JSON request a line, for vpn.test.mjs. Those that begin with @ are about its folder.
static void talkWith(const fs::path& home, json config) {
  Box a; a.name = "Desk"; a.home = home; a.config = config; if (auto c = std::getenv("CONFIG")) a.config.update(json::parse(c)); a.start(); std::string line; static std::mutex one;
  auto run = [&](const std::string& op, const json& o) -> json {
    if (op == "@write") { a.write(o.at("path"), str(view(readFile(pathOf(o.at("file").get<std::string>()))))); return nullptr; } if (op == "@read") return hex(view(sha256(view(a.read(o.at("path"))))));
    if (op == "@look") { auto e = a.disk->look(o.at("path")); return e ? json{{"online", e->online}, {"inSync", e->inSync}, {"size", e->size}} : json(); } if (op == "@again") { a.start(); return nullptr; } return a.d->call(op, o);
  };
  while (std::getline(std::cin, line)) { json q = json::parse(line); std::thread([q, &run] { json r; try { r = {{"n", q["n"]}, {"ok", run(q.at("op"), q.value("o", json::object()))}}; } catch (const std::exception& e) { auto f = dynamic_cast<const Fault*>(&e); r = {{"n", q["n"]}, {"error", e.what()}, {"code", f ? f->code : ""}}; } std::lock_guard l(one); std::cout << r.dump(-1, ' ', false, json::error_handler_t::replace) << std::endl; }).detach(); }
  a.d.reset(); std::_Exit(0);
}

int main() {
  std::set_terminate([] { try { std::rethrow_exception(std::current_exception()); } catch (const std::exception& e) { std::cout << "FAILED " << e.what() << std::endl; } catch (...) {} std::_Exit(3); });
  startCrypto(); auto base = fs::canonical(fs::temp_directory_path()) / ("drive-" + hex(view(random(5)))); fs::create_directories(base); json config{{"cost", {{"ops", 2}, {"mem", 64 << 20}}}}; const char* h = std::getenv("HOST"); json host = h ? json{{"kind", "own"}, {"base", h}} : json{{"kind", "device"}}; bool fb = std::getenv("FIREBASE");
  if (fb) { h = "firebase"; host = {{"kind", "firebase"}}; config["firebase"] = {{"apiKey", "demo"}, {"projectId", "demo-material-storage"}, {"auth", "http://127.0.0.1:9099"}, {"firestore", "http://127.0.0.1:8080"}}; }
  if (auto s = std::getenv("TALK")) talkWith(s, config); if (std::getenv("MANY")) manyDrives(base, config, host); if (auto s = std::getenv("SMALL")) smallDisk(base, s, config, host);
  std::string pw = "three small boats at noon";
  Box a; a.name = "Desk"; a.home = base / "a"; a.config = config; Box b; more = [&] { for (auto* x : {&a, &b}) if (x->d) { json n = x->d->now(); for (auto k : {"safety", "device", "settings"}) n.erase(k); std::cout << x->name << ": " << n.dump().substr(0, 3000) << std::endl; std::function<void(const std::string&)> go = [&](const std::string& p) { for (auto& e : x->disk->list(p)) { auto q = p.empty() ? e.name : p + "/" + e.name; std::cout << "  " << q << (e.folder ? "/" : " " + std::to_string(e.size)) << (e.ours ? " ours" : "") << (e.inSync ? " in step" : "") << (e.online ? " online" : "") << (e.skip ? " skipped" : "") << std::endl; if (e.folder) go(q); } }; if (x->disk) go(""); } }; b.name = "New PC"; b.home = base / "b"; b.config = config; a.start();
  auto sheet = a.d->call("create", {{"email", "sam@example.com"}, {"password", pw}, {"host", host}, {"invite", std::getenv("INVITE") ? std::getenv("INVITE") : ""}})["sheet"].get<std::string>(); OK(a.d->now()["safety"]["online"] == (h != nullptr && !fb));
  auto cloud = (base / "cloud").string(); a.d->call("place.folder", {{"dir", cloud}});
  a.write("hello.txt", "hello"); a.write("Holidays/Japan/day 1.txt", "first day"); std::string big(20 << 20, 'x'); for (size_t i = 0; i < big.size(); i += 7) big[i] = char(i * 31 >> 3); a.write("big.bin", big); until("the first files go up", [&] { auto n = a.d->now(); return n["uploads"].empty() && a.disk->look("big.bin")->inSync && a.disk->look("hello.txt")->inSync; });
  // Only its date changes. The date goes up, and nothing else does.
  auto old = std::chrono::floor<std::chrono::seconds>(fs::last_write_time(a.root() / "hello.txt")) - std::chrono::hours(24 * 400); fs::last_write_time(a.root() / "hello.txt", old); a.d->lookAll(0); int64_t day = a.disk->look("hello.txt")->mtime; until("a new date goes up", [&] { auto id = a.d->call("drive.id", {{"path", "hello.txt"}})["id"]; auto x = a.d->call("item", {{"id", id}}); return std::abs(x["mtime"].get<int64_t>() - day) < 2000 && a.disk->look("hello.txt")->inSync; });
  {
    const auto fileId = a.d->call("drive.id", {{"path", "hello.txt"}})["id"];
    const auto revision = a.d->call("item", {{"id", fileId}})["version"];
    a.d->call("nameVersion", {{"id", fileId}, {"version", revision}, {"label", "First review"}});
    OK(a.d->call("item", {{"id", fileId}})["history"][0]["label"] == "First review");
    a.d->call("nameVersion", {{"id", fileId}, {"version", revision}, {"label", ""}});
    OK(a.d->call("item", {{"id", fileId}})["history"][0]["label"] == "");
  }
  a.d->call("drive.later", {{"paths", {"later.txt"}}}); a.write("later.txt", "only here"); until("it waits", [&] { auto u = a.d->now()["uploads"]; return u.size() == 1 && u[0]["state"] == "later"; }); OK(a.d->now()["safety"]["onlyHere"] == (h && !fb ? 1 : 4)); auto fr = a.d->call("drive.free", {{"paths", {"later.txt", "hello.txt"}}}); OK(fr["freed"] == 1 && fr["left"].size() == 1); OK(a.online("hello.txt")); OK(a.read("hello.txt") == "hello");
  // Desktop is backed up, one way.
  fs::create_directories(a.home / "Desktop/plans"); std::ofstream(a.home / "Desktop/plans/one.txt") << "plan one"; std::ofstream(a.home / "Desktop/list.txt") << "list"; a.d->call("drive.set", {{"backup", json::array({{{"name", "Desktop"}, {"path", (a.home / "Desktop").string()}, {"on", true}}})}}); until("the Desktop goes up", [&] { return a.has("Backups/Desk/Desktop/plans/one.txt") && a.has("Backups/Desk/Desktop/list.txt"); }); std::ofstream(a.home / "Desktop/list.txt") << "a longer list"; a.d->lookAll(0); until("a change follows", [&] { return a.read("Backups/Desk/Desktop/list.txt") == "a longer list"; }); until("all is up", [&] { auto n = a.d->now(); return n["sync"]["state"] == "idle" && n["backups"][0]["waiting"] == 0 && n["looked"].get<int64_t>() > 0; });
  std::this_thread::sleep_for(std::chrono::milliseconds(800)); a.d->call("drive.look", {}); std::this_thread::sleep_for(std::chrono::milliseconds(1500)); until("quiet", [&] { return a.d->now()["sync"]["state"] == "idle"; });
  // A restart in between changes nothing.
  a.start(); OK(a.d->now()["signedIn"] == true); until("still waiting after a restart", [&] { auto u = a.d->now()["uploads"]; return u.size() == 1 && u[0]["state"] == "later"; });
  // The disk is lost. A new computer has only the email and the password, or the recovery key and the place.
  // One more file went up a moment before, and the drive ends at once. Its name has to be out there as well.
  a.write("last minute.txt", "just in time"); until("the last file goes up", [&] { auto x = a.disk->look("last minute.txt"); return x && x->inSync; });
  a.d.reset(); b.start(); fs::create_directories(b.home / "Desktop"); std::ofstream(b.home / "Desktop/list.txt") << "already here"; if (h) b.d->call("signIn", {{"email", "sam@example.com"}, {"password", pw}, {"host", host}}); else b.d->call("fromPlace", {{"email", "sam@example.com"}, {"sheet", sheet}, {"password", "a new password for this one"}, {"host", host}, {"place", {{"kind", "folder"}, {"dir", cloud}}}});
  if (fb) b.d->call("place.folder", {{"dir", cloud}});  // it stands in for GitHub, which the account knows by itself
  until("every file shows at once", [&] { return b.online("hello.txt") && b.online("Holidays/Japan/day 1.txt") && b.online("big.bin") && b.online("Backups/Desk/Desktop/list.txt") && b.online("last minute.txt"); }); OK(!b.has("later.txt")); OK(std::abs(b.disk->look("hello.txt")->mtime - day) < 2000); auto olds = b.d->call("drive.olds", {}); OK(olds.size() == 1 && olds[0]["files"] == 2 && olds[0]["name"] == "Desktop"); OK(b.read("Holidays/Japan/day 1.txt") == "first day");
  b.d->call("drive.back", {{"id", olds[0]["id"]}, {"to", (b.home / "Desktop").string()}, {"name", "Desktop"}}); until("the Desktop is back", [&] { return fs::exists(b.home / "Desktop/plans/one.txt") && fs::exists(b.home / "Desktop/list (from the old computer).txt"); }); OK(str(view(readFile(b.home / "Desktop/list.txt"))) == "already here"); OK(str(view(readFile(b.home / "Desktop/list (from the old computer).txt"))) == "a longer list"); until("it is remembered as done", [&] { return b.d->now()["settings"]["back"].empty(); });
  b.d->call("drive.everything", {{"on", true}}); until("everything comes down", [&] { return !b.online("hello.txt") && !b.online("big.bin") && !b.online("Backups/Desk/Desktop/plans/one.txt"); }); OK(b.read("big.bin") == big);
  // Pause, and an amount.
  b.d->call("drive.everything", {{"on", false}}); b.d->call("drive.hold", {{"hours", 2}}); b.write("while paused.txt", "p"); until("paused", [&] { auto n = b.d->now(); return n["paused"].is_object() && n["uploads"].size() == 1 && n["uploads"][0]["state"] == "paused"; }); b.d->call("drive.resume", {}); until("it goes on", [&] { return b.disk->look("while paused.txt")->inSync; }); b.facts = {{"metered", true}}; b.d->call("drive.look", {}); until("metered pauses", [&] { return b.d->now()["paused"].is_object() && b.d->now()["paused"]["why"] == "metered"; }); b.facts = json::object(); b.d->call("drive.look", {}); until("and goes on", [&] { return b.d->now()["paused"].is_null(); });
  // Hidden folders leave this computer only.
  auto hid = b.d->call("drive.id", {{"path", "Holidays"}})["id"]; b.d->call("drive.set", {{"hidden", {hid}}}); until("the folder leaves", [&] { return !b.has("Holidays"); }); OK(b.d->call("list", {})["items"].size() >= 4); b.d->call("drive.set", {{"hidden", json::array()}}); until("and comes back", [&] { return b.has("Holidays/Japan/day 1.txt"); });
  // Names in the notebooks and the other files of the drive cannot be read.
  for (auto& f : fs::recursive_directory_iterator(b.home / "app")) if (f.is_regular_file()) { auto t = str(view(readFile(f.path()))); for (auto w : {"hello.txt", "Holidays", "sam@example.com", "old computer"}) if (t.find(w) != std::string::npos && f.path().string().find("account") == std::string::npos && f.path().extension() != ".bin") fail("readable: " + f.path().string()); }
  // Signing out with a clean folder takes what is safe, and leaves what is only here.
  b.d->call("drive.later", {{"paths", {"mine only.txt"}}}); b.write("mine only.txt", "stay"); until("waits", [&] { return b.d->now()["uploads"].size() == 1; }); b.d->call("signOut", {{"clear", true}}); OK(!fs::exists(b.root() / "hello.txt") && !fs::exists(b.root() / "Holidays")); OK(str(view(readFile(b.root() / "mine only.txt"))) == "stay"); OK(b.d->now()["signedIn"] == false);
  // Signing in again brings everything back, asks nothing, and what was to wait still waits.
  auto quietly = [&](Box& x) { auto n = x.d->now(); OK(n["questions"].empty()); };
  if (h) b.d->call("signIn", {{"email", "sam@example.com"}, {"password", pw}, {"host", host}}); else b.d->call("signIn", {{"email", "sam@example.com"}, {"password", "a new password for this one"}, {"host", host}}); until("everything shows again", [&] { return b.has("hello.txt") && b.has("Holidays/Japan/day 1.txt") && b.has("big.bin"); }); until("and what waited waits", [&] { auto u = b.d->now()["uploads"]; return u.size() == 1 && u[0]["state"] == "later"; }); quietly(b);
  // The folder moves. Nothing is lost, nothing is asked, and the files are the same ones.
  OK(b.read("hello.txt") == "hello"); auto moved = base / "elsewhere"; fs::create_directories(moved); std::ofstream(moved / "other.txt") << "someone else's"; b.d->call("drive.root", {{"path", moved.string()}}); b.at = moved / "Material Storage"; OK(fs::exists(b.root() / "mine only.txt") && fs::exists(moved / "other.txt") && !fs::exists(b.home / "Material Storage")); until("everything is at the new place", [&] { return b.has("hello.txt") && b.has("big.bin") && b.has("Holidays/Japan/day 1.txt") && b.disk->look("hello.txt")->inSync; }); until("still waiting there", [&] { auto u = b.d->now()["uploads"]; return u.size() == 1 && u[0]["state"] == "later" && u[0]["path"] == "mine only.txt"; }); std::this_thread::sleep_for(std::chrono::milliseconds(1500)); quietly(b); OK(b.d->call("bin", {}).empty() || b.has("hello.txt")); OK(b.read("big.bin") == big && b.read("hello.txt") == "hello"); size_t here = b.d->call("list", {})["items"].size(); b.start(); until("and after a restart", [&] { return b.has("big.bin") && b.has("mine only.txt"); }); OK(b.d->call("list", {})["items"].size() == here); quietly(b); bool said = false; try { b.d->call("drive.root", {{"path", (b.root() / "Holidays").string()}}); } catch (const Fault&) { said = true; } OK(said);
  // Free up space, right when a file has gone up and while one is still going. The first answer is the true one, and the wish is not forgotten.
  for (int n = 0; n < 6; n++) { std::string f = "fresh " + std::to_string(n) + ".txt", id; b.write(f, "fresh"); until("a fresh file is stored", [&] { auto i = b.disk->identity(f); return i && b.d->call("drive.id", {{"path", f}})["id"] == i->id && b.d->now()["uploads"].size() == 1; }); auto r = b.d->call("drive.free", {{"paths", {f}}}); if (r["freed"] != 1) std::cout << r.dump() << " " << b.disk->look(f)->inSync << b.online(f) << std::endl; OK(r["freed"] == 1 && r["left"].empty() && b.online(f)); }
  { std::string big2(12 << 20, 'y'); b.write("going.bin", big2); auto r = b.d->call("drive.free", {{"paths", {"going.bin"}}}); OK(r["freed"].get<int>() + r["soon"].get<int>() == 1); until("it is let go when it is up", [&] { return b.online("going.bin"); }); OK(b.read("going.bin") == big2); }
  { b.d->call("drive.hold", {{"hours", 1}}); b.write("used.txt", "one"); auto r = b.d->call("drive.free", {{"paths", {"used.txt"}}}); OK(r["soon"] == 1); std::this_thread::sleep_for(std::chrono::milliseconds(2100)); b.write("used.txt", "one and more"); b.d->call("drive.resume", {}); until("a file that is used again goes up", [&] { return b.disk->look("used.txt")->inSync; }); std::this_thread::sleep_for(std::chrono::milliseconds(700)); OK(!b.online("used.txt")); }
  // A file that nobody may write to goes up like any other.
  { std::ofstream(base / "read only.txt") << "do not touch"; fs::permissions(base / "read only.txt", fs::perms::owner_write | fs::perms::group_write | fs::perms::others_write, fs::perm_options::remove); fs::rename(base / "read only.txt", b.root() / "read only.txt"); b.d->lookAll(0); until("a read-only file goes up", [&] { return b.disk->look("read only.txt")->inSync; }); OK(b.read("read only.txt") == "do not touch"); fs::permissions(b.root() / "read only.txt", fs::perms::owner_write, fs::perm_options::add); }
  // A part that no list names belongs to what is locked on its own. It is carried on, and erased nowhere.
  if (!h) { auto one = folderPlace(pathOf(cloud), "one"), two = folderPlace(base / "second", "two"); auto odd = newName('p'); Bytes x = random(5000); one->put(odd, x, nullptr); auto idOf = [&](const std::string& dir) { json st = b.d->call("state", json::object()); for (auto& p : st["places"]) if (p.value("dir", "") == dir && p["away"] == false) return p["id"].get<std::string>(); return std::string(); };
    bool no = false; try { b.d->call("place.remove", {{"id", idOf(cloud)}, {"clear", true}}); } catch (const Fault& f) { no = f.code == "only"; } OK(no && one->list(nullptr).count(odd)); b.d->call("place.off", {{"id", idOf(cloud)}, {"off", false}}); b.d->call("place.folder", {{"dir", (base / "second").string()}});
    until("the second place has everything", [&] { auto l = two->list(nullptr); for (auto& [n, z] : one->list(nullptr)) if (n != odd && !l.count(n)) return false; return b.d->now()["sync"]["state"] == "idle"; }); OK(!two->list(nullptr).count(odd));
    b.d->call("place.remove", {{"id", idOf(cloud)}, {"clear", true}}); OK(two->get(odd, 0, UINT64_MAX, nullptr) == x && one->list(nullptr).size() == 1 && one->list(nullptr).count(odd)); b.d->call("place.remove", {{"id", idOf((base / "second").string())}, {"clear", true}, {"now", true}}); auto left = two->list(nullptr); OK(left.size() == 1 && left.count(odd)); }
  b.d.reset(); std::error_code e; fs::remove_all(base, e); std::cout << "drive: good" << std::endl; std::_Exit(0);
}
