// The two-way rules, tried many times on made-up disks: random work on two computers, lost power in the
// middle, places that fail. In the end both computers show the same, and nothing anyone ever saved is gone.
//   mirror-test [first seed] [how many] [rounds]
#include "sending.h"
#include <iostream>
#include <random>

using namespace ms;
struct Dead : std::runtime_error { Dead() : std::runtime_error("the power went") {} };
struct Fuse { long left = -1; void burn() { if (left == 0) throw Dead(); if (left > 0) left--; } };

struct Made { std::string name; bool folder = false; std::string text; int64_t stamp = 0, mtime = 0; uint64_t file = 0; std::optional<Identity> id; bool inSync = false, online = false; uint64_t size = 0; std::map<std::string, std::shared_ptr<Made>> kids; };
using Ptr = std::shared_ptr<Made>;
static std::pair<std::string, std::string> cut(const std::string& p) { auto i = p.rfind('/'); return i == std::string::npos ? std::pair{std::string(), p} : std::pair{p.substr(0, i), p.substr(i + 1)}; }
/// A disk of Windows as far as it matters here: names without regard to case, a number for every file, a stamp for every change.
struct FakeDisk : Disk {
  Ptr root = std::make_shared<Made>(); uint64_t files = 1; int64_t clock = 1; Fuse* fuse = nullptr; bool gone = false, full = false; std::set<uint64_t> busy;
  FakeDisk() { root->folder = true; }
  Ptr at(const std::string& p) const { Ptr n = root; for (size_t i = 0; i < p.size();) { size_t e = p.find('/', i); if (e == std::string::npos) e = p.size(); auto k = n->kids.find(lower(p.substr(i, e - i))); if (k == n->kids.end()) return nullptr; n = k->second; i = e + 1; } return n; }
  Entry entry(const Ptr& m) const { Entry e; e.name = m->name; e.folder = m->folder; e.size = m->online ? m->size : m->text.size(); e.stamp = m->stamp; e.mtime = m->mtime; e.file = m->file; e.ours = m->id.has_value(); e.inSync = m->inSync; e.online = m->online; return e; }
  Ptr need(const std::string& p) const { auto m = at(p); if (!m) throw Fault("missing", "not there: " + p, true); return m; }
  Ptr put(const std::string& p, bool folder) { auto [d, n] = cut(p); auto up = need(d); if (up->kids.count(lower(n))) throw Fault("taken", "that name is taken: " + p, true); if (full) throw Fault("full", "The disk is full."); auto m = std::make_shared<Made>(); m->name = n; m->folder = folder; m->file = files++; m->stamp = clock++; up->kids[lower(n)] = m; return m; }
  void burn() { if (fuse) fuse->burn(); }
  void same(const Ptr& m, const Seen& s) const { if (busy.count(m->file)) throw Fault("busy", "It is open in another program.", true); auto e = entry(m); if (e.size != s.size || e.stamp != s.stamp) throw Fault("moving", "It changed.", true); }
  void ready() override { if (gone) throw Fault("root", "The folder is not there."); }
  std::vector<Entry> list(const std::string& d) override { ready(); std::vector<Entry> o; for (auto& [k, m] : need(d)->kids) o.push_back(entry(m)); return o; }
  std::optional<Entry> look(const std::string& p) override { auto m = at(p); if (!m) return {}; return entry(m); }
  std::optional<std::string> where(uint64_t f) override { std::function<std::optional<std::string>(const Ptr&, const std::string&)> go = [&](const Ptr& m, const std::string& p) -> std::optional<std::string> { for (auto& [k, x] : m->kids) { std::string q = p.empty() ? x->name : p + "/" + x->name; if (x->file == f) return q; if (auto r = go(x, q)) return r; } return {}; }; return go(root, ""); }
  std::optional<Identity> identity(const std::string& p) override { return need(p)->id; }
  Entry makeFolder(const std::string& p, const Identity& i) override { burn(); auto m = put(p, true); m->id = i; m->inSync = true; return entry(m); }
  Entry makeFile(const std::string& p, const Identity& i, uint64_t size, int64_t t) override { burn(); auto m = put(p, false); m->id = i; m->inSync = m->online = true; m->size = size; m->mtime = t; return entry(m); }
  Entry adopt(const std::string& p, const Identity& i, const Seen& s, bool sync) override { burn(); auto m = need(p); if (!m->folder) same(m, s); m->id = i; m->inSync = sync; return entry(m); }
  Entry update(const std::string& p, const Identity& i, uint64_t size, int64_t t, const Seen& s) override { burn(); auto m = need(p); same(m, s); m->id = i; m->inSync = m->online = true; m->text.clear(); m->size = size; m->mtime = t; m->stamp = clock++; return entry(m); }
  void move(const std::string& a, const std::string& b) override { burn(); auto [da, na] = cut(a); auto [db, nb] = cut(b); auto m = need(a); if (busy.count(m->file)) throw Fault("busy", "It is open in another program.", true); auto to = need(db); if (auto t = at(b); t && t != m) throw Fault("taken", "that name is taken: " + b, true); need(da)->kids.erase(lower(na)); m->name = nb; to->kids[lower(nb)] = m; }
  void removeFile(const std::string& p, const Seen& s) override { burn(); same(need(p), s); auto [d, n] = cut(p); need(d)->kids.erase(lower(n)); }
  bool removeFolder(const std::string& p) override { burn(); auto m = need(p); if (!m->kids.empty()) return false; auto [d, n] = cut(p); need(d)->kids.erase(lower(n)); return true; }
  Source open(const std::string& p, const Seen& s) override { auto m = need(p); same(m, s); if (m->online) throw Fault("online", "It is online only: " + p); return bytesSource(bytes(m->text)); }
  void bring(const std::string&) override {} void free(const std::string&) override {}
  void each(const std::function<void(const std::string&, const Ptr&)>& f) const { std::function<void(const Ptr&, const std::string&)> go = [&](const Ptr& m, const std::string& p) { for (auto& [k, x] : m->kids) { std::string q = p.empty() ? x->name : p + "/" + x->name; f(q, x); go(x, q); } }; go(root, ""); }
};
/// A place that can lose the power or the connection.
struct Shaky : Place { PlacePtr in; Fuse* fuse; std::function<bool()> down; Shaky(PlacePtr p, Fuse* f, std::function<bool()> d) : in(p), fuse(f), down(std::move(d)) { id = p->id; } void t() { fuse->burn(); if (down && down()) throw Fault("offline", "No connection.", true); }
  std::map<std::string, uint64_t> list(const Stop* s) override { if (down && down()) throw Fault("offline", "No connection.", true); return in->list(s); } void put(const std::string& n, const Bytes& b, const Stop* s) override { t(); in->put(n, b, s); } Bytes get(const std::string& n, uint64_t a, uint64_t b, const Stop* s) override { t(); return in->get(n, a, b, s); } bool remove(const std::string& n, const Stop* s) override { t(); return in->remove(n, s); } };

