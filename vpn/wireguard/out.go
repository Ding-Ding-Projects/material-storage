package main

import (
	"errors"
	"net"
	"net/netip"
	"sync"
	"time"

	"golang.zx2c4.com/wireguard/conn"
)

// outward is a way to one server that opens no port for others. The usual kind listens on every address of the
// computer, and Windows then asks an administrator whether the program may be reached from outside. It need not be:
// it always speaks first, and only the server answers. A socket that is connected to the server hears nobody else.
type outward struct {
	mu   sync.Mutex
	open chan struct{} // closed with the bind
	c    *net.UDPConn
	to   netip.AddrPort
	ep   conn.Endpoint
	new  chan struct{} // closed when there is another socket
}

func (o *outward) Open(uint16) ([]conn.ReceiveFunc, uint16, error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.open != nil {
		return nil, 0, conn.ErrBindAlreadyOpen
	}
	o.open, o.new = make(chan struct{}), make(chan struct{})
	open := o.open
	return []conn.ReceiveFunc{func(b [][]byte, sizes []int, eps []conn.Endpoint) (int, error) { return o.receive(open, b, sizes, eps) }}, 0, nil
}

func (o *outward) receive(open chan struct{}, b [][]byte, sizes []int, eps []conn.Endpoint) (int, error) {
	for {
		o.mu.Lock()
		c, ep, next := o.c, o.ep, o.new
		if o.open != open {
			c = nil
		}
		o.mu.Unlock()
		if c == nil { // nothing was sent yet, so nothing can come
			select {
			case <-open:
				return 0, net.ErrClosed
			case <-next:
				continue
			}
		}
		n, err := c.Read(b[0])
		if err == nil {
			sizes[0], eps[0] = n, ep
			return 1, nil
		}
		select {
		case <-open:
			return 0, net.ErrClosed
		case <-next: // it was closed for another one
		case <-time.After(200 * time.Millisecond): // the server's computer says that nobody listens there. It may come back.
		}
	}
}

func (o *outward) Send(b [][]byte, ep conn.Endpoint) error {
	e, ok := ep.(*conn.StdNetEndpoint)
	if !ok {
		return conn.ErrWrongEndpointType
	}
	o.mu.Lock()
	if o.open == nil {
		o.mu.Unlock()
		return net.ErrClosed
	}
	if o.c == nil || o.to != e.AddrPort {
		c, err := net.DialUDP("udp", nil, net.UDPAddrFromAddrPort(e.AddrPort))
		if err != nil {
			o.mu.Unlock()
			return err
		}
		_, _ = c.SetReadBuffer(7<<20), c.SetWriteBuffer(7<<20)
		if o.c != nil {
			_ = o.c.Close()
		}
		o.c, o.to, o.ep = c, e.AddrPort, ep
		close(o.new)
		o.new = make(chan struct{})
	}
	c := o.c
	o.mu.Unlock()
	for _, x := range b {
		// The first write after "nobody listens there" only brings that news, so it is done once more.
		if _, err := c.Write(x); err != nil && !errors.Is(err, net.ErrClosed) {
			if _, err = c.Write(x); err != nil { // this computer may be in another network now, so the next one starts anew
				o.mu.Lock()
				if o.c == c {
					_ = c.Close()
					o.c = nil
				}
				o.mu.Unlock()
				return err
			}
		}
	}
	return nil
}

func (o *outward) Close() error {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.open != nil {
		close(o.open)
		o.open = nil
	}
	if o.c != nil {
		_ = o.c.Close()
		o.c = nil
	}
	return nil
}

func (o *outward) SetMark(uint32) error { return nil }
func (o *outward) BatchSize() int       { return 1 }
func (o *outward) ParseEndpoint(s string) (conn.Endpoint, error) {
	a, err := netip.ParseAddrPort(s)
	if err != nil {
		return nil, err
	}
	return &conn.StdNetEndpoint{AddrPort: a}, nil
}
