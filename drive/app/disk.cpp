#include "disk.h"
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Security.Cryptography.h>
#include <winrt/Windows.Storage.Provider.h>
#include <winrt/Windows.Storage.Streams.h>
#include <winrt/Windows.Storage.h>
#include <algorithm>
#include <sddl.h>

namespace ms {
#ifndef STATUS_CLOUD_FILE_UNSUCCESSFUL
#define STATUS_CLOUD_FILE_UNSUCCESSFUL ((NTSTATUS)0xC000CF12L)
#endif
#ifndef STATUS_CLOUD_FILE_NETWORK_UNAVAILABLE
#define STATUS_CLOUD_FILE_NETWORK_UNAVAILABLE ((NTSTATUS)0xC000CF08L)
#endif
std::wstring wide(std::string_view s) { if (s.empty()) return L""; int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), nullptr, 0); std::wstring o(size_t(n), 0); MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), o.data(), n); return o; }
std::string narrow(std::wstring_view s) { if (s.empty()) return ""; int n = WideCharToMultiByte(CP_UTF8, 0, s.data(), int(s.size()), nullptr, 0, nullptr, nullptr); std::string o(size_t(n), 0); WideCharToMultiByte(CP_UTF8, 0, s.data(), int(s.size()), o.data(), n, nullptr, nullptr); return o; }
std::string windowsSays(DWORD c) { LPWSTR s = nullptr; DWORD n = FormatMessageW(FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, nullptr, c, 0, reinterpret_cast<LPWSTR>(&s), 0, nullptr); std::string o = n ? trim(narrow({s, n})) : ""; LocalFree(s); return o.empty() ? "Windows says " + std::to_string(c) + "." : o; }

struct Hand { HANDLE h = INVALID_HANDLE_VALUE; Hand(HANDLE x = INVALID_HANDLE_VALUE) : h(x) {} Hand(const Hand&) = delete; ~Hand() { if (h != INVALID_HANDLE_VALUE) CloseHandle(h); } explicit operator bool() const { return h != INVALID_HANDLE_VALUE; } };
/// Holds a file still. Nobody else has it open when the lock is given, and whoever wants to open it meanwhile waits the
/// moment until it is let go, instead of hearing that the file is in use. Windows has a call of its own for this
/// (CfOpenFileWithOplock), but memory got damaged when it was used from several threads.
struct Guard {
  struct Lock { OVERLAPPED o{}; REQUEST_OPLOCK_OUTPUT_BUFFER out{}; }; HANDLE p = INVALID_HANDLE_VALUE; HRESULT r = S_OK; Lock* l = nullptr;
  Guard(const std::wstring& path, bool alone) {
    p = CreateFileW(path.c_str(), alone ? WRITE_DAC | FILE_READ_DATA | FILE_READ_ATTRIBUTES | FILE_WRITE_ATTRIBUTES | SYNCHRONIZE :  // so that read-only files can be marked too
      FILE_READ_DATA | FILE_READ_ATTRIBUTES | FILE_WRITE_ATTRIBUTES | SYNCHRONIZE, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT | (alone ? FILE_FLAG_OVERLAPPED : 0), nullptr); if (p == INVALID_HANDLE_VALUE) { r = HRESULT_FROM_WIN32(GetLastError()); return; } if (!alone) return;
    BY_HANDLE_FILE_INFORMATION x; bool folder = GetFileInformationByHandle(p, &x) && (x.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY); l = new Lock; l->o.hEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr); REQUEST_OPLOCK_INPUT_BUFFER in{REQUEST_OPLOCK_CURRENT_VERSION, sizeof in, DWORD(OPLOCK_LEVEL_CACHE_READ | OPLOCK_LEVEL_CACHE_HANDLE | (folder ? 0 : OPLOCK_LEVEL_CACHE_WRITE)), REQUEST_OPLOCK_INPUT_FLAG_REQUEST};
    if (!DeviceIoControl(p, FSCTL_REQUEST_OPLOCK, &in, sizeof in, &l->out, sizeof l->out, nullptr, &l->o) && GetLastError() == ERROR_IO_PENDING) return; CloseHandle(l->o.hEvent); delete l; l = nullptr; if (!folder) { CloseHandle(p); r = HRESULT_FROM_WIN32(ERROR_SHARING_VIOLATION); }  // a folder has no contents to keep still
  }
  Guard(const Guard&) = delete; ~Guard() { if (FAILED(r)) return; CloseHandle(p); if (l && WaitForSingleObject(l->o.hEvent, 5000) == WAIT_OBJECT_0) { CloseHandle(l->o.hEvent); delete l; } } };
