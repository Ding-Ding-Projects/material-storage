//go:build js && wasm

package main

import (
	"errors"
	"fmt"
	"io"
	"net"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall/js"
	"time"

	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/agent"
)

type connection struct {
	c      *ssh.Client
	mu     sync.Mutex
	shut   []func()
	agents bool
}

var (
	conns  = map[int]*connection{}
	next   int
	connMu sync.Mutex
)

func connOf(o js.Value) (*connection, error) {
	connMu.Lock()
	defer connMu.Unlock()
	if c := conns[number(o, "conn", 0)]; c != nil {
		return c, nil
	}
	return nil, coded{"ssh-gone", "That connection is closed."}
}

// seen is what a person needs to know a server again.
func seen(k ssh.PublicKey) map[string]any {
	o := map[string]any{"type": k.Type(), "print": ssh.FingerprintSHA256(k), "old": ssh.FingerprintLegacyMD5(k), "key": strings.TrimSpace(string(ssh.MarshalAuthorizedKey(k)))}
	if c, ok := k.(*ssh.Certificate); ok {
		o["certificate"] = certificate(c)
		o["inner"] = strings.TrimSpace(string(ssh.MarshalAuthorizedKey(c.Key)))
		o["type"] = c.Key.Type()
	}
	return o
}

func certificate(c *ssh.Certificate) map[string]any {
	when := func(t uint64) any {
		if t == ssh.CertTimeInfinity || t > 1<<50 {
			return nil
		}
		return float64(t) * 1000
	}
	extra := []string{}
	for k := range c.Extensions {
		extra = append(extra, k)
	}
	slices.Sort(extra)
	return map[string]any{"id": c.KeyId, "for": list(c.ValidPrincipals), "from": when(c.ValidAfter), "to": when(c.ValidBefore), "by": ssh.FingerprintSHA256(c.SignatureKey), "host": c.CertType == ssh.HostCert, "key": ssh.FingerprintSHA256(c.Key), "serial": strconv.FormatUint(c.Serial, 10), "allows": list(extra)}
}

// keyring holds the keys of one connection. Each use of a key by the far side can be put to the person first.
type keyring struct {
	agent.ExtendedAgent
	o js.Value
}

func (k keyring) allow(key ssh.PublicKey) error {
	v, err := call(k.o, "allowKey", js.ValueOf(map[string]any{"print": ssh.FingerprintSHA256(key)}))
	if err != nil {
		return err
	}
	if v.Type() == js.TypeBoolean && !v.Bool() {
		return errors.New("the person said no")
	}
	return nil
}
func (k keyring) Sign(key ssh.PublicKey, data []byte) (*ssh.Signature, error) {
	if err := k.allow(key); err != nil {
		return nil, err
	}
	return k.ExtendedAgent.Sign(key, data)
}
func (k keyring) SignWithFlags(key ssh.PublicKey, data []byte, f agent.SignatureFlags) (*ssh.Signature, error) {
	if err := k.allow(key); err != nil {
		return nil, err
	}
	return k.ExtendedAgent.SignWithFlags(key, data, f)
}

// The far side can read which keys there are and use them, and nothing else.
func (k keyring) Add(agent.AddedKey) error     { return errors.New("not here") }
func (k keyring) Remove(ssh.PublicKey) error   { return errors.New("not here") }
func (k keyring) RemoveAll() error             { return errors.New("not here") }
func (k keyring) Lock([]byte) error            { return errors.New("not here") }
func (k keyring) Unlock([]byte) error          { return errors.New("not here") }
func (k keyring) Extension(string, []byte) ([]byte, error) { return nil, agent.ErrExtensionUnsupported }

func signerOf(k js.Value) (ssh.Signer, any, error) {
	raw, err := private(text(k, "private"), text(k, "passphrase"))
	if err != nil {
		return nil, nil, err
	}
	s, err := ssh.NewSignerFromKey(raw)
	return s, raw, err
}

