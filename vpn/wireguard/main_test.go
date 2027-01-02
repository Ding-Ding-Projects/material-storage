package main

import (
	"bufio"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/crypto/curve25519"
	"golang.org/x/net/dns/dnsmessage"
	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
	"golang.zx2c4.com/wireguard/tun/netstack"
)

// A made-up server: WireGuard, a name server and a web server, all inside this test. No real VPN service is asked.
type server struct {
	dev           *device.Device
	net           *netstack.Net
	port          int
	private, pub  string
	client, psk   string
	clientPrivate string
	mu            sync.Mutex
	names         []string
}

func pair() (string, string) {
	k := make([]byte, 32)
	_, _ = rand.Read(k)
	k[0] &= 248
	k[31] = k[31]&127 | 64
	p, _ := curve25519.X25519(k, curve25519.Basepoint)
	return base64.StdEncoding.EncodeToString(k), base64.StdEncoding.EncodeToString(p)
}
func hexed(s string) string { h, _ := key(s); return h }

func (s *server) start(t *testing.T) {
	t.Helper()
	// The network inside tells the device to come up at the same moment as this test does. When the two meet, the device can lose
	// its port and take any other, where nobody looks for it. So this looks whether the port is really taken, and begins anew if not.
	var n *netstack.Net
	for i := 0; ; i++ {
		dev, in, err := netstack.CreateNetTUN([]netip.Addr{netip.MustParseAddr("198.51.100.1")}, nil, 1420)
		if err != nil {
			t.Fatal(err)
		}
		n, s.net = in, in
		s.dev = device.NewDevice(dev, conn.NewStdNetBind(), device.NewLogger(device.LogLevelSilent, ""))
		err = s.dev.IpcSet(fmt.Sprintf("private_key=%s\nlisten_port=%d\npublic_key=%s\npreshared_key=%s\nallowed_ip=198.51.100.7/32\n", hexed(s.private), s.port, hexed(s.client), hexed(s.psk)))
		if err == nil {
			err = s.dev.Up()
		}
		if err == nil {
			c, busy := net.ListenPacket("udp4", fmt.Sprintf(":%d", s.port))
			if busy != nil {
				break
			}
			_ = c.Close()
			err = errors.New("the server came up at another port")
		}
		s.dev.Close()
		if i == 20 {
			t.Fatal(err)
		}
		time.Sleep(20 * time.Millisecond)
	}
	u, err := n.ListenUDPAddrPort(netip.MustParseAddrPort("198.51.100.1:53"))
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		b := make([]byte, 1500)
		for {
			k, from, e := u.ReadFrom(b)
			if e != nil {
				return
			}
			var m dnsmessage.Message
			if m.Unpack(b[:k]) != nil || len(m.Questions) == 0 {
				continue
			}
			q := m.Questions[0]
			s.mu.Lock()
			s.names = append(s.names, q.Name.String())
			s.mu.Unlock()
			m.Response, m.RecursionAvailable, m.Additionals = true, true, nil
			if q.Type == dnsmessage.TypeA {
				m.Answers = []dnsmessage.Resource{{Header: dnsmessage.ResourceHeader{Name: q.Name, Type: q.Type, Class: q.Class, TTL: 5}, Body: &dnsmessage.AResource{A: [4]byte{198, 51, 100, 1}}}}
			}
			o, _ := m.Pack()
			_, _ = u.WriteTo(o, from)
		}
	}()
	l, err := n.ListenTCPAddrPort(netip.MustParseAddrPort("198.51.100.1:80"))
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		_ = http.Serve(l, http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
			if q.Method == "POST" {
				h := sha256.New()
				k, _ := io.Copy(h, q.Body)
				fmt.Fprintf(w, "%d %x", k, h.Sum(nil))
				return
			}
			var mb int
			_, _ = fmt.Sscanf(q.URL.Query().Get("mb"), "%d", &mb)
			for range mb {
				if _, e := w.Write(piece); e != nil {
					return
				}
			}
			if mb == 0 {
				fmt.Fprint(w, "hello")
			}
		}))
	}()
}

