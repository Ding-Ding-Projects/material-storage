import CryptoKit
import Foundation
import Network
import Security

/// Connections to a server of a person's own, whose certificate nobody official vouches for. Checking is never switched
/// off: a certificate is either one the phone trusts for that name, or exactly the one the person looked at and agreed to.
/// It is compared while the connection is being set up, so not one byte of the app reaches anything else. Plain
/// connections are only for SSH, which locks itself and compares the key of the server on its own. Nothing here
/// belongs to the iPhone alone, so the same code is tried on a Mac.
final class PinnedLines {
    /// What a server showed, or what stood in the way.
    struct Seen {
        var line: String?, trouble: String?, why: String?, pin: String?, der: Data?, trusted = false, port: Int?
        var told: [String: Any] {
            var o: [String: Any] = ["trusted": trusted]
            if let line { o["line"] = line }
            if let trouble { o["trouble"] = trouble }
            if let why { o["why"] = why }
            if let pin { o["pin"] = pin }
            if let port { o["port"] = port }
            if let der { o["der"] = der.base64EncodedString() }
            return o
        }
    }

    private let queue = DispatchQueue(label: "material-storage.proxmox")
    private var lines: [String: NWConnection] = [:], plains = Set<String>(), next = 0
    private final class Door { let at: NWListener; var came: [String] = [], waits: ((String?) -> Void)?; init(_ at: NWListener) { self.at = at } }
    private var doors: [String: Door] = [:]

    static func print(_ der: Data) -> String { SHA256.hash(data: der).map { String(format: "%02X", $0) }.joined(separator: ":") }

    private static func trouble(_ e: NWError) -> String {
        switch e {
        case .dns: return "name"
        case .tls: return "tls"
        case .posix(let c):
            switch c {
            case .ECONNREFUSED: return "refused"
            case .ETIMEDOUT: return "timeout"
            case .EADDRINUSE: return "used"
            case .EACCES: return "rights"
            case .EHOSTUNREACH, .ENETUNREACH, .ENETDOWN, .EHOSTDOWN: return "unreachable"
            default: return "lost"
            }
        default: return "lost"
        }
    }

