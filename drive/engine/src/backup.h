// Folders of this computer that keep a locked copy: the Desktop, Documents, Pictures, or any other. One way:
// what is in the storage never changes the folder here, except when someone asks for it back.
#pragma once
#include "sending.h"

namespace ms {
/// An ordinary folder as a disk that is only read. Two dates and a size say whether a file changed.
class PlainDisk : public Disk {
 public:
  explicit PlainDisk(std::filesystem::path root) : root_(std::move(root)) {}
  void ready() override; std::vector<Entry> list(const std::string& dir) override; std::optional<Entry> look(const std::string& path) override; Source open(const std::string& path, const Seen& seen) override;
  std::optional<std::string> where(uint64_t) override { return {}; } std::optional<Identity> identity(const std::string&) override { return {}; }
  Entry makeFolder(const std::string&, const Identity&) override { throw no(); } Entry makeFile(const std::string&, const Identity&, uint64_t, int64_t) override { throw no(); } Entry adopt(const std::string&, const Identity&, const Seen&, bool) override { throw no(); } Entry update(const std::string&, const Identity&, uint64_t, int64_t, const Seen&) override { throw no(); } void move(const std::string&, const std::string&) override { throw no(); } void removeFile(const std::string&, const Seen&) override { throw no(); } bool removeFolder(const std::string&) override { throw no(); } void bring(const std::string&) override {} void free(const std::string&) override {}
 private:
  static Fault no() { return {"refused", "This folder is only read."}; } std::filesystem::path root_;
};
struct BackupResult { size_t up = 0, binned = 0, waiting = 0; std::vector<std::pair<std::string, std::string>> later; };
/// One look at a folder. `n` is a notebook of its own; `home` is the folder in the vault.
BackupResult backUp(Vault& v, Disk& d, Notebook& n, Sending& out, const std::string& home, const MirrorRules& rules, bool bin, const Stop* stop = nullptr);
/// Puts one folder of the storage back into an ordinary folder. What is there stays, and it can be stopped and begun again at any time.
struct BackResult { size_t files = 0, had = 0, beside = 0; };
BackResult putBack(Vault& v, const std::string& from, const std::filesystem::path& to, const std::string& note, const std::function<void(uint64_t bytes, const std::string& name)>& told, const Stop* stop);
}  // namespace ms
