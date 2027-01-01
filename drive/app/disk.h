// The folder of the drive on Windows: placeholders of the Cloud Files API, which come down when they are opened.
#pragma once
#include "mirror.h"
#include <windows.h>
#include <cfapi.h>
#include <thread>

namespace ms {
std::wstring wide(std::string_view s);
std::string narrow(std::wstring_view s);
std::string windowsSays(DWORD code);

/// Gives a part of a file that Windows wants now.
using Content = std::function<Bytes(const std::string& id, const std::string& version, uint64_t from, uint64_t length, const Stop* stop)>;
class WinDisk : public Disk {
 public:
  /// Registers the folder with Windows and connects to it. `touched` hears which folders changed; with "*" anything may have.
  /// `title` is what Explorer calls it.
  WinDisk(const std::filesystem::path& root, const std::string& account, const std::string& title, Content content, std::function<void(const std::vector<std::string>&)> touched); ~WinDisk() override;
  static void count(const std::filesystem::path& root, size_t& here, size_t& online, size_t& notUp);
  static void leave(const std::filesystem::path& root, const std::string& account);  // the folder is an ordinary one again: what is here stays, what is not here goes

  void ready() override; std::string mark() override; std::vector<Entry> list(const std::string& dir) override; std::optional<Entry> look(const std::string& path) override; std::optional<std::string> where(uint64_t file) override; std::optional<Identity> identity(const std::string& path) override;
  Entry makeFolder(const std::string& path, const Identity& i) override; Entry makeFile(const std::string& path, const Identity& i, uint64_t size, int64_t mtime) override; Entry adopt(const std::string& path, const Identity& i, const Seen& seen, bool inSync) override; Entry update(const std::string& path, const Identity& i, uint64_t size, int64_t mtime, const Seen& seen) override;
  void move(const std::string& from, const std::string& to) override; void removeFile(const std::string& path, const Seen& seen) override; bool removeFolder(const std::string& path) override; Source open(const std::string& path, const Seen& seen) override; void bring(const std::string& path) override; void free(const std::string& path) override; void pin(const std::string& path, bool on) override;

 private:
  struct Fetch; std::wstring at(const std::string& path) const; void watch(); static void CALLBACK wants(const CF_CALLBACK_INFO* i, const CF_CALLBACK_PARAMETERS* p); static void CALLBACK gaveUp(const CF_CALLBACK_INFO* i, const CF_CALLBACK_PARAMETERS* p); void serve(std::shared_ptr<Fetch> f);
  std::wstring root_; Content content_; std::function<void(const std::vector<std::string>&)> touched_; CF_CONNECTION_KEY key_{}; bool connected_ = false; HANDLE end_ = nullptr; std::thread watcher_; std::mutex m_; std::condition_variable done_; std::map<int64_t, std::shared_ptr<Fetch>> fetches_; int busy_ = 0;
};
}  // namespace ms