// connect signs in over a line of the app, or through another connection.
func connect(o js.Value) (any, error) {
	var raw net.Conn
	host, port := text(o, "host"), number(o, "port", 22)
	at := net.JoinHostPort(host, strconv.Itoa(port))
	if via := number(o, "via", 0); via != 0 {
		connMu.Lock()
		v := conns[via]
		connMu.Unlock()
		if v == nil {
			return nil, coded{"ssh-gone", "That connection is closed."}
		}
		c, err := v.c.Dial("tcp", at)
		if err != nil {
			return nil, coded{"ssh-away", "The server in between cannot reach it: " + plainly(err)}
		}
		raw = c
	} else {
		raw = lineOf(o.Get("line"))
	}

	var signers []ssh.Signer
	ring := agent.NewKeyring().(agent.ExtendedAgent)
	for _, k := range each(o.Get("keys")) {
		s, secret, err := signerOf(k)
		if err != nil {
			raw.Close()
			return nil, err
		}
		added := agent.AddedKey{PrivateKey: secret, Comment: text(k, "comment")}
		if t := text(k, "certificate"); t != "" {
			p, _, _, _, err := ssh.ParseAuthorizedKey([]byte(t))
			c, ok := p.(*ssh.Certificate)
			if err != nil || !ok {
				raw.Close()
				return nil, coded{"ssh-key", "That is not a certificate for a key."}
			}
			cs, err := ssh.NewCertSigner(c, s)
			if err != nil {
				raw.Close()
				return nil, coded{"ssh-key", "That certificate belongs to another key."}
			}
			signers = append(signers, cs)
			_ = ring.Add(agent.AddedKey{PrivateKey: secret, Certificate: c, Comment: text(k, "comment")})
		}
		signers = append(signers, s)
		_ = ring.Add(added)
	}
	var far agent.ExtendedAgent
	if a := o.Get("agent"); a.Type() == js.TypeObject {
		far = agent.NewClient(lineOf(a))
		if l, err := far.Signers(); err == nil {
			signers = append(signers, l...)
		}
	}

	tried := ""
	var methods []ssh.AuthMethod
	if len(signers) > 0 {
		methods = append(methods, ssh.PublicKeysCallback(func() ([]ssh.Signer, error) { tried = "key"; return signers, nil }))
	}
	ask := func(what map[string]any) (js.Value, error) {
		v, err := call(o, "ask", js.ValueOf(what))
		if err == nil && (v.IsNull() || v.IsUndefined()) {
			err = coded{"ssh-stopped", "Signing in was called off."}
		}
		return v, err
	}
	var stopped error
	round := 0
	methods = append(methods, ssh.RetryableAuthMethod(ssh.KeyboardInteractive(func(name, about string, questions []string, echos []bool) ([]string, error) {
		tried = "questions"
		if len(questions) == 0 {
			if name+about != "" {
				_, _ = call(o, "banner", strings.TrimSpace(name+"\n"+about))
			}
			return nil, nil
		}
		round++
		l := make([]any, len(questions))
		for i, q := range questions {
			l[i] = map[string]any{"text": q, "shown": echos[i]}
		}
		v, err := ask(map[string]any{"kind": "questions", "round": round, "name": name, "about": about, "questions": l})
		if err != nil {
			stopped = err
			return nil, err
		}
		return strs(v), nil
	}), 6))
	times := 0
	methods = append(methods, ssh.RetryableAuthMethod(ssh.PasswordCallback(func() (string, error) {
		tried = "password"
		times++
		v, err := ask(map[string]any{"kind": "password", "round": times})
		if err != nil {
			stopped = err
			return "", err
		}
		return v.String(), nil
	}), 4))

	var host1 ssh.PublicKey
	cfg := &ssh.ClientConfig{User: text(o, "user"), Auth: methods, ClientVersion: "SSH-2.0-MaterialStorage", HostKeyAlgorithms: strs(o.Get("hostKeys")),
		BannerCallback: func(m string) error { _, _ = call(o, "banner", m); return nil },
		HostKeyCallback: func(_ string, _ net.Addr, k ssh.PublicKey) error {
			host1 = k
			is := seen(k)
			if c, ok := k.(*ssh.Certificate); ok {
				// Whether the words in it are true: signed by the one it names, for this server, and not too old.
				err := (&ssh.CertChecker{}).CheckCert(host, c)
				is["true"] = err == nil && c.CertType == ssh.HostCert
			}
			v, err := call(o, "known", js.ValueOf(is))
			if err != nil {
				return err
			}
			if v.Type() != js.TypeBoolean || !v.Bool() {
				return coded{"ssh-host", "The server was not taken."}
			}
			return nil
		}}
	// Old ways of locking are only used when the person asked for them, for this one server.
	if yes(o, "old") {
		s, w := ssh.SupportedAlgorithms(), ssh.InsecureAlgorithms()
		cfg.KeyExchanges, cfg.Ciphers, cfg.MACs = append(s.KeyExchanges, w.KeyExchanges...), append(s.Ciphers, w.Ciphers...), append(s.MACs, w.MACs...)
		if len(cfg.HostKeyAlgorithms) == 0 {
			cfg.HostKeyAlgorithms = append(s.HostKeys, w.HostKeys...)
		}
	}
	for name, to := range map[string]*[]string{"kex": &cfg.KeyExchanges, "ciphers": &cfg.Ciphers, "macs": &cfg.MACs} {
		if l := strs(o.Get(name)); len(l) > 0 {
			*to = l
		}
	}

	cc, chans, reqs, err := ssh.NewClientConn(raw, at, cfg)
	if err != nil {
		raw.Close()
		if stopped != nil {
			return nil, stopped
		}
		return nil, why(err, tried)
	}
	c := &connection{c: ssh.NewClient(cc, chans, reqs)}
	if yes(o, "forwardAgent") {
		use := agent.ExtendedAgent(ring)
		if far != nil {
			use = far
		}
		if err := agent.ForwardToAgent(c.c, keyring{use, o}); err == nil {
			c.agents = true
		}
	}
	// Each window of a program there comes as a line of its own, and only when the person asked for windows.
	if o.Get("window").Type() == js.TypeFunction {
		wins := c.c.HandleChannelOpen("x11")
		go func() {
			for w := range wins {
				ch, reqs, err := w.Accept()
				if err != nil {
					continue
				}
				go ssh.DiscardRequests(reqs)
				_, _ = call(o, "window", lineTo(ch))
			}
		}()
	}
	connMu.Lock()
	next++
	id := next
	conns[id] = c
	connMu.Unlock()
	go func() {
		err := c.c.Wait()
		connMu.Lock()
		delete(conns, id)
		connMu.Unlock()
		c.mu.Lock()
		for _, f := range c.shut {
			f()
		}
		c.shut = nil
		c.mu.Unlock()
		words := ""
		if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, net.ErrClosed) {
			words = plainly(err)
		}
		_, _ = call(o, "closed", words)
	}()
	info := map[string]any{"conn": id, "server": string(cc.ServerVersion())}
	if host1 != nil {
		info["host"] = seen(host1)
	}
	if a, ok := cc.(ssh.AlgorithmsConnMetadata); ok {
		n := a.Algorithms()
		info["kex"], info["cipher"], info["hostKey"] = n.KeyExchange, n.Read.Cipher, n.HostKey
	}
	return info, nil
}

