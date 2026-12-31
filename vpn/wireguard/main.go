// The way through a VPN with a WireGuard file. It speaks exactly like the OpenVPN program beside it (see ../README.md):
// one line of JSON in, lines of JSON out, and a proxy on this computer for the app alone.
// WireGuard itself is the official wireguard-go, and the network inside this program is gVisor's. No device, no administrator.
package main

import (
	"bufio"
	"context"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun/netstack"
)

var version = "dev"

// How long the first try may take.
var patience = 45 * time.Second

type state struct {
	State  string `json:"state"`
	Why    string `json:"why"`
	Code   string `json:"code"`
	Server string `json:"server"`
	IP     string `json:"ip"`
	Proxy  int    `json:"proxy"`
}

type teller struct {
	sync.Mutex
	out  io.Writer
	last state
}

func (t *teller) say(v any) {
	b, _ := json.Marshal(v)
	t.Lock()
	defer t.Unlock()
	_, _ = t.out.Write(append(b, '\n'))
}
func (t *teller) now(name, code, why string) {
	t.Lock()
	t.last.State, t.last.Code, t.last.Why = name, code, why
	s := t.last
	t.Unlock()
	t.say(s)
}

type input struct {
	Profile, Token string
	DNS            []string
}

func main() {
	if len(os.Args) > 1 && os.Args[1] == "--version" {
		fmt.Println(version)
		return
	}
	os.Exit(run(os.Stdin, os.Stdout))
}