[[noreturn]] static void bad(DWORD e) {
  if ((e & 0xFFFF0000) == 0x80070000) e &= 0xFFFF; switch (e) {
    case ERROR_FILE_NOT_FOUND: case ERROR_PATH_NOT_FOUND: throw Fault("missing", "It is not there any more.", true); case ERROR_SHARING_VIOLATION: case ERROR_LOCK_VIOLATION: case ERROR_ACCESS_DENIED: case ERROR_USER_MAPPED_FILE: case ERROR_CLOUD_FILE_IN_USE: throw Fault("busy", "It is open in another program.", true); case ERROR_DISK_FULL: case ERROR_HANDLE_DISK_FULL: throw Fault("full", "The disk is full."); case ERROR_FILE_EXISTS: case ERROR_ALREADY_EXISTS: throw Fault("taken", "That name is taken.", true); case ERROR_CLOUD_FILE_NOT_IN_SYNC: throw Fault("moving", "The file changed meanwhile.", true); case ERROR_CLOUD_FILE_NETWORK_UNAVAILABLE: throw Fault("offline", "It could not come down. Check the connection.", true);
    case ERROR_FILENAME_EXCED_RANGE: throw Fault("name", "That name is too long for this computer."); default: throw Fault("windows", windowsSays(e), true); }
}
static void good(HRESULT r) { if (FAILED(r)) bad(DWORD(r)); }
static int64_t ms1970(int64_t t) { return t / 10000 - 11644473600000ll; } static LARGE_INTEGER filetime(int64_t ms) { LARGE_INTEGER t; t.QuadPart = (ms + 11644473600000ll) * 10000; return t; }
static bool cloudTag(DWORD tag) { return (tag & 0xFFFF0FFF) == IO_REPARSE_TAG_CLOUD; }
static bool usedKnown() { static const bool on = [] { DWORD v = 0, n = sizeof v; RegGetValueW(HKEY_LOCAL_MACHINE, L"SYSTEM\\CurrentControlSet\\Control\\FileSystem", L"NtfsDisableLastAccessUpdate", RRF_RT_REG_DWORD, nullptr, &v, &n); return !(v & 1); }(); return on; }
/// `change` is the time of any change, `write` the time of the last writing.
static Entry entry(std::wstring_view name, DWORD attr, DWORD tag, uint64_t size, int64_t write, int64_t change, int64_t access, uint64_t file) {
  Entry e; e.name = narrow(name); e.folder = attr & FILE_ATTRIBUTE_DIRECTORY; e.size = e.folder ? 0 : size; e.file = file; e.mtime = ms1970(write); auto s = CfGetPlaceholderStateFromAttributeTag(attr, tag); e.ours = s != CF_PLACEHOLDER_STATE_INVALID && (s & CF_PLACEHOLDER_STATE_PLACEHOLDER); e.inSync = e.ours && (s & CF_PLACEHOLDER_STATE_IN_SYNC); e.online = !e.folder && (attr & (FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS | FILE_ATTRIBUTE_OFFLINE)); e.pinned = attr & FILE_ATTRIBUTE_PINNED; e.unpinned = attr & FILE_ATTRIBUTE_UNPINNED; e.skip = (attr & FILE_ATTRIBUTE_TEMPORARY) || ((attr & FILE_ATTRIBUTE_REPARSE_POINT) && !cloudTag(tag) && tag != IO_REPARSE_TAG_WOF);
  // Something that is not in step yet may be written to without a new date, so any change counts for it.
  e.stamp = e.folder ? 0 : e.inSync ? write : change; if (usedKnown()) e.used = std::max(ms1970(access), e.mtime); return e;
}
static Entry entryOf(HANDLE h, std::wstring_view name) { FILE_BASIC_INFO b; FILE_STANDARD_INFO s; FILE_ID_INFO i; FILE_ATTRIBUTE_TAG_INFO t; if (!GetFileInformationByHandleEx(h, FileBasicInfo, &b, sizeof b) || !GetFileInformationByHandleEx(h, FileStandardInfo, &s, sizeof s) || !GetFileInformationByHandleEx(h, FileIdInfo, &i, sizeof i) || !GetFileInformationByHandleEx(h, FileAttributeTagInfo, &t, sizeof t)) bad(GetLastError()); uint64_t f; std::memcpy(&f, i.FileId.Identifier, 8); return entry(name, t.FileAttributes, t.ReparseTag, uint64_t(s.EndOfFile.QuadPart), b.LastWriteTime.QuadPart, b.ChangeTime.QuadPart, b.LastAccessTime.QuadPart, f); }
static std::wstring_view leaf(const std::wstring& p) { auto i = p.rfind(L'\\'); return std::wstring_view(p).substr(i == std::wstring::npos ? 0 : i + 1); }
static void same(const Entry& e, const Seen& s) { if (e.size != s.size || e.stamp != s.stamp) throw Fault("moving", "The file changed while it was read.", true); }
static std::string pack(const Identity& i) { return i.id + "\n" + i.version; } static Identity unpack(const void* p, size_t n) { std::string s(static_cast<const char*>(p), n); auto c = s.find('\n'); return c == std::string::npos ? Identity{s, ""} : Identity{s.substr(0, c), s.substr(c + 1)}; }

