package main

import (
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net/netip"
	"strconv"
	"strings"
)

type profile struct {
	private, public, shared string // in hexadecimal, the way WireGuard's own door wants them
	addresses, dns          []netip.Addr
	allowed                 []netip.Prefix
	host, endpoint          string
	port                    uint16
	mtu, keep               int
	v6                      bool
}

func key(s string) (string, error) {
	b, err := base64.StdEncoding.DecodeString(s)
	if err != nil || len(b) != 32 {
		return "", errors.New("A key in the file isn't whole.")
	}
	return hex.EncodeToString(b), nil
}

// readProfile takes only what is known. Lines that would run a program are refused, not skipped.
func readProfile(text string) (*profile, error) {
	p := &profile{mtu: 1420, keep: 25}
	part, peers := "", 0
	for _, l := range strings.Split(strings.TrimPrefix(text, "\ufeff"), "\n") {
		if i := strings.IndexAny(l, "#;"); i >= 0 {
			l = l[:i]
		}
		if l = strings.TrimSpace(l); l == "" {
			continue
		}
		if strings.HasPrefix(l, "[") {
			part = strings.ToLower(l)
			if part == "[peer]" {
				peers++
			} else if part != "[interface]" {
				return nil, errors.New("The file has a part that isn't known.")
			}
			continue
		}
		k, v, ok := strings.Cut(l, "=")
		k, v = strings.ToLower(strings.TrimSpace(k)), strings.TrimSpace(v)
		if !ok {
			return nil, errors.New("A line of the file can't be read.")
		}
		var err error
		list := strings.FieldsFunc(v, func(r rune) bool { return r == ',' || r == ' ' })
		switch part + k {
		case "[interface]privatekey":
			p.private, err = key(v)
		case "[peer]publickey":
			p.public, err = key(v)
		case "[peer]presharedkey":
			p.shared, err = key(v)
		case "[interface]address":
			for _, s := range list {
				a, _, _ := strings.Cut(s, "/")
				ip, e := netip.ParseAddr(a)
				if e != nil {
					return nil, errors.New("The address in the file can't be read.")
				}
				p.addresses = append(p.addresses, ip)
				p.v6 = p.v6 || ip.Is6()
			}
		case "[interface]dns":
			for _, s := range list {
				if ip, e := netip.ParseAddr(s); e == nil { // the rest are search names, which aren't needed
					p.dns = append(p.dns, ip)
				}
			}
		case "[interface]mtu":
			n, e := strconv.Atoi(v)
			if e != nil || n < 576 || n > 9000 {
				return nil, errors.New("The packet size in the file can't be used.")
			}
			p.mtu = n
		case "[interface]listenport", "[interface]table", "[interface]fwmark", "[interface]saveconfig":
			// They speak of the computer's own network, which stays as it is.
		case "[peer]allowedips":
			for _, s := range list {
				if !strings.Contains(s, "/") {
					if strings.Contains(s, ":") {
						s += "/128"
					} else {
						s += "/32"
					}
				}
				n, e := netip.ParsePrefix(s)
				if e != nil {
					return nil, errors.New("The allowed addresses in the file can't be read.")
				}
				p.allowed = append(p.allowed, n.Masked())
			}
		case "[peer]endpoint":
			i := strings.LastIndex(v, ":")
			if i < 1 {
				return nil, errors.New("The server in the file can't be read.")
			}
			n, e := strconv.ParseUint(v[i+1:], 10, 16)
			if e != nil || n == 0 {
				return nil, errors.New("The server in the file can't be read.")
			}
			p.host, p.port, p.endpoint = strings.Trim(v[:i], "[]"), uint16(n), v
		case "[peer]persistentkeepalive":
			if n, e := strconv.Atoi(v); e == nil && n > 0 && n < 65536 {
				p.keep = n
			}
		case "[interface]preup", "[interface]postup", "[interface]predown", "[interface]postdown":
			return nil, errors.New("The file wants to run a program, which is never allowed.")
		default:
			return nil, fmt.Errorf("The file has a setting that isn't known: %.40q", k)
		}
		if err != nil {
			return nil, err
		}
	}
	switch {
	case peers > 1:
		return nil, errors.New("The file names more than one server.")
	case p.private == "":
		return nil, errors.New("The file has no private key.")
	case p.public == "" || p.host == "":
		return nil, errors.New("The file names no server.")
	case len(p.addresses) == 0:
		return nil, errors.New("The file gives no address.")
	case len(p.allowed) == 0:
		return nil, errors.New("The file allows no address behind the VPN.")
	}
	return p, nil
}

func (p *profile) uapi(at netip.AddrPort) string {
	b := &strings.Builder{}
	fmt.Fprintf(b, "private_key=%s\nreplace_peers=true\npublic_key=%s\n", p.private, p.public)
	if p.shared != "" {
		fmt.Fprintf(b, "preshared_key=%s\n", p.shared)
	}
	fmt.Fprintf(b, "endpoint=%s\npersistent_keepalive_interval=%d\nreplace_allowed_ips=true\n", at, p.keep)
	for _, n := range p.allowed {
		fmt.Fprintf(b, "allowed_ip=%s\n", n)
	}
	return b.String()
}
