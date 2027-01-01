//go:build js && wasm

package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/hmac"
	"crypto/rsa"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"hash"
	"math/big"
	"strconv"
	"strings"

	"golang.org/x/crypto/argon2"
	"golang.org/x/crypto/ssh"
)

// putty reads the key files of PuTTY, versions 2 and 3, as its manual describes them.
func putty(t, pass string) (any, error) {
	bad := coded{"ssh-key", "This PuTTY key cannot be read."}
	head, blocks := map[string]string{}, map[string][]byte{}
	lines := strings.Split(strings.ReplaceAll(t, "\r", ""), "\n")
	for i := 0; i < len(lines); i++ {
		name, v, ok := strings.Cut(lines[i], ": ")
		if !ok {
			continue
		}
		if n, more := strings.CutSuffix(name, "-Lines"); more {
			c, err := strconv.Atoi(v)
			if err != nil || c < 0 || i+c >= len(lines) {
				return nil, bad
			}
			b, err := base64.StdEncoding.DecodeString(strings.Join(lines[i+1:i+1+c], ""))
			if err != nil {
				return nil, bad
			}
			blocks[n] = b
			i += c
			continue
		}
		head[name] = v
	}
	version := "3"
	kind := head["PuTTY-User-Key-File-3"]
	if kind == "" {
		version, kind = "2", head["PuTTY-User-Key-File-2"]
	}
	pub, sec := blocks["Public"], blocks["Private"]
	if kind == "" || pub == nil || sec == nil {
		return nil, bad
	}
	locked := head["Encryption"] == "aes256-cbc"
	if !locked && head["Encryption"] != "none" {
		return nil, bad
	}
	if locked && pass == "" {
		return nil, coded{"ssh-locked", "This key is locked with a passphrase."}
	}
	var key, iv, macKey []byte
	var make1 func() hash.Hash
	if version == "3" {
		make1 = sha256.New
		if locked {
			salt, err := hex.DecodeString(head["Argon2-Salt"])
			mem, e1 := strconv.ParseUint(head["Argon2-Memory"], 10, 32)
			passes, e2 := strconv.ParseUint(head["Argon2-Passes"], 10, 32)
			wide, e3 := strconv.ParseUint(head["Argon2-Parallelism"], 10, 8)
			if err != nil || e1 != nil || e2 != nil || e3 != nil || mem > 1<<20 || passes < 1 || passes > 1000 || wide < 1 {
				return nil, bad
			}
			var d []byte
			switch head["Key-Derivation"] {
			case "Argon2id":
				d = argon2.IDKey([]byte(pass), salt, uint32(passes), uint32(mem), uint8(wide), 80)
			case "Argon2i":
				d = argon2.Key([]byte(pass), salt, uint32(passes), uint32(mem), uint8(wide), 80)
			default:
				return nil, coded{"ssh-key", "This PuTTY key is locked in a way the app does not know. Save it again in PuTTYgen with Argon2id."}
			}
			key, iv, macKey = d[:32], d[32:48], d[48:]
		}
	} else {
		make1 = sha1.New
		a, b := sha1.Sum([]byte("\x00\x00\x00\x00"+pass)), sha1.Sum([]byte("\x00\x00\x00\x01"+pass))
		key, iv = append(a[:], b[:12]...), make([]byte, 16)
		m := "putty-private-key-file-mac-key"
		if locked {
			m += pass
		}
		s := sha1.Sum([]byte(m))
		macKey = s[:]
	}
	if locked {
		if len(sec)%16 != 0 {
			return nil, bad
		}
		c, err := aes.NewCipher(key)
		if err != nil {
			return nil, bad
		}
		o := make([]byte, len(sec))
		cipher.NewCBCDecrypter(c, iv).CryptBlocks(o, sec)
		sec = o
	}
	m := hmac.New(make1, macKey)
	for _, x := range [][]byte{[]byte(kind), []byte(head["Encryption"]), []byte(head["Comment"]), pub, sec} {
		_ = binary.Write(m, binary.BigEndian, uint32(len(x)))
		m.Write(x)
	}
	if want, err := hex.DecodeString(head["Private-MAC"]); err != nil || !hmac.Equal(want, m.Sum(nil)) {
		if locked {
			return nil, coded{"ssh-locked-wrong", "That passphrase does not open this key."}
		}
		return nil, bad
	}
	p, err := ssh.ParsePublicKey(pub)
	if err != nil {
		return nil, bad
	}
	cp, ok := p.(ssh.CryptoPublicKey)
	if !ok {
		return nil, bad
	}
	take := func() []byte {
		if len(sec) < 4 {
			return nil
		}
		n := int(binary.BigEndian.Uint32(sec))
		if n < 0 || len(sec) < 4+n {
			return nil
		}
		x := sec[4 : 4+n]
		sec = sec[4+n:]
		return x
	}
	num := func() *big.Int { return new(big.Int).SetBytes(take()) }
	switch k := cp.CryptoPublicKey().(type) {
	case *rsa.PublicKey:
		d, a, b := num(), num(), num()
		r := &rsa.PrivateKey{PublicKey: *k, D: d, Primes: []*big.Int{a, b}}
		if r.Validate() != nil {
			return nil, bad
		}
		r.Precompute()
		return r, nil
	case ed25519.PublicKey:
		x := take()
		if len(x) != 32 {
			return nil, bad
		}
		e := ed25519.NewKeyFromSeed(x)
		if !e.Public().(ed25519.PublicKey).Equal(k) {
			return nil, bad
		}
		return e, nil
	case *ecdsa.PublicKey:
		d := num()
		size := (k.Curve.Params().BitSize + 7) / 8
		if d.Sign() == 0 || len(d.Bytes()) > size {
			return nil, bad
		}
		e, err := ecdsa.ParseRawPrivateKey(elliptic.Curve(k.Curve), d.FillBytes(make([]byte, size)))
		if err != nil || !e.PublicKey.Equal(k) {
			return nil, bad
		}
		return e, nil
	}
	return nil, bad
}
