// The small network inside this program: packets of the VPN on one side, a proxy for this computer's own app on the other.
// Everything in here runs on one thread, `io`. Only the two queues are shared with the thread of the VPN.
#pragma once
#include <array>
#include <chrono>
#include <deque>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <set>
#include <string>
#include <vector>

#include <asio.hpp>
extern "C" {
#include "lwip/dns.h"
#include "lwip/init.h"
#include "lwip/ip.h"
#include "lwip/tcp.h"
#include "lwip/timeouts.h"
}

namespace msv {
using asio::ip::tcp;
using Clock = std::chrono::steady_clock;

/** Addresses of this computer, its own network, or nobody: never asked for through the VPN, and never beside it either. */
inline bool isPrivate(uint32_t a) {
  const auto in = [a](uint32_t net, int bits) { return (a >> (32 - bits)) == (net >> (32 - bits)); };
  return in(0x00000000, 8) || in(0x0A000000, 8) || in(0x64400000, 10) || in(0x7F000000, 8) || in(0xA9FE0000, 16) || in(0xAC100000, 12) || in(0xC0A80000, 16) || a >= 0xE0000000;
}

inline std::string base64(const std::string &s) {
  static const char *A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"; std::string o; uint32_t v = 0; int b = 0;
  for (unsigned char c : s) { v = v << 8 | c; b += 8; while (b >= 6) o += A[v >> (b -= 6) & 63]; }
  if (b) o += A[v << (6 - b) & 63];
  while (o.size() % 4) o += '=';
  return o;
}
inline bool same(const std::string &a, const std::string &b) { unsigned d = a.size() != b.size(); for (size_t i = 0; i < b.size(); i++) d |= unsigned(i < a.size() ? a[i] : 0) ^ unsigned(b[i]); return !d; }

class Net {
public:
  /** A packet that wants to leave through the VPN. */
  std::function<void(pbuf *)> send;

  explicit Net(asio::io_context &io) : io(io), door(io), beat(io) {
    static const bool once = (lwip_init(), true); (void)once;
    ip4_addr_t none; ip4_addr_set_zero(&none);
    netif_add(&nif, &none, &none, &none, this, [](netif *n) -> err_t { n->name[0] = 't'; n->name[1] = 'n'; n->mtu = 1500; n->output = &Net::output; return ERR_OK; }, ip_input);
    netif_set_default(&nif);
  }

  /** Opens the proxy, for this computer alone. */
  unsigned short open(const std::string &token) {
    pass = "Basic " + base64("storage:" + token);
    door.open(tcp::v4()); door.bind({asio::ip::address_v4::loopback(), 0}); door.listen();
    accept(); tick(); return door.local_endpoint().port();
  }

  void up(const std::string &ip, int bits, int mtu, const std::vector<std::string> &names) {
    down();
    ip4_addr_t a, m, g; if (!ip4addr_aton(ip.c_str(), &a)) return;
    ip4_addr_set_u32(&m, lwip_htonl(bits <= 0 ? 0 : 0xFFFFFFFFu << (32 - bits))); ip4_addr_set_zero(&g);
    netif_set_addr(&nif, &a, &m, &g); nif.mtu = u16_t(mtu);
    asked = 0; for (const auto &n : names) { ip_addr_t s; if (asked < DNS_MAX_SERVERS && ipaddr_aton(n.c_str(), &s)) dns_setserver(u8_t(asked++), &s); }
    for (int i = asked; i < DNS_MAX_SERVERS; i++) dns_setserver(u8_t(i), nullptr);
    netif_set_link_up(&nif); netif_set_up(&nif); on = true; waiting = {}; heard = Clock::now();
  }
  void mss(int m) { if (m >= 500 && m + 40 < nif.mtu) nif.mtu = u16_t(m + 40); }

  /** The VPN is gone: every connection ends hard, so that nobody takes half a file for a whole one. */
  void down() {
    on = false;
    for (auto &c : std::set<std::shared_ptr<Conn>>(all)) c->cut();
    netif_set_down(&nif); netif_set_link_down(&nif);
  }
  void close() { down(); std::error_code e; door.close(e); beat.cancel(); }
  bool isUp() const { return on; }

