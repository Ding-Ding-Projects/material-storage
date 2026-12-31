// Material Storage's own way through a VPN: OpenVPN's official core, with a small network inside this program in place
// of a network device. Nothing is installed, no administrator is needed, and the rest of the computer isn't touched.
// See ../README.md for what goes in and out.
#include <atomic>
#include <cstdio>
#include <iostream>
#include <thread>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

#include <client/ovpncli.cpp>
#include <openvpn/tun/builder/capture.hpp>
#include <nlohmann/json.hpp>

#include <openssl/rand.h>

#include "net.hpp"
#include "profile.hpp"

using Json = nlohmann::json;
using namespace openvpn;

extern "C" uint32_t msv_random(void) { uint32_t v = 0; if (RAND_bytes((unsigned char *)&v, sizeof v) != 1) std::abort(); return v; }
extern "C" uint32_t sys_now(void) { return uint32_t(std::chrono::duration_cast<std::chrono::milliseconds>(msv::Clock::now().time_since_epoch()).count()); }
extern "C" void msv_broken(const char *what, const char *, int) { std::fprintf(stderr, "stopped: %s\n", what); std::abort(); }

namespace {

/** Takes packets from the VPN's thread to the network's thread and back, many at a time. */
struct Bridge {
  asio::io_context &net; std::function<void(std::vector<pbuf *> &)> arrived;
  std::mutex lock; std::vector<pbuf *> in; std::vector<BufferAllocated> out;
  asio::io_context *vpn = nullptr; const Frame *frame = nullptr; TunClientParent *parent = nullptr; unsigned turn = 0;
  static constexpr size_t MOST = 8192;

  explicit Bridge(asio::io_context &n) : net(n) {}

  bool fromVpn(const BufferAllocated &b) {
    if (b.empty() || b.size() > 0xFFFF) return false;
    pbuf *p = pbuf_alloc(PBUF_RAW, u16_t(b.size()), PBUF_RAM); if (!p) return false; std::memcpy(p->payload, b.c_data(), b.size());
    bool first; { std::lock_guard g(lock); if (in.size() >= MOST) { pbuf_free(p); return false; } first = in.empty(); in.push_back(p); }
    if (first) asio::post(net, [this] { std::vector<pbuf *> v; { std::lock_guard g(lock); v.swap(in); } arrived(v); });
    return true;
  }
  void toVpn(pbuf *p) {
    std::lock_guard g(lock); if (!vpn || out.size() >= MOST) return;
    BufferAllocated b; (*frame)[Frame::READ_TUN].prepare(b); if (b.remaining() < p->tot_len) return;
    pbuf_copy_partial(p, b.write_alloc(p->tot_len), p->tot_len, 0);
    const bool first = out.empty(); out.push_back(std::move(b));
    if (first) asio::post(*vpn, [this, t = turn] { std::vector<BufferAllocated> v; TunClientParent *to; { std::lock_guard g(lock); if (t != turn) return; v.swap(out); to = parent; } if (to) for (auto &x : v) { { std::lock_guard g(lock); if (t != turn) return; } to->tun_recv(x); } });
  }
  void attach(asio::io_context &io, const Frame *f, TunClientParent *p) { std::lock_guard g(lock); vpn = &io; frame = f; parent = p; turn++; out.clear(); }
  void detach() { std::lock_guard g(lock); vpn = nullptr; parent = nullptr; turn++; out.clear(); }
};

struct Way { std::string ip; int bits = 32, mtu = 1500; std::vector<std::string> names; };

/** What stands in place of a network device. */
class Tun : public TunClient {
public:
  Tun(asio::io_context &io, ExternalTun::Config c, TunClientParent &p, Bridge &b, std::function<void(const Way &)> up, std::function<void()> down, std::function<void(int)> mss)
      : io(io), conf(std::move(c)), parent(p), bridge(b), up(std::move(up)), down(std::move(down)), mss(std::move(mss)), state(new TunProp::State()) {}
  ~Tun() override { stop(); }

