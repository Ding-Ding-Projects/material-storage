// What only this computer knows or can do.
#include "host.h"
#ifdef _WIN32
#include <dpapi.h>
#include <knownfolders.h>
#include <netlistmgr.h>
#include <propkey.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#endif
#ifndef __MINGW32__
#include "disk.h"
#endif

namespace ms {
static const wchar_t SALT[] = L"Material Storage Drive";
static Bytes blob(View v, bool lock) { DATA_BLOB in{DWORD(v.size()), const_cast<BYTE*>(v.data())}, salt{sizeof SALT, reinterpret_cast<BYTE*>(const_cast<wchar_t*>(SALT))}, out{}; BOOL ok = lock ? CryptProtectData(&in, L"Material Storage Drive", &salt, nullptr, nullptr, CRYPTPROTECT_UI_FORBIDDEN, &out) : CryptUnprotectData(&in, nullptr, &salt, nullptr, nullptr, CRYPTPROTECT_UI_FORBIDDEN, &out); if (!ok) throw Fault("sealed", "Windows could not open this for you."); Bytes b(out.pbData, out.pbData + out.cbData); SecureZeroMemory(out.pbData, out.cbData); LocalFree(out.pbData); return b; }
Bytes sealHere(View v) { return blob(v, true); } Bytes unsealHere(View v) { return blob(v, false); }
bool regText(HKEY k, const std::wstring& path, const wchar_t* name, const std::wstring& v) { return RegSetKeyValueW(k, path.c_str(), name, REG_SZ, v.c_str(), DWORD((v.size() + 1) * 2)) == ERROR_SUCCESS; }
std::wstring regRead(HKEY k, const std::wstring& path, const wchar_t* name) { DWORD n = 0; if (RegGetValueW(k, path.c_str(), name, RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ | RRF_NOEXPAND, nullptr, nullptr, &n) || n < 2) return L""; std::wstring s(n / 2, 0); if (RegGetValueW(k, path.c_str(), name, RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ | RRF_NOEXPAND, nullptr, s.data(), &n)) return L""; while (!s.empty() && !s.back()) s.pop_back(); return s; }

fs::path known(const std::string& n) {
  static const std::map<std::string, const KNOWNFOLDERID*> all{{"home", &FOLDERID_Profile}, {"Desktop", &FOLDERID_Desktop}, {"Documents", &FOLDERID_Documents}, {"Pictures", &FOLDERID_Pictures}, {"Music", &FOLDERID_Music}, {"Videos", &FOLDERID_Videos}, {"Screenshots", &FOLDERID_Screenshots}, {"Downloads", &FOLDERID_Downloads}, {"data", &FOLDERID_LocalAppData}, {"menu", &FOLDERID_Programs}}; auto i = all.find(n); if (i == all.end()) return {}; PWSTR p = nullptr; fs::path o; if (SUCCEEDED(SHGetKnownFolderPath(*i->second, KF_FLAG_DEFAULT, nullptr, &p))) o = p; CoTaskMemFree(p); return o;
}
static const wchar_t* RUN = L"Software\\Microsoft\\Windows\\CurrentVersion\\Run";
bool startsWithWindows() { return !regRead(HKEY_CURRENT_USER, RUN, APP).empty(); }
void startWithWindows(bool on) { if (on) regText(HKEY_CURRENT_USER, RUN, APP, L"\"" + host.exe.wstring() + L"\" --tray"); else RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN, APP); }
void openPath(const fs::path& p, bool select) {
  host.work([p, select] { CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED); if (select) { PIDLIST_ABSOLUTE id = nullptr; if (SUCCEEDED(SHParseDisplayName(p.c_str(), nullptr, &id, 0, nullptr))) { SHOpenFolderAndSelectItems(id, 0, nullptr, 0); CoTaskMemFree(id); CoUninitialize(); return; } } ShellExecuteW(nullptr, nullptr, (select ? p.parent_path() : p).c_str(), nullptr, nullptr, SW_SHOWNORMAL); CoUninitialize(); });
}
void openWeb(const std::string& u) { if (u.rfind("https://", 0) == 0 || u.rfind("http://", 0) == 0) ShellExecuteW(nullptr, L"open", wide(u).c_str(), nullptr, nullptr, SW_SHOWNORMAL); }
fs::path pickFolder(HWND w) { Com<IFileOpenDialog> d; if (FAILED(CoCreateInstance(__uuidof(FileOpenDialog), nullptr, CLSCTX_ALL, __uuidof(IFileOpenDialog), reinterpret_cast<void**>(d.out())))) return {}; DWORD o = 0; d->GetOptions(&o); d->SetOptions(o | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM); if (FAILED(d->Show(w))) return {}; Com<IShellItem> i; Text t; if (FAILED(d->GetResult(i.out())) || FAILED(i->GetDisplayName(SIGDN_FILESYSPATH, &t.p))) return {}; return t.p; }
void clipboard(const std::string& s) { auto w = wide(s); if (!OpenClipboard(host.h)) return; EmptyClipboard(); if (HGLOBAL g = GlobalAlloc(GMEM_MOVEABLE, (w.size() + 1) * 2)) { std::memcpy(GlobalLock(g), w.c_str(), (w.size() + 1) * 2); GlobalUnlock(g); SetClipboardData(CF_UNICODETEXT, g); } CloseClipboard(); }

