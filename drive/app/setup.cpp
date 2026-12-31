// Putting the drive on this computer for this person, its menu in Explorer, newer versions, and taking it off again.
// Nothing here needs an administrator, except the one step that menuAsk asks for when someone wants it.
#include "host.h"
#include <algorithm>
#include <shlobj.h>
#include <shellapi.h>
#include <shobjidl.h>
#include <appmodel.h>
#include <atomic>
#include <fstream>
#include <thread>
#ifndef __MINGW32__
#include <winrt/Windows.ApplicationModel.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Management.Deployment.h>
#endif

namespace ms {
bool askToEnd(); static const wchar_t* EXE = L"Material Storage Drive.exe"; static const wchar_t* GONE = L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Material Storage Drive"; static const wchar_t* CLS = L"{7C2B6B0E-3B0C-4B5C-9C43-6E1E7A5D0D11}"; static constexpr const char* FEED = "https://api.github.com/repos/Ding-Ding-Projects/material-storage/releases";
/// Where the program is or goes: the usual place, or the one that was chosen when it was installed.
fs::path homeOfApp() { auto d = regRead(HKEY_CURRENT_USER, ROW, L"Dir"); return d.empty() ? known("data") / L"Programs" / APP : fs::path(d); }
DWORD build() { using F = LONG(WINAPI*)(OSVERSIONINFOW*); OSVERSIONINFOW v{sizeof v}; static auto f = reinterpret_cast<F>(reinterpret_cast<void*>(GetProcAddress(GetModuleHandleW(L"ntdll.dll"), "RtlGetVersion"))); if (f) f(&v); return v.dwBuildNumber; }

// ---- The menu of Explorer ----
// Windows 11 shows an entry in its first menu when it comes with a package. Ours is unsigned, and Windows takes an
// unsigned package with a program in it only from an administrator. So one administrator can let it in, once: see
// menuHere. Until then, and on older Windows, the entry goes into the ordinary menu, which Windows 11 keeps behind
// "Show more options". The package has a version of its own that changes only when the menu does, so a newer drive
// does not have to ask again.
static const wchar_t* PACK = L"MaterialStorage.DriveMenu"; static const wchar_t* BEFORE = L"MaterialStorage.Drive"; static const wchar_t* MAKER = L"CN=Material Storage, OID.2.25.311729368913984317654407730594956997722=1";
static fs::path menuDir() { return host.data / L"menu" / wide(host.version); }
static void classic(const fs::path& dll) { std::wstring c = std::wstring(L"Software\\Classes\\CLSID\\") + CLS; regText(HKEY_CURRENT_USER, c, nullptr, L"Material Storage Drive"); regText(HKEY_CURRENT_USER, c + L"\\InprocServer32", nullptr, dll.wstring()); regText(HKEY_CURRENT_USER, c + L"\\InprocServer32", L"ThreadingModel", L"Apartment"); for (auto k : {L"*", L"Directory"}) { std::wstring s = std::wstring(L"Software\\Classes\\") + k + L"\\shell\\MaterialStorageDrive"; regText(HKEY_CURRENT_USER, s, L"ExplorerCommandHandler", CLS); regText(HKEY_CURRENT_USER, s, L"MUIVerb", L"Material Storage"); } }
static void noClassic() { RegDeleteTreeW(HKEY_CURRENT_USER, (std::wstring(L"Software\\Classes\\CLSID\\") + CLS).c_str()); for (auto k : {L"*", L"Directory"}) RegDeleteTreeW(HKEY_CURRENT_USER, (std::wstring(L"Software\\Classes\\") + k + L"\\shell\\MaterialStorageDrive").c_str()); }
/// Explorer loads only what is made for its own processor. This program runs on both.
static bool arm() { USHORT p = 0, n = 0; using F = BOOL(WINAPI*)(HANDLE, USHORT*, USHORT*); static auto f = reinterpret_cast<F>(reinterpret_cast<void*>(GetProcAddress(GetModuleHandleW(L"kernel32.dll"), "IsWow64Process2"))); return f && f(GetCurrentProcess(), &p, &n) && n == IMAGE_FILE_MACHINE_ARM64; }
static bool administrator() { HANDLE t; if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &t)) return false; TOKEN_ELEVATION e{}; DWORD n; bool ok = GetTokenInformation(t, TokenElevation, &e, sizeof e, &n) && e.TokenIsElevated; CloseHandle(t); return ok; }
static uint64_t packed(const char* v) { unsigned a[4]{}; std::sscanf(v, "%u.%u.%u.%u", a, a + 1, a + 2, a + 3); return uint64_t(a[0]) << 48 | uint64_t(a[1]) << 32 | uint64_t(a[2]) << 16 | a[3]; }
static const uint64_t OURS = packed(MENU_VERSION);
#ifndef __MINGW32__
using namespace winrt; namespace dep = Windows::Management::Deployment;
static std::wstring family() { PACKAGE_ID i{}; i.name = const_cast<PWSTR>(PACK); i.publisher = const_cast<PWSTR>(MAKER); wchar_t f[PACKAGE_FAMILY_NAME_MAX_LENGTH + 1]; UINT32 n = ARRAYSIZE(f); return PackageFamilyNameFromId(&i, &n, f) ? L"" : f; }
static uint64_t number(const Windows::ApplicationModel::Package& p) { auto v = p.Id().Version(); return uint64_t(v.Major) << 48 | uint64_t(v.Minor) << 32 | uint64_t(v.Build) << 16 | v.Revision; }
static void offPackage(const wchar_t* name) { try { dep::PackageManager m; for (auto const& p : m.FindPackagesForUser(L"")) if (p.Id().Name() == name) m.RemovePackageAsync(p.Id().FullName()).get(); } catch (const hresult_error&) {} }
/// Which version of the menu this person has in the first menu, or 0.
static uint64_t inFirst() { try { dep::PackageManager m; uint64_t best = 0; for (auto const& p : m.FindPackagesForUser(L"", family())) best = std::max(best, number(p)); return best; } catch (const hresult_error&) { return 0; } }
/// Takes what an administrator has let onto this computer before. Nothing is asked for this.
static bool take() { try { dep::PackageManager m; auto r = m.RegisterPackageByFamilyNameAsync(family(), nullptr, dep::DeploymentOptions::ForceTargetApplicationShutdown, nullptr, nullptr).get(); return SUCCEEDED(int32_t(r.ExtendedErrorCode())) && inFirst(); } catch (const hresult_error&) { return false; } }
/// The one step of an administrator: gives Windows the package that travels inside this program, for everyone who uses
/// this computer. What it hands over comes out of the running program itself, never out of a file that someone else
/// could have put there, and rests for a moment in a new folder that only administrators can write to.
int menuHere() {
  SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32); if (!administrator()) return ERROR_ELEVATION_REQUIRED; try {
    dep::PackageManager m; for (auto const& p : m.FindPackages(family())) if (number(p) >= OURS) return 0;
    auto r = FindResourceW(nullptr, arm() ? L"MENU_FOR_ARM64" : L"MENU_FOR_X64", RT_RCDATA); auto g = r ? LoadResource(nullptr, r) : nullptr; auto b = g ? LockResource(g) : nullptr; DWORD n = r ? SizeofResource(nullptr, r) : 0, put = 0; if (!b || !n) return ERROR_RESOURCE_DATA_NOT_FOUND;
    PWSTR at = nullptr; if (FAILED(SHGetKnownFolderPath(FOLDERID_ProgramFiles, 0, nullptr, &at))) return ERROR_PATH_NOT_FOUND; GUID u; wchar_t t[40]; if (FAILED(CoCreateGuid(&u)) || !StringFromGUID2(u, t, 40)) return ERROR_GEN_FAILURE; std::wstring dir = std::wstring(at) + L"\\Material Storage Drive " + t, file = dir + L"\\menu.msix"; CoTaskMemFree(at);
    if (!CreateDirectoryW(dir.c_str(), nullptr)) return int(GetLastError()); struct Clean { std::wstring d, f; ~Clean() { DeleteFileW(f.c_str()); RemoveDirectoryW(d.c_str()); } } clean{dir, file};
    HANDLE h = CreateFileW(file.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr); if (h == INVALID_HANDLE_VALUE) return int(GetLastError()); bool ok = WriteFile(h, b, n, &put, nullptr) && put == n; auto w = GetLastError(); CloseHandle(h); if (!ok) return int(w ? w : ERROR_WRITE_FAULT);
    dep::StagePackageOptions o; o.AllowUnsigned(true); auto x = m.StagePackageByUriAsync(Windows::Foundation::Uri(file), o).get(); return FAILED(int32_t(x.ExtendedErrorCode())) ? int(int32_t(x.ExtendedErrorCode())) : 0;
  } catch (const hresult_error& e) { return int(int32_t(e.code())); } }