struct Computer {
  std::string name; FakeDisk disk; Fuse fuse; PlacePtr parts = memoryPlace("here"); std::filesystem::path book; std::unique_ptr<Notebook> n; std::unique_ptr<Vault> v; std::unique_ptr<Mirror> m; std::unique_ptr<Sending> out; Bytes vk, key = random(32); PlacePtr place; bool offline = false; int64_t* now; std::mt19937* rng = nullptr;
  void start() { out.reset(); m.reset(); n.reset(); v.reset(); fuse.left = -1; disk.fuse = &fuse; auto clock = [this] { return ++*now; }; v = std::make_unique<Vault>(vk, name, std::make_shared<Shaky>(parts, &fuse, nullptr), clock); v->load(); v->setPlaces({std::make_shared<Shaky>(place, &fuse, [this] { return offline || (rng && (*rng)() % 40 == 0); })}, 1); n = std::make_unique<Notebook>(book, key); m = std::make_unique<Mirror>(*v, disk, *n); m->rules.device = name; out = std::make_unique<Sending>(*v, disk, *n, clock); m->prepare = [this](auto& p, auto& e, auto& s) { return out->ask(p, e, s); }; }
  PassResult pass() { out->begin(); auto r = m->pass(); out->end(true); while (out->step(nullptr, 1 << 20)) {} if (out->whole()) { out->begin(); r = m->pass(); out->end(true); } return r; }
  void turn() { pass(); auto r = v->sync(); out->sent(r.fresh); m->settle(); if (r.safe && (*rng)() % 6 == 0) v->tidy(0); }
  std::string text(const std::string& path, const Ptr& f) { if (!f->online) return f->text; return str(view(v->read(f->id->id, 0, UINT64_MAX, f->id->version))); }
};