// ---- Telling Windows about the folder ----
using namespace winrt; namespace wsp = Windows::Storage::Provider;
static std::wstring syncId(const std::string& account) { HANDLE t; std::wstring sid; if (OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &t)) { BYTE b[256]; DWORD n; LPWSTR s; if (GetTokenInformation(t, TokenUser, b, sizeof b, &n) && ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER*>(b)->User.Sid, &s)) { sid = s; LocalFree(s); } CloseHandle(t); } return L"MaterialStorage.Drive!" + sid + L"!" + wide(account); }
static void expose() { using F = CHAR(NTAPI*)(CHAR); static auto f = reinterpret_cast<F>(GetProcAddress(GetModuleHandleW(L"ntdll.dll"), "RtlSetProcessPlaceholderCompatibilityMode")); if (f) f(2); }
WinDisk::WinDisk(const std::filesystem::path& root, const std::string& account, const std::string& title, Content c, std::function<void(const std::vector<std::string>&)> t) : content_(std::move(c)), touched_(std::move(t)) {
  expose(); std::filesystem::create_directories(root); auto full = std::filesystem::absolute(root).lexically_normal().wstring(); while (full.size() > 3 && full.back() == L'\\') full.pop_back(); root_ = L"\\\\?\\" + full; wchar_t exe[MAX_PATH]; GetModuleFileNameW(nullptr, exe, MAX_PATH);
  auto enter = [&] { try {
    wsp::StorageProviderSyncRootInfo i; i.Id(syncId(account)); i.Path(Windows::Storage::StorageFolder::GetFolderFromPathAsync(full).get()); i.DisplayNameResource(title.empty() ? L"Material Storage" : wide(title)); i.IconResource(std::wstring(exe) + L",0"); i.Version(L"1"); i.HydrationPolicy(wsp::StorageProviderHydrationPolicy::Progressive); i.HydrationPolicyModifier(wsp::StorageProviderHydrationPolicyModifier::AutoDehydrationAllowed); i.PopulationPolicy(wsp::StorageProviderPopulationPolicy::AlwaysFull);
    i.InSyncPolicy(wsp::StorageProviderInSyncPolicy::PreserveInsyncForSyncEngine); i.HardlinkPolicy(wsp::StorageProviderHardlinkPolicy::None); i.AllowPinning(true); i.ShowSiblingsAsGroup(false); i.Context(Windows::Security::Cryptography::CryptographicBuffer::ConvertStringToBinary(L"1", Windows::Security::Cryptography::BinaryStringEncoding::Utf8)); wsp::StorageProviderSyncRootManager::Register(i);
  } catch (const hresult_error& e) { throw Fault("windows", "Windows did not take the folder: " + narrow(e.message())); } }; enter();
  CF_CALLBACK_REGISTRATION r[] = {{CF_CALLBACK_TYPE_FETCH_DATA, wants}, {CF_CALLBACK_TYPE_CANCEL_FETCH_DATA, gaveUp}, CF_CALLBACK_REGISTRATION_END}; HRESULT h = E_FAIL; for (int n = 0; n < 20 && FAILED(h); n++) { if (n) { Sleep(250); if (n % 4 == 0) enter(); } /* Windows may still be busy forgetting the folder from before */ h = CfConnectSyncRoot(full.c_str(), r, this, CF_CONNECT_FLAG_REQUIRE_PROCESS_INFO | CF_CONNECT_FLAG_REQUIRE_FULL_FILE_PATH, &key_); } if (FAILED(h)) throw Fault("windows", "Windows did not open the folder: " + windowsSays(DWORD(h)), true); connected_ = true; end_ = CreateEventW(nullptr, TRUE, FALSE, nullptr); watcher_ = std::thread([this] { watch(); });
}
void WinDisk::count(const std::filesystem::path& root, size_t& here, size_t& online, size_t& notUp) {
  expose(); std::function<void(const std::wstring&)> go = [&](const std::wstring& dir) { WIN32_FIND_DATAW d; HANDLE f = FindFirstFileW((dir + L"\\*").c_str(), &d); if (f == INVALID_HANDLE_VALUE) return; do { std::wstring n = d.cFileName; if (n == L"." || n == L".." || ((d.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) && !cloudTag(d.dwReserved0))) continue; if (d.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) { go(dir + L"\\" + n); continue; } if (d.dwFileAttributes & (FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS | FILE_ATTRIBUTE_OFFLINE)) online++; else here++; auto s = CfGetPlaceholderStateFromAttributeTag(d.dwFileAttributes, d.dwReserved0); if (s == CF_PLACEHOLDER_STATE_INVALID || !(s & CF_PLACEHOLDER_STATE_IN_SYNC)) notUp++; } while (FindNextFileW(f, &d)); FindClose(f); };
  std::error_code e; if (std::filesystem::is_directory(root, e)) go(L"\\\\?\\" + std::filesystem::absolute(root).lexically_normal().wstring());
}
void WinDisk::leave(const std::filesystem::path& root, const std::string& account) {
  expose(); std::error_code e; auto full = std::filesystem::absolute(root).lexically_normal().wstring(); std::function<void(const std::wstring&)> go = [&](const std::wstring& dir) { WIN32_FIND_DATAW d; HANDLE f = FindFirstFileW((dir + L"\\*").c_str(), &d); if (f == INVALID_HANDLE_VALUE) return; do { std::wstring n = d.cFileName, p = dir + L"\\" + n; if (n == L"." || n == L".." || ((d.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) && !cloudTag(d.dwReserved0))) continue; bool folder = d.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY; if (folder) go(p); auto s = CfGetPlaceholderStateFromAttributeTag(d.dwFileAttributes, d.dwReserved0); if (s == CF_PLACEHOLDER_STATE_INVALID || !(s & CF_PLACEHOLDER_STATE_PLACEHOLDER)) continue; if (!folder && (d.dwFileAttributes & (FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS | FILE_ATTRIBUTE_OFFLINE))) { if (s & CF_PLACEHOLDER_STATE_IN_SYNC) DeleteFileW(p.c_str()); continue; } { Guard g(p, true); if (SUCCEEDED(g.r)) CfRevertPlaceholder(g.p, CF_REVERT_FLAG_NONE, nullptr); } if (folder) RemoveDirectoryW(p.c_str()); } while (FindNextFileW(f, &d)); FindClose(f); }; if (std::filesystem::is_directory(root, e)) go(L"\\\\?\\" + full);
  try { wsp::StorageProviderSyncRootManager::Unregister(syncId(account)); } catch (const hresult_error&) {}
}

