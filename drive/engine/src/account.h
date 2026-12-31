// One account: signing in, the locked record, and what it keeps (storage places, settings, devices).
// The password and the keys stay in here; a host only ever gets the proof and the locked record.
#pragma once
#include "places.h"

namespace ms {
class AccountHost {
 public:
  virtual ~AccountHost() = default;
  virtual json facts() const = 0;                       // { kind, base } and so on: kept beside the account
  virtual json about() { return json::object(); }
  virtual json create(const std::string& email, const std::string& proof, const std::string& recoveryProof, const json& record, const std::string& invite) = 0;
  virtual json signIn(const std::string& email, const std::string& proof) = 0;
  virtual void signOut(const json&) {}
  virtual json load(json& session) = 0;                 // null when there is no record yet
  virtual void save(json& session, const json& record) = 0;
  virtual json recoverRecord(const std::string&, const std::string&) { throw Fault("mail", "Use the Material Storage app for this. It gets a mail from the account host first."); }
  virtual json recover(const std::string&, const std::string&, const std::string&, const json&) { throw Fault("mail", "Use the Material Storage app for this. It gets a mail from the account host first."); }
};
using HostPtr = std::shared_ptr<AccountHost>;
std::string hostAddress(const std::string& text);  // "" when that is no address
HostPtr ownHost(Http& http, const std::string& base);
struct FirebaseAt { std::string apiKey, projectId, auth, firestore; };  // the last two only for the emulator
HostPtr firebaseHost(Http& http, const FirebaseAt& at);
/// An account of the Material Storage app on this computer, or one made here. `dir` is the app's notebook.
HostPtr deviceHost(const std::filesystem::path& dir, bool ours);

struct Account {
  HostPtr host; json session, record, data; std::string email, vault, sheet; Bytes vk;
  static Account signIn(HostPtr h, const std::string& email, const std::string& password, const Kdf* cost = nullptr);
  static Account create(HostPtr h, const std::string& email, const std::string& password, const std::string& invite, const json& data, const Kdf* cost = nullptr);
  static Account recover(HostPtr h, const std::string& email, const std::string& sheet, const std::string& password);
  static Account fromPlace(HostPtr h, PlacePtr place, const json& placeInfo, const std::string& email, const std::string& sheet, const std::string& password, const std::string& invite);
  /// The same files and keys with an account at another host. It has a new recovery key.
  static Account moved(HostPtr h, const Account& from, const std::string& email, const std::string& password, const std::string& invite, const Kdf* cost = nullptr);
  /// Changes what the record keeps. Runs again when another device was first.
  void change(const std::function<json(json)>& f);
  bool refresh();  // true when another device changed it
};
}  // namespace ms