var piece = func() []byte { b := make([]byte, 1<<20); _, _ = rand.Read(b); return b }()

func sum(mb int) string {
	h := sha256.New()
	for range mb {
		h.Write(piece)
	}
	return hex.EncodeToString(h.Sum(nil))
}

// free finds a port below the ones that a system gives to whoever asks for any: a server that is away for a while has to get
// its own port again, and another program that got it meanwhile would keep it.
func free(t *testing.T) int {
	b := make([]byte, 2)
	for i := 0; i < 200; i++ {
		_, _ = rand.Read(b)
		port := 20000 + (int(b[0])<<8|int(b[1]))%12000
		c, err := net.ListenPacket("udp4", fmt.Sprintf(":%d", port))
		if err == nil {
			_ = c.Close()
			return port
		}
	}
	t.Fatal("no free port")
	return 0
}
func newServer(t *testing.T) *server {
	s := &server{port: free(t)}
	s.private, s.pub = pair()
	s.clientPrivate, s.client = pair()
	s.psk, _ = pair()
	s.start(t)
	t.Cleanup(func() { s.dev.Close() })
	return s
}
func (s *server) file() string {
	at := os.Getenv("ENDPOINT")
	if at == "" {
		at = "127.0.0.1"
	}
	return fmt.Sprintf("\ufeff[Interface]\r\nPrivateKey = %s\r\nAddress = 198.51.100.7/32\r\nDNS = 198.51.100.1\r\n\r\n# a remark\r\n[Peer]\r\nPublicKey = %s\r\nPresharedKey = %s\r\nAllowedIPs = 0.0.0.0/0, ::/0\r\nEndpoint = %s:%d\r\nPersistentKeepalive = 25\r\n", s.clientPrivate, s.pub, s.psk, at, s.port)
}

type client struct {
	in    io.WriteCloser
	mu    sync.Mutex
	all   strings.Builder
	last  state
	bytes map[string]uint64
	ended chan int
	token string
}

func open(t *testing.T, profile string) *client {
	c := &client{ended: make(chan int, 1), token: "made-up-token-made-up-token"}
	line, _ := json.Marshal(map[string]string{"profile": profile, "token": c.token})
	var out io.ReadCloser
	if p := os.Getenv("PROGRAM"); p != "" { // the built program itself
		x := exec.Command(p)
		c.in, _ = x.StdinPipe()
		out, _ = x.StdoutPipe()
		if err := x.Start(); err != nil {
			t.Fatal(err)
		}
		defer func() { go func() { _ = x.Wait(); c.ended <- x.ProcessState.ExitCode() }() }()
	} else {
		ir, iw := io.Pipe()
		or, ow := io.Pipe()
		c.in, out = iw, or
		go func() { c.ended <- run(ir, ow) }()
	}
	go func() {
		b := bufio.NewScanner(out)
		for b.Scan() {
			c.mu.Lock()
			c.all.Write(b.Bytes())
			var s state
			var n map[string]uint64
			if json.Unmarshal(b.Bytes(), &s) == nil && s.State != "" {
				c.last = s
			} else if json.Unmarshal(b.Bytes(), &n) == nil {
				c.bytes = n
			}
			c.mu.Unlock()
		}
	}()
	go func() { _, _ = c.in.Write(append(line, '\n')) }()
	t.Cleanup(func() { _ = c.in.Close() })
	return c
}
func (c *client) now() state { c.mu.Lock(); defer c.mu.Unlock(); return c.last }
func (c *client) until(t *testing.T, name string, d time.Duration) state {
	t.Helper()
	for end := time.Now().Add(d); time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
		if s := c.now(); s.State == name {
			return s
		}
	}
	t.Fatalf("waited for %s, it says %+v", name, c.now())
	return state{}
}
func (c *client) web(token string) *http.Client {
	return &http.Client{Transport: &http.Transport{Proxy: http.ProxyURL(&url.URL{Scheme: "http", Host: fmt.Sprintf("127.0.0.1:%d", c.now().Proxy), User: url.UserPassword("storage", token)}), DisableKeepAlives: true}}
}