// ---- Looking ----
std::wstring WinDisk::at(const std::string& p) const { if (p.empty()) return root_; auto w = wide(p); std::replace(w.begin(), w.end(), L'/', L'\\'); return root_ + L"\\" + w; }
void WinDisk::ready() { DWORD a = GetFileAttributesW(root_.c_str()); if (a == INVALID_FILE_ATTRIBUTES || !(a & FILE_ATTRIBUTE_DIRECTORY)) throw Fault("root", "The folder of the drive is not there."); }
static constexpr DWORD SHARE = FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, ASIS = FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT;
std::string WinDisk::mark() { Hand h(CreateFileW(root_.c_str(), FILE_READ_ATTRIBUTES, SHARE, nullptr, OPEN_EXISTING, ASIS, nullptr)); FILE_ID_INFO i; FILE_BASIC_INFO b; if (!h || !GetFileInformationByHandleEx(h.h, FileIdInfo, &i, sizeof i) || !GetFileInformationByHandleEx(h.h, FileBasicInfo, &b, sizeof b)) bad(GetLastError()); return hex(View(reinterpret_cast<uint8_t*>(&i), sizeof i)) + std::to_string(b.CreationTime.QuadPart); }
std::vector<Entry> WinDisk::list(const std::string& dir) {
  if (dir.empty()) ready(); Hand h(CreateFileW(at(dir).c_str(), FILE_LIST_DIRECTORY, SHARE, nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, nullptr)); if (!h) bad(GetLastError()); std::vector<Entry> o; std::vector<uint64_t> buf(16384);
  while (GetFileInformationByHandleEx(h.h, FileIdBothDirectoryInfo, buf.data(), DWORD(buf.size() * 8))) for (auto* p = reinterpret_cast<BYTE*>(buf.data());;) { auto* i = reinterpret_cast<FILE_ID_BOTH_DIR_INFO*>(p); std::wstring_view n(i->FileName, i->FileNameLength / 2); if (n != L"." && n != L"..") o.push_back(entry(n, i->FileAttributes, i->FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT ? i->EaSize : 0, uint64_t(i->EndOfFile.QuadPart), i->LastWriteTime.QuadPart, i->ChangeTime.QuadPart, i->LastAccessTime.QuadPart, uint64_t(i->FileId.QuadPart))); if (!i->NextEntryOffset) break; p += i->NextEntryOffset; }
  if (GetLastError() != ERROR_NO_MORE_FILES) bad(GetLastError()); return o;
}
std::optional<Entry> WinDisk::look(const std::string& path) { auto w = at(path); Hand h(CreateFileW(w.c_str(), FILE_READ_ATTRIBUTES, SHARE, nullptr, OPEN_EXISTING, ASIS, nullptr)); if (!h) { DWORD e = GetLastError(); if (e == ERROR_FILE_NOT_FOUND || e == ERROR_PATH_NOT_FOUND || e == ERROR_INVALID_NAME) return {}; bad(e); } std::wstring real(32768, 0); DWORD n = GetFinalPathNameByHandleW(h.h, real.data(), DWORD(real.size()), VOLUME_NAME_DOS); real.resize(n < real.size() ? n : 0); return entryOf(h.h, real.empty() ? leaf(w) : leaf(real)); }
std::optional<std::string> WinDisk::where(uint64_t f) {
  Hand r(CreateFileW(root_.c_str(), FILE_READ_ATTRIBUTES, SHARE, nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, nullptr)); if (!r) return {}; FILE_ID_DESCRIPTOR d{sizeof d, FileIdType}; d.FileId.QuadPart = LONGLONG(f); Hand h(OpenFileById(r.h, &d, FILE_READ_ATTRIBUTES, SHARE, nullptr, ASIS)); if (!h) return {}; auto name = [](HANDLE x) { std::wstring s(32768, 0); DWORD n = GetFinalPathNameByHandleW(x, s.data(), DWORD(s.size()), VOLUME_NAME_DOS); s.resize(n < s.size() ? n : 0); return s; }; auto a = name(r.h), b = name(h.h); if (a.empty() || b.size() <= a.size() + 1 || b.compare(0, a.size(), a) || b[a.size()] != L'\\') return {}; auto p = narrow(std::wstring_view(b).substr(a.size() + 1)); std::replace(p.begin(), p.end(), '\\', '/'); return p;
}
std::optional<Identity> WinDisk::identity(const std::string& path) { Hand h(CreateFileW(at(path).c_str(), FILE_READ_ATTRIBUTES, SHARE, nullptr, OPEN_EXISTING, ASIS, nullptr)); if (!h) bad(GetLastError()); std::vector<uint64_t> b(1024); DWORD n; HRESULT r = CfGetPlaceholderInfo(h.h, CF_PLACEHOLDER_INFO_BASIC, b.data(), DWORD(b.size() * 8), &n); if (FAILED(r)) return {}; auto* i = reinterpret_cast<CF_PLACEHOLDER_BASIC_INFO*>(b.data()); return unpack(i->FileIdentity, i->FileIdentityLength); }