static int fail(const std::string& s) { std::cout << "FAILED " << s << "\n"; return 1; }
static int run(unsigned seed, int rounds, bool noisy) {
  std::mt19937 g(seed); auto roll = [&](int n) { return int(g() % unsigned(n)); }; int64_t now = 1'700'000'000'000; Bytes vk = random(32); auto place = memoryPlace("cloud"); auto dir = std::filesystem::temp_directory_path() / ("mirror-" + std::to_string(seed) + "-" + hex(view(random(4)))); std::filesystem::create_directories(dir);
  struct Tidy { std::filesystem::path p; ~Tidy() { std::error_code e; std::filesystem::remove_all(p, e); } } tidy{dir};
  std::vector<std::unique_ptr<Computer>> cs; for (std::string n : {"desk", "laptop"}) { auto c = std::make_unique<Computer>(); c->name = n; c->book = dir / (n + ".db"); c->vk = vk; c->place = place; c->now = &now; c->rng = &g; c->start(); cs.push_back(std::move(c)); }
  std::map<std::string, std::string> must; int texts = 0; std::string log; auto say = [&](const std::string& s) { log += s + "\n"; if (noisy) std::cout << s << "\n"; };
  const std::vector<std::string> names{"a.txt", "b.txt", "B.TXT", "c", "d.doc", "New folder", "é.txt", "x (desk).txt"};
  auto pick = [&](Computer& c, int kind) { std::vector<std::string> o; c.disk.each([&](auto& p, auto& m) { if (kind == 2 || m->folder == (kind == 1)) o.push_back(p); }); return o.empty() ? std::string() : o[g() % o.size()]; };
  auto in = [&](Computer& c) { auto d = roll(3) ? pick(c, 1) : ""; return d.empty() ? std::string() : d + "/"; };
  auto text = [&] { return "text " + std::to_string(++texts) + (roll(4) ? "" : std::string(size_t(roll(3000)), 'z')); };
  auto user = [&](Computer& c) {
    auto& d = c.disk; std::string what; try { switch (roll(11)) {
      case 0: case 1: { auto p = in(c) + names[g() % names.size()]; if (d.at(p)) break; auto m = d.put(p, false); m->text = text(); m->mtime = ++now; what = "new " + p + " = " + m->text.substr(0, 9); break; }
      case 2: { auto p = in(c) + names[g() % names.size()]; if (d.at(p)) break; d.put(p, true); what = "folder " + p; break; }
      case 3: case 4: { auto p = pick(c, 0); if (p.empty()) break; auto m = d.at(p); m->text = text(); m->online = false; m->inSync = false; m->stamp = d.clock++; m->mtime = ++now; what = "write " + p + " = " + m->text.substr(0, 9); break; }
      case 5: { auto p = pick(c, 0); if (p.empty()) break; auto [dir2, n] = cut(p); auto old = d.at(p); d.at(dir2)->kids.erase(lower(n)); auto m = d.put(p, false); m->text = text(); m->mtime = ++now; what = "save anew " + p + " = " + m->text.substr(0, 9); break; }
      case 6: { auto p = pick(c, 2); if (p.empty()) break; auto to = cut(p).first; to = (to.empty() ? "" : to + "/") + names[g() % names.size()]; if (auto t = d.at(to); t && t != d.at(p)) break; d.move(p, to); what = "rename " + p + " > " + to; break; }
      case 7: { auto p = pick(c, 2); if (p.empty()) break; auto to = in(c); if (lower(to).rfind(lower(p) + "/", 0) == 0) break; to += cut(p).second; if (d.at(to)) break; d.move(p, to); what = "move " + p + " > " + to; break; }
      case 8: { auto p = pick(c, 0); if (p.empty()) break; auto [d2, n] = cut(p); d.at(d2)->kids.erase(lower(n)); what = "delete " + p; break; }
      case 9: { if (roll(3)) break; auto p = pick(c, 1); if (p.empty()) break; auto [d2, n] = cut(p); d.at(d2)->kids.erase(lower(n)); what = "delete folder " + p; break; }
      case 10: { auto a = pick(c, 0), b = pick(c, 0); if (a.empty() || a == b) break; auto t = a + ".tmpx"; d.move(a, t); d.move(b, a); d.move(t, b); what = "swap " + a + " and " + b; break; } } } catch (const Fault&) {}
    if (!what.empty()) say(c.name + ": " + what); };
  auto remember = [&](Computer& c) { c.disk.each([&](auto& p, auto& m) { if (!m->folder && !m->online && m->id && m->id->version != "" && m->inSync) must[m->text] = c.name + " " + p; }); };
  for (int i = 0; i < rounds; i++) {
    auto& c = *cs[size_t(roll(2))]; for (int k = roll(5); k >= 0; k--) user(c); c.offline = roll(6) == 0; if (roll(8) == 0) { auto p = pick(c, 0); if (!p.empty()) c.disk.busy.insert(c.disk.at(p)->file); } else c.disk.busy.clear(); if (roll(9) == 0) { auto p = pick(c, 2); if (!p.empty()) { int w = roll(3); if (w == 0) c.out->later({p}, roll(2)); else if (w == 1) c.out->pause({p}, roll(2)); else c.out->first({p}); } }
    if (roll(4) == 0) c.fuse.left = roll(25);
    try { c.turn(); c.fuse.left = -1; remember(c); say(c.name + " looked"); } catch (const Dead&) { say(c.name + " lost its power"); c.start(); } catch (const Fault& f) { say(c.name + " " + f.what()); c.fuse.left = -1; }
  }
  // Calm: everyone is online, nothing waits, and both look until nothing moves.
  auto& A = *cs[0]; auto& B = *cs[1]; for (auto& c : cs) { c->offline = false; c->rng = nullptr; c->disk.busy.clear(); c->fuse.left = -1; std::vector<std::string> all; c->disk.each([&](auto& p, auto&) { all.push_back(p); }); if (!all.empty()) { c->out->later(all, false); c->out->pause(all, false); } }
  auto shot = [](Computer& c) { std::map<std::string, std::string> o; c.disk.each([&](auto& p, auto& m) { o[p] = m->folder ? "(folder)" : c.text(p, m); }); return o; };
  std::string before; for (int i = 0;; i++) { if (i > 60) { return fail("seed " + std::to_string(seed) + ": it never comes to rest\n" + log); } PassResult r[2]; try { for (int k = 0; k < 2; k++) { r[k] = cs[size_t(k)]->pass(); auto s = cs[size_t(k)]->v->sync(); cs[size_t(k)]->out->sent(s.fresh); cs[size_t(k)]->m->settle(); } } catch (const Fault& f) { say(std::string("calm: ") + f.what()); continue; }
    try { auto a = shot(A), b = shot(B); json j{a, b}; auto t = j.dump(-1, ' ', false, json::error_handler_t::replace); if (t == before && a == b && A.m->settle() == 0 && B.m->settle() == 0) break; before = t; } catch (const Fault& f) { say(std::string("calm: ") + f.what()); } if (i == 59) { auto a = shot(A), b = shot(B); for (auto& [p, t] : a) if (!b.count(p) || b[p] != t) log += "desk only: " + p + " = " + t.substr(0, 12) + "\n"; for (auto& [p, t] : b) if (!a.count(p) || a[p] != t) log += "laptop only: " + p + " = " + t.substr(0, 12) + "\n"; for (auto& c : cs) for (auto& [p, w] : c->pass().later) log += c->name + " later " + p + ": " + w + "\n"; } }
  std::set<std::string> kept; auto& v = *A.v; for (auto& id : v.look([](auto& t) { return t.all(); })) for (auto& x : v.look([&](auto& t) { return t.versions(id); })) kept.insert(str(view(v.read(id, 0, UINT64_MAX, x.id)))); for (auto& [t, w] : must) if (!kept.count(t)) return fail("seed " + std::to_string(seed) + ": lost \"" + t.substr(0, 12) + "\" of " + w + "\n" + log);
  A.disk.each([&](auto& p, auto& m) { if (!m->folder) kept.count(""); }); return 0;
}