// connect asks the proxy for a way, and says what it answered.
func (c *client) connect(token, to string) string {
	x, err := net.Dial("tcp", fmt.Sprintf("127.0.0.1:%d", c.now().Proxy))
	if err != nil {
		return err.Error()
	}
	defer x.Close()
	fmt.Fprintf(x, "CONNECT %s HTTP/1.1\r\nHost: %s\r\nProxy-Authorization: Basic %s\r\n\r\n", to, to, base64.StdEncoding.EncodeToString([]byte("storage:"+token)))
	l, _ := bufio.NewReader(x).ReadString('\n')
	return strings.TrimSpace(l)
}

// through opens a way by CONNECT, also for plain http, the way the app's own transfers go.
func (c *client) through(t *testing.T, method, path string, body io.Reader, size int64) (*http.Response, error) {
	h := &http.Client{Transport: &http.Transport{DisableKeepAlives: true, Dial: func(_, addr string) (net.Conn, error) {
		x, err := net.Dial("tcp", fmt.Sprintf("127.0.0.1:%d", c.now().Proxy))
		if err != nil {
			return nil, err
		}
		fmt.Fprintf(x, "CONNECT %s HTTP/1.1\r\nHost: %s\r\nProxy-Authorization: Basic %s\r\n\r\n", addr, addr, base64.StdEncoding.EncodeToString([]byte("storage:"+c.token)))
		b := make([]byte, 0, 64)
		one := make([]byte, 1)
		for !strings.HasSuffix(string(b), "\r\n\r\n") {
			if _, e := x.Read(one); e != nil {
				return nil, e
			}
			b = append(b, one[0])
		}
		if !strings.Contains(string(b), " 200 ") {
			return nil, fmt.Errorf("%s", b)
		}
		return x, nil
	}}}
	q, _ := http.NewRequest(method, "http://files.made-up.test"+path, body)
	q.ContentLength = size
	return h.Do(q)
}

