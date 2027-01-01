import Foundation

/// Fetches parts of locked objects from public addresses, straight to disk. It can only send GET, and it has no sign-in to send:
/// no cookies, no stored passwords, no account. The one thing it may carry is the pass that Docker Hub gives to anybody,
/// and only to the host that wants it.
/// Downloads, not data tasks: on a Mac those let up to 22 MiB pile up in memory when the network was faster than the disk.
public final class Fetcher: NSObject, @unchecked Sendable {
    public struct Rules {
        /// Only for tests: addresses that begin with http.
        public var plainAddresses = false
        /// Where objects with the address `here` lie.
        public var folder: URL?
        public var tries = 4
        /// A longer pause is not waited for.
        public var patience: TimeInterval = 30
        public var silence: TimeInterval = 30
        /// How Radicle's parts are cut (core/src/places/radicle.js).
        public var radiclePiece = 3 * 1024 * 1024
        public var now: () -> Date = { Date() }
        public var wait: (TimeInterval) async throws -> Void = { try await Task.sleep(nanoseconds: UInt64($0 * 1_000_000_000)) }
        public init() {}
    }

    /// One request. All of it is used on the session's own queue, except `result` and `waiting`, which the lock guards.
    private final class Job {
        let want: Want
        var hops = 0, file: OpenFile?, whole = false, refused: Error?
        var result: Result<Job, Error>?, waiting: CheckedContinuation<Job, Error>?
        init(_ want: Want) { self.want = want }
    }
    private struct Want {
        let range: Range<Int>?
        /// How large everything at the address is. Nil for a short answer that is read as text.
        let total: Int?
        var most: Int { total ?? 65_536 }
    }
    /// An answer that is not the file.
    private struct Refusal: Error { let status: Int, answer: HTTPURLResponse }

    let rules: Rules
    private let lock = NSLock()
    private var jobs: [Int: Job] = [:], pauses: [String: Date] = [:], passes: [String: (text: String, until: Date)] = [:]
    private var session: URLSession!

    public init(_ rules: Rules = Rules()) {
        self.rules = rules
        super.init()
        Leftovers.sweep()
        let c = URLSessionConfiguration.ephemeral
        c.urlCache = nil
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.httpCookieStorage = nil
        c.httpShouldSetCookies = false
        c.httpCookieAcceptPolicy = .never
        c.urlCredentialStorage = nil
        c.timeoutIntervalForRequest = rules.silence
        c.timeoutIntervalForResource = 900
        c.waitsForConnectivity = false
        session = URLSession(configuration: c, delegate: self, delegateQueue: nil)
    }
    /// The session holds on to this object until it is told that it is over.
    public func close() { session.invalidateAndCancel() }

    // MARK: Objects

    /// Gets these bytes of an object. Its addresses are tried in turn, and those with a passing trouble again after a while.
    func get(_ object: StoredObject, _ bytes: Range<Int>) async throws -> Stored {
        guard !object.at.isEmpty else { throw Trouble.missing }
        var left = object.at, last = Trouble.missing
        for turn in 0 ..< max(1, rules.tries) {
            var again: [Address] = [], soonest: Date?, failing = false
            for a in left {
                do { return try await get(object, bytes, at: a) }
                catch let t as Trouble {
                    switch t {
                    case let .pause(until): soonest = min(soonest ?? until, until); again.append(a)
                    case .away: failing = true; again.append(a)
                    case .missing, .damaged: if last != .damaged { last = t }
                    default: throw t
                    }
                }
            }
            guard !again.isEmpty else { throw last }
            left = again
            let end: Trouble = failing ? .away : .pause(until: soonest ?? rules.now())
            if turn == rules.tries - 1 { throw end }
            var pause = 0.5 * pow(2, Double(turn))
            if !failing, let soonest { pause = max(0, soonest.timeIntervalSince(rules.now())) }
            guard pause <= rules.patience else { throw end }
            try await rules.wait(pause)
        }
        throw last
    }