// ---- Changing ----
static Entry makeOne(WinDisk& d, const std::wstring& full, const std::string& path, const Identity& id, bool folder, uint64_t size, int64_t t) {
  auto cut = full.rfind(L'\\'); std::wstring dir = full.substr(0, cut), name = full.substr(cut + 1); auto box = pack(id); CF_PLACEHOLDER_CREATE_INFO p{}; p.RelativeFileName = name.c_str(); p.FileIdentity = box.data(); p.FileIdentityLength = DWORD(box.size()); p.Flags = CF_PLACEHOLDER_CREATE_FLAG_MARK_IN_SYNC | (folder ? CF_PLACEHOLDER_CREATE_FLAG_DISABLE_ON_DEMAND_POPULATION : CF_PLACEHOLDER_CREATE_FLAG_NONE); auto w = filetime(t); p.FsMetadata.BasicInfo = {w, w, w, w, DWORD(folder ? FILE_ATTRIBUTE_DIRECTORY : FILE_ATTRIBUTE_NORMAL)}; p.FsMetadata.FileSize.QuadPart = LONGLONG(size); DWORD n = 0; good(CfCreatePlaceholders(dir.c_str(), &p, 1, CF_CREATE_FLAG_STOP_ON_ERROR, &n)); good(p.Result); auto e = d.look(path); if (!e) bad(ERROR_FILE_NOT_FOUND); return *e;
}
Entry WinDisk::makeFolder(const std::string& path, const Identity& i) { return makeOne(*this, at(path), path, i, true, 0, nowMs()); }
Entry WinDisk::makeFile(const std::string& path, const Identity& i, uint64_t size, int64_t t) { return makeOne(*this, at(path), path, i, false, size, t); }
Entry WinDisk::adopt(const std::string& path, const Identity& i, const Seen& seen, bool sync) {
  auto w = at(path); Guard g(w, true); good(g.r); auto h = g.p; auto e = entryOf(h, leaf(w)); if (!e.folder) same(e, seen); auto box = pack(i);
  if (e.ours) { good(CfUpdatePlaceholder(g.p, nullptr, box.data(), DWORD(box.size()), nullptr, 0, sync ? CF_UPDATE_FLAG_MARK_IN_SYNC : CF_UPDATE_FLAG_CLEAR_IN_SYNC, nullptr, nullptr)); } else good(CfConvertToPlaceholder(g.p, box.data(), DWORD(box.size()), sync ? CF_CONVERT_FLAG_MARK_IN_SYNC : CF_CONVERT_FLAG_NONE, nullptr, nullptr)); return entryOf(h, leaf(w));
}
Entry WinDisk::update(const std::string& path, const Identity& i, uint64_t size, int64_t t, const Seen& seen) {
  auto w = at(path); Guard g(w, true); good(g.r); auto h = g.p; auto e = entryOf(h, leaf(w)); same(e, seen); if (e.pinned) good(CfSetPinState(g.p, CF_PIN_STATE_UNSPECIFIED, CF_SET_PIN_FLAG_NONE, nullptr)); CF_FS_METADATA m{}; FILE_BASIC_INFO b; if (!GetFileInformationByHandleEx(h, FileBasicInfo, &b, sizeof b)) bad(GetLastError()); auto x = filetime(t); m.BasicInfo = {b.CreationTime, x, x, x, 0}; m.FileSize.QuadPart = LONGLONG(size); auto box = pack(i);
  HRESULT r = CfUpdatePlaceholder(g.p, &m, box.data(), DWORD(box.size()), nullptr, 0, CF_UPDATE_FLAG_MARK_IN_SYNC | CF_UPDATE_FLAG_DEHYDRATE, nullptr, nullptr); if (e.pinned) CfSetPinState(g.p, CF_PIN_STATE_PINNED, CF_SET_PIN_FLAG_NONE, nullptr); good(r); return entryOf(h, leaf(w));
}
void WinDisk::move(const std::string& a, const std::string& b) { if (!MoveFileExW(at(a).c_str(), at(b).c_str(), 0)) bad(GetLastError()); }
void WinDisk::removeFile(const std::string& path, const Seen& seen) { auto w = at(path); Hand h(CreateFileW(w.c_str(), DELETE | FILE_READ_ATTRIBUTES | FILE_WRITE_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, ASIS, nullptr)); if (!h) bad(GetLastError()); same(entryOf(h.h, leaf(w)), seen); FILE_DISPOSITION_INFO_EX d{FILE_DISPOSITION_FLAG_DELETE | FILE_DISPOSITION_FLAG_POSIX_SEMANTICS | FILE_DISPOSITION_FLAG_IGNORE_READONLY_ATTRIBUTE}; if (!SetFileInformationByHandle(h.h, FileDispositionInfoEx, &d, sizeof d)) bad(GetLastError()); }
bool WinDisk::removeFolder(const std::string& path) { if (RemoveDirectoryW(at(path).c_str())) return true; DWORD e = GetLastError(); if (e == ERROR_DIR_NOT_EMPTY) return false; bad(e); }
Source WinDisk::open(const std::string& path, const Seen& seen) {
  auto w = at(path); auto h = std::make_shared<Hand>(CreateFileW(w.c_str(), GENERIC_READ, SHARE, nullptr, OPEN_EXISTING, FILE_FLAG_SEQUENTIAL_SCAN, nullptr)); if (!*h) bad(GetLastError()); auto e = entryOf(h->h, leaf(w)); same(e, seen); if (e.online) throw Fault("online", "It is online only.");
  return {seen.size, [h, w, seen](uint64_t a, uint64_t b) { Bytes o(size_t(b - a)); for (size_t n = 0; n < o.size();) { OVERLAPPED v{}; v.Offset = DWORD(a + n); v.OffsetHigh = DWORD((a + n) >> 32); DWORD k = 0; if (!ReadFile(h->h, o.data() + n, DWORD(std::min<size_t>(o.size() - n, 16 << 20)), &k, &v)) { if (GetLastError() == ERROR_HANDLE_EOF) throw Fault("moving", "The file changed while it was read.", true); bad(GetLastError()); } if (!k) throw Fault("moving", "The file changed while it was read.", true); n += k; } if (b == seen.size) same(entryOf(h->h, leaf(w)), seen); return o; }};
}
void WinDisk::bring(const std::string& path) { Guard g(at(path), false); good(g.r); LARGE_INTEGER a{}, n; n.QuadPart = CF_EOF; good(CfHydratePlaceholder(g.p, a, n, CF_HYDRATE_FLAG_NONE, nullptr)); }
void WinDisk::free(const std::string& path) { Guard g(at(path), true); good(g.r); LARGE_INTEGER a{}, n; n.QuadPart = CF_EOF; good(CfDehydratePlaceholder(g.p, a, n, CF_DEHYDRATE_FLAG_NONE, nullptr)); }
void WinDisk::pin(const std::string& path, bool on) { Guard g(at(path), false); good(g.r); good(CfSetPinState(g.p, on ? CF_PIN_STATE_PINNED : CF_PIN_STATE_UNPINNED, GetFileAttributesW(at(path).c_str()) & FILE_ATTRIBUTE_DIRECTORY ? CF_SET_PIN_FLAG_RECURSE : CF_SET_PIN_FLAG_NONE, nullptr)); }