func TestWay(t *testing.T) {
	s := newServer(t)
	c := open(t, s.file())
	if l := c.until(t, "connected", 40*time.Second); l.Proxy == 0 || l.IP != "198.51.100.7" {
		t.Fatalf("%+v", l)
	}
	if s.mu.Lock(); true {
		s.names = nil
		s.mu.Unlock()
	}
	r, err := c.through(t, "GET", "/", nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	if b, _ := io.ReadAll(r.Body); string(b) != "hello" {
		t.Fatalf("%s", b)
	}
	s.mu.Lock()
	if !strings.Contains(strings.Join(s.names, " "), "files.made-up.test.") {
		t.Fatalf("the name wasn't looked up behind the VPN: %v", s.names)
	}
	s.mu.Unlock()

	const mb = 256
	at := time.Now()
	r, err = c.through(t, "GET", fmt.Sprintf("/?mb=%d", mb), nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	h := sha256.New()
	n, err := io.Copy(h, r.Body)
	if err != nil || n != mb<<20 || hex.EncodeToString(h.Sum(nil)) != sum(mb) {
		t.Fatalf("down: %d %v", n, err)
	}
	down := time.Since(at)
	at = time.Now()
	pr, pw := io.Pipe()
	go func() {
		for range mb {
			_, _ = pw.Write(piece)
		}
		_ = pw.Close()
	}()
	r, err = c.through(t, "POST", "/", pr, mb<<20)
	if err != nil {
		t.Fatal(err)
	}
	if b, _ := io.ReadAll(r.Body); string(b) != fmt.Sprintf("%d %s", mb<<20, sum(mb)) {
		t.Fatalf("up: %s", b)
	}
	rate := func(d time.Duration) int { return int(float64(mb) * 8.388608 / d.Seconds()) }
	t.Logf("%d MB down at %d Mbit/s, up at %d Mbit/s", mb, rate(down), rate(time.Since(at)))

	var wg sync.WaitGroup
	for range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r, e := c.through(t, "GET", "/?mb=4", nil, 0)
			if e != nil {
				t.Error(e)
				return
			}
			h := sha256.New()
			if k, _ := io.Copy(h, r.Body); k != 4<<20 || hex.EncodeToString(h.Sum(nil)) != sum(4) {
				t.Error("one of twenty isn't whole")
			}
		}()
	}
	wg.Wait()
	for to, want := range map[string]string{"127.0.0.1:80": "403", "10.0.0.1:80": "403", "192.168.1.1:80": "403", "169.254.169.254:80": "403", "[::1]:80": "403", "[::ffff:127.0.0.1]:80": "403", "[fd00::1]:80": "403", "100.64.0.1:80": "403", "198.51.100.1:81": "502"} {
		if g := c.connect(c.token, to); !strings.Contains(g, want) {
			t.Errorf("%s: %s", to, g)
		}
	}
	if g := c.connect("wrong", "198.51.100.1:80"); !strings.Contains(g, "407") {
		t.Error(g)
	}

	// The server goes away in the middle: cut, closed, and back again.
	r, err = c.through(t, "GET", "/?mb=100000", nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = io.CopyN(io.Discard, r.Body, 20<<20)
	s.dev.Close()
	at = time.Now()
	if _, err = io.Copy(io.Discard, r.Body); err == nil {
		t.Error("the download ended as if it were whole")
	}
	c.until(t, "reconnecting", 30*time.Second)
	t.Logf("noticed after %.1f s", time.Since(at).Seconds())
	if g := c.connect(c.token, "198.51.100.1:80"); !strings.Contains(g, "503") {
		t.Error(g)
	}
	s.start(t)
	c.until(t, "connected", 60*time.Second)
	if r, err = c.through(t, "GET", "/", nil, 0); err != nil {
		t.Fatal(err)
	}
	if !testing.Short() { // quiet for a while: it stays connected
		time.Sleep(45 * time.Second)
		if c.now().State != "connected" {
			t.Errorf("after a quiet while it says %+v", c.now())
		}
	}
	c.mu.Lock()
	all := c.all.String()
	if c.bytes["down"] == 0 || c.bytes["up"] == 0 {
		t.Error("nothing was counted")
	}
	c.mu.Unlock()
	for _, k := range []string{s.clientPrivate, hexed(s.clientPrivate), s.psk, c.token} {
		if strings.Contains(all, k) {
			t.Error("a secret was said")
		}
	}
	fmt.Fprintln(c.in, `{"op":"stop"}`)
	c.until(t, "stopped", 5*time.Second)
	if e := <-c.ended; e != 0 {
		t.Errorf("ended with %d", e)
	}
}

func TestNobodyAnswers(t *testing.T) {
	s := newServer(t)
	other, _ := pair()
	if os.Getenv("PROGRAM") == "" {
		patience = 6 * time.Second
		defer func() { patience = 45 * time.Second }()
	}
	c := open(t, strings.Replace(s.file(), s.clientPrivate, other, 1))
	if l := c.until(t, "failed", 60*time.Second); l.Code != "network" {
		t.Errorf("%+v", l)
	}
}

func TestFiles(t *testing.T) {
	a, b := pair()
	good := fmt.Sprintf("[Interface]\nPrivateKey=%s\nAddress=10.5.0.2/16\nDNS=103.86.96.100, home\n[Peer]\nPublicKey=%s\nAllowedIPs=0.0.0.0/0,::/0\nEndpoint=made-up.test:51820\n", a, b)
	if _, err := readProfile(good); err != nil {
		t.Fatal(err)
	}
	for bad, word := range map[string]string{
		strings.Replace(good, "[Peer]", "PostUp = rm -rf /\n[Peer]", 1): "program", strings.Replace(good, "[Peer]", "preup=x\n[Peer]", 1): "program",
		strings.Replace(good, "[Peer]", "PreDown = x\n[Peer]", 1): "program", strings.Replace(good, "[Peer]", "Include = /etc/passwd\n[Peer]", 1): "known",
		"": "key", "hello": "read", strings.Replace(good, a, "abc", 1): "whole", good + "[Peer]\nPublicKey=" + b + "\n": "more than one",
		strings.Replace(good, "Endpoint=made-up.test:51820", "", 1): "server", strings.Replace(good, "51820", "99999", 1): "server",
		strings.Replace(good, "Address=10.5.0.2/16", "", 1): "address", good + "[Other]\n": "known",
		strings.Replace(good, "Endpoint=made-up.test:51820", "Endpoint=made-up.test:51820\nlisten_port=1", 1): "known",
	} {
		if _, err := readProfile(bad); err == nil || !strings.Contains(err.Error(), word) {
			t.Errorf("%q: %v", word, err)
		} else if strings.Contains(err.Error(), a) {
			t.Error("the key was said")
		}
	}
}

// TestServe is the made-up server for the test of the whole app (desktop/test/vpn.test.mjs): what is asked for
// behind the VPN goes to FORWARD. "stop" and "start" on its input take the server away and bring it back.
func TestServe(t *testing.T) {
	to := os.Getenv("FORWARD")
	if to == "" {
		t.Skip("only for the test of the whole app")
	}
	s := newServer(t)
	s.forward(t, to)
	if err := os.WriteFile(os.Getenv("FILE"), []byte(s.file()), 0o600); err != nil {
		t.Fatal(err)
	}
	fmt.Println("ready")
	in := bufio.NewScanner(os.Stdin)
	for in.Scan() {
		switch in.Text() {
		case "stop":
			s.dev.Close()
		case "start":
			s.start(t)
			s.forward(t, to)
		}
		fmt.Println("did " + in.Text())
	}
}

func (s *server) forward(t *testing.T, to string) {
	port := os.Getenv("FORWARD_PORT")
	if port == "" {
		port = "8080"
	}
	l, err := s.net.ListenTCPAddrPort(netip.MustParseAddrPort("198.51.100.1:" + port))
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			go func() {
				defer c.Close()
				d, err := net.Dial("tcp", to)
				if err != nil {
					return
				}
				defer d.Close()
				go func() { _, _ = io.Copy(d, c); _ = d.(*net.TCPConn).CloseWrite() }()
				_, _ = io.Copy(c, d)
			}()
		}
	}()
}

