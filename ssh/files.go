//go:build js && wasm

package main

import (
	"errors"
	"io"
	"io/fs"
	"os"
	"path"
	"strings"
	"syscall/js"
	"time"

	"github.com/pkg/sftp"
)

func trouble(err error, at string) error {
	var s *sftp.StatusError
	switch {
	case err == nil:
		return nil
	case errors.Is(err, fs.ErrNotExist):
		return coded{"ssh-missing", "There is no " + at + "."}
	case errors.Is(err, fs.ErrPermission):
		return coded{"ssh-rights", "You may not do that with " + at + "."}
	case errors.As(err, &s) && s.FxCode() == sftp.ErrSSHFxOpUnsupported:
		return coded{"ssh-cannot", "The server cannot do that."}
	case errors.Is(err, sftp.ErrSSHFxConnectionLost) || errors.Is(err, io.ErrUnexpectedEOF):
		return coded{"ssh-gone", "That connection is closed."}
	}
	t := strings.TrimPrefix(err.Error(), "sftp: ")
	if strings.Contains(t, "SSH_FX_FAILURE") {
		t = "The server could not do that with " + at + "."
	}
	return coded{"ssh-file", t}
}

func entry(i fs.FileInfo) map[string]any {
	o := map[string]any{"name": i.Name(), "size": float64(i.Size()), "changed": float64(i.ModTime().UnixMilli()), "mode": int(i.Mode().Perm()), "kind": "file"}
	m := i.Mode()
	switch {
	case m&os.ModeSymlink != 0:
		o["kind"] = "link"
	case m.IsDir():
		o["kind"] = "folder"
	case !m.IsRegular():
		o["kind"] = "other"
	}
	bits := int(m.Perm())
	for b, v := range map[fs.FileMode]int{os.ModeSetuid: 0o4000, os.ModeSetgid: 0o2000, os.ModeSticky: 0o1000} {
		if m&b != 0 {
			bits |= v
		}
	}
	o["mode"] = bits
	if s, ok := i.Sys().(*sftp.FileStat); ok {
		o["user"], o["group"] = int(s.UID), int(s.GID)
	}
	return o
}

func modeOf(n int) os.FileMode {
	m := os.FileMode(n & 0o777)
	for b, v := range map[fs.FileMode]int{os.ModeSetuid: 0o4000, os.ModeSetgid: 0o2000, os.ModeSticky: 0o1000} {
		if n&v != 0 {
			m |= b
		}
	}
	return m
}

// source reads pieces that the app gives one after the other.
type source struct {
	o    js.Value
	held []byte
}

func (s *source) Read(b []byte) (int, error) {
	for len(s.held) == 0 {
		v, err := call(s.o, "next")
		if err != nil {
			return 0, err
		}
		if v.IsNull() || v.IsUndefined() {
			return 0, io.EOF
		}
		s.held = bytesOf(v)
	}
	n := copy(b, s.held)
	s.held = s.held[n:]
	return n, nil
}