#else
static void offPackage(const wchar_t*) {} static uint64_t inFirst() { return 0; } static bool take() { return false; } int menuHere() { return int(OURS != 0); }
#endif
static std::atomic<int64_t> seen{-1};  // looked up once, since the pages ask often
static std::wstring menuWas() { return regRead(HKEY_CURRENT_USER, ROW, L"Menu"); }
/// Where the entry is: "first", "more" (behind "Show more options" of Windows 11), "menu" (older Windows, which has one menu) or nothing.
std::string menuWhere() { auto k = menuWas(); return k.empty() ? "" : k == L"first" ? "first" : build() >= 22000 ? "more" : "menu"; }
bool menuOn() { return !menuWas().empty(); }
/// `newer`: this drive brings a newer menu than the one in the first menu, which goes on working until someone says yes.
json menuNow() { auto w = menuWhere(); if (seen < 0) seen = int64_t(inFirst()); uint64_t v = w == "first" ? uint64_t(int64_t(seen)) : 0; return {{"on", menuOn()}, {"where", w}, {"newer", v && v < OURS}}; }
std::string menuSwitch(bool on) {
  std::error_code e; auto dir = menuDir(); bool eleven = build() >= 22000; seen = -1; auto done = [] { seen = -1; SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, nullptr, nullptr); }; if (!on) { noClassic(); if (eleven) { offPackage(PACK); offPackage(BEFORE); } RegDeleteKeyValueW(HKEY_CURRENT_USER, ROW, L"Menu"); done(); fs::remove_all(host.data / L"menu", e); return ""; }
  if (!fs::exists(dir / "menu.dll", e)) host.pack.put(arm() ? "menu-arm64.dll" : "menu.dll", dir / "menu.dll"); regText(HKEY_CURRENT_USER, ROW, L"App", (host.portable ? host.exe : homeOfApp() / EXE).wstring());
  bool first = false; if (eleven && regRead(HKEY_CURRENT_USER, ROW, L"MenuWish") != L"more") { auto v = inFirst(); first = v >= OURS || take() || v; if (!first && administrator()) first = !menuHere() && take(); } if (eleven) offPackage(BEFORE); if (first) noClassic(); else classic(dir / "menu.dll");
  regText(HKEY_CURRENT_USER, ROW, L"Menu", first ? L"first" : L"classic"); done(); for (auto& d : fs::directory_iterator(host.data / L"menu", e)) if (d.path() != dir) fs::remove_all(d.path(), e); return "";
}
/// Out of the first menu again, which needs nobody's leave, and it stays that way with newer versions.
void menuBack() { regText(HKEY_CURRENT_USER, ROW, L"MenuWish", L"more"); offPackage(PACK); menuSwitch(true); }
/// Asks an administrator for the first menu, through the question of Windows itself. Only when someone pressed for it.
json menuAsk(HWND w) {
  regText(HKEY_CURRENT_USER, ROW, L"MenuAsked", L"1"); if (build() < 22000) throw Fault("refused", "This Windows has one menu only."); RegDeleteKeyValueW(HKEY_CURRENT_USER, ROW, L"MenuWish"); menuSwitch(true); auto now = [](const char* a, const std::string& why = "") { json r = menuNow(); r["answer"] = a; r["why"] = why; return r; }; if (menuWhere() == "first" && inFirst() >= OURS) return now("yes");
  // Nobody can put another program in the place of this one between here and the question.
  HANDLE hold = CreateFileW(host.exe.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr); if (hold == INVALID_HANDLE_VALUE) return now("trouble", windowsSays(GetLastError())); DWORD code = 0, no = 0;
  std::thread([&] { CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE); SHELLEXECUTEINFOW s{sizeof s}; s.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI; s.hwnd = w; s.lpVerb = L"runas"; s.lpFile = host.exe.c_str(); s.lpParameters = L"--menu-for-this-computer"; s.nShow = SW_HIDE; if (!ShellExecuteExW(&s)) no = GetLastError() ? GetLastError() : ERROR_CANCELLED; else if (!s.hProcess) no = ERROR_GEN_FAILURE; else { if (WaitForSingleObject(s.hProcess, 180000) != WAIT_OBJECT_0) code = ERROR_TIMEOUT; else GetExitCodeProcess(s.hProcess, &code); CloseHandle(s.hProcess); } CoUninitialize(); }).join(); CloseHandle(hold);
  if (no) return no == ERROR_CANCELLED ? now("no") : now("trouble", windowsSays(no)); if (code) return now("trouble", windowsSays(code)); menuSwitch(true); return menuWhere() == "first" ? now("yes") : now("trouble", host.say("Windows did not put it there.", "Windows 冇擺到上去。"));
}