func run(in io.Reader, out io.Writer) int {
	t := &teller{out: out}
	r := bufio.NewReaderSize(in, 1<<20)
	line, err := r.ReadBytes('\n')
	var i input
	if (err != nil && len(line) == 0) || json.Unmarshal(line, &i) != nil {
		t.now("failed", "input", "The first line couldn't be read.")
		return 1
	}
	if len(i.Token) < 16 {
		t.now("failed", "input", "The token is too short.")
		return 1
	}
	p, err := readProfile(i.Profile)
	if err != nil {
		t.now("failed", "profile", err.Error())
		return 1
	}
	if len(i.DNS) > 0 {
		p.dns = nil
		for _, s := range i.DNS {
			if a, e := netip.ParseAddr(s); e == nil {
				p.dns = append(p.dns, a)
			}
		}
	}
	if len(p.dns) == 0 {
		t.now("failed", "profile", "The file names no DNS server, so no name could be looked up behind the VPN.")
		return 1
	}
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	go func() { // It ends when it is told to, and when the app that started it is gone.
		defer stop()
		for {
			l, e := r.ReadBytes('\n')
			var o struct{ Op string }
			if json.Unmarshal(l, &o) == nil && o.Op == "stop" {
				return
			}
			if e != nil {
				return
			}
		}
	}()
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.now("failed", "other", "No port of this computer could be opened for the app.")
		return 1
	}
	defer ln.Close()
	t.last.Proxy, t.last.Server, t.last.IP = ln.Addr().(*net.TCPAddr).Port, p.endpoint, p.addresses[0].String()

	dev, network, err := netstack.CreateNetTUN(p.addresses, p.dns, p.mtu)
	if err != nil {
		t.now("failed", "other", "The network inside the app couldn't be made.")
		return 1
	}
	// Plain sockets on every system: the faster kind for Windows stopped hearing once a server had been away.
	wg := device.NewDevice(dev, conn.NewStdNetBind(), device.NewLogger(device.LogLevelSilent, ""))
	defer wg.Close()
	px := &proxy{token: i.Token, net: network, open: map[net.Conn]struct{}{}, v6: p.v6}
	srv := &http.Server{Handler: px, ReadHeaderTimeout: 20 * time.Second}
	go func() { _ = srv.Serve(ln) }()
	defer func() { px.off(); _ = srv.Close() }()

	t.now("connecting", "", "")
	ready := false
	set := func() error { // The server's name is looked up again at each try: it may have moved.
		at, e := net.DefaultResolver.LookupNetIP(ctx, "ip", p.host)
		if e != nil || len(at) == 0 {
			return errors.New("name")
		}
		pick := at[0].Unmap()
		for _, a := range at {
			if a.Unmap().Is4() {
				pick = a.Unmap()
				break
			}
		}
		return wg.IpcSet(p.uapi(netip.AddrPortFrom(pick, p.port)))
	}
	probe := func() { // A look-up behind the VPN: its answer shows that the way is open.
		c, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		_, _ = network.LookupContextHost(c, "one.one.one.one")
	}
	begun, heard := time.Now(), time.Now()
	var asked, waiting time.Time // when it last asked, and since when no answer came
	var rx, tx uint64
	tick := time.NewTicker(250 * time.Millisecond)
	defer tick.Stop()
	told := time.Now()
	for {
		select {
		case <-ctx.Done():
			px.off()
			t.now("stopped", "", "")
			return 0
		case <-tick.C:
		}
		now := time.Now()
		if !ready {
			if e := set(); e != nil {
				if ctx.Err() != nil {
					continue
				}
				if now.Sub(begun) > patience {
					t.now("failed", "network", "The VPN server's name couldn't be found.")
					return 1
				}
				time.Sleep(time.Second)
				continue
			}
			// A socket whose messages came back unheard can stop listening on Windows, so each new try gets a new one.
			_ = wg.Down()
			if e := wg.Up(); e != nil {
				t.now("failed", "network", "This computer gave no port for the VPN.")
				return 1
			}
			ready = true
		}
		nrx, ntx, hand := counters(wg)
		if nrx > rx {
			heard, waiting = now, time.Time{}
		}
		sent := ntx > tx
		rx, tx = nrx, ntx
		up := px.on.Load()
		switch {
		case !up && hand && nrx > 0 && now.Sub(heard) < time.Second:
			px.on.Store(true)
			t.now("connected", "", "")
		case up && !waiting.IsZero() && now.Sub(waiting) > 10*time.Second:
			px.off()
			ready, begun, waiting = false, now, time.Time{}
			t.now("reconnecting", "network", "The VPN stopped answering. Waiting transfers go on once it is back.")
		case !up && t.last.State == "connecting" && now.Sub(begun) > patience:
			t.now("failed", "network", "The VPN didn't answer. The file may be too old, or this network blocks WireGuard.")
			return 1
		case !up && t.last.State == "reconnecting" && now.Sub(begun) > 20*time.Second:
			ready, begun = false, now // looks the server's name up again
		}
		// Something went out and nothing came back, or it was quiet for long: ask, and count from there.
		quiet := 25 * time.Second
		if !px.on.Load() {
			quiet = 0
		} else if sent || px.busy() {
			quiet = 3 * time.Second
		}
		if now.Sub(heard) > quiet && now.Sub(asked) > 2*time.Second {
			asked = now
			if waiting.IsZero() {
				waiting = now
			}
			go probe()
		}
		if px.on.Load() && now.Sub(told) >= time.Second {
			told = now
			t.say(map[string]uint64{"up": tx, "down": rx})
		}
	}
}

func counters(wg *device.Device) (rx, tx uint64, hand bool) {
	s, err := wg.IpcGet()
	if err != nil {
		return
	}
	for _, l := range strings.Split(s, "\n") {
		k, v, _ := strings.Cut(l, "=")
		n, _ := strconv.ParseUint(v, 10, 64)
		switch k {
		case "rx_bytes":
			rx = n
		case "tx_bytes":
			tx = n
		case "last_handshake_time_sec":
			hand = n > 0
		}
	}
	return
}

type proxy struct {
	token string
	net   *netstack.Net
	v6    bool
	on    atomic.Bool
	mu    sync.Mutex
	open  map[net.Conn]struct{}
}

// off cuts whatever is under way, so that nothing waits on a way that is gone.
func (p *proxy) off() {
	p.on.Store(false)
	p.mu.Lock()
	defer p.mu.Unlock()
	for c := range p.open {
		_ = c.Close()
	}
	clear(p.open)
}
func (p *proxy) keep(c net.Conn) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.on.Load() {
		return false
	}
	p.open[c] = struct{}{}
	return true
}
func (p *proxy) busy() bool      { p.mu.Lock(); defer p.mu.Unlock(); return len(p.open) > 0 }
func (p *proxy) drop(c net.Conn) { _ = c.Close(); p.mu.Lock(); delete(p.open, c); p.mu.Unlock() }