// What the program sends from is no open port: a stranger who writes to it is not heard, and the way goes on.
func TestOnlyTheServerIsHeard(t *testing.T) {
	a, err := net.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	o := &outward{}
	f, _, err := o.Open(0)
	if err != nil {
		t.Fatal(err)
	}
	ep, _ := o.ParseEndpoint(a.LocalAddr().String())
	if err = o.Send([][]byte{[]byte("first")}, ep); err != nil {
		t.Fatal(err)
	}
	b := make([]byte, 99)
	n, me, err := a.ReadFrom(b)
	if err != nil || string(b[:n]) != "first" {
		t.Fatal(string(b[:n]), err)
	}
	if !me.(*net.UDPAddr).IP.IsLoopback() {
		t.Fatalf("it sends from %s, which is open to others", me)
	}
	stranger, _ := net.Dial("udp4", me.String())
	defer stranger.Close()
	_, _ = stranger.Write([]byte("stranger"))
	_, _ = a.WriteTo([]byte("answer"), me)
	in, sizes, eps := [][]byte{make([]byte, 99)}, make([]int, 1), make([]conn.Endpoint, 1)
	if _, err = f[0](in, sizes, eps); err != nil || string(in[0][:sizes[0]]) != "answer" || eps[0].DstToString() != a.LocalAddr().String() {
		t.Fatal(string(in[0][:sizes[0]]), eps[0], err)
	}
	over := make(chan error, 1)
	go func() { _, e := f[0](in, sizes, eps); over <- e }()
	time.Sleep(50 * time.Millisecond)
	_ = o.Close()
	select {
	case e := <-over:
		if e != net.ErrClosed {
			t.Fatal(e)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("it goes on listening after the end")
	}
}
