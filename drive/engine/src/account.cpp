#include "account.h"
#include <regex>

namespace ms {
static Fault fault(const std::string& code) {
  static const std::map<std::string, const char*> W{{"offline", "The account host could not be reached. Check the connection."}, {"wrong", "That email and password do not belong together."}, {"taken", "There is an account with this email already. Sign in instead."}, {"signed-out", "You are signed out. Sign in again."}, {"behind", "Another device changed the account a moment ago."}, {"wait", "Too many tries. Wait a little and try again."}, {"closed", "This host takes no new accounts without an invitation."}, {"invite", "That invitation does not work any more."}, {"email", "That is not an email address."}, {"setup", "This account host is not set up yet."}};
  auto i = W.find(code); return {code, i == W.end() ? "The account host did not accept that." : i->second, code == "offline" || code == "behind"};
}
std::string hostAddress(const std::string& text) {
  std::string t = trim(text); if (!std::regex_search(t, std::regex("^https?://", std::regex::icase))) t = "https://" + t; std::smatch m;
  if (!std::regex_match(t, m, std::regex("(https?)://([^/?#@\\s]+)([^?#\\s]*).*", std::regex::icase))) return ""; std::string p = m[3]; while (!p.empty() && p.back() == '/') p.pop_back(); return lower(m[1].str()) + "://" + lower(m[2].str()) + p;
}
static Response ask(Http& h, Request r) { r.seconds = 20; try { return h.send(r); } catch (const Unreached&) { throw fault("offline"); } }

struct Own : AccountHost {
  Http& http; std::string root; Own(Http& h, const std::string& b) : http(h), root(hostAddress(b)) { if (root.empty()) throw Fault("email", "That is not the address of a host."); }
  json call(const std::string& method, const std::string& path, const json* session = nullptr, const json* body = nullptr) {
    Request r; r.method = method; r.url = root + "/api/v1/" + path; if (body) { r.headers.emplace_back("content-type", "application/json"); r.body = bytes(body->dump()); r.hasBody = true; } if (session) r.headers.emplace_back("authorization", "Bearer " + session->value("token", ""));
    auto a = ask(http, r); json o = json::parse(str(view(a.body)), nullptr, false); if (!a.ok()) throw fault(o.is_object() && o.contains("code") ? o["code"].get<std::string>() : a.status == 401 ? "signed-out" : "refused"); if (!o.is_object()) throw Fault("refused", "There is no Material Storage host at that address."); return o;
  }
  json session(const json& o) const { return {{"kind", "own"}, {"base", root}, {"token", o.at("token")}, {"email", o.value("email", "")}, {"user", o.value("user", json())}}; }
  json facts() const override { return {{"kind", "own"}, {"base", root}}; } json about() override { return call("GET", "about"); }
  json create(const std::string& e, const std::string& p, const std::string& rp, const json& r, const std::string& i) override { json b{{"email", e}, {"proof", p}, {"recoveryProof", rp}, {"record", r}}; if (!i.empty()) b["invite"] = i; return session(call("POST", "accounts", nullptr, &b)); }
  json signIn(const std::string& e, const std::string& p) override { json b{{"email", e}, {"proof", p}}; return session(call("POST", "sessions", nullptr, &b)); }
  void signOut(const json& s) override { call("DELETE", "sessions", &s); } json load(json& s) override { return call("GET", "account", &s).at("record"); } void save(json& s, const json& r) override { json b{{"record", r}}; call("PUT", "account", &s, &b); }
  json recoverRecord(const std::string& e, const std::string& rp) override { json b{{"email", e}, {"recoveryProof", rp}}; return call("POST", "recover", nullptr, &b).at("record"); }
  json recover(const std::string& e, const std::string& rp, const std::string& p, const json& r) override { json b{{"email", e}, {"recoveryProof", rp}, {"proof", p}, {"record", r}}; return session(call("POST", "recover", nullptr, &b)); }
};

struct Firebase : AccountHost {
  Http& http; FirebaseAt at; std::string id, secure, docs;
  Firebase(Http& h, FirebaseAt a) : http(h), at(std::move(a)) { if (at.apiKey.empty() || !std::regex_match(at.projectId, std::regex("[a-z0-9-]{4,40}"))) throw fault("setup"); id = (at.auth.empty() ? "https:/" : at.auth) + "/identitytoolkit.googleapis.com/v1"; secure = (at.auth.empty() ? "https:/" : at.auth) + "/securetoken.googleapis.com/v1"; docs = (at.firestore.empty() ? "https://firestore.googleapis.com/v1" : at.firestore + "/v1") + "/projects/" + at.projectId + "/databases/(default)/documents"; }
  static Fault wrong(const Response& a) { static const std::map<std::string, const char*> C{{"EMAIL_EXISTS", "taken"}, {"EMAIL_NOT_FOUND", "wrong"}, {"INVALID_PASSWORD", "wrong"}, {"INVALID_LOGIN_CREDENTIALS", "wrong"}, {"USER_DISABLED", "wrong"}, {"TOO_MANY_ATTEMPTS_TRY_LATER", "wait"}, {"INVALID_EMAIL", "email"}, {"TOKEN_EXPIRED", "signed-out"}, {"USER_NOT_FOUND", "signed-out"}, {"INVALID_ID_TOKEN", "signed-out"}, {"INVALID_REFRESH_TOKEN", "signed-out"}, {"OPERATION_NOT_ALLOWED", "setup"}, {"CONFIGURATION_NOT_FOUND", "setup"}, {"API_KEY_INVALID", "setup"}}; json o = json::parse(str(view(a.body)), nullptr, false); std::string m = o.is_object() && o.contains("error") ? o["error"].value("message", "") : ""; auto i = C.find(m.substr(0, m.find_first_of(" :"))); return fault(i == C.end() ? "refused" : i->second); }
  json auth(const std::string& path, const json& b) { Request r; r.method = "POST"; r.url = id + "/accounts:" + path + "?key=" + urlPart(at.apiKey); r.headers = {{"content-type", "application/json"}}; r.body = bytes(b.dump()); r.hasBody = true; auto a = ask(http, r); if (!a.ok()) throw wrong(a); return a.parsed(); }
  json session(const json& o, const std::string& email) const { auto s = [&](const char* a, const char* b) { return o.contains(a) ? o[a] : o.value(b, json()); }; json e = s("expiresIn", "expires_in"); int64_t n = e.is_string() ? std::atoll(e.get<std::string>().c_str()) : e.is_number() ? e.get<int64_t>() : 3600; return {{"kind", "firebase"}, {"projectId", at.projectId}, {"email", o.value("email", email)}, {"user", s("localId", "user_id")}, {"token", s("idToken", "id_token")}, {"refresh", s("refreshToken", "refresh_token")}, {"until", nowMs() + (n - 120) * 1000}}; }
  std::string fresh(json& s) { if (s.value("until", int64_t(0)) > nowMs()) return s.at("token"); Request r; r.method = "POST"; r.url = secure + "/token?key=" + urlPart(at.apiKey); r.headers = {{"content-type", "application/x-www-form-urlencoded"}}; r.body = bytes("grant_type=refresh_token&refresh_token=" + urlPart(s.at("refresh").get<std::string>())); r.hasBody = true; auto a = ask(http, r); if (!a.ok()) throw fault(a.status >= 500 ? "offline" : "signed-out"); s = session(a.parsed(), s.value("email", "")); return s.at("token"); }
  Response doc(json& s, const std::string& method, const std::string& query = "", const json* b = nullptr) { Request r; r.method = method; r.url = docs + "/accounts/" + s.at("user").get<std::string>() + query; r.headers = {{"authorization", "Bearer " + fresh(s)}}; if (b) { r.headers.emplace_back("content-type", "application/json"); r.body = bytes(b->dump()); r.hasBody = true; } return ask(http, r); }
  static Fault refused(int s) { return fault(s == 401 ? "signed-out" : s == 429 ? "wait" : "refused"); }
  json facts() const override { return {{"kind", "firebase"}}; }
  json create(const std::string& e, const std::string& p, const std::string&, const json& r, const std::string&) override { json s = session(auth("signUp", {{"email", e}, {"password", p}, {"returnSecureToken", true}}), e); save(s, r); return s; }
  json signIn(const std::string& e, const std::string& p) override { return session(auth("signInWithPassword", {{"email", e}, {"password", p}, {"returnSecureToken", true}}), e); }
  json load(json& s) override { auto a = doc(s, "GET"); if (a.status == 404) return nullptr; if (!a.ok()) throw refused(a.status); return parse(a.parsed().at("fields").at("record").at("stringValue").get<std::string>()); }
  void save(json& s, const json& r) override { int64_t rev = r.at("rev"); json f{{"fields", {{"v", {{"integerValue", "1"}}}, {"rev", {{"integerValue", std::to_string(rev)}}}, {"record", {{"stringValue", r.dump()}}}}}}; auto a = doc(s, "PATCH", rev == 1 ? "?currentDocument.exists=false" : "?currentDocument.exists=true", &f); if (a.ok()) return; if (a.status == 400 || a.status == 403 || a.status == 409 || a.status == 412) { json n; try { n = load(s); } catch (const Fault&) {} if (n.is_object() && n.at("rev").get<int64_t>() >= rev) throw fault("behind"); } throw refused(a.status); }
};

struct Device : AccountHost {
  std::filesystem::path dir; bool ours; Device(std::filesystem::path d, bool o) : dir(std::move(d)), ours(o) {}
  std::filesystem::path at(const std::string& e) const { return dir / pathOf(urlPart("account " + e) + ".json"); }
  json read(const std::string& e) const { try { return parse(str(view(readFile(at(e))))).at("record"); } catch (const std::exception&) { return nullptr; } }
  static json session(const std::string& e) { return {{"kind", "device"}, {"email", e}, {"user", "device"}}; }
  json facts() const override { return {{"kind", ours ? "device" : "app"}}; }
  json create(const std::string& e, const std::string&, const std::string&, const json& r, const std::string&) override { if (!ours) throw fault("refused"); if (read(e).is_object()) throw fault("taken"); auto t = json{{"record", r}}.dump(); saveFile(at(e), view(t)); return session(e); }
  json signIn(const std::string& e, const std::string&) override { if (!read(e).is_object()) throw Fault("wrong", "There is no account with that email on this computer."); return session(e); }
  json load(json& s) override { return read(s.at("email")); }
  // The notebook of the other app is only read: it may be running, and two writers would lose something.
  void save(json& s, const json& r) override { if (!ours) throw Fault("elsewhere", "Change this in the Material Storage app. The account lives there."); auto t = json{{"record", r}}.dump(); saveFile(at(s.at("email")), view(t)); }
  json recoverRecord(const std::string& e, const std::string&) override { json r = read(e); if (!r.is_object()) throw Fault("wrong", "There is no account with that email on this computer."); return r; }
  json recover(const std::string& e, const std::string&, const std::string&, const json& r) override { json s = session(e); save(s, r); return s; }
};
HostPtr ownHost(Http& h, const std::string& b) { return std::make_shared<Own>(h, b); } HostPtr firebaseHost(Http& h, const FirebaseAt& a) { return std::make_shared<Firebase>(h, a); } HostPtr deviceHost(const std::filesystem::path& d, bool o) { return std::make_shared<Device>(d, o); }

static std::string mail(const std::string& e) { auto c = cleanEmail(e); auto a = c.find('@'), d = c.rfind('.'); if (a == std::string::npos || a == 0 || c.find('@', a + 1) != std::string::npos || d == std::string::npos || d < a + 2 || d + 1 == c.size() || c.size() > 254 || c.find_first_of(" \t\r\n") != std::string::npos) throw fault("email"); return c; }
static void strong(const std::string& p, const std::string& e) { auto w = weakness(p, e); if (!w.empty()) throw Fault("weak", w); }
static Kdf costOf(const std::string& e, const Kdf* c) { return c ? kdfFor(e, c->ops, c->mem) : kdfFor(e); }
/// After a password change that stopped half way, the record still opens with either password.
static Bytes openEither(const json& r, View key) { auto v = r.at("vault").get<std::string>(); try { return openSlot("password", v, key, r.at("slots").at("password").get<std::string>()); } catch (const Fault&) { if (!r.at("slots").contains("next")) throw; return openSlot("password", v, key, r.at("slots").at("next").get<std::string>()); } }

Account Account::signIn(HostPtr h, const std::string& email, const std::string& password, const Kdf* cost) {
  Account a; a.host = h; a.email = mail(email); auto pk = passwordKeys(password, costOf(a.email, cost).toJson()); a.session = h->signIn(a.email, pk.proof); a.record = h->load(a.session); if (!a.record.is_object()) throw Fault("empty", "This account has no storage yet.");
  // An account made with another cost says so in its own record.
  json k = costOf(a.email, cost).toJson(), rk = a.record.value("kdf", json()); if (rk.is_object() && (rk.value("ops", json()) != k["ops"] || rk.value("mem", json()) != k["mem"] || rk.value("salt", json()) != k["salt"])) pk = passwordKeys(password, rk);
  try { a.vk = openEither(a.record, view(pk.key)); } catch (const Fault& f) { if (f.code == "wrong-password") throw fault("wrong"); throw; } a.vault = a.record.at("vault"); a.data = readRecord(a.record, view(a.vk)); return a;
}
Account Account::create(HostPtr h, const std::string& email, const std::string& password, const std::string& invite, const json& data, const Kdf* cost) {
  Account a; a.host = h; a.email = mail(email); strong(password, a.email); auto k = costOf(a.email, cost); auto pk = passwordKeys(password, k.toJson()); a.sheet = newRecovery(); auto rk = recoveryKeys(a.sheet); a.vk = random(32); a.vault = newId(); a.data = data; a.record = makeRecord(a.vault, view(a.vk), k, view(pk.key), view(rk.key), data); a.session = h->create(a.email, pk.proof, rk.proof, a.record, invite); return a;
}
Account Account::recover(HostPtr h, const std::string& email, const std::string& sheet, const std::string& password) {
  Account a; a.host = h; a.email = mail(email); strong(password, a.email); auto rk = recoveryKeys(sheet); json r = h->recoverRecord(a.email, rk.proof); a.vault = r.at("vault"); a.vk = openSlot("recovery", a.vault, view(rk.key), r.at("slots").at("recovery").get<std::string>()); auto k = kdfFor(a.email); auto pk = passwordKeys(password, k.toJson()); r["slots"].erase("next"); a.record = nextRecord(r, view(a.vk), nullptr, &k, &pk.key); a.data = readRecord(a.record, view(a.vk)); a.session = h->recover(a.email, rk.proof, pk.proof, a.record); return a;
}
Account Account::fromPlace(HostPtr h, PlacePtr place, const json& info, const std::string& email, const std::string& sheet, const std::string& password, const std::string& invite) {
  Account a; a.host = h; a.email = mail(email); strong(password, a.email); json copy = place->readRecord(nullptr); if (!copy.is_object()) throw missing("There is no storage of this app at that place."); auto rk = recoveryKeys(sheet); a.vault = copy.at("vault"); a.vk = openSlot("recovery", a.vault, view(rk.key), copy.at("slots").at("recovery").get<std::string>()); json was = readRecord(copy, view(a.vk));
  // The copy holds no sign-ins, so a host among the places rests until it is connected again. The recovery key stays the same one.
  json places = json::array(), off = json::array(); for (auto& p : was.value("places", json::array())) if (p.value("id", json()) != info.at("id")) { places.push_back(p); if (p.value("kind", "") == "host") off.push_back(p.at("id")); } places.push_back(info); for (auto& o : was.value("off", json::array())) if (o != info["id"] && std::find(off.begin(), off.end(), o) == off.end()) off.push_back(o); was["places"] = places; was["off"] = off; was["past"] = copy.at("rev"); a.data = was;
  auto k = kdfFor(a.email); auto pk = passwordKeys(password, k.toJson()); a.record = makeRecord(a.vault, view(a.vk), k, view(pk.key), view(rk.key), was); a.session = h->create(a.email, pk.proof, rk.proof, a.record, invite); a.sheet = sheet; return a;
}
Account Account::moved(HostPtr h, const Account& f, const std::string& email, const std::string& password, const std::string& invite, const Kdf* cost) {
  // A slip here would become the password at the new host, so it has to be the one of today.
  if (f.record.at("slots").contains("password")) try { openEither(f.record, view(passwordKeys(password, f.record.at("kdf")).key)); } catch (const Fault& x) { if (x.code == "wrong-password") throw Fault("wrong", "That is not your password now."); throw; }
  Account a; a.host = h; a.email = mail(email); strong(password, a.email); auto k = costOf(a.email, cost); auto pk = passwordKeys(password, k.toJson()); a.sheet = newRecovery(); auto rk = recoveryKeys(a.sheet); a.vk = f.vk; a.vault = f.vault; a.data = f.data;
  // The count begins anew at the other host, and the copies at the places go on with theirs.
  a.data["past"] = f.data.value("past", int64_t(0)) + f.record.at("rev").get<int64_t>();
  a.record = makeRecord(a.vault, view(a.vk), k, view(pk.key), view(rk.key), a.data); a.session = h->create(a.email, pk.proof, rk.proof, a.record, invite); return a;
}
void Account::change(const std::function<json(json)>& f) { for (int i = 0;; i++) { json r = i ? host->load(session) : record; json d = f(readRecord(r, view(vk))), n = nextRecord(r, view(vk), &d); try { host->save(session, n); record = n; data = d; return; } catch (const Fault& e) { if (e.code != "behind" || i > 4) throw; } } }
bool Account::refresh() { json r = host->load(session); if (!r.is_object() || r.at("rev").get<int64_t>() <= record.at("rev").get<int64_t>()) return false; data = readRecord(r, view(vk)); record = r; return true; }
}  // namespace ms
