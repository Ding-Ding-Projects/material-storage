//go:build js && wasm

package main

import (
	"bytes"
	"errors"
	"io"
	"syscall/js"

	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/agent"
)

// out hands what was written to the app, and waits until it was taken, so a flood never fills the memory.
type out struct {
	o    js.Value
	name string
}

func (w out) Write(b []byte) (int, error) {
	if _, err := call(w.o, w.name, bytesTo(b)); err != nil {
		return 0, err
	}
	return len(b), nil
}

func open(o js.Value) (*connection, *ssh.Session, error) {
	c, err := connOf(o)
	if err != nil {
		return nil, nil, err
	}
	s, err := c.c.NewSession()
	if err != nil {
		return nil, nil, coded{"ssh-session", "The server opens no more windows on this connection: " + plainly(err)}
	}
	if c.agents && !yes(o, "noAgent") {
		_ = agent.RequestAgentForwarding(s)
	}
	for _, e := range each(o.Get("env")) {
		_ = s.Setenv(e.Index(0).String(), e.Index(1).String()) // most servers take only a few names, and say nothing about the others
	}
	return c, s, nil
}

func ended(err error) map[string]any {
	if err == nil {
		return map[string]any{"code": 0}
	}
	var e *ssh.ExitError
	if errors.As(err, &e) {
		return map[string]any{"code": e.ExitStatus(), "signal": e.Signal(), "why": e.Msg()}
	}
	return map[string]any{"code": -1, "why": plainly(err)}
}

// shell opens a window: a terminal, or one program that is talked to.
func shell(o js.Value) (any, error) {
	_, s, err := open(o)
	if err != nil {
		return nil, err
	}
	if !yes(o, "plain") {
		term := text(o, "term")
		if term == "" {
			term = "xterm-256color"
		}
		if err := s.RequestPty(term, number(o, "rows", 24), number(o, "cols", 80), ssh.TerminalModes{ssh.ECHO: 1, ssh.TTY_OP_ISPEED: 115200, ssh.TTY_OP_OSPEED: 115200, 42: 1}); err != nil {
			s.Close()
			return nil, coded{"ssh-session", "The server opens no terminal for you."}
		}
	}
	// Windows of programs there. The server only learns a word made up for this connection, never the one of the screen here.
	shows := false
	if cookie := text(o, "x11"); cookie != "" {
		shows, _ = s.SendRequest("x11-req", true, ssh.Marshal(struct {
			Single        bool
			Proto, Cookie string
			Screen        uint32
		}{false, "MIT-MAGIC-COOKIE-1", cookie, 0}))
	}
	s.Stdout, s.Stderr = out{o, "data"}, out{o, "data"}
	if yes(o, "plain") && o.Get("errors").Type() == js.TypeFunction {
		s.Stderr = out{o, "errors"}
	}
	in, err := s.StdinPipe()
	if err != nil {
		s.Close()
		return nil, err
	}
	if sub := text(o, "subsystem"); sub != "" {
		// A part of the server that has a name instead of a command.
		if err = s.RequestSubsystem(sub); err == nil {
			s.Close()
			return nil, errors.New("not here")
		}
	} else if cmd := text(o, "command"); cmd != "" {
		err = s.Start(cmd)
	} else {
		err = s.Shell()
	}
	if err != nil {
		s.Close()
		return nil, coded{"ssh-session", "The server starts nothing for you: " + plainly(err)}
	}
	go func() { e := ended(s.Wait()); s.Close(); _, _ = call(o, "closed", js.ValueOf(e)) }()
	// Keys are written in the order they were pressed.
	keys := make(chan []byte, 256)
	go func() {
		for b := range keys {
			if b == nil {
				in.Close()
				return
			}
			if _, err := in.Write(b); err != nil {
				for range keys { // nobody listens any more
				}
				return
			}
		}
	}()
	put := func(b []byte) (any, error) {
		select {
		case keys <- b:
		default:
			go func() { keys <- b }()
		}
		return nil, nil
	}
	return map[string]any{
		"shows": shows,
		"send":   js.FuncOf(func(_ js.Value, a []js.Value) any { _, _ = put(append([]byte{}, bytesOf(a[0])...)); return nil }),
		"finish": js.FuncOf(func(js.Value, []js.Value) any { _, _ = put(nil); return nil }),
		"size":   later(func(v js.Value) (any, error) { return nil, s.WindowChange(number(v, "rows", 24), number(v, "cols", 80)) }),
		"signal": later(func(v js.Value) (any, error) { return nil, s.Signal(ssh.Signal(v.String())) }),
		"pause":  later(func(v js.Value) (any, error) { _, err := s.SendRequest("break", true, ssh.Marshal(struct{ L uint32 }{uint32(number(v, "ms", 500))})); return nil, err }),
		"close":  later(func(js.Value) (any, error) { return nil, s.Close() }),
	}, nil
}

// capped keeps the first part of what a command says.
type capped struct {
	bytes.Buffer
	most int
	cut  bool
}

func (c *capped) Write(b []byte) (int, error) {
	if room := c.most - c.Len(); room < len(b) {
		c.cut = true
		if room > 0 {
			c.Buffer.Write(b[:room])
		}
		return len(b), nil
	}
	return c.Buffer.Write(b)
}

// run does one command and brings back everything it said.
func run(o js.Value) (any, error) {
	_, s, err := open(o)
	if err != nil {
		return nil, err
	}
	defer s.Close()
	most := number(o, "most", 8<<20)
	said, bad := &capped{most: most}, &capped{most: most}
	s.Stdout, s.Stderr = said, bad
	if o.Get("data").Type() == js.TypeFunction {
		s.Stdout = io.MultiWriter(said, out{o, "data"})
	}
	if in := o.Get("input"); !in.IsUndefined() && !in.IsNull() {
		s.Stdin = bytes.NewReader(bytesOf(in))
	}
	if stop := o.Get("signal"); stop.Type() == js.TypeObject {
		var f js.Func
		f = js.FuncOf(func(js.Value, []js.Value) any {
			go func() { _ = s.Signal(ssh.SIGTERM); s.Close() }()
			return nil
		})
		stop.Call("addEventListener", "abort", f)
		defer f.Release()
		defer stop.Call("removeEventListener", "abort", f)
	}
	e := ended(s.Run(text(o, "command")))
	e["out"], e["err"], e["cut"] = bytesTo(said.Bytes()), bytesTo(bad.Bytes()), said.cut || bad.cut
	return e, nil
}