    /// A part of a public file as it is, without anything to unlock. After an error or a stop, nothing is at `place`.
    public func save(_ bytes: Range<Int>, of url: URL, size: Int, to place: URL) async throws {
        let stored = try await get(StoredObject(name: "", key: [], size: size, at: [.file(url)]), bytes), out = try Output(place), step = Layout.frame
        let memory = UnsafeMutableRawPointer.allocate(byteCount: step, alignment: 16)
        defer { memory.deallocate() }
        do {
            for from in stride(from: bytes.lowerBound, to: bytes.upperBound, by: step) {
                try Task.checkCancellation()
                let part = from ..< min(bytes.upperBound, from + step)
                try stored.read(into: memory, part)
                try out.add(UnsafeRawBufferPointer(start: memory, count: part.count))
            }
            try out.finish()
        } catch { out.abandon(); throw error }
    }

    private func get(_ object: StoredObject, _ bytes: Range<Int>, at address: Address) async throws -> Stored {
        switch address {
        case .here:
            guard let folder = rules.folder, object.name.range(of: "^[a-z0-9]{1,60}$", options: .regularExpression) != nil,
                  let file = try? OpenFile(reading: folder.appendingPathComponent(object.name).path) else { throw Trouble.missing }
            guard file.size == object.size else { throw Trouble.damaged }
            return Stored([.init(file: file, bytes: 0 ..< object.size, at: 0)])
        case let .file(url):
            return Stored([try await fetch(url, Want(range: bytes, total: object.size)).part(bytes, object.size)])
        case let .docker(registry, repo, digest):
            guard let url = URL(string: "v2/\(repo)/blobs/sha256:\(digest)", relativeTo: registry)?.absoluteURL else { throw Trouble.missing }
            return Stored([try await layer(url, repo: repo, bytes, of: object.size)])
        case let .radicle(servers, repo):
            let size = rules.radiclePiece
            var parts: [Stored.Part] = []
            for i in bytes.lowerBound / size ... (bytes.upperBound - 1) / size {
                let place = i * size ..< min(object.size, (i + 1) * size)
                parts.append(try await piece("raw/\(repo)/head/parts/\(object.name)/\(i)", from: servers, place))
            }
            return Stored(parts)
        }
    }
    private func piece(_ path: String, from servers: [URL], _ place: Range<Int>) async throws -> Stored.Part {
        var last = Trouble.missing
        for s in servers {
            guard let url = URL(string: path, relativeTo: s)?.absoluteURL else { continue }
            do { return Stored.Part(file: try await fetch(url, Want(range: nil, total: place.count)).file, bytes: place, at: 0) }
            catch let t as Trouble { if t == .full { throw t }; if last == .missing || t == .away { last = t } }
        }
        throw last
    }

    // MARK: The pass for anybody

    private func layer(_ url: URL, repo: String, _ bytes: Range<Int>, of size: Int) async throws -> Stored.Part {
        let scope = "repository:\(repo):pull", id = "\(url.host ?? "") \(scope)"
        for turn in 0 ..< 2 {
            let pass = lock.withLock { passes[id] }.flatMap { $0.until > rules.now() ? $0.text : nil }
            do { return try await one(url, Want(range: bytes, total: size), pass: pass).part(bytes, size) }
            catch let r as Refusal where r.status == 401 && turn == 0 {
                lock.withLock { passes[id] = nil }
                try await newPass(r.answer.value(forHTTPHeaderField: "WWW-Authenticate") ?? "", scope, id)
            }
            catch let r as Refusal { throw trouble(r) }
        }
        throw Trouble.missing
    }
    private func newPass(_ challenge: String, _ scope: String, _ id: String) async throws {
        func said(_ name: String) -> String? {
            guard let r = challenge.range(of: "\(name)=\"[^\"]*\"", options: .regularExpression) else { return nil }
            return String(challenge[r].dropFirst(name.count + 2).dropLast())
        }
        guard let realm = said("realm"), var u = URLComponents(string: realm) else { throw Trouble.missing }
        u.queryItems = (u.queryItems ?? []) + [URLQueryItem(name: "service", value: said("service") ?? ""), URLQueryItem(name: "scope", value: scope)]
        guard let url = u.url else { throw Trouble.missing }
        struct Answer: Decodable { let token: String?, access_token: String?, expires_in: Double? }
        let file = try await fetch(url, Want(range: nil, total: nil)).file, size = file.size
        guard size > 0, size <= 65_536 else { throw Trouble.away }
        var bytes = [UInt8](repeating: 0, count: size)
        try bytes.withUnsafeMutableBytes { try Stored([.init(file: file, bytes: 0 ..< size, at: 0)]).read(into: $0.baseAddress!, 0 ..< size) }
        guard let a = try? JSONDecoder().decode(Answer.self, from: Data(bytes)), let text = a.token ?? a.access_token else { throw Trouble.away }
        lock.withLock { passes[id] = (text, rules.now().addingTimeInterval(max(30, (a.expires_in ?? 60) - 30))) }
    }