func inner(a netip.Addr) bool {
	a = a.Unmap()
	return !a.IsGlobalUnicast() || a.IsPrivate() || a.IsLoopback() || netip.MustParsePrefix("100.64.0.0/10").Contains(a) || netip.MustParsePrefix("169.254.0.0/16").Contains(a) || netip.MustParsePrefix("0.0.0.0/8").Contains(a)
}

func (p *proxy) ServeHTTP(w http.ResponseWriter, q *http.Request) {
	no := func(code int, why string) { w.Header().Set("Connection", "close"); http.Error(w, why, code) }
	want := "Basic " + base64.StdEncoding.EncodeToString([]byte("storage:"+p.token))
	if subtle.ConstantTimeCompare([]byte(q.Header.Get("Proxy-Authorization")), []byte(want)) != 1 {
		w.Header().Set("Proxy-Authenticate", `Basic realm="storage"`)
		no(http.StatusProxyAuthRequired, "The token is wrong.")
		return
	}
	if q.Method != http.MethodConnect {
		no(http.StatusMethodNotAllowed, "Only CONNECT is known here.")
		return
	}
	if !p.on.Load() {
		no(http.StatusServiceUnavailable, "The VPN isn't connected.")
		return
	}
	host, port, err := net.SplitHostPort(q.Host)
	n, e2 := strconv.ParseUint(port, 10, 16)
	if err != nil || e2 != nil || n == 0 {
		no(http.StatusBadRequest, "That address can't be read.")
		return
	}
	ctx, cancel := context.WithTimeout(q.Context(), 20*time.Second)
	defer cancel()
	var at []netip.Addr
	if a, e := netip.ParseAddr(host); e == nil {
		at = []netip.Addr{a}
	} else {
		names, e := p.net.LookupContextHost(ctx, host)
		if e != nil {
			no(http.StatusBadGateway, "The name wasn't found behind the VPN.")
			return
		}
		for _, s := range names {
			if a, e := netip.ParseAddr(s); e == nil && (a.Is4() || p.v6) {
				at = append(at, a)
			}
		}
	}
	var far net.Conn
	refused := false
	for _, a := range at {
		if inner(a) {
			refused = true
			continue
		}
		c, cancel := context.WithTimeout(ctx, 8*time.Second)
		far, err = p.net.DialContextTCPAddrPort(c, netip.AddrPortFrom(a, uint16(n)))
		cancel()
		if err == nil {
			break
		}
		far = nil
	}
	if far == nil {
		if refused {
			no(http.StatusForbidden, "This address belongs to a private network and isn't reached from here.")
		} else if ctx.Err() != nil || errors.Is(err, context.DeadlineExceeded) {
			no(http.StatusGatewayTimeout, "No answer.")
		} else {
			no(http.StatusBadGateway, "It couldn't be reached.")
		}
		return
	}
	if !p.keep(far) {
		_ = far.Close()
		no(http.StatusServiceUnavailable, "The VPN isn't connected.")
		return
	}
	defer p.drop(far)
	near, buf, err := http.NewResponseController(w).Hijack()
	if err != nil {
		return
	}
	if !p.keep(near) {
		_ = near.Close()
		return
	}
	defer p.drop(near)
	if _, err = near.Write([]byte("HTTP/1.1 200 Connection established\r\n\r\n")); err != nil {
		return
	}
	done := make(chan struct{})
	go func() {
		_, _ = io.CopyBuffer(struct{ io.Writer }{far}, buf.Reader, make([]byte, 128<<10))
		if c, ok := far.(interface{ CloseWrite() error }); ok {
			_ = c.CloseWrite()
		}
		close(done)
	}()
	_, _ = io.CopyBuffer(struct{ io.Writer }{near}, far, make([]byte, 128<<10))
	if c, ok := near.(*net.TCPConn); ok {
		_ = c.CloseWrite()
	}
	select {
	case <-done:
	case <-time.After(30 * time.Second):
	}
}