// ---- On this computer ----
static void link(const fs::path& at, const fs::path& to) { Com<IShellLinkW> l; if (FAILED(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_ALL, IID_IShellLinkW, reinterpret_cast<void**>(l.out())))) return; l->SetPath(to.c_str()); l->SetWorkingDirectory(to.parent_path().c_str()); l->SetDescription(L"The folder that keeps your files on every device"); if (auto f = l.as<IPersistFile>()) { std::error_code e; fs::create_directories(at.parent_path(), e); f->Save(at.c_str(), TRUE); } }
static void onPath(const fs::path& bin, bool on) {
  const wchar_t* k = L"Environment"; std::wstring was = regRead(HKEY_CURRENT_USER, k, L"Path"), now; bool have = false; size_t i = 0; while (i <= was.size()) { auto j = was.find(L';', i); if (j == std::wstring::npos) j = was.size(); auto x = was.substr(i, j - i); i = j + 1; if (x.empty()) continue; if (lower(narrow(x)) == lower(textOf(bin))) { have = true; if (!on) continue; } now += (now.empty() ? L"" : L";") + x; } if (on && !have) now += (now.empty() ? L"" : L";") + bin.wstring(); if (now == was) return;
  if (now.empty()) RegDeleteKeyValueW(HKEY_CURRENT_USER, k, L"Path"); else RegSetKeyValueW(HKEY_CURRENT_USER, k, L"Path", REG_EXPAND_SZ, now.c_str(), DWORD((now.size() + 1) * 2)); DWORD_PTR r; SendMessageTimeoutW(HWND_BROADCAST, WM_SETTINGCHANGE, 0, reinterpret_cast<LPARAM>(L"Environment"), SMTO_ABORTIFHUNG, 1000, &r);
}
static std::mutex openM; static fs::path toOpen; static BOOL stopping = FALSE; void stopInstall() { stopping = TRUE; }
static std::string megabytes(uint64_t n) { return std::to_string((n + 999999) / 1000000) + " MB"; }
void install(const json& how, const std::function<void(double, const std::string&)>& step) {
  stopping = FALSE; auto dir = homeOfApp(); std::error_code e; std::wstring chosen = how.contains("dir") && how["dir"].is_string() ? wide(how["dir"].get<std::string>()) : L"";
  // A place of one's own, only for the first time. It has to be empty, so nothing of anyone else is ever in the way.
  bool other = !chosen.empty() && !fs::exists(dir / EXE, e) && lower(narrow(chosen)) != lower(textOf(dir)); if (other) { fs::path p = fs::path(chosen).lexically_normal(); if (!p.is_absolute()) throw Fault("place", host.say("That is not a folder on this computer.", "嗰個唔係呢部電腦嘅資料夾。")); if (p.filename() != APP) p /= APP; if (fs::exists(p, e) && !fs::is_empty(p, e)) throw Fault("place", host.say("There are other files in that folder already. Choose another place.", "嗰個資料夾已經有其他檔案，揀第二個位啦。")); dir = p; }
  auto exe = dir / EXE; bool before = fs::exists(exe, e); struct Undo { fs::path dir; bool on; ~Undo() { std::error_code e; if (on) { fs::remove(dir / "new.exe", e); if (!fs::exists(dir / EXE, e)) fs::remove(dir, e); } } } undo{dir, true}; step(.05, host.say("Making room", "騰緊位")); if (!askToEnd()) throw Fault("busy", host.say("The drive that is running did not end. Close it beside the clock and try again.", "開緊嘅磁碟冇停到。喺時鐘隔籬閂咗佢再試。")); fs::create_directories(dir, e); if (e) throw Fault("windows", windowsSays(DWORD(e.value()))); fs::remove(dir / "old.exe", e); ULARGE_INTEGER room{}; auto need = fs::file_size(host.exe, e); if (GetDiskFreeSpaceExW(dir.c_str(), &room, nullptr, nullptr) && room.QuadPart < need) throw Fault("full", host.say("There is not enough space on the disk. Needed: ", "隻碟唔夠位。需要：") + megabytes(need) + host.say(". Free: ", "。仲有：") + megabytes(room.QuadPart) + host.say(".", "。"));
  // The one that is there steps aside until the new one is whole, so a full disk cannot leave nothing.
  step(.2, host.say("Copying the program", "複製緊程式")); auto fresh = dir / "new.exe"; auto part = [](LARGE_INTEGER all, LARGE_INTEGER done, LARGE_INTEGER, LARGE_INTEGER, DWORD, DWORD, HANDLE, HANDLE, LPVOID f) -> DWORD { static int64_t last = 0; if (all.QuadPart && nowMs() - last > 80) { last = nowMs(); (*static_cast<const std::function<void(double, const std::string&)>*>(f))(.2 + .28 * double(done.QuadPart) / double(all.QuadPart), ""); } return PROGRESS_CONTINUE; }; if (!CopyFileExW(host.exe.c_str(), fresh.c_str(), part, const_cast<std::function<void(double, const std::string&)>*>(&step), &stopping, 0) || stopping) throw Fault("windows", windowsSays(GetLastError())); if (before && !MoveFileExW(exe.c_str(), (dir / "old.exe").c_str(), MOVEFILE_REPLACE_EXISTING)) { auto w = GetLastError(); fs::remove(fresh, e); throw Fault("windows", windowsSays(w)); } if (!MoveFileExW(fresh.c_str(), exe.c_str(), 0)) { auto w = GetLastError(); if (before) MoveFileExW((dir / "old.exe").c_str(), exe.c_str(), 0); throw Fault("windows", windowsSays(w)); } fs::remove(dir / "old.exe", e); undo.on = false; if (other) regText(HKEY_CURRENT_USER, ROW, L"Dir", dir.wstring());
  step(.5, host.say("Adding it to Start and to your commands", "加入開始功能表同指令")); { fs::create_directories(dir / "bin", e); std::ofstream(dir / "bin" / "material-storage-drive.cmd") << "@\"%~dp0..\\Material Storage Drive.exe\" %*\r\n"; } onPath(dir / "bin", true); link(known("menu") / L"Material Storage Drive.lnk", exe); if (how.value("desktop", false)) link(known("Desktop") / L"Material Storage Drive.lnk", exe); host.exe = exe; startWithWindows(how.value("start", true));
  regText(HKEY_CURRENT_USER, GONE, L"DisplayName", APP); regText(HKEY_CURRENT_USER, GONE, L"DisplayVersion", wide(host.version)); regText(HKEY_CURRENT_USER, GONE, L"Publisher", L"Material Storage"); regText(HKEY_CURRENT_USER, GONE, L"DisplayIcon", exe.wstring()); regText(HKEY_CURRENT_USER, GONE, L"InstallLocation", dir.wstring()); regText(HKEY_CURRENT_USER, GONE, L"UninstallString", L"\"" + exe.wstring() + L"\" --uninstall"); regText(HKEY_CURRENT_USER, GONE, L"QuietUninstallString", L"\"" + exe.wstring() + L"\" --uninstall /S"); regText(HKEY_CURRENT_USER, GONE, L"URLInfoAbout", L"https://github.com/Ding-Ding-Projects/material-storage"); DWORD one = 1, size = DWORD(fs::file_size(exe, e) / 1024); RegSetKeyValueW(HKEY_CURRENT_USER, GONE, L"NoModify", REG_DWORD, &one, 4); RegSetKeyValueW(HKEY_CURRENT_USER, GONE, L"NoRepair", REG_DWORD, &one, 4); RegSetKeyValueW(HKEY_CURRENT_USER, GONE, L"EstimatedSize", REG_DWORD, &size, 4);
  step(.7, host.say("Adding the menu of Explorer", "加緊檔案總管嘅選單")); bool first = regRead(HKEY_CURRENT_USER, ROW, L"Setup").empty(); if (how.value("menu", first || menuOn())) menuSwitch(true); if (how.contains("language") && how["language"].is_string()) { json f{{"language", how["language"]}}; if (how.contains("look")) f["look"] = how["look"]; saveFile(host.data / "first.json", view(f.dump())); host.words["language"] = how["language"]; host.remember(); } regText(HKEY_CURRENT_USER, ROW, L"Setup", wide(host.version)); step(1, host.say("Ready", "搞掂")); if (how.value("open", false)) { std::lock_guard l(openM); toOpen = exe; }
}
/// Opens the drive that was just set up, once: when Setup says so, or at the latest when its window closes.
void openInstalled() { fs::path exe; { std::lock_guard l(openM); exe.swap(toOpen); } if (exe.empty()) return; STARTUPINFOW s{sizeof s}; PROCESS_INFORMATION i; std::wstring c = L"\"" + exe.wstring() + L"\""; if (CreateProcessW(exe.c_str(), c.data(), nullptr, nullptr, FALSE, 0, nullptr, exe.parent_path().c_str(), &s, &i)) { CloseHandle(i.hProcess); CloseHandle(i.hThread); } }
/// The files stay. What is only online leaves the folder, since nothing could bring it down any more; everything that is here becomes an ordinary file.
void uninstall() {
  if (!askToEnd()) throw Fault("busy", host.say("The drive that is running did not end.", "開緊嘅磁碟冇停到。")); std::error_code e; std::wstring root = regRead(HKEY_CURRENT_USER, ROW, L"Root"); if (!root.empty()) { auto m = machine(); if (m.leave && fs::exists(root, e)) m.leave(root); } menuSwitch(false); startWithWindows(false); auto dir = homeOfApp(); onPath(dir / "bin", false); fs::remove(known("menu") / L"Material Storage Drive.lnk", e); fs::remove(known("Desktop") / L"Material Storage Drive.lnk", e); RegDeleteTreeW(HKEY_CURRENT_USER, GONE); RegDeleteTreeW(HKEY_CURRENT_USER, ROW); if (!host.portable) { fs::remove_all(dir / "bin", e); for (auto& x : fs::directory_iterator(host.data, e)) if (x.path().filename() != "account" && x.path().filename() != "web") fs::remove_all(x.path(), e);
    // The lists and the sign-in of this drive go too. An account that exists only on this computer stays: without it the online copies could not be read. A program cannot delete itself while it runs, so Windows does it a moment later.
    wchar_t sys[MAX_PATH]; GetSystemDirectoryW(sys, MAX_PATH); std::wstring c = L"\"" + std::wstring(sys) + L"\\cmd.exe\" /d /c \"for /l %i in (1,1,30) do (if exist \"" + dir.wstring() + L"\\" + EXE + L"\" (ping -n 2 127.0.0.1 >nul & del /f /q \"" + dir.wstring() + L"\\" + EXE + L"\")) & rd \"" + dir.wstring() + L"\" & rd /s /q \"" + (host.data / "web").wstring() + L"\" & rd \"" + host.data.wstring() + L"\"\""; STARTUPINFOW s{sizeof s}; PROCESS_INFORMATION i; if (CreateProcessW(nullptr, c.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, sys, &s, &i)) { CloseHandle(i.hProcess); CloseHandle(i.hThread); } }
}