    /// Everything from here on happens on the one queue, so nothing is ever changed from two sides.
    private func open(_ host: String, _ port: Int, pin: String?, looking: Bool, plain: Bool = false, _ done: @escaping (Seen, NWConnection?) -> Void) {
        guard let at = NWEndpoint.Port(rawValue: UInt16(clamping: port)), port > 0, !host.isEmpty else { done(Seen(trouble: "name"), nil); return }
        var seen = Seen(), over = false
        let tls = NWProtocolTLS.Options(), o = tls.securityProtocolOptions
        sec_protocol_options_set_min_tls_protocol_version(o, .TLSv12)
        sec_protocol_options_add_tls_application_protocol(o, "http/1.1")
        sec_protocol_options_set_verify_block(o, { _, given, answer in
            let trust = sec_trust_copy_ref(given).takeRetainedValue()
            guard let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate], let first = chain.first else { answer(false); return }
            let der = SecCertificateCopyData(first) as Data
            seen.der = der
            seen.pin = Self.print(der)
            SecTrustSetPolicies(trust, SecPolicyCreateSSL(true, host as CFString))
            seen.trusted = SecTrustEvaluateWithError(trust, nil)
            // Somebody who only looks goes no further than this, and nothing was said.
            answer(!looking && (pin == nil ? seen.trusted : pin == seen.pin))
        }, queue)
        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        tcp.connectionTimeout = 15
        let c = NWConnection(host: NWEndpoint.Host(host), port: at, using: NWParameters(tls: plain ? nil : tls, tcp: tcp))
        let finish: (String?, String?) -> Void = { trouble, why in
            guard !over else { return }
            over = true
            if let trouble {
                c.cancel()
                let other = seen.der != nil && (pin == nil ? !seen.trusted : pin != seen.pin)
                seen.trouble = looking && seen.der != nil ? nil : other ? "certificate" : trouble
                seen.why = seen.trouble == nil ? nil : why
                done(seen, nil)
            } else { done(seen, c) }
        }
        c.stateUpdateHandler = { state in
            switch state {
            case .ready: finish(nil, nil)
            case .failed(let e): finish(Self.trouble(e), e.localizedDescription)
            // Without the phone's leave for the own network a connection waits for ever instead of failing.
            case .waiting(let e):
                if case .posix(.EPERM) = e { finish("local", nil) } else if c.currentPath?.unsatisfiedReason == .localNetworkDenied { finish("local", nil) } else { finish(Self.trouble(e), e.localizedDescription) }
            default: break
            }
        }
        queue.asyncAfter(deadline: .now() + 20) { finish("timeout", nil) }
        c.start(queue: queue)
    }

    /// Reads the certificate. Nothing is sent.
    func look(_ host: String, _ port: Int, _ done: @escaping (Seen) -> Void) {
        queue.async { self.open(host, port, pin: nil, looking: true) { seen, c in c?.cancel(); done(seen) } }
    }

    /// A connection that is certainly the right one.
    func dial(_ host: String, _ port: Int, pin: String?, _ done: @escaping (Seen) -> Void) {
        queue.async {
            self.open(host, port, pin: pin, looking: false) { seen, c in
                var seen = seen
                if let c { self.next += 1; seen.line = "line-\(self.next)"; self.lines[seen.line!] = c; c.stateUpdateHandler = nil }
                done(seen)
            }
        }
    }

    private func keep(_ c: NWConnection) -> String { next += 1; let line = "line-\(next)"; lines[line] = c; c.stateUpdateHandler = nil; return line }

    /// A connection for what locks itself.
    func plain(_ host: String, _ port: Int, _ done: @escaping (Seen) -> Void) {
        queue.async {
            self.open(host, port, pin: nil, looking: false, plain: true) { seen, c in
                var seen = seen
                if let c { seen.line = self.keep(c); self.plains.insert(seen.line!) }
                done(seen)
            }
        }
    }

    /// Says that nothing more comes from here.
    func finish(_ line: String) { queue.async { if self.plains.contains(line) { self.lines[line]?.send(content: nil, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { _ in }) } } }

    /// A port of this phone.
    func door(_ host: String, _ port: Int, _ done: @escaping (Seen) -> Void) {
        queue.async {
            let p = NWParameters.tcp, at = NWEndpoint.Port(rawValue: UInt16(clamping: port)) ?? .any, all = host == "0.0.0.0" || host == "::"
            if !all { p.requiredLocalEndpoint = .hostPort(host: NWEndpoint.Host(host), port: at) }
            guard let l = all ? try? NWListener(using: p, on: at) : try? NWListener(using: p) else { done(Seen(trouble: "used")); return }
            self.next += 1
            let name = "door-\(self.next)", door = Door(l)
            var over = false
            l.newConnectionHandler = { c in
                c.stateUpdateHandler = { s in
                    switch s {
                    case .ready:
                        guard self.doors[name] != nil else { c.cancel(); return }
                        let line = self.keep(c)
                        self.plains.insert(line)
                        if let w = door.waits { door.waits = nil; w(line) } else { door.came.append(line) }
                    case .failed: c.cancel()
                    default: break
                    }
                }
                c.start(queue: self.queue)
            }
            let end: (NWError?) -> Void = { e in
                if over { if e != nil { self.close(name) }; return }
                over = true
                if let e { l.cancel(); done(Seen(trouble: Self.trouble(e), why: e.localizedDescription)) } else { self.doors[name] = door; done(Seen(line: name, port: l.port.map { Int($0.rawValue) })) }
            }
            l.stateUpdateHandler = { s in
                switch s {
                case .ready: end(nil)
                case .failed(let e), .waiting(let e): end(e)
                default: break
                }
            }
            l.start(queue: self.queue)
        }
    }

    /// Waits for somebody at a door. Nothing once it is closed.
    func came(_ name: String, _ done: @escaping (String?) -> Void) {
        queue.async {
            guard let d = self.doors[name] else { done(nil); return }
            if d.came.isEmpty { d.waits = done } else { done(d.came.removeFirst()) }
        }
    }
    private func close(_ name: String) { guard let d = doors.removeValue(forKey: name) else { return }; d.at.cancel(); for l in d.came { drop(l) }; d.waits?(nil); d.waits = nil }

    enum Heard { case data(Data), end, lost(String) }

    /// Waits for bytes.
    func read(_ line: String, _ done: @escaping (Heard) -> Void) {
        queue.async {
            guard let c = self.lines[line] else { done(.end); return }
            c.receive(minimumIncompleteLength: 1, maximumLength: 1 << 17) { data, _, last, error in
                if let data, !data.isEmpty { done(.data(data)); return }
                let asked = self.lines[line] == nil
                // The other side of a plain one may have said all it has and still listen.
                if error != nil || !self.plains.contains(line) { self.drop(line) }
                if let error, !asked, !last { done(.lost(error.localizedDescription)) } else { done(.end) }
            }
        }
    }

    func write(_ line: String, _ data: Data, _ done: @escaping (String?) -> Void) {
        queue.async {
            guard let c = self.lines[line] else { done("The connection is closed."); return }
            c.send(content: data, completion: .contentProcessed { done($0?.localizedDescription) })
        }
    }

    private func drop(_ line: String) { plains.remove(line); close(line); lines.removeValue(forKey: line)?.cancel() }
    func shut(_ line: String) { queue.async { self.drop(line) } }
    func shutAll() { queue.async { for line in Array(self.doors.keys) + Array(self.lines.keys) { self.drop(line) } } }

    /// Servers in the same home network. Only asked for by a person, and only whether the one port answers.
    func find(_ port: Int, _ done: @escaping ([String]) -> Void) {
        var near: [String] = [], list: UnsafeMutablePointer<ifaddrs>?
        if getifaddrs(&list) == 0 {
            defer { freeifaddrs(list) }
            var at = list
            while let i = at?.pointee {
                at = i.ifa_next
                guard let a = i.ifa_addr, a.pointee.sa_family == UInt8(AF_INET), i.ifa_flags & UInt32(IFF_UP) != 0, i.ifa_flags & UInt32(IFF_LOOPBACK) == 0 else { continue }
                let n = a.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { UInt32(bigEndian: $0.pointee.sin_addr.s_addr) }
                guard n >> 24 == 10 || n >> 16 == 0xC0A8 || n >> 20 == 0xAC1 else { continue }
                let net = "\(n >> 24).\(n >> 16 & 255).\(n >> 8 & 255)."
                if !near.contains(net) { near.append(net) }
            }
        }
        var waiting = near.prefix(3).flatMap { net in (1...254).map { "\(net)\($0)" } }, found: [String] = [], busy = 0
        guard let p = NWEndpoint.Port(rawValue: UInt16(clamping: port)) else { done([]); return }
        func go() {
            while busy < 48, !waiting.isEmpty {
                let host = waiting.removeFirst(), c = NWConnection(host: NWEndpoint.Host(host), port: p, using: .tcp)
                busy += 1
                var over = false
                let end: (Bool) -> Void = { yes in
                    guard !over else { return }
                    over = true; busy -= 1; c.cancel()
                    if yes { found.append(host) }
                    if busy == 0, waiting.isEmpty { done(found) } else { go() }
                }
                c.stateUpdateHandler = { s in
                    switch s {
                    case .ready: end(true)
                    case .failed, .waiting: end(false)
                    default: break
                    }
                }
                queue.asyncAfter(deadline: .now() + 0.8) { end(false) }
                c.start(queue: queue)
            }
        }
        queue.async { if waiting.isEmpty { done([]) } else { go() } }
    }
}