  void input(pbuf *p) { got += p->tot_len; heard = Clock::now(); waiting = {}; if (!on || nif.input(p, &nif) != ERR_OK) pbuf_free(p); }

  /** Seconds since anything came through the VPN, while something is under way; and since the first packet that got no answer. */
  long silent() const { return all.empty() && waiting == Clock::time_point{} ? 0 : since(heard); }
  long unanswered() const { return waiting == Clock::time_point{} ? 0 : since(waiting); }
  /** Asks the VPN's own names server for a name that never exists: any answer shows that the way is open. */
  bool knock() { if (!asked) return false; ip_addr_t a; const std::string n = "check-" + std::to_string(msv_random()) + ".invalid"; dns_gethostbyname(n.c_str(), &a, [](const char *, const ip_addr_t *, void *) {}, nullptr); return true; }

  uint64_t sent = 0, got = 0;

private:
  struct Conn : std::enable_shared_from_this<Conn> {
    Net &net; tcp::socket s; asio::steady_timer late; asio::streambuf head{16 * 1024};
    tcp_pcb *pcb = nullptr; bool open = false, dead = false, reading = false, writing = false, inEnd = false, outEnd = false, outSent = false; u16_t port = 0;
    std::vector<char> buf; size_t from = 0, fill = 0; std::deque<pbuf *> in; size_t flying = 0;

    Conn(Net &n, tcp::socket s) : net(n), s(std::move(s)), late(n.io) {}
    ~Conn() { for (auto *p : in) pbuf_free(p); }

    void start() {
      std::error_code e; s.set_option(tcp::no_delay(true), e); wait(30, "408 Request Timeout", "No question came.");
      asio::async_read_until(s, head, "\r\n\r\n", [me = shared_from_this()](std::error_code e, size_t n) { if (me->dead) return; if (e) return me->cut(); me->asked(n); });
    }
    void wait(int seconds, const char *status, const char *why) { late.expires_after(std::chrono::seconds(seconds)); late.async_wait([me = shared_from_this(), status, why](std::error_code e) { if (!e && !me->open && !me->dead) me->no(status, why); }); }

    void no(const std::string &status, const std::string &why, const std::string &more = "") {
      if (dead) return; dropPcb();
      auto text = std::make_shared<std::string>("HTTP/1.1 " + status + "\r\nContent-Type: text/plain\r\nContent-Length: " + std::to_string(why.size()) + "\r\n" + more + "Connection: close\r\n\r\n" + why);
      asio::async_write(s, asio::buffer(*text), [me = shared_from_this(), text](std::error_code, size_t) { std::error_code e; me->s.shutdown(tcp::socket::shutdown_send, e); me->end(false); });
    }