// ---- Bringing down what someone opens ----
struct WinDisk::Fetch { CF_CONNECTION_KEY key; CF_TRANSFER_KEY transfer; CF_REQUEST_KEY request; Identity id; uint64_t size = 0, from = 0, to = 0, last = 0; Stop stop; };
WinDisk::~WinDisk() { SetEvent(end_); if (watcher_.joinable()) watcher_.join(); { std::lock_guard l(m_); for (auto& [k, f] : fetches_) f->stop.on = true; } if (connected_) CfDisconnectSyncRoot(key_); { std::unique_lock l(m_); done_.wait_for(l, std::chrono::seconds(20), [&] { return busy_ == 0; }); } CloseHandle(end_); }
void CALLBACK WinDisk::wants(const CF_CALLBACK_INFO* i, const CF_CALLBACK_PARAMETERS* p) {
  auto* d = static_cast<WinDisk*>(i->CallbackContext); auto f = std::make_shared<Fetch>(); f->key = i->ConnectionKey; f->transfer = i->TransferKey; f->request = i->RequestKey; f->id = unpack(i->FileIdentity, i->FileIdentityLength); f->size = uint64_t(i->FileSize.QuadPart); f->from = uint64_t(p->FetchData.RequiredFileOffset.QuadPart); f->to = f->from + uint64_t(p->FetchData.RequiredLength.QuadPart); f->last = std::min(f->size, std::max(f->to, uint64_t(p->FetchData.OptionalFileOffset.QuadPart + p->FetchData.OptionalLength.QuadPart)));
  { std::lock_guard l(d->m_); d->fetches_[f->transfer.QuadPart] = f; d->busy_++; } std::thread([d, f] { d->serve(f); std::lock_guard l(d->m_); auto k = d->fetches_.find(f->transfer.QuadPart); if (k != d->fetches_.end() && k->second == f) d->fetches_.erase(k); d->busy_--; d->done_.notify_all(); }).detach();
}
void CALLBACK WinDisk::gaveUp(const CF_CALLBACK_INFO* i, const CF_CALLBACK_PARAMETERS*) { auto* d = static_cast<WinDisk*>(i->CallbackContext); std::lock_guard l(d->m_); auto k = d->fetches_.find(i->TransferKey.QuadPart); if (k != d->fetches_.end()) k->second->stop.on = true; }
void WinDisk::serve(std::shared_ptr<Fetch> f) {
  auto give = [&](NTSTATUS st, const void* b, uint64_t at, uint64_t n) { CF_OPERATION_INFO o{sizeof o}; o.Type = CF_OPERATION_TYPE_TRANSFER_DATA; o.ConnectionKey = f->key; o.TransferKey = f->transfer; o.RequestKey = f->request; CF_OPERATION_PARAMETERS q{}; q.ParamSize = ULONG(FIELD_OFFSET(CF_OPERATION_PARAMETERS, TransferData) + sizeof q.TransferData); q.TransferData.CompletionStatus = st; q.TransferData.Buffer = b; q.TransferData.Offset.QuadPart = LONGLONG(at); q.TransferData.Length.QuadPart = LONGLONG(n); return CfExecute(&o, &q); };
  constexpr uint64_t STEP = 4ull << 20; uint64_t at = f->from / 4096 * 4096, need = std::min(f->size, (f->to + 4095) / 4096 * 4096); std::atomic<bool> over{false};
  // Windows gives up after a minute without a word, so a slow line says that it is still working.
  std::thread alive([&] { for (int n = 0; !over; n++) { Sleep(100); if (n % 150 == 149) { LARGE_INTEGER a, b; a.QuadPart = LONGLONG(f->size); b.QuadPart = LONGLONG(at); CfReportProviderProgress(f->key, f->transfer, a, b); } } });
  try { while (at < std::max(need, f->last) && !f->stop.on) { uint64_t n = std::min(STEP, f->size - at); Bytes b = content_(f->id.id, f->id.version, at, n, &f->stop); if (b.size() != n) throw damaged(); if (FAILED(give(0, b.data(), at, n))) { if (at < need && !f->stop.on) give(STATUS_CLOUD_FILE_UNSUCCESSFUL, nullptr, at, need - at); break; }  /* a full disk, say: whoever waits hears it at once */ at += n; LARGE_INTEGER x, y; x.QuadPart = LONGLONG(f->size); y.QuadPart = LONGLONG(at); CfReportProviderProgress(f->key, f->transfer, x, y); } }
  catch (const std::exception&) { if (at < need && !f->stop.on) give(STATUS_CLOUD_FILE_NETWORK_UNAVAILABLE, nullptr, at, std::max<uint64_t>(need - at, 1)); } over = true; alive.join();
}

