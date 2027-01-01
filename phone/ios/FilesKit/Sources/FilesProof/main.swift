// Opens the large examples as an extension would, and says how much memory that took.
//   FilesProof <folder with plan.json> <output folder> <name of a file> [<another one to open at the same time>]
// The last line is JSON: { "start", "warm", "peak", "growth", "seconds" }, with bytes as the kernel counts them against a limit.
import FilesExamples
import FilesKit
import Foundation

#if os(macOS)
func memory() -> (now: Int, most: Int) {
    var r = rusage_info_v4()
    let state = withUnsafeMutablePointer(to: &r) { $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(getpid(), RUSAGE_INFO_V4, $0) } }
    precondition(state == 0)
    return (Int(r.ri_phys_footprint), Int(r.ri_lifetime_max_phys_footprint))
}
func stop(_ why: String) -> Never { FileHandle.standardError.write(Data("\(why)\n".utf8)); exit(1) }

let args = CommandLine.arguments
guard args.count > 3 else { stop("FilesProof <folder> <output folder> <file> [<file>]") }
let folder = URL(fileURLWithPath: args[1]), out = URL(fileURLWithPath: args[2]), names = Array(args[3...])

/// The list of the examples is large itself, so it is gone before anything is measured.
func prepare(_ s: StandIn) throws -> (Index, [(id: String, size: Int, sha: String)]) {
    try autoreleasepool {
        let all = try Examples.read(folder.appendingPathComponent("plan.json"))
        let index = try all.index(all.files, in: out) { [s.file("ok", $0.name)] }
        return (index, (["small.bin"] + names).map { n in
            guard let i = all.files.firstIndex(where: { $0.name == n }) else { stop("There is no \(n).") }
            return (String(i), all.files[i].size, all.files[i].sha256)
        })
    }
}

let server = try StandIn(folder: folder)
let (index, files) = try prepare(server)
var rules = Fetcher.Rules()
rules.plainAddresses = true
let fetcher = Fetcher(rules), opener = Opener(index, fetcher), start = memory().now
// The first connection wakes up the networking of the system, which takes the same memory for every file.
let first = out.appendingPathComponent("first")
try await opener.open(index.item(files[0].id), to: first)
let warm = memory(), began = Date()
/// Shows where memory goes up: a line for each time that it was more than ever, and what it was while the file grew.
let watch = Task.detached {
    var most = 0, n = 0
    while !Task.isCancelled {
        let m = memory().now
        if m > most + 524_288 || n % 200 == 0 { print("  \(String(format: "%.2f", Date().timeIntervalSince(began))) s: \(m)"); most = max(m, most) }
        n += 1
        try await Task.sleep(nanoseconds: 10_000_000)
    }
}
try await withThrowingTaskGroup(of: Void.self) { g in
    for (n, f) in files.dropFirst().enumerated() { g.addTask { try await opener.open(index.item(f.id), to: out.appendingPathComponent("opened \(n)")) } }
    try await g.waitForAll()
}
watch.cancel()
let seconds = Date().timeIntervalSince(began), peak = memory().most
for (n, f) in files.dropFirst().enumerated() {
    let file = out.appendingPathComponent("opened \(n)")
    guard try sha256(file) == f.sha else { stop("\(names[n]) is not the same.") }
    try FileManager.default.removeItem(at: file)
}
try FileManager.default.removeItem(at: first)
print("\(names.joined(separator: " and ")): right, \(files.dropFirst().reduce(0) { $0 + $1.size }) bytes")
print("{\"start\": \(start), \"warm\": \(warm.now), \"before\": \(warm.most), \"peak\": \(peak), \"growth\": \(peak - warm.now), \"seconds\": \(String(format: "%.1f", seconds))}")
#else
fatalError("This program is for a Mac.")
#endif