    void asked(size_t n) {
      const std::string all(asio::buffers_begin(head.data()), asio::buffers_begin(head.data()) + long(n)); head.consume(n);
      std::string right, line = all.substr(0, all.find("\r\n"));
      for (size_t at = all.find("\r\n") + 2; at < all.size();) {
        const size_t to = all.find("\r\n", at); const std::string h = all.substr(at, to - at); at = to + 2; const size_t c = h.find(':'); if (c == std::string::npos) continue;
        std::string k = h.substr(0, c); for (char &x : k) x = char(std::tolower((unsigned char)x));
        if (k == "proxy-authorization") { right = h.substr(c + 1); right.erase(0, right.find_first_not_of(' ')); while (!right.empty() && right.back() == ' ') right.pop_back(); }
      }
      if (!same(right, net.pass)) return no("407 Proxy Authentication Required", "This proxy belongs to Material Storage.", "Proxy-Authenticate: Basic realm=\"Material Storage\"\r\n");
      if (line.rfind("CONNECT ", 0) != 0) return no("405 Method Not Allowed", "Only CONNECT works here.");
      std::string to = line.substr(8, line.find(' ', 8) - 8); const size_t c = to.rfind(':'); if (c == std::string::npos || c + 1 >= to.size() || to.size() - c > 6 || to.find_first_not_of("0123456789", c + 1) != std::string::npos) return no("400 Bad Request", "The address can't be read.");
      const int p = std::stoi(to.substr(c + 1)); to.resize(c); if (p < 1 || p > 65535 || to.empty() || to.size() > 253) return no("400 Bad Request", "The address can't be read.");
      if (to[0] == '[') return no("502 Bad Gateway", "Addresses of version 6 don't go through this VPN.");
      if (!net.on) return no("503 Service Unavailable", "The VPN isn't connected, so nothing is sent.");
      port = u16_t(p);
      { const size_t rest = head.size(); buf.resize(64 * 1024); if (rest) { asio::buffer_copy(asio::buffer(buf), head.data()); head.consume(rest); fill = rest; } }
      ip_addr_t a; wait(30, "504 Gateway Timeout", "The other side didn't answer.");
      if (!net.asked && !ipaddr_aton(to.c_str(), &a)) return no("502 Bad Gateway", "The VPN named no server for looking up names.");
      auto *keep = new std::weak_ptr<Conn>(shared_from_this());
      const err_t e = dns_gethostbyname(to.c_str(), &a, [](const char *, const ip_addr_t *found, void *arg) {
        std::unique_ptr<std::weak_ptr<Conn>> w((std::weak_ptr<Conn> *)arg); auto me = w->lock(); if (!me || me->dead) return;
        const bool ok = found; const uint32_t at = ok ? lwip_ntohl(ip4_addr_get_u32(ip_2_ip4(found))) : 0;
        asio::post(me->net.io, [me, ok, at] { if (ok) me->go(at); else me->no("502 Bad Gateway", "The name wasn't found through the VPN."); });
      }, keep);
      if (e != ERR_INPROGRESS) delete keep;
      if (e == ERR_OK) go(lwip_ntohl(ip4_addr_get_u32(ip_2_ip4(&a)))); else if (e != ERR_INPROGRESS) no("502 Bad Gateway", "The name can't be looked up.");
    }

    void go(uint32_t at) {
      if (dead) return; if (!net.on) return no("503 Service Unavailable", "The VPN isn't connected, so nothing is sent.");
      if (isPrivate(at)) return no("403 Forbidden", "This address belongs to a private network and isn't reached from here.");
      pcb = tcp_new(); if (!pcb) return no("503 Service Unavailable", "Out of memory.");
      tcp_arg(pcb, this); tcp_nagle_disable(pcb);
      tcp_err(pcb, [](void *a, err_t e) { auto me = ((Conn *)a)->shared_from_this(); me->pcb = nullptr; if (e == ERR_CLSD && me->inEnd) return asio::post(me->net.io, [me] { me->outSent = true; me->toApp(); }); asio::post(me->net.io, [me] { if (me->open || me->dead) me->cut(); else me->no("502 Bad Gateway", "The other side refused the connection."); }); });
      tcp_recv(pcb, [](void *a, tcp_pcb *, pbuf *p, err_t) -> err_t { auto *me = (Conn *)a; if (p) { me->in.push_back(p); } else me->inEnd = true; if (!me->writing) { me->writing = true; asio::post(me->net.io, [k = me->shared_from_this()] { k->writing = false; k->toApp(); }); } return ERR_OK; });
      tcp_sent(pcb, [](void *a, tcp_pcb *, u16_t) -> err_t { ((Conn *)a)->fromApp(); return ERR_OK; });
      ip_addr_t ip; ip_addr_set_ip4_u32(&ip, lwip_htonl(at));
      if (tcp_connect(pcb, &ip, port, [](void *a, tcp_pcb *, err_t) -> err_t { asio::post(((Conn *)a)->net.io, [me = ((Conn *)a)->shared_from_this()] { me->ready(); }); return ERR_OK; }) != ERR_OK) { dropPcb(); no("502 Bad Gateway", "The connection couldn't be started."); }
    }

    void ready() {
      if (dead || !pcb || open) return; open = true; late.cancel(); writing = true;
      static const std::string OK = "HTTP/1.1 200 Connection established\r\n\r\n";
      asio::async_write(s, asio::buffer(OK), [me = shared_from_this()](std::error_code e, size_t) { me->writing = false; if (me->dead) return; if (e) return me->cut(); me->toApp(); });
      fromApp();
    }