  void tun_start(const OptionList &opt, TransportClient &way, CryptoDCSettings &) override {
    if (on) return;
    try {
      TunBuilderCapture::Ptr got(new TunBuilderCapture());
      TunProp::configure_builder(got.get(), state.get(), conf.stats.get(), way.server_endpoint_addr(), conf.tun_prop, opt, nullptr, false);
      const auto *a = got->vpn_ipv4(); if (!a) throw std::runtime_error("the server gave no address of version 4");
      Way w; w.ip = a->address; w.bits = a->prefix_length; w.mtu = got->mtu > 0 ? got->mtu : 1500; if (w.mtu < 576 || w.mtu > 9000) w.mtu = 1500; mtu = w.mtu;
      for (const auto &[n, s] : got->dns_options.servers) for (const auto &x : s.addresses) if (x.address.find(':') == std::string::npos) w.names.push_back(x.address);
      on = true; bridge.attach(io, conf.frame.get(), &parent); up(w); parent.tun_connected();
    } catch (const std::exception &e) { stop(); parent.tun_error(Error::TUN_SETUP_FAILED, e.what()); }
  }
  bool tun_send(BufferAllocated &b) override {
    conf.stats->inc_stat(SessionStats::TUN_BYTES_OUT, b.size()); conf.stats->inc_stat(SessionStats::TUN_PACKETS_OUT, 1); return on && bridge.fromVpn(b);
  }
  void stop() override { if (!on) return; on = false; bridge.detach(); down(); }
  void set_disconnect() override {}
  std::string tun_name() const override { return "inside"; }
  std::string vpn_ip4() const override { return state->vpn_ip4_addr.specified() ? state->vpn_ip4_addr.to_string() : ""; }
  std::string vpn_ip6() const override { return ""; }
  int vpn_mtu() const override { return mtu; }
  void adjust_mss(int m) override { mss(m); }
  void apply_push_update(const OptionList &opt, TransportClient &way) override { stop(); CryptoDCSettings c{}; tun_start(opt, way, c); }

private:
  asio::io_context &io; ExternalTun::Config conf; TunClientParent &parent; Bridge &bridge; std::function<void(const Way &)> up; std::function<void()> down; std::function<void(int)> mss;
  TunProp::State::Ptr state; int mtu = 1500; bool on = false;
};

struct TunMaker : TunClientFactory {
  std::function<TunClient *(asio::io_context &, TunClientParent &)> make;
  TunClient::Ptr new_tun_client_obj(asio::io_context &io, TunClientParent &p, TransportClient *) override { return TunClient::Ptr(make(io, p)); }
  bool supports_epoch_data() override { return true; }
};

class Client : public ClientAPI::OpenVPNClient {
public:
  std::function<void(const ClientAPI::Event &, const ClientAPI::ConnectionInfo &)> heard; std::function<void(const Way &)> up; std::function<void()> down; std::function<void(int)> mss; bool talk = false;
  explicit Client(Bridge &b) : bridge(b) {}
  ~Client() override { stop(); }

private:
  TunClientFactory *new_tun_factory(const ExternalTun::Config &c, const OptionList &) override {
    auto *f = new TunMaker; f->make = [this, c](asio::io_context &io, TunClientParent &p) { return new Tun(io, c, p, bridge, up, down, mss); }; return f;
  }
  /** More room for bursts than a system gives by itself. */
  bool socket_protect(openvpn_io::detail::socket_type s, std::string, bool) override { const int n = 2 * 1024 * 1024; for (int o : {SO_RCVBUF, SO_SNDBUF}) (void)::setsockopt(s, SOL_SOCKET, o, (const char *)&n, sizeof n); return true; }
  bool pause_on_connection_timeout() override { return false; }
  void event(const ClientAPI::Event &e) override { heard(e, e.name == "CONNECTED" ? connection_info() : ClientAPI::ConnectionInfo{}); }
  void acc_event(const ClientAPI::AppCustomControlMessageEvent &) override {}
  void log(const ClientAPI::LogInfo &l) override { if (talk) std::fputs(l.text.c_str(), stderr); }
  void external_pki_cert_request(ClientAPI::ExternalPKICertRequest &r) override { r.error = true; }
  void external_pki_sign_request(ClientAPI::ExternalPKISignRequest &r) override { r.error = true; }
  Bridge &bridge;
};

/** What an end of the connection means, in plain words. */
std::pair<const char *, std::string> meaning(const std::string &n) {
  if (n == "AUTH_FAILED" || n == "NEED_CREDS" || n == "SESSION_EXPIRED") return {"auth", "The VPN didn't take the user name or the password."};
  if (n == "DYNAMIC_CHALLENGE") return {"auth", "The VPN asks for a code as well, which can't be answered here."};
  if (n == "CERT_VERIFY_FAIL" || n == "TLS_ALERT_UNKNOWN_CA" || n == "TLS_ALERT_BAD_CERTIFICATE" || n == "TLS_ALERT_CERTIFICATE_REVOKED") return {"tls", "The server couldn't show that it is the one the file names, so nothing was sent to it."};
  if (n == "TLS_ALERT_CERTIFICATE_EXPIRED") return {"tls", "The certificate has run out. A newer file from the VPN's maker can help."};
  if (n.rfind("TLS_", 0) == 0 || n.rfind("SSL_", 0) == 0) return {"tls", "This program and the server have no safe way of locking in common."};
  if (n == "CONNECTION_TIMEOUT" || n == "INACTIVE_TIMEOUT") return {"network", "The VPN's server didn't answer."};
  if (n == "CLIENT_HALT" || n == "TUN_HALT") return {"server", "The VPN's server ended the connection."};
  if (n == "TUN_SETUP_FAILED" || n == "COMPRESS_ERROR") return {"server", "The VPN's server asked for something that can't be done here."};
  if (n == "CLIENT_SETUP") return {"profile", "The connection file can't be used."};
  return {"other", "The VPN connection failed."};
}

/** Words that came from outside: short, plain signs only, and never with a secret in them. */
std::string outside(std::string s, const std::vector<std::string> &secrets) {
  for (const auto &x : secrets) if (!x.empty()) for (size_t i; (i = s.find(x)) != std::string::npos;) s.replace(i, x.size(), "...");
  std::string o; for (unsigned char c : s) { if (o.size() >= 160) break; o += c >= 0x20 && c < 0x7F ? char(c) : ' '; } return o;
}

} // namespace

