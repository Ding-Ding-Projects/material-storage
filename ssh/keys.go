//go:build js && wasm

package main

import (
	"crypto"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"encoding/pem"
	"errors"
	"strings"
	"syscall/js"

	"golang.org/x/crypto/ssh"
)

// private reads a key in any of the common forms, locked or not.
func private(t, pass string) (any, error) {
	if strings.HasPrefix(strings.TrimSpace(t), "PuTTY-User-Key-File-") {
		return putty(t, pass)
	}
	var k any
	var err error
	if pass != "" {
		k, err = ssh.ParseRawPrivateKeyWithPassphrase([]byte(t), []byte(pass))
		if err != nil && strings.Contains(err.Error(), "not encrypted") {
			k, err = ssh.ParseRawPrivateKey([]byte(t))
		}
	} else {
		k, err = ssh.ParseRawPrivateKey([]byte(t))
	}
	var locked *ssh.PassphraseMissingError
	switch {
	case err == nil:
		if p, ok := k.(*ed25519.PrivateKey); ok {
			return *p, nil
		}
		return k, nil
	case errors.As(err, &locked):
		return nil, coded{"ssh-locked", "This key is locked with a passphrase."}
	case pass != "" && (strings.Contains(err.Error(), "incorrect") || strings.Contains(err.Error(), "decryption")):
		return nil, coded{"ssh-locked-wrong", "That passphrase does not open this key."}
	case strings.Contains(t, "PUBLIC KEY") || strings.HasPrefix(strings.TrimSpace(t), "ssh-") || strings.HasPrefix(strings.TrimSpace(t), "ecdsa-"):
		return nil, coded{"ssh-key", "This is the public half of a key. The other half, without .pub, is needed."}
	}
	return nil, coded{"ssh-key", "This is not a key that the app can read."}
}

func about(k any, comment string) (map[string]any, error) {
	s, err := ssh.NewSignerFromKey(k)
	if err != nil {
		return nil, coded{"ssh-key", "This is not a key that the app can read."}
	}
	p := s.PublicKey()
	line := strings.TrimSpace(string(ssh.MarshalAuthorizedKey(p)))
	if comment = strings.Join(strings.Fields(comment), " "); comment != "" {
		line += " " + comment
	}
	bits := 256
	switch x := k.(type) {
	case *rsa.PrivateKey:
		bits = x.N.BitLen()
	case *ecdsa.PrivateKey:
		bits = x.Curve.Params().BitSize
	}
	return map[string]any{"type": p.Type(), "print": ssh.FingerprintSHA256(p), "old": ssh.FingerprintLegacyMD5(p), "public": line, "bits": bits}, nil
}

func pack(k any, comment, pass string) (string, error) {
	var b *pem.Block
	var err error
	if pass != "" {
		b, err = ssh.MarshalPrivateKeyWithPassphrase(k.(crypto.PrivateKey), comment, []byte(pass))
	} else {
		b, err = ssh.MarshalPrivateKey(k.(crypto.PrivateKey), comment)
	}
	if err != nil {
		return "", err
	}
	return string(pem.EncodeToMemory(b)), nil
}

func makeKey(o js.Value) (any, error) {
	var k any
	var err error
	switch text(o, "type") {
	case "rsa":
		k, err = rsa.GenerateKey(rand.Reader, max(2048, number(o, "bits", 4096)))
	case "ecdsa":
		c := map[int]elliptic.Curve{384: elliptic.P384(), 521: elliptic.P521()}[number(o, "bits", 256)]
		if c == nil {
			c = elliptic.P256()
		}
		k, err = ecdsa.GenerateKey(c, rand.Reader)
	default:
		_, k, err = ed25519.GenerateKey(rand.Reader)
	}
	if err != nil {
		return nil, err
	}
	return written(k, o)
}

func written(k any, o js.Value) (any, error) {
	a, err := about(k, text(o, "comment"))
	if err != nil {
		return nil, err
	}
	if a["private"], err = pack(k, text(o, "comment"), text(o, "to")); err != nil {
		return nil, err
	}
	return a, nil
}

// readKey says what a key is, without giving it back.
func readKey(o js.Value) (any, error) {
	k, err := private(text(o, "private"), text(o, "passphrase"))
	if err != nil {
		return nil, err
	}
	return about(k, text(o, "comment"))
}

// writeKey gives a key in the form everybody knows, locked with `to` when that is given.
func writeKey(o js.Value) (any, error) {
	k, err := private(text(o, "private"), text(o, "passphrase"))
	if err != nil {
		return nil, err
	}
	return written(k, o)
}

// readPublic reads public keys, certificates and lines of a list of known servers.
func readPublic(o js.Value) (any, error) {
	if rest := []byte(text(o, "hosts")); len(rest) > 0 {
		l := []any{}
		for len(rest) > 0 {
			mark, names, k, comment, more, err := ssh.ParseKnownHosts(rest)
			if err != nil {
				if i := strings.IndexByte(string(rest), '\n'); i >= 0 { // a line nobody can read does not hide the others
					rest = rest[i+1:]
					continue
				}
				break
			}
			x := seen(k)
			x["names"], x["comment"], x["mark"] = list(names), comment, mark
			l = append(l, x)
			rest = more
		}
		return l, nil
	}
	l := []any{}
	for i, t := range strings.Split(text(o, "text"), "\n") {
		if t = strings.TrimSpace(t); t == "" || t[0] == '#' {
			continue
		}
		k, comment, options, _, err := ssh.ParseAuthorizedKey([]byte(t))
		if err != nil {
			continue
		}
		x := seen(k)
		x["comment"], x["options"], x["line"] = comment, list(options), i
		l = append(l, x)
	}
	return l, nil
}