    // MARK: One request

    private struct Got {
        let file: OpenFile, whole: Bool
        /// A place that does not know ranges sent all of it, and the right part is used from there.
        func part(_ bytes: Range<Int>, _ size: Int) -> Stored.Part { Stored.Part(file: file, bytes: whole ? 0 ..< size : bytes, at: 0) }
    }
    private func fetch(_ url: URL, _ want: Want) async throws -> Got {
        do { return try await one(url, want, pass: nil) } catch let r as Refusal { throw trouble(r) }
    }

    private func allowed(_ url: URL) -> Bool {
        (url.scheme == "https" || (rules.plainAddresses && url.scheme == "http")) && url.host != nil && url.user == nil && url.password == nil
    }
    private func request(_ url: URL, _ range: Range<Int>?) -> URLRequest {
        var r = URLRequest(url: url)
        r.httpMethod = "GET"
        r.httpShouldHandleCookies = false
        r.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        r.setValue("Material-Storage", forHTTPHeaderField: "User-Agent")
        if let range { r.setValue("bytes=\(range.lowerBound)-\(range.upperBound - 1)", forHTTPHeaderField: "Range") }
        return r
    }

    private func one(_ url: URL, _ want: Want, pass: String?) async throws -> Got {
        try Task.checkCancellation()
        guard allowed(url), let host = url.host else { throw Trouble.missing }
        if let until = lock.withLock({ pauses[host] }), until > rules.now() { throw Trouble.pause(until: until) }
        var r = request(url, want.range)
        if let pass { r.setValue("Bearer \(pass)", forHTTPHeaderField: "Authorization") }
        let task = session.downloadTask(with: r), job = Job(want)
        lock.withLock { jobs[task.taskIdentifier] = job }
        Leftovers.begin()
        let done: Job = try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { c in
                let early: Result<Job, Error>? = lock.withLock { if job.result == nil { job.waiting = c }; return job.result }
                if let early { c.resume(with: early) } else { task.resume() }
            }
        } onCancel: { task.cancel() }
        guard let file = done.file else { throw Trouble.away }
        return Got(file: file, whole: done.whole)
    }

    private func trouble(_ r: Refusal) -> Trouble {
        func h(_ n: String) -> String? { r.answer.value(forHTTPHeaderField: n) }
        let after = h("Retry-After").flatMap(Double.init)
        if r.status == 429 || (r.status == 403 && (after != nil || h("X-RateLimit-Remaining") == "0")) {
            let reset = h("X-RateLimit-Reset").flatMap(Double.init).map { Date(timeIntervalSince1970: $0) }
            let until = after.map { rules.now().addingTimeInterval($0) } ?? reset.flatMap { $0 > rules.now() ? $0 : nil } ?? rules.now().addingTimeInterval(60)
            if let host = r.answer.url?.host { lock.withLock { pauses[host] = until } }
            return .pause(until: until)
        }
        switch r.status {
        case 408, 500...: return .away
        case 401, 403, 404, 410, 451: return .missing
        default: return .damaged
        }
    }
}

extension Fetcher: URLSessionDownloadDelegate {
    private func job(_ t: URLSessionTask) -> Job? { lock.withLock { jobs[t.taskIdentifier] } }

    /// How many bytes belong to this answer, or why it is not wanted.
    private func check(_ answer: URLResponse?, _ job: Job) throws -> Int? {
        guard let h = answer as? HTTPURLResponse else { throw Trouble.away }
        guard h.statusCode == 200 || h.statusCode == 206 else { throw Refusal(status: h.statusCode, answer: h) }
        if let coded = h.value(forHTTPHeaderField: "Content-Encoding"), coded.lowercased() != "identity" { throw Trouble.damaged }
        guard let total = job.want.total else { return nil }
        if h.statusCode == 206 {
            guard let r = job.want.range, h.value(forHTTPHeaderField: "Content-Range") == "bytes \(r.lowerBound)-\(r.upperBound - 1)/\(total)" else { throw Trouble.damaged }
            return r.count
        }
        guard h.expectedContentLength < 0 || h.expectedContentLength == Int64(total) else { throw Trouble.damaged }
        job.whole = true
        return total
    }

