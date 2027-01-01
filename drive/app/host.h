// The program around the drive: one instance, the icon beside the clock, windows that exist only while they are open.
#pragma once
#include "many.h"
#include "wording.h"
#include <windows.h>
#include <deque>
#include <filesystem>
#include <thread>

namespace ms {
namespace fs = std::filesystem;
std::wstring wide(std::string_view s); std::string narrow(std::wstring_view s); std::string windowsSays(DWORD code);
constexpr const wchar_t* APP = L"Material Storage Drive"; constexpr const wchar_t* ROW = L"Software\\Material Storage Drive";

/// What travels inside the program: the screens, the menu and what this copy is. It is stuck to the end of the exe.
class Pack {
 public:
  void open(const fs::path& exe); bool has(const std::string& name) const { return at_.count(name); } Bytes read(const std::string& name) const; void put(const std::string& name, const fs::path& to) const; json about = json::object();
 private:
  struct Piece { uint64_t from, stored, size; }; fs::path file_; std::map<std::string, Piece> at_;
};

/// A counted pointer of Windows.
template <class T> struct Com { T* p = nullptr; Com() = default; Com(T* x) : p(x) {} Com(const Com& o) : p(o.p) { if (p) p->AddRef(); } Com(Com&& o) noexcept : p(o.p) { o.p = nullptr; } ~Com() { if (p) p->Release(); } Com& operator=(Com o) { std::swap(p, o.p); return *this; } T* operator->() const { return p; } explicit operator bool() const { return p; } T** out() { if (p) { p->Release(); p = nullptr; } return &p; } template <class U> Com<U> as() const { Com<U> o; if (p) p->QueryInterface(__uuidof(U), reinterpret_cast<void**>(&o.p)); return o; } };
struct Text { LPWSTR p = nullptr; ~Text() { CoTaskMemFree(p); } operator std::string() const { return p ? narrow(p) : ""; } };

struct Host {
  Pack pack; fs::path exe, data; bool portable = false, installed = false, quitting = false; std::string version = "0.0.0"; HWND h = nullptr; json words{{"language", "en"}, {"autoUpdate", true}, {"own", nullptr}}, first;
  std::shared_ptr<Drives> drive() { std::unique_lock l(m_); ready_.wait_for(l, std::chrono::seconds(60), [&] { return drive_ || quitting; }); if (!drive_) throw Fault("busy", "The drive is still starting.", true); return drive_; }
  std::shared_ptr<Drives> driveNow() { std::lock_guard l(m_); return drive_; } void drive(std::shared_ptr<Drives> d) { { std::lock_guard l(m_); drive_ = std::move(d); } ready_.notify_all(); }
  void ui(std::function<void()> f) { { std::lock_guard l(q_); jobs_.push_back(std::move(f)); } PostMessageW(h, WM_APP + 1, 0, 0); } void runUi() { for (;;) { std::function<void()> f; { std::lock_guard l(q_); if (jobs_.empty()) return; f = std::move(jobs_.front()); jobs_.pop_front(); } f(); } }
  void work(std::function<void()> f); void endWork();  // on another thread
  std::string say(const char* en, const char* yue) const { return words.value("language", "en") == "yue" ? yue : en; }
  /// The same for what Windows shows by itself, in the person's own words. A page puts those into what it gets on its own.
  std::string tell(const char* en, const char* yue) { return words.value("language", "en") == "yue" ? yue : own(en); }
  std::string own(std::string_view en) { std::lock_guard l(o_); return wording_(en); } void wording() { std::lock_guard l(o_); wording_ = Wording(words.value("own", json())); } void remember();
  /// What the icon beside the clock says now.
  void tip(const std::string& s) { std::lock_guard l(o_); tip_ = s; } std::string tip() { std::lock_guard l(o_); return tip_; }
 private:
  std::mutex o_; Wording wording_; std::string tip_;
  std::mutex m_, q_; std::condition_variable ready_; std::shared_ptr<Drives> drive_; std::deque<std::function<void()>> jobs_; std::mutex w_; std::condition_variable some_; std::deque<std::function<void()>> todo_; std::vector<std::thread> hands_; size_t idle_ = 0;
};
extern Host host;

// window.cpp
void showWindow(const std::string& hash = ""); void showSmall(POINT at); void showSetup(bool leaving); void tellWindows(const std::string& name, const json& value); void closeWindows(); bool anyWindow(); json hostCall(const std::string& what, const json& o, const std::vector<std::string>& files, HWND from);
// tray.cpp
void trayOpen(); bool trayIn(); void trayClose(); void trayLook(); LRESULT trayMessage(WPARAM w, LPARAM l); void notice(const std::string& title, const std::string& body, const std::string& hash);
// machine.cpp
/// The folders of all drives as the registry keeps them for Explorer and for the day it is taken off: id>path|id>path. Neither sign can be in a path.
std::vector<std::pair<std::string, fs::path>> rootsKept(); void keepRoots();
Machine machine(); json facts(); fs::path known(const std::string& name); void startWithWindows(bool on); bool startsWithWindows(); void openPath(const fs::path& p, bool select); void openWeb(const std::string& url); fs::path pickFolder(HWND w); Bytes sealHere(View v); Bytes unsealHere(View v); void clipboard(const std::string& text); bool regText(HKEY k, const std::wstring& path, const wchar_t* name, const std::wstring& v); std::wstring regRead(HKEY k, const std::wstring& path, const wchar_t* name);
// setup.cpp
fs::path homeOfApp(); void install(const json& how, const std::function<void(double, const std::string&)>& step); void stopInstall(); void uninstall(); bool menuOn(); std::string menuWhere(); std::string menuSwitch(bool on); json menuNow(); json menuAsk(HWND w); void menuBack(); int menuHere(); void openInstalled(); json updateStatus(); json updateDownload(const std::string& tag); bool updateRestart(); void updateLook(); DWORD build();
}  // namespace ms