func plainly(err error) string { return strings.TrimPrefix(strings.TrimPrefix(err.Error(), "ssh: "), "handshake failed: ") }

// why says what went wrong in a way the app can act on.
func why(err error, tried string) error {
	var c coded
	if errors.As(err, &c) {
		return c
	}
	t := err.Error()
	switch {
	case strings.Contains(t, "unable to authenticate"):
		if tried == "" {
			return coded{"ssh-auth", "The server takes none of the ways to sign in that were offered."}
		}
		return coded{"ssh-auth", "The server did not let you in."}
	case strings.Contains(t, "no common algorithm"):
		return coded{"ssh-old", "The server only knows old ways of locking a connection."}
	case strings.Contains(t, "overflow reading version") || strings.Contains(t, "invalid packet length") || strings.Contains(t, "readVersion"):
		return coded{"ssh-not", "Something answers there, but it is not an SSH server."}
	case errors.Is(err, io.EOF) || strings.Contains(t, "EOF"):
		return coded{"ssh-away", "The server closed the connection before you were in."}
	}
	return coded{"ssh-fault", plainly(err)}
}

// ping finds out whether the server is still there.
func ping(o js.Value) (any, error) {
	c, err := connOf(o)
	if err != nil {
		return nil, err
	}
	t := time.Now()
	if _, _, err := c.c.SendRequest("keepalive@openssh.com", true, nil); err != nil {
		return nil, coded{"ssh-gone", "That connection is closed."}
	}
	return float64(time.Since(t).Microseconds()) / 1000, nil
}

func shut(o js.Value) (any, error) {
	c, err := connOf(o)
	if err != nil {
		return nil, nil
	}
	c.c.Close()
	return nil, nil
}

// dial reaches something from the server, for a door of this device that leads there.
func dial(o js.Value) (any, error) {
	c, err := connOf(o)
	if err != nil {
		return nil, err
	}
	var n net.Conn
	if p := text(o, "path"); p != "" {
		n, err = c.c.Dial("unix", p)
	} else {
		n, err = c.c.Dial("tcp", net.JoinHostPort(text(o, "host"), strconv.Itoa(number(o, "port", 0))))
	}
	if err != nil {
		return nil, coded{"ssh-away", plainly(err)}
	}
	return lineTo(n), nil
}

// listen opens a door at the server that leads here.
func listen(o js.Value) (any, error) {
	c, err := connOf(o)
	if err != nil {
		return nil, err
	}
	var l net.Listener
	if p := text(o, "path"); p != "" {
		l, err = c.c.ListenUnix(p)
	} else {
		host := text(o, "host")
		if host == "" {
			host = "localhost"
		}
		l, err = c.c.Listen("tcp", net.JoinHostPort(host, strconv.Itoa(number(o, "port", 0))))
	}
	if err != nil {
		return nil, coded{"ssh-door", fmt.Sprintf("The server did not open that door: %s", plainly(err))}
	}
	go func() {
		for {
			n, err := l.Accept()
			if err != nil {
				_, _ = call(o, "over")
				return
			}
			from := ""
			if n.RemoteAddr() != nil {
				from = n.RemoteAddr().String()
			}
			go func() { _, _ = call(o, "came", lineTo(n), from) }()
		}
	}()
	port := 0
	if a, ok := l.Addr().(*net.TCPAddr); ok {
		port = a.Port
	}
	return map[string]any{"port": port, "close": later(func(js.Value) (any, error) { l.Close(); return nil, nil })}, nil
}

func algorithms(js.Value) (any, error) {
	s, w := ssh.SupportedAlgorithms(), ssh.InsecureAlgorithms()
	of := func(a ssh.Algorithms) map[string]any {
		return map[string]any{"kex": list(a.KeyExchanges), "ciphers": list(a.Ciphers), "macs": list(a.MACs), "hostKeys": list(a.HostKeys)}
	}
	return map[string]any{"now": of(s), "old": of(w)}, nil
}