// files opens the file part of a server.
func files(o js.Value) (any, error) {
	c, err := connOf(o)
	if err != nil {
		return nil, err
	}
	var f *sftp.Client
	if cmd := text(o, "command"); cmd != "" {
		// The same with the rights of somebody else, where the server lets the person do that.
		s, err := c.c.NewSession()
		if err != nil {
			return nil, coded{"ssh-session", plainly(err)}
		}
		in, _ := s.StdinPipe()
		said, _ := s.StdoutPipe()
		if err := s.Start(cmd); err != nil {
			s.Close()
			return nil, coded{"ssh-session", plainly(err)}
		}
		if f, err = sftp.NewClientPipe(said, in); err != nil {
			s.Close()
			return nil, coded{"ssh-rights", "The server did not open its files with those rights."}
		}
	} else if f, err = sftp.NewClient(c.c, sftp.UseConcurrentWrites(true)); err != nil {
		return nil, coded{"ssh-cannot", "This server has no way to hand over files."}
	}
	one := func(g func(o js.Value, p string) (any, error)) js.Func {
		return later(func(o js.Value) (any, error) {
			p := text(o, "path")
			v, err := g(o, p)
			if err != nil {
				return nil, trouble(err, path.Base(p))
			}
			return v, nil
		})
	}
	api := map[string]any{
		"home": one(func(js.Value, string) (any, error) { return f.Getwd() }),
		"real": one(func(_ js.Value, p string) (any, error) { return f.RealPath(p) }),
		"list": one(func(_ js.Value, p string) (any, error) {
			l, err := f.ReadDir(p)
			if err != nil {
				return nil, err
			}
			out := make([]any, 0, len(l))
			for _, i := range l {
				e := entry(i)
				if e["kind"] == "link" {
					at := path.Join(p, i.Name())
					e["to"], _ = f.ReadLink(at)
					if t, err := f.Stat(at); err == nil {
						e["leads"] = entry(t)["kind"]
						e["size"] = float64(t.Size())
					}
				}
				out = append(out, e)
			}
			return out, nil
		}),
		"stat": one(func(o js.Value, p string) (any, error) {
			g := f.Stat
			if yes(o, "link") {
				g = f.Lstat
			}
			i, err := g(p)
			if err != nil {
				return nil, err
			}
			return entry(i), nil
		}),
		"get": one(func(o js.Value, p string) (any, error) {
			r, err := f.Open(p)
			if err != nil {
				return nil, err
			}
			defer r.Close()
			if at := number(o, "from", 0); at > 0 {
				if _, err := r.Seek(int64(o.Get("from").Float()), io.SeekStart); err != nil {
					return nil, err
				}
			}
			if most := o.Get("length"); most.Type() == js.TypeNumber {
				n, err := io.CopyBuffer(struct{ io.Writer }{out{o, "data"}}, io.LimitReader(r, int64(most.Float())), make([]byte, 1<<18))
				return float64(n), err
			}
			n, err := r.WriteTo(out{o, "data"})
			return float64(n), err
		}),
		"put": one(func(o js.Value, p string) (any, error) {
			how := os.O_WRONLY | os.O_CREATE
			from := o.Get("from")
			if yes(o, "new") {
				how |= os.O_EXCL
			} else if from.Type() != js.TypeNumber || from.Float() == 0 {
				how |= os.O_TRUNC
			}
			w, err := f.OpenFile(p, how)
			if err != nil {
				return nil, err
			}
			if from.Type() == js.TypeNumber && from.Float() > 0 {
				if _, err := w.Seek(int64(from.Float()), io.SeekStart); err != nil {
					w.Close()
					return nil, err
				}
			}
			n, err := w.ReadFrom(&source{o: o})
			if yes(o, "safe") && err == nil {
				if e := w.Sync(); e != nil && !strings.Contains(e.Error(), "UNSUPPORTED") && !strings.Contains(e.Error(), "does not support") {
					err = e
				}
			}
			if e := w.Close(); err == nil {
				err = e
			}
			return float64(n), err
		}),
		"folder": one(func(o js.Value, p string) (any, error) {
			if yes(o, "all") {
				return nil, f.MkdirAll(p)
			}
			return nil, f.Mkdir(p)
		}),
		"rename": one(func(o js.Value, p string) (any, error) {
			if yes(o, "over") {
				if err := f.PosixRename(p, text(o, "to")); err == nil {
					return nil, nil
				} else if _, ok := f.HasExtension("posix-rename@openssh.com"); ok {
					return nil, err
				}
				_ = f.Remove(text(o, "to"))
			}
			return nil, f.Rename(p, text(o, "to"))
		}),
		"remove":  one(func(_ js.Value, p string) (any, error) { return nil, f.Remove(p) }),
		"rmdir":   one(func(_ js.Value, p string) (any, error) { return nil, f.RemoveDirectory(p) }),
		"rights":  one(func(o js.Value, p string) (any, error) { return nil, f.Chmod(p, modeOf(number(o, "mode", 0o644))) }),
		"owner":   one(func(o js.Value, p string) (any, error) { return nil, f.Chown(p, number(o, "user", 0), number(o, "group", 0)) }),
		"times":   one(func(o js.Value, p string) (any, error) { t := time.UnixMilli(int64(o.Get("changed").Float())); return nil, f.Chtimes(p, t, t) }),
		"link":    one(func(o js.Value, p string) (any, error) { return nil, f.Symlink(text(o, "to"), p) }),
		"twin":    one(func(o js.Value, p string) (any, error) { return nil, f.Link(text(o, "to"), p) }),
		"cut":     one(func(o js.Value, p string) (any, error) { return nil, f.Truncate(p, int64(o.Get("size").Float())) }),
		"room": one(func(_ js.Value, p string) (any, error) {
			s, err := f.StatVFS(p)
			if err != nil {
				return nil, err
			}
			return map[string]any{"all": float64(s.TotalSpace()), "free": float64(s.Bavail * s.Frsize)}, nil
		}),
		"close": later(func(js.Value) (any, error) { return nil, f.Close() }),
	}
	return api, nil
}