int main(int argc, char **argv) {
#ifdef _WIN32
  _setmode(_fileno(stdout), _O_BINARY); _setmode(_fileno(stdin), _O_BINARY);
#else
  std::signal(SIGPIPE, SIG_IGN);
#endif
  bool talk = false; for (int i = 1; i < argc; i++) { const std::string a = argv[i]; if (a == "--version") { std::puts(MSV_VERSION); return 0; } if (a == "--log") talk = true; }

  asio::io_context io; auto work = asio::make_work_guard(io);
  std::string state, server, ip; int port = 0; bool over = false; int code = 0; std::vector<std::string> secrets;
  const auto say = [&](const Json &j) { const std::string s = j.dump(-1, ' ', true, Json::error_handler_t::replace) + "\n"; std::fwrite(s.data(), 1, s.size(), stdout); std::fflush(stdout); };
  std::string told;
  const auto tell = [&](const std::string &s, const std::string &why = "", const std::string &c = "", const std::string &detail = "") {
    Json j{{"state", s}, {"why", why}, {"code", c}, {"server", server}, {"ip", s == "connected" ? ip : ""}, {"proxy", port}}; if (!detail.empty()) j["detail"] = detail;
    state = s; if (j.dump(-1, ' ', false, Json::error_handler_t::replace) == told) return; told = j.dump(-1, ' ', false, Json::error_handler_t::replace); say(j);
  };

  // The first line holds the file, the name and the password. They are never written anywhere.
  std::string first; if (!std::getline(std::cin, first)) return 0;
  std::string content; ClientAPI::ProvideCreds creds; std::string token; std::vector<std::string> names; msv::Profile profile;
  try {
    const Json j = Json::parse(first); std::fill(first.begin(), first.end(), 0);
    creds.username = j.value("username", ""); creds.password = j.value("password", ""); token = j.at("token").get<std::string>(); content = j.at("profile").get<std::string>();
    if (j.contains("dns")) { if (j["dns"].is_array()) names = j["dns"].get<std::vector<std::string>>(); else if (j["dns"].is_string()) names = {j["dns"].get<std::string>()}; }
    secrets = {creds.password, creds.username, token};
  } catch (const std::exception &) { tell("failed", "The first line wasn't understood.", "input"); return 2; }
  if (token.size() < 16) { tell("failed", "The word for the proxy is too short.", "input"); return 2; }
  try { profile = msv::readProfile(content); } catch (const msv::ProfileError &e) { tell("failed", e.what(), "profile"); return 1; }
  if (profile.wantsPassword && (creds.username.empty() || creds.password.empty())) { tell("failed", "This VPN needs a user name and a password.", "auth"); return 1; }
  server = profile.remotes == 1 ? profile.first : "";

  msv::Net net(io); Bridge bridge(io); auto client = std::make_unique<Client>(bridge); client->talk = talk;
  bridge.arrived = [&](std::vector<pbuf *> &v) { for (auto *p : v) net.input(p); };
  net.send = [&](pbuf *p) { bridge.toVpn(p); };

  ClientAPI::Config conf; conf.content = profile.text; conf.guiVersion = std::string("MaterialStorage ") + MSV_VERSION; conf.compressionMode = profile.stub ? "asym" : "no"; /* never compressed on the way out */ conf.tlsVersionMinOverride = "tls_1_2";
  conf.enableNonPreferredDCAlgorithms = profile.older; conf.connTimeout = 0; conf.autologinSessions = false; conf.info = false;
  { const auto e = client->eval_config(conf); if (e.error) { tell("failed", "The connection file can't be used.", "profile", outside(e.message, secrets)); return 1; } if (e.externalPki) { tell("failed", "The file needs a key that isn't in it.", "profile"); return 1; } if (e.privateKeyPasswordRequired) { tell("failed", "The key in the file is locked with a password of its own, which isn't used here.", "profile"); return 1; } }
  { const auto e = client->provide_creds(creds); if (e.error) { tell("failed", "The user name or the password can't be used.", "auth"); return 1; } }

  port = net.open(token);
  std::thread vpn; bool ran = false, was = false, stopping = false; std::string lately; asio::steady_timer second(io), limit(io); uint64_t up = ~0ull, down = 0; bool knocked = false;

  const auto finish = [&](int c) { if (over) return; over = true; code = c; second.cancel(); limit.cancel(); net.close(); client->stop(); };
  const auto fail = [&](const std::string &c, const std::string &why, const std::string &detail = "") { if (over || stopping) return; tell("failed", why, c, detail); finish(1); };
  const auto leave = [&] { if (over) return; stopping = true; finish(0); };
  const auto again = [&] { if (over || stopping) return; tell("reconnecting", lately.empty() ? "The connection to the VPN was lost. It is being made again." : lately, "network"); };

  client->up = [&](const Way &w) { asio::post(io, [&, w] { if (!over) net.up(w.ip, w.bits, w.mtu, names.empty() ? w.names : names); }); };
  client->down = [&] { asio::post(io, [&] { net.down(); if (was) again(); }); };
  client->mss = [&](int m) { asio::post(io, [&, m] { net.mss(m); }); };
  client->heard = [&](const ClientAPI::Event &e, const ClientAPI::ConnectionInfo &i) {
    asio::post(io, [&, e, i] {
      if (over || stopping) return;
      if (e.name == "CONNECTED") { limit.cancel(); was = true; lately.clear(); server = i.serverHost + ":" + i.serverPort; ip = i.vpnIp4; tell("connected"); up = ~0ull; return; }
      if (e.fatal) { const auto [c, why] = meaning(e.name); return fail(c, why, outside(e.info, secrets)); }
      if (e.name == "TRANSPORT_ERROR") lately = "The way to the VPN's server is closed just now. It is tried again.";
      if (e.name == "RECONNECTING" || e.name == "CLIENT_RESTART") { if (was) again(); }
    });
  };

  // Once a second: the numbers. And a line that went quiet is noticed without waiting for the server's own time.
  std::function<void()> each = [&] {
    second.expires_after(std::chrono::seconds(1));
    second.async_wait([&](std::error_code e) {
      if (e || over) return;
      if (state == "connected") {
        if (up != net.sent || down != net.got) { up = net.sent; down = net.got; } say({{"up", up}, {"down", down}});
        if (net.silent() < (net.unanswered() ? 5 : 10)) knocked = false; else if (!knocked) knocked = net.knock();
        if (knocked && net.unanswered() >= 12) { knocked = false; lately = "The VPN stopped answering. The connection is being made again."; net.down(); again(); client->reconnect(0); }
      }
      each();
    });
  };

  tell("connecting"); each();
  limit.expires_after(std::chrono::seconds(60)); limit.async_wait([&](std::error_code e) { if (!e && !was) fail("network", "The VPN's server didn't answer within a minute."); });
  vpn = std::thread([&] { const auto r = client->connect(); asio::post(io, [&, r] { ran = true; if (r.error && !over && !stopping) { const auto [c, why] = meaning(r.status.empty() ? "CLIENT_SETUP" : r.status); fail(c, why, outside(r.message, secrets)); } else if (!over) fail("other", "The VPN connection ended."); work.reset(); io.stop(); }); });
  std::thread([&io, leave] { std::string l; while (std::getline(std::cin, l)) { bool stop = false; try { stop = Json::parse(l).value("op", "") == "stop"; } catch (const std::exception &) {} if (stop) break; } asio::post(io, leave); }).detach();
  asio::signal_set signals(io, SIGINT, SIGTERM); signals.async_wait([&](std::error_code e, int) { if (!e) leave(); });

  io.run(); vpn.join(); if (stopping) tell("stopped");
  std::fflush(stdout); std::_Exit(code);
}