    /** From this computer into the VPN, never more than the other side takes. Also called by lwIP, so nothing is ended in here. */
    void fromApp() {
      if (dead || !pcb || !open) return;
      while (from < fill) {
        const size_t room = std::min<size_t>({fill - from, size_t(tcp_sndbuf(pcb)), size_t(0xFFFF)}); if (!room) break;
        if (tcp_write(pcb, buf.data() + from, u16_t(room), TCP_WRITE_FLAG_COPY) != ERR_OK) break; from += room;
      }
      tcp_output(pcb);
      if (from < fill || reading) return;
      if (outEnd) { if (!outSent && tcp_shutdown(pcb, 0, 1) == ERR_OK) { outSent = true; asio::post(net.io, [me = shared_from_this()] { me->maybeDone(); }); } return; }
      if (tcp_sndbuf(pcb) < 32 * 1024) return;
      reading = true; from = fill = 0;
      s.async_read_some(asio::buffer(buf), [me = shared_from_this()](std::error_code e, size_t n) {
        me->reading = false; if (me->dead) return;
        if (e == asio::error::eof) me->outEnd = true; else if (e) return me->cut(); else me->fill = n;
        me->fromApp();
      });
    }

    /** From the VPN to this computer. Room is given back to the other side only for what was really taken. */
    void toApp() {
      if (dead || writing || !open) return;
      if (in.empty()) { if (inEnd) { std::error_code e; s.shutdown(tcp::socket::shutdown_send, e); maybeDone(); } return; }
      std::vector<asio::const_buffer> v; size_t n = 0; flying = 0;
      for (auto *p : in) { if (flying >= 128) break; for (auto *q = p; q; q = q->next) v.emplace_back(q->payload, q->len); n += p->tot_len; flying++; }
      writing = true;
      asio::async_write(s, v, [me = shared_from_this(), n](std::error_code e, size_t) {
        me->writing = false; for (; me->flying; me->flying--) { pbuf_free(me->in.front()); me->in.pop_front(); }
        if (me->dead) return; if (e) return me->cut();
        if (me->pcb) for (size_t left = n; left;) { const auto m = u16_t(std::min<size_t>(left, 0xFFFF)); tcp_recved(me->pcb, m); left -= m; }
        me->toApp();
      });
    }

    void maybeDone() { if (!dead && inEnd && outSent && in.empty()) end(true); }
    void dropPcb() { if (!pcb) return; auto *p = pcb; pcb = nullptr; tcp_arg(p, nullptr); tcp_err(p, nullptr); tcp_recv(p, nullptr); tcp_sent(p, nullptr); tcp_abort(p); }
    void end(bool well) {
      if (dead) return; dead = true; late.cancel();
      if (well && pcb) { auto *p = pcb; pcb = nullptr; tcp_arg(p, nullptr); tcp_err(p, nullptr); tcp_recv(p, nullptr); tcp_sent(p, nullptr); if (tcp_close(p) != ERR_OK) tcp_abort(p); } else dropPcb();
      std::error_code e; s.close(e); net.all.erase(shared_from_this());
    }
    void cut() { if (dead) return; std::error_code e; s.set_option(asio::socket_base::linger(true, 0), e); end(false); }
  };

  static long since(Clock::time_point t) { return long(std::chrono::duration_cast<std::chrono::seconds>(Clock::now() - t).count()); }
  static err_t output(netif *n, pbuf *p, const ip4_addr_t *) {
    auto *me = (Net *)n->state; if (!me->on) return ERR_IF;
    me->sent += p->tot_len; if (me->waiting == Clock::time_point{}) me->waiting = Clock::now();
    me->send(p); return ERR_OK;
  }
  void accept() {
    door.async_accept([this](std::error_code e, tcp::socket s) {
      if (e == asio::error::operation_aborted || !door.is_open()) return;
      if (!e && all.size() < 512) { auto c = std::make_shared<Conn>(*this, std::move(s)); all.insert(c); if (all.size() == 1) tick(); c->start(); }
      accept();
    });
  }
  void tick() {
    beat.expires_after(std::chrono::milliseconds(all.empty() ? 500 : 25));
    beat.async_wait([this](std::error_code e) { if (e) return; sys_check_timeouts(); tick(); });
  }

  asio::io_context &io; tcp::acceptor door; asio::steady_timer beat; netif nif{}; bool on = false; int asked = 0; std::string pass;
  std::set<std::shared_ptr<Conn>> all; Clock::time_point waiting{}, heard{};
};
} // namespace msv