// ---- Newer versions ----
static std::mutex newM; static fs::path newer() { return host.data / "update" / "setup.exe"; }
static bool later(const std::string& a, const std::string& b) { int x[3]{}, y[3]{}; std::sscanf(a.c_str(), "%d.%d.%d", x, x + 1, x + 2); std::sscanf(b.c_str(), "%d.%d.%d", y, y + 1, y + 2); for (int i = 0; i < 3; i++) if (x[i] != y[i]) return x[i] > y[i]; return false; }
/// The drive comes in the release that holds every app. The ones named drive-v are from before that.
static std::string versionOf(const std::string& tag) { for (std::string p : {"desktop-v", "drive-v"}) if (tag.rfind(p, 0) == 0) { auto s = tag.substr(p.size()); return s.substr(0, s.find('-')); } return ""; }
static std::string setupOf(const std::string& version) { return "Material-Storage-Drive-" + version + "-Setup.exe"; }
json updateStatus() { return {{"version", host.version}, {"canInstall", host.installed}, {"why", host.installed ? json() : json(host.say("The portable program does not replace itself. Get the newer one from the page of the release.", "免安裝版唔會自己更新。喺發佈頁攞新版。"))}}; }
json updateDownload(const std::string& tag) {
  std::lock_guard l(newM); if (!host.installed) return {{"ok", false}, {"error", "This copy does not replace itself."}}; if (versionOf(tag).empty() || tag.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789.-") != std::string::npos) return {{"ok", false}, {"error", "That is not a version of the drive."}}; try {
    Http& http = host.drive()->http(); auto get = [&](const std::string& u) { auto r = http.send({"GET", u, {{"accept", "application/vnd.github+json"}, {"user-agent", "material-storage-drive"}}}); if (!r.ok()) throw Fault("missing", "The new version could not be fetched."); return r; }; json rel = get(std::string(FEED) + "/tags/" + tag).parsed(); std::string setup, sums, name; for (auto& a : rel.value("assets", json::array())) { auto n = a.value("name", ""), u = a.value("browser_download_url", ""); if (u.rfind("https://github.com/Ding-Ding-Projects/material-storage/releases/download/", 0)) continue; if (n == "SHA256SUMS.txt") sums = u; else if (n == setupOf(versionOf(tag))) setup = u, name = n; } if (setup.empty() || sums.empty()) throw Fault("missing", "This version has no installer.");
    std::string list = str(view(get(sums).body)); Request q{"GET", setup, {{"user-agent", "material-storage-drive"}}}; q.seconds = 900; auto b = http.send(q); if (!b.ok()) throw Fault("missing", "The new version could not be fetched."); std::string h = hex(view(sha256(view(b.body)))); auto at = list.find(h); if (at == std::string::npos || list.substr(at, list.find('\n', at) - at).find(name) == std::string::npos) throw damaged("The new version did not arrive as it was made, so it was not used."); fs::create_directories(newer().parent_path()); saveFile(newer(), view(b.body)); std::ofstream(newer().parent_path() / "version.txt") << versionOf(tag); return {{"ok", true}};
  } catch (const std::exception& e) { return {{"ok", false}, {"error", e.what()}}; } }
