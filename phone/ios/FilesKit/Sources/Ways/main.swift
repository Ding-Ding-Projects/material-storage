// A trial of ways to download, to be removed: Try <folder> <way> <size of a part in KiB> <total in MiB>
import FilesExamples
import Foundation

func memory() -> (Int, Int) {
    var r = rusage_info_v4()
    _ = withUnsafeMutablePointer(to: &r) { $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(getpid(), RUSAGE_INFO_V4, $0) } }
    return (Int(r.ri_phys_footprint), Int(r.ri_lifetime_max_phys_footprint))
}
let a = CommandLine.arguments, folder = URL(fileURLWithPath: a[1]), way = a[2], part = Int(a[3])! * 1024, total = Int(a[4])! << 20
func name() throws -> (String, Int) { let o = try autoreleasepool { try Examples.read(folder.appendingPathComponent("plan.json")).objects.max { $0.size < $1.size }! }; return (o.name, o.size) }
let (object, size) = try name(), server = try StandIn(folder: folder), url = server.place.appendingPathComponent("ok/\(object)")

func file() -> Int32 { var n = Array((NSTemporaryDirectory() + "try-XXXXXX").utf8CString); let f = mkstemp(&n); unlink(n); return f }
final class D: NSObject, URLSessionDataDelegate, URLSessionDownloadDelegate {
    let done = DispatchSemaphore(value: 0)
    var fd: Int32 = -1, count = 0, most = 0, calls = 0
    func urlSession(_: URLSession, dataTask t: URLSessionDataTask, didReceive d: Data) {
        calls += 1; most = max(most, d.count)
        if way == "hold" { t.suspend() }
        autoreleasepool { if way != "nowhere" { for r in d.regions { r.withUnsafeBytes { _ = write(fd, $0.baseAddress!, $0.count) } } } }
        count += d.count
        if way == "hold" { t.resume() }
    }
    func urlSession(_: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo u: URL) { var s = stat(); stat(u.path, &s); count += Int(s.st_size) }
    func urlSession(_: URLSession, task: URLSessionTask, didCompleteWithError e: Error?) { if let e { print(e) }; done.signal() }
}
let d = D(), c = URLSessionConfiguration.ephemeral
c.urlCache = nil
let q = OperationQueue()
q.maxConcurrentOperationCount = 1
if way == "high" { q.qualityOfService = .userInteractive }
let s = URLSession(configuration: c, delegate: d, delegateQueue: q)
func get(_ from: Int, _ n: Int) {
    autoreleasepool {
        var r = URLRequest(url: url)
        r.setValue("bytes=\(from)-\(from + n - 1)", forHTTPHeaderField: "Range")
        if way == "stream" {
            // The older interface hands out bytes only when they are asked for.
            let m = CFHTTPMessageCreateRequest(nil, "GET" as CFString, url as CFURL, kCFHTTPVersion1_1).takeRetainedValue()
            CFHTTPMessageSetHeaderFieldValue(m, "Range" as CFString, "bytes=\(from)-\(from + n - 1)" as CFString)
            let i = CFReadStreamCreateForHTTPRequest(nil, m).takeRetainedValue()
            CFReadStreamOpen(i)
            let b = UnsafeMutablePointer<UInt8>.allocate(capacity: 65_536)
            while true { let k = CFReadStreamRead(i, b, 65_536); if k <= 0 { break }; write(d.fd, b, k); d.count += k }
            b.deallocate(); CFReadStreamClose(i)
            return
        }
        (way == "download" ? s.downloadTask(with: r) : s.dataTask(with: r)).resume()
        d.done.wait()
    }
}
d.fd = file(); get(0, 65_536); close(d.fd)
d.count = 0
let warm = memory().0, began = Date()
var at = 0, trace: [Int] = [], n = 0
while d.count < total {
    d.fd = file()
    let before = d.count, want = min(part, size - at)
    get(at, want)
    if d.count - before != want { print("short: \(d.count - before)"); break }
    close(d.fd)
    at += want; if at >= size { at = 0 }
    n += 1
    if n % max(1, total / part / 8) == 0 { trace.append((memory().0 - warm) >> 10) }
}
print("\(way) \(part >> 10) KiB: growth \((memory().1 - warm) >> 10) KiB, along the way \(trace), \(String(format: "%.1f", Date().timeIntervalSince(began))) s, \(d.calls) calls, largest \(d.most)")
