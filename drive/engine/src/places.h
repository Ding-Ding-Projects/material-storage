// Storage places: a folder, a host people run themselves, GitHub, Docker Hub, and Radicle for reading.
// Each does the same as its twin in core/src/places.
#pragma once
#include "format.h"
#include "http.h"
#include <filesystem>
#include <unordered_set>

namespace ms {
class Place {
 public:
  std::string id, kind; bool extra = false, reads = false, last = false;
  virtual ~Place() = default;
  virtual std::map<std::string, uint64_t> list(const Stop* s) = 0;
  virtual void put(const std::string& name, const Bytes& b, const Stop* s) = 0;
  virtual Bytes get(const std::string& name, uint64_t from, uint64_t to, const Stop* s) = 0;
  /// false when the place cannot take it away.
  virtual bool remove(const std::string& name, const Stop* s) = 0;
  virtual json readRecord(const Stop*) { return nullptr; }
  virtual void writeRecord(const json&, const Stop*) {}
  virtual int64_t pausedUntil() const { return 0; }
  /// A list of changes. A hidden one has the name of a part, so it has to be said.
  virtual void putList(const std::string& name, const Bytes& b, const Stop* s) { put(name, b, s); }
  /// The repositories that one place at a registry is made of, or null.
  virtual json repos() const { return nullptr; }
  virtual void look(const Stop*) {}          // whether anyone can read them
  virtual void home(const Stop*) {}          // copies what an older app cannot see to where it looks
  virtual void finish(const Stop*) {}        // after every part was taken away
  virtual void without(int, const Stop*) {}  // the person says that one is gone for good
  /// True while nothing may be given up, since an older app in the account does not see all that is there.
  virtual bool keepAll() const { return false; }
  /// Keeps something shared and says where it is: { "where": …, "page": … }. null when it cannot.
  virtual json putShared(const std::string&, const Bytes&, const Stop*) { return nullptr; }
};
using PlacePtr = std::shared_ptr<Place>;

/// Written beside it first, so a power cut never leaves half a file under a real name.
void saveFile(const std::filesystem::path& p, View b);
Bytes readFile(const std::filesystem::path& p);
std::filesystem::path pathOf(std::string_view utf8);
std::string textOf(const std::filesystem::path& p);

PlacePtr folderPlace(const std::filesystem::path& dir, const std::string& id = "folder");
PlacePtr memoryPlace(const std::string& id);
PlacePtr hostPlace(Http& http, const std::string& base, std::function<std::string()> token, const std::string& id);
struct GithubAt { std::string api = "https://api.github.com", uploads = "https://uploads.github.com", site = "https://github.com"; int gap = 1000; size_t perRelease = 990; };
PlacePtr githubPlace(Http& http, const std::string& owner, const std::string& repo, const std::string& token, const GithubAt& at = {});
/// Finds or makes the repository. Gives what the account record keeps about it.
json prepareGithub(Http& http, const std::string& token, bool make, const GithubAt& at = {}, const Stop* s = nullptr, const std::string& repo = "material-storage-files");
struct DockerAt { std::string registry = "https://registry-1.docker.io", hub = "https://hub.docker.com"; int gap = 300; bool quay = false;
  size_t limit = 1000;          // tags that a repository gets at most
  std::function<json()> older;  // the names of devices whose app knows only the first repository
};
DockerAt dockerAt(const json& config);
json providerDetails(const std::string& kind, const json& input);
DockerAt quayAt(const json& config);
void checkQuay(Http& h, const json& p, const DockerAt& at);
PlacePtr hfPlace(Http& h, const json& p, const json& config, bool check = false);
PlacePtr dockerPlace(Http& http, const std::string& user, const std::string& repo, const std::string& token, const DockerAt& at = {});
void checkDocker(Http& http, const std::string& user, const std::string& token, const DockerAt& at = {}, const Stop* s = nullptr);
PlacePtr radiclePlace(Http& http, const std::string& rid, const std::vector<std::string>& seeds = {"https://iris.radicle.network", "https://rosa.radicle.network"});
}  // namespace ms
