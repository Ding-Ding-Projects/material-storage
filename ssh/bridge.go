//go:build js && wasm

// The SSH of the app, for every kind of device. It is Go's own SSH library, made into one file that a browser, a phone and
// the computer's helper process can all run. It opens no connection itself: it is handed a line of bytes, so it can only
// ever talk to what the app has already decided to talk to. See build.mjs, and core/src/ssh for the other side.
package main

import (
	"errors"
	"fmt"
	"io"
	"net"
	"strings"
	"sync"
	"syscall/js"
	"time"
)

var (
	array   = js.Global().Get("Uint8Array")
	promise = js.Global().Get("Promise")
	failure = js.Global().Get("Error")
)

// coded is an error that the app can tell apart from others.
type coded struct{ code, words string }

func (e coded) Error() string { return e.words }

func wrong(err error) js.Value {
	e := failure.New(strings.TrimPrefix(err.Error(), "ssh: "))
	var c coded
	if errors.As(err, &c) {
		e.Set("code", c.code)
	}
	return e
}

func bytesOf(v js.Value) []byte {
	if v.Type() == js.TypeString {
		return []byte(v.String())
	}
	if v.IsNull() || v.IsUndefined() {
		return nil
	}
	b := make([]byte, v.Get("length").Int())
	js.CopyBytesToGo(b, v)
	return b
}

func bytesTo(b []byte) js.Value {
	v := array.New(len(b))
	js.CopyBytesToJS(v, b)
	return v
}

func text(o js.Value, name string) string {
	v := o.Get(name)
	if v.Type() != js.TypeString {
		return ""
	}
	return v.String()
}

func number(o js.Value, name string, other int) int {
	v := o.Get(name)
	if v.Type() != js.TypeNumber {
		return other
	}
	return v.Int()
}

func yes(o js.Value, name string) bool { v := o.Get(name); return v.Type() == js.TypeBoolean && v.Bool() }

func each(v js.Value) []js.Value {
	if v.IsUndefined() || v.IsNull() {
		return nil
	}
	l := make([]js.Value, v.Get("length").Int())
	for i := range l {
		l[i] = v.Index(i)
	}
	return l
}

func strs(v js.Value) []string {
	var l []string
	for _, x := range each(v) {
		l = append(l, x.String())
	}
	return l
}

func list(l []string) []any {
	o := make([]any, len(l))
	for i, x := range l {
		o[i] = x
	}
	return o
}

// await waits for what the app promised.
func await(v js.Value) (js.Value, error) {
	if v.Type() != js.TypeObject || v.Get("then").Type() != js.TypeFunction {
		return v, nil
	}
	type got struct {
		v   js.Value
		err error
	}
	c := make(chan got, 1)
	var ok, no js.Func
	ok = js.FuncOf(func(_ js.Value, a []js.Value) any {
		r := js.Undefined()
		if len(a) > 0 {
			r = a[0]
		}
		c <- got{r, nil}
		return nil
	})
	no = js.FuncOf(func(_ js.Value, a []js.Value) any {
		words := "The app said no."
		if len(a) > 0 && a[0].Type() == js.TypeObject && a[0].Get("message").Type() == js.TypeString {
			words = a[0].Get("message").String()
		}
		c <- got{js.Undefined(), coded{"ssh-app", words}}
		return nil
	})
	v.Call("then", ok, no)
	r := <-c
	ok.Release()
	no.Release()
	return r.v, r.err
}

// call asks a function of the app, if it gave one.
func call(o js.Value, name string, a ...any) (js.Value, error) {
	f := o.Get(name)
	if f.Type() != js.TypeFunction {
		return js.Undefined(), nil
	}
	return await(f.Invoke(a...))
}