bool updateRestart() { std::error_code e; if (!host.installed || !fs::exists(newer(), e)) return false; STARTUPINFOW s{sizeof s}; PROCESS_INFORMATION i; std::wstring c = L"\"" + newer().wstring() + L"\" /S --again"; if (!CreateProcessW(newer().c_str(), c.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &s, &i)) return false; CloseHandle(i.hProcess); CloseHandle(i.hThread); return true; }
/// Once an hour, unless someone does not want it. It is put in place while no window is open, so nobody is interrupted.
void updateLook() {
  if (!host.installed || !host.words.value("autoUpdate", true)) return; static std::atomic<int64_t> last{0}; host.work([] { std::error_code e; std::string have; { std::ifstream f(newer().parent_path() / "version.txt"); std::getline(f, have); } if (!have.empty() && !later(have, host.version)) { fs::remove_all(newer().parent_path(), e); have.clear(); } if (have.empty()) { if (nowMs() - last < 6 * 3600000 && last) return; last = nowMs(); try { std::string best, tag;
      // The other apps publish in the same list, often, so it may take a few pages to find one of the drive.
      for (int page = 1; page <= 5 && tag.empty(); page++) { auto r = host.drive()->http().send({"GET", std::string(FEED) + "?per_page=100&page=" + std::to_string(page), {{"accept", "application/vnd.github+json"}, {"user-agent", "material-storage-drive"}}}); if (!r.ok()) return; auto l = r.parsed(); bool ours = false; for (auto& x : l) { if (x.value("draft", false) || x.value("prerelease", false)) continue; auto t = x.value("tag_name", ""), v = versionOf(t); if (v.empty()) continue; auto files = x.value("assets", json::array()); if (std::none_of(files.begin(), files.end(), [&](const json& a) { return a.value("name", "") == setupOf(v); })) continue; ours = true; if (later(v, best.empty() ? host.version : best)) best = v, tag = t; } if (ours || l.size() < 100) break; }
      if (tag.empty() || !updateDownload(tag).value("ok", false)) return; } catch (const std::exception&) { return; } } host.ui([] { if (!anyWindow()) host.work([] { updateRestart(); }); }); });
}
}  // namespace ms