// ---- Hearing about changes ----
void WinDisk::watch() {
  Hand h(CreateFileW(root_.c_str(), FILE_LIST_DIRECTORY, SHARE, nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OVERLAPPED, nullptr)); if (!h) return; Hand e(CreateEventW(nullptr, TRUE, FALSE, nullptr)); std::vector<DWORD> buf(16000);
  for (;;) { OVERLAPPED o{}; o.hEvent = e.h; ResetEvent(e.h); if (!ReadDirectoryChangesW(h.h, buf.data(), DWORD(buf.size() * 4), TRUE, FILE_NOTIFY_CHANGE_FILE_NAME | FILE_NOTIFY_CHANGE_DIR_NAME | FILE_NOTIFY_CHANGE_ATTRIBUTES | FILE_NOTIFY_CHANGE_SIZE | FILE_NOTIFY_CHANGE_LAST_WRITE | FILE_NOTIFY_CHANGE_CREATION, nullptr, &o, nullptr)) return; HANDLE w[] = {end_, e.h}; if (WaitForMultipleObjects(2, w, FALSE, INFINITE) == WAIT_OBJECT_0) { CancelIoEx(h.h, &o); DWORD n; GetOverlappedResult(h.h, &o, &n, TRUE); return; } DWORD n = 0; if (!GetOverlappedResult(h.h, &o, &n, FALSE)) { if (GetLastError() == ERROR_NOTIFY_ENUM_DIR) { touched_({"*"}); continue; } return; } if (!n) { touched_({"*"}); continue; }
    std::set<std::string> dirs; for (auto* p = reinterpret_cast<BYTE*>(buf.data());;) { auto* i = reinterpret_cast<FILE_NOTIFY_INFORMATION*>(p); auto s = narrow({i->FileName, i->FileNameLength / 2}); std::replace(s.begin(), s.end(), '\\', '/'); auto c = s.rfind('/'); dirs.insert(c == std::string::npos ? "" : s.substr(0, c)); if (!i->NextEntryOffset) break; p += i->NextEntryOffset; } touched_({dirs.begin(), dirs.end()}); }
}
}  // namespace ms