/// System.Volume.BitLockerProtection: what Windows itself shows in its settings, without being an administrator.
static std::string encryption(const std::wstring& drive) { static const PROPERTYKEY KEY{{0x2D152B40, 0xCA39, 0x40DB, {0xB2, 0xCC, 0x57, 0x37, 0x25, 0xB2, 0xFE, 0xC5}}, 100}; Com<IShellItem2> i; INT32 v = 0; if (FAILED(SHCreateItemFromParsingName(drive.c_str(), nullptr, __uuidof(IShellItem2), reinterpret_cast<void**>(i.out()))) || FAILED(i->GetInt32(KEY, &v))) return "unknown"; return v == 1 || v == 3 || v == 5 ? (v == 1 ? "yes" : "no") : v == 2 || v == 4 ? "no" : "unknown"; }
json facts() {
  static std::mutex m; static json last; static int64_t at = 0; std::lock_guard l(m); if (nowMs() - at < 10000) return last; bool com = SUCCEEDED(CoInitializeEx(nullptr, COINIT_MULTITHREADED)); json r = json::object(); SYSTEM_POWER_STATUS p; if (GetSystemPowerStatus(&p)) r["battery"] = p.SystemStatusFlag == 1; { Com<INetworkCostManager> c; DWORD cost = 0; if (SUCCEEDED(CoCreateInstance(__uuidof(NetworkListManager), nullptr, CLSCTX_ALL, __uuidof(INetworkCostManager), reinterpret_cast<void**>(c.out()))) && SUCCEEDED(c->GetCost(&cost, nullptr))) r["metered"] = (cost & (NLM_CONNECTION_COST_FIXED | NLM_CONNECTION_COST_VARIABLE | NLM_CONNECTION_COST_OVERDATALIMIT | NLM_CONNECTION_COST_ROAMING)) != 0; }
  fs::path root; if (auto d = host.driveNow()) root = d->first().root(); if (root.empty()) root = known("home"); ULARGE_INTEGER f, t; wchar_t vol[MAX_PATH] = L"C:\\"; GetVolumePathNameW(root.c_str(), vol, MAX_PATH); if (GetDiskFreeSpaceExW(vol, &f, &t, nullptr)) { r["free"] = f.QuadPart; r["total"] = t.QuadPart; r["low"] = f.QuadPart < std::min<uint64_t>(10000000000ull, t.QuadPart / 10); } std::wstring name = vol; while (!name.empty() && name.back() == L'\\') name.pop_back(); r["drive"] = narrow(name); r["encrypted"] = encryption(vol); if (com) CoUninitialize(); at = nowMs(); return last = r;
}
std::vector<std::pair<std::string, fs::path>> rootsKept() {
  std::vector<std::pair<std::string, fs::path>> r; std::wstring s = regRead(HKEY_CURRENT_USER, ROW, L"Roots"), one = regRead(HKEY_CURRENT_USER, ROW, L"Root"); if (s.empty()) { if (!one.empty()) r.emplace_back("", one); return r; } for (size_t i = 0; i <= s.size();) { auto e = std::min(s.find(L'|', i), s.size()); auto x = s.substr(i, e - i); auto k = x.find(L'>'); if (k != std::wstring::npos && k + 1 < x.size()) r.emplace_back(narrow(x.substr(0, k)), x.substr(k + 1)); i = e + 1; } return r;
}
void keepRoots() {
  static std::mutex m; static std::wstring last; auto d = host.driveNow(); if (!d) return; std::wstring all; for (auto& p : d->all()) if (auto r = p->root(); !r.empty()) all += (all.empty() ? L"" : L"|") + wide(p == d->all().front() ? "" : p->vault()) + L">" + r.wstring(); std::lock_guard l(m); if (all == last) return; last = all; regText(HKEY_CURRENT_USER, ROW, L"Root", d->first().root().wstring()); regText(HKEY_CURRENT_USER, ROW, L"Roots", all);
}
Machine machine() {
  Machine m; m.dir = host.data; wchar_t n[256]; DWORD z = 256; m.name = GetComputerNameExW(ComputerNamePhysicalDnsHostname, n, &z) ? narrow({n, z}) : "This computer"; m.can = {{"disk", true}, {"drive", true}, {"radicle", false}, {"host", false}}; m.config = host.pack.about.value("config", json::object()); m.seal = sealHere; m.open = unsealHere; m.facts = facts; m.known = known;
#ifndef __MINGW32__
  static const std::string who = hex(view(sha256(view(textOf(host.data))))).substr(0, 16);
  m.disk = [](const fs::path& r, Drive& of, const Machine& k) { return std::make_unique<WinDisk>(r, who + k.key, k.title, [&of](auto& i, auto& v, uint64_t a, uint64_t n, const Stop* s) { return of.content(i, v, a, n, s); }, [&of](auto& l) { of.touched(l); }); }; m.leave = [](const fs::path& r, const Machine& k) { WinDisk::leave(r, who + k.key); }; m.count = [](const fs::path& r) { Machine::Held h; WinDisk::count(r, h.here, h.online, h.notUp); return h; };
#endif
  // The two small programs for VPN files travel in this one, and lie beside its lists while they are used.
  if (host.pack.has("vpn/material-storage-vpn.exe")) m.vpn = [](const std::string& kind) { std::string name = std::string(kind == "openvpn" ? "material-storage-vpn" : "material-storage-wireguard") + ".exe"; auto to = host.data / "vpn" / name; Bytes b = host.pack.read("vpn/" + name); std::error_code e; bool same = fs::exists(to, e) && fs::file_size(to, e) == b.size(); if (same) try { same = readFile(to) == b; } catch (const std::exception&) { same = false; } if (!same) saveFile(to, view(b)); return to; };
  m.shell = [](const std::string& w, const json& o) -> json { if (w == "open") openPath(fs::path(wide(o.at("path").get<std::string>())), o.value("select", false)); else if (w == "start" && !host.portable) startWithWindows(o.value("on", true)); else if (w == "encryption") ShellExecuteW(nullptr, nullptr, L"ms-settings:deviceencryption", nullptr, nullptr, SW_SHOWNORMAL); return nullptr; };
  m.notice = [](const std::string& k, const json&) { auto d = host.driveNow(); if (!d) return; host.work([d, k] { static std::map<std::string, int64_t> last; static std::mutex m2; { std::lock_guard l(m2); if (nowMs() - last[k] < (k == "vpn" ? 600000 : 60000)) return; last[k] = nowMs(); } json s = d->now().value("settings", json::object()); if (s.value("quietUntil", int64_t(0)) > nowMs() || !s.value("notices", json::object()).value(k == "vpn" ? "stuck" : k, false)) return; if (k == "vpn") notice(host.tell("The VPN is not connected", "VPN 接唔通"), host.tell("Transfers wait, and nothing goes out beside it.", "傳送喺度等，唔會喺旁邊偷偷送出去。"), "#/vpn"); else if (k == "vanished") notice(host.tell("Many files vanished", "好多檔案唔見咗"), host.tell("They are still in your storage. Was that you?", "你個儲存仲有。係咪你刪嘅？"), "#/asks"); else if (k == "two") notice(host.tell("Two devices changed one file", "兩部機改咗同一個檔案"), host.tell("Both are kept. Choose which one has the name.", "兩份都有。揀邊份用返個名。"), "#/asks"); }); };
  return m;
}
}  // namespace ms