static int fixed();
int main(int n, char** a) {
  startCrypto(); unsigned from = n > 1 ? unsigned(std::stoul(a[1])) : 1, many = n > 2 ? unsigned(std::stoul(a[2])) : 200; int rounds = n > 3 ? std::stoi(a[3]) : 25; int bad = from == 1 ? fixed() : 0;
  for (unsigned s = from; s < from + many && bad < 3; s++) try { bad += run(s, rounds, many == 1); } catch (const std::exception& e) { std::cout << "FAILED seed " << s << ": " << e.what() << "\n"; bad++; }
  std::cout << (bad ? "bad\n" : "good: " + std::to_string(many) + " stories\n"); return bad ? 1 : 0;
}

// ---- Things that must be exactly so ----
#define OK(x) if (!(x)) return fail(std::string("line ") + std::to_string(__LINE__) + ": " #x)
static int fixed() {
  auto dir = std::filesystem::temp_directory_path() / ("mirror-f-" + hex(view(random(4)))); std::filesystem::create_directories(dir); struct Tidy { std::filesystem::path p; ~Tidy() { std::error_code e; std::filesystem::remove_all(p, e); } } tidy{dir}; int64_t now = 1'700'000'000'000; Bytes vk = random(32); auto place = memoryPlace("cloud");
  auto make = [&](const std::string& n) { auto c = std::make_unique<Computer>(); c->name = n; c->book = dir / (n + ".db"); c->vk = vk; c->place = place; c->now = &now; c->start(); return c; }; std::mt19937 calm(1); auto a = make("desk"), b = make("laptop");
  auto put = [&](Computer& c, const std::string& p, const std::string& t) { auto m = c.disk.at(p); if (!m) m = c.disk.put(p, false); else m->stamp = c.disk.clock++; m->text = t; m->online = m->inSync = false; m->mtime = ++now; return m; };
  auto go = [&](Computer& c) { c.pass(); auto r = c.v->sync(); c.out->sent(r.fresh); if (r.changed) { c.pass(); c.v->sync(); } c.m->settle(); return r; };
  if (std::getenv("SAY")) { auto r = go(*a); for (auto& [p, w] : r.errors) std::cout << p << ": " << w << "\n"; }
  // Many files that vanish at once wait for an answer, and come back when that is the answer.
  a->disk.put("many", true); for (int i = 0; i < 60; i++) put(*a, "many/" + std::to_string(i), "n" + std::to_string(i)); go(*a); go(*b); OK(b->disk.at("many")); OK(b->disk.at("many")->kids.size() == 60); a->disk.at("many")->kids.clear(); go(*a); auto q = a->m->questions(); OK(q.size() == 1 && q[0].kind == "vanished" && q[0].more["count"] == 60); go(*b); OK(b->disk.at("many")->kids.size() == 60); a->start(); OK(a->m->questions().size() == 1); a->m->answer("vanished", "back"); go(*a); OK(a->disk.at("many")->kids.size() == 60);
  a->disk.at("many")->kids.clear(); go(*a); a->m->answer("vanished", "bin"); go(*a); go(*b); OK(b->disk.at("many")->kids.empty());
  // The folder itself is gone: nobody deleted anything.
  put(*a, "keep", "me"); go(*a); a->disk.gone = true; bool threw = false; try { a->pass(); } catch (const Fault& f) { threw = f.code == "root"; } OK(threw); a->disk.gone = false; go(*b); OK(b->disk.at("keep"));
  // Upload later: not seen elsewhere, not in sync here, also after a restart, and gone up when it may.
  put(*a, "late", "later text"); a->out->later({"late"}, true); put(*a, "soon", "now"); go(*a); go(*b); OK(b->disk.at("soon") && !b->disk.at("late")); OK(!a->disk.at("late")->inSync); a->start(); go(*a); go(*b); OK(!b->disk.at("late")); OK(a->out->list().size() == 1 && a->out->list()[0]["state"] == "later"); a->disk.move("late", "late2"); put(*a, "late2", "later text, longer"); go(*a); go(*b); OK(!b->disk.at("late2")); a->out->later({"late2"}, false); go(*a); go(*b); OK(b->disk.at("late2")); OK(a->disk.at("late2")->inSync);
  // A folder on Upload later holds what comes into it.
  a->disk.put("box", true); a->out->later({"box"}, true); put(*a, "box/in", "in the box"); go(*a); go(*b); OK(b->disk.at("box") && !b->disk.at("box/in")); a->out->first({"box/in"}); go(*a); go(*b); OK(b->disk.at("box/in"));
  // A part of one large file for now. Nobody sees it before it is whole, and what was sent is not sent again.
  std::string big; { std::mt19937 r(7); big.resize(40 << 20); for (auto& c : big) c = char(r()); } put(*a, "big", big); a->out->amount("big", 16 << 20); go(*a); auto L = a->out->list(); OK(L.size() == 1 && L[0]["state"] == "part"); uint64_t got = L[0]["got"]; OK(got >= (15u << 20) && got <= (17u << 20)); uint64_t up = 0; for (auto& [n, s] : place->list(nullptr)) up += s; go(*b); OK(!b->disk.at("big")); OK(!a->disk.at("big")->inSync); a->start(); go(*a); OK(a->out->list()[0]["state"] == "part"); uint64_t up2 = 0; for (auto& [n, s] : place->list(nullptr)) up2 += s; OK(up2 < up + 100000); a->out->amount("big", UINT64_MAX); go(*a); go(*b); OK(b->disk.at("big") && b->text("big", b->disk.at("big")) == big); uint64_t up3 = 0; for (auto& [n, s] : place->list(nullptr)) up3 += s; OK(up3 < up + (27u << 20)); OK(a->out->list().empty());
  // It changes in the middle: the new one goes up, the old part is of no use to anybody.
  std::string other = big; other[3] ^= 1; put(*a, "mid", other); a->out->amount("mid", 8 << 20); go(*a); other[20 << 20] ^= 1; other += "end"; put(*a, "mid", other); a->out->amount("mid", UINT64_MAX); go(*a); go(*b); OK(b->text("mid", b->disk.at("mid")) == other);
  // One amount for all files. After it everything waits, and small files count too.
  a->out->limit(true, 20 << 20, "hold"); std::string x = big; for (size_t i = 0; i < x.size(); i += 1000) x[i] ^= 5; put(*a, "x1", x); for (size_t i = 0; i < x.size(); i += 1000) x[i] ^= 9; put(*a, "x2", x); for (int i = 0; i < 4; i++) go(*a); auto lim = a->out->limit(); OK(lim.used >= (19u << 20) && lim.used <= (22u << 20)); put(*a, "tiny", "tiny"); go(*a); go(*b); OK(!b->disk.at("x1") && !b->disk.at("tiny")); int held = 0; for (auto& w : a->out->list()) held += w["state"] == "limit"; OK(held == 3); a->start(); go(*a); OK(a->out->limit().used >= (19u << 20)); a->out->goOn(); go(*a); a->out->limit(false, 0, "hold"); for (int i = 0; i < 3; i++) go(*a); go(*b); OK(b->text("x1", b->disk.at("x1")) != "" && b->text("x2", b->disk.at("x2")) == x && b->disk.at("tiny"));
  a->out->limit(true, 1000, "day"); put(*a, "d1", std::string(3000, 'q') + big.substr(0, 3000)); go(*a); put(*a, "d2", "next day"); go(*a); go(*b); now += 86400000; go(*a); go(*a); go(*b); OK(b->disk.at("d2")); a->out->limit(false, 0, "hold");
  // Two devices change one file, and neither knew: both stay, on both, and the answer decides the name.
  put(*a, "two", "one"); go(*a); go(*b); put(*b, "two", "from the laptop"); put(*a, "two", "from the desk"); go(*b); go(*a); go(*b); OK(b->text("", b->disk.at("two")) == "from the desk"); OK(b->disk.at("two (laptop)") && b->text("", b->disk.at("two (laptop)")) == "from the laptop"); auto tq = a->m->questions(); OK(tq.size() == 1); OK(b->m->questions().empty()); a->m->answer(tq[0].id, "theirs"); go(*a); go(*b); OK(b->text("", b->disk.at("two")) == "from the laptop" && !b->disk.at("two (laptop)")); OK(a->m->questions().empty());
  // The same, but theirs is known before ours is taken in.
  put(*b, "two", "laptop again"); put(*a, "two", "desk again"); go(*b); a->v->sync(); go(*a); go(*b); OK(b->text("", b->disk.at("two")) == "laptop again"); OK(b->disk.at("two (desk)") && b->text("", b->disk.at("two (desk)")) == "desk again"); tq = a->m->questions(); OK(tq.size() == 1); a->m->answer(tq[0].id, "mine"); go(*a); go(*b); OK(b->text("", b->disk.at("two")) == "desk again" && !b->disk.at("two (desk)")); put(*b, "two", "after it"); go(*b); go(*a); go(*b); OK(a->text("", a->disk.at("two")) == "after it" && a->m->questions().empty() && b->m->questions().empty());
  // Two devices make the same name: every device shows the same two names.
  put(*a, "twin.txt", "desk twin"); put(*b, "TWIN.txt", "laptop twin"); go(*a); go(*b); go(*a); go(*b); go(*a); OK(a->disk.at("twin (2).txt") && b->disk.at("twin (2).txt")); OK(a->text("", a->disk.at("twin.txt")) == b->text("", b->disk.at("twin.txt")));
  // A full disk loses nothing.
  put(*b, "from b", "bb"); go(*b); a->v->sync(); a->disk.full = true; threw = false; try { a->pass(); } catch (const Fault& f) { threw = f.code == "full"; } OK(threw); a->disk.full = false; go(*a); OK(a->disk.at("from b"));
  // Nothing in the notebook can be read without its key.
  a->start(); Bytes file = readFile(a->book), wal; try { wal = readFile(a->book.string() + "-wal"); } catch (...) {} for (auto& f : {file, wal}) OK(str(view(f)).find("from b") == std::string::npos && str(view(f)).find("tiny") == std::string::npos); threw = false; a->n.reset(); a->m.reset(); a->out.reset(); try { Notebook no(a->book, random(32)); } catch (const Fault& f) { threw = f.code == "damaged"; } OK(threw);
  std::cout << "fixed: good\n"; return 0;
}