// later makes a function for the app whose answer is a promise. Nothing here may hold up the page.
func later(f func(o js.Value) (any, error)) js.Func {
	return js.FuncOf(func(_ js.Value, a []js.Value) any {
		o := js.Undefined()
		if len(a) > 0 {
			o = a[0]
		}
		var start js.Func
		start = js.FuncOf(func(_ js.Value, p []js.Value) any {
			ok, no := p[0], p[1]
			go func() {
				defer start.Release()
				defer func() {
					if r := recover(); r != nil {
						no.Invoke(wrong(fmt.Errorf("something went wrong: %v", r)))
					}
				}()
				v, err := f(o)
				if err != nil {
					no.Invoke(wrong(err))
					return
				}
				ok.Invoke(js.ValueOf(v))
			}()
			return nil
		})
		return promise.New(start)
	})
}

// line is a connection whose two ends are functions of the app: read, write and close.
type line struct {
	v      js.Value
	held   []byte
	once   sync.Once
	closed chan struct{}
}

func lineOf(v js.Value) *line { return &line{v: v, closed: make(chan struct{})} }

func (l *line) Read(b []byte) (int, error) {
	for len(l.held) == 0 {
		v, err := await(l.v.Call("read"))
		if err != nil {
			return 0, err
		}
		if v.IsNull() || v.IsUndefined() {
			return 0, io.EOF
		}
		l.held = bytesOf(v)
	}
	n := copy(b, l.held)
	l.held = l.held[n:]
	return n, nil
}

func (l *line) Write(b []byte) (int, error) {
	select {
	case <-l.closed:
		return 0, net.ErrClosed
	default:
	}
	if _, err := await(l.v.Call("write", bytesTo(b))); err != nil {
		return 0, err
	}
	return len(b), nil
}

func (l *line) Close() error {
	l.once.Do(func() { close(l.closed); l.v.Call("close") })
	return nil
}

type somewhere struct{}

func (somewhere) Network() string { return "tcp" }
func (somewhere) String() string  { return "0.0.0.0:0" }

func (l *line) LocalAddr() net.Addr              { return somewhere{} }
func (l *line) RemoteAddr() net.Addr             { return somewhere{} }
func (l *line) SetDeadline(time.Time) error      { return nil }
func (l *line) SetReadDeadline(time.Time) error  { return nil }
func (l *line) SetWriteDeadline(time.Time) error { return nil }

// lineTo hands a connection of this side to the app, in the same shape.
func lineTo(c io.ReadWriteCloser) js.Value {
	o := js.Global().Get("Object").New()
	var fs []js.Func
	var once sync.Once
	end := func() { once.Do(func() { c.Close(); time.AfterFunc(5*time.Second, func() { for _, f := range fs { f.Release() } }) }) }
	fs = []js.Func{
		later(func(js.Value) (any, error) {
			b := make([]byte, 1<<16)
			n, err := c.Read(b)
			if n > 0 {
				return bytesTo(b[:n]), nil
			}
			if err == nil {
				return bytesTo(nil), nil
			}
			return nil, nil
		}),
		later(func(v js.Value) (any, error) { _, err := c.Write(bytesOf(v)); return nil, err }),
		js.FuncOf(func(js.Value, []js.Value) any { go end(); return nil }),
		later(func(js.Value) (any, error) {
			if h, ok := c.(interface{ CloseWrite() error }); ok {
				return nil, h.CloseWrite()
			}
			return nil, nil
		}),
	}
	o.Set("read", fs[0])
	o.Set("write", fs[1])
	o.Set("close", fs[2])
	o.Set("finish", fs[3])
	return o
}

func main() {
	api := js.Global().Get("Object").New()
	for name, f := range map[string]func(js.Value) (any, error){
		"connect": connect, "ping": ping, "close": shut, "shell": shell, "exec": run, "dial": dial, "listen": listen, "sftp": files,
		"makeKey": makeKey, "readKey": readKey, "writeKey": writeKey, "readPublic": readPublic, "algorithms": algorithms,
	} {
		api.Set(name, later(f))
	}
	js.Global().Get("materialSshReady").Invoke(api)
	select {}
}