    public func urlSession(_: URLSession, downloadTask t: URLSessionDownloadTask, didWriteData _: Int64, totalBytesWritten n: Int64, totalBytesExpectedToWrite _: Int64) {
        guard let job = job(t), job.refused == nil else { return }
        do { if n > Int64(try check(t.response, job) ?? job.want.most) { throw Trouble.damaged } } catch { job.refused = error; t.cancel() }
    }
    public func urlSession(_: URLSession, downloadTask t: URLSessionDownloadTask, didFinishDownloadingTo place: URL) {
        guard let job = job(t), job.refused == nil else { return }
        do {
            let want = try check(t.response, job), file = try OpenFile(reading: place.path)
            guard want == nil || file.size == want else { throw Trouble.away }
            job.file = file
        } catch { job.refused = error }
    }
    public func urlSession(_: URLSession, task t: URLSessionTask, didCompleteWithError error: Error?) {
        guard let job = job(t) else { return }
        let result: Result<Job, Error>
        if let refused = job.refused { result = .failure(refused) } else if let error { result = .failure(Fetcher.cause(error)) } else { result = .success(job) }
        if case .failure = result { Leftovers.end(failed: true) } else { Leftovers.end(failed: false) }
        let waiting: CheckedContinuation<Job, Error>? = lock.withLock { jobs[t.taskIdentifier] = nil; job.result = result; defer { job.waiting = nil }; return job.waiting }
        waiting?.resume(with: result)
    }
    /// The next address gets a request of its own, without anything that was meant for the one before.
    public func urlSession(_: URLSession, task t: URLSessionTask, willPerformHTTPRedirection _: HTTPURLResponse, newRequest: URLRequest, completionHandler done: @escaping (URLRequest?) -> Void) {
        guard let job = job(t), let url = newRequest.url, allowed(url), job.hops < 5 else { return done(nil) }
        job.hops += 1
        done(request(url, job.want.range))
    }
    public func urlSession(_: URLSession, task _: URLSessionTask, didReceive c: URLAuthenticationChallenge, completionHandler done: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        // Whether the server is the right one is checked as always. Nobody else gets an answer.
        done(c.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust ? .performDefaultHandling : .rejectProtectionSpace, nil)
    }

    private static func cause(_ error: Error) -> Error {
        var e: NSError? = error as NSError
        if e?.domain == NSURLErrorDomain, e?.code == NSURLErrorCancelled { return CancellationError() }
        let writing = e?.domain == NSURLErrorDomain && [NSURLErrorCannotCreateFile, NSURLErrorCannotWriteToFile].contains(e?.code ?? 0)
        while let x = e {
            if x.domain == NSPOSIXErrorDomain, x.code == Int(ENOSPC) || x.code == Int(EDQUOT) { return Trouble.full }
            e = x.userInfo[NSUnderlyingErrorKey] as? NSError
        }
        return writing ? Trouble.full : Trouble.away
    }
}

/// The system may leave the file of a download that failed or was stopped in the temporary folder, perhaps to go on with it later.
/// That folder belongs to this program alone, so such files are deleted as soon as no download runs. What a stopped program left
/// goes when the next `Fetcher` is made.
enum Leftovers {
    static let prefix = "CFNetworkDownload_"
    private static let lock = NSLock()
    private static var running = 0, some = false

    static func begin() { lock.withLock { running += 1 } }
    static func end(failed: Bool) { lock.withLock { running -= 1; some = some || failed; if some { clean() } } }
    static func sweep() { lock.withLock { some = true; clean() } }
    private static func clean() {
        guard running == 0 else { return }
        some = false
        let folder = NSTemporaryDirectory() as NSString
        for n in (try? FileManager.default.contentsOfDirectory(atPath: folder as String)) ?? [] where n.hasPrefix(prefix) { unlink(folder.appendingPathComponent(n)) }
    }
}
