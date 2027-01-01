import Foundation
import os

/// Memory as the kernel counts it against the limit of this program.
enum Memory {
    /// Now, the most since the program began, and what is left before the limit. The kernel does not always say the last one.
    static func read() -> (now: Int, most: Int, left: Int) {
        var info = task_vm_info_data_t(), count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        let state = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) } }
        guard state == KERN_SUCCESS else { return (0, 0, 0) }
        return (Int(info.phys_footprint), Int(info.ledger_phys_footprint_peak), Int(clamping: info.limit_bytes_remaining))
    }
    static func say(_ n: Int) -> String { String(format: "%.1f MB", Double(n) / 1_048_576) }
}

/// Looks at the memory every 20 milliseconds while something is being done.
final class Meter: @unchecked Sendable {
    final class Work {
        fileprivate(set) var most = 0, together = 1
        fileprivate let began = DispatchTime.now()
        var seconds: Double { Double(DispatchTime.now().uptimeNanoseconds - began.uptimeNanoseconds) / 1e9 }
    }
    private let lock = NSLock(), queue = DispatchQueue(label: "material-storage.meter")
    private var works: [Work] = [], timer: DispatchSourceTimer?

    func begin() -> Work {
        let w = Work()
        lock.withLock {
            works.append(w)
            look()
            guard timer == nil else { return }
            let t = DispatchSource.makeTimerSource(queue: queue)
            t.schedule(deadline: .now(), repeating: .milliseconds(20))
            t.setEventHandler { [weak self] in self?.lock.withLock { self?.look() } }
            t.resume()
            timer = t
        }
        return w
    }
    /// How it went, in words: how long, the most memory, and how many things went on at once.
    func end(_ w: Work) -> String {
        lock.withLock {
            look()
            works.removeAll { $0 === w }
            if works.isEmpty { timer?.cancel(); timer = nil }
            return String(format: "%.2f s, ", w.seconds) + "\(Memory.say(w.most)) at most" + (w.together > 1 ? ", \(w.together) at once" : "")
        }
    }
    private func look() {
        let now = Memory.read().now
        for w in works { w.most = max(w.most, now); w.together = max(w.together, works.count) }
    }
}

/// What happened in a run, a line for each thing. It lies in the shared folder, so the app can send it too.
final class Journal: @unchecked Sendable {
    let file: URL
    private let lock = NSLock()

    init(_ run: String) {
        let folder = Place.folder.flatMap { f in (try? FileManager.default.createDirectory(at: f, withIntermediateDirectories: true)).map { f } }
        file = (folder ?? FileManager.default.temporaryDirectory).appendingPathComponent("\(run).txt")
    }
    static func time(_ d: Date = Date()) -> String { ISO8601DateFormatter.string(from: d, timeZone: .current, formatOptions: [.withInternetDateTime]) }

    func add(_ line: String) {
        lock.withLock {
            let fd = open(file.path, O_WRONLY | O_CREAT | O_APPEND | O_CLOEXEC, 0o600)
            guard fd >= 0 else { return }
            defer { close(fd) }
            let all = [UInt8]("\(Journal.time())  \(line)\n".utf8)
            _ = write(fd, all, all.count)
        }
    }
    var text: String { (try? String(contentsOf: file, encoding: .utf8)) ?? "" }
    /// It gets longer with every line, so its length says which one it is. Asked of the system itself, because a URL remembers
    /// the first length it heard.
    var version: String { var s = stat(); return stat(file.path, &s) == 0 ? String(s.st_size) : "0" }
}

/// The text that the owner sends back.
enum Report {
    static func text(_ run: String, from who: String, _ journal: Journal) -> String {
        let m = Memory.read(), v = ProcessInfo.processInfo.operatingSystemVersion, app = Bundle.main.infoDictionary ?? [:]
        var name = utsname()
        uname(&name)
        let model = withUnsafeBytes(of: &name.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
        let group: String
        if let f = Place.folder { do { group = "yes, \(try FileManager.default.contentsOfDirectory(atPath: f.path).count) files" } catch { group = "no, \(error.localizedDescription)" } } else { group = "no, this app was signed without it" }
        return """
        Material Storage, example for the Files app · 「檔案」App 示範嘅報告
        Written by · 邊個寫: \(who), \(Journal.time())
        iOS \(v.majorVersion).\(v.minorVersion).\(v.patchVersion), \(model)
        App version · App 版本: \(app["CFBundleShortVersionString"] ?? "?") (\(app["CFBundleVersion"] ?? "?"))
        Shared folder can be read · 讀到共用資料夾: \(group)
        Shared key can be read · 讀到共用鎖匙: \(RunKey.state(run))
        Memory now · 而家用緊嘅記憶體: \(Memory.say(m.now))
        Most memory since it began · 開始到而家最多: \(Memory.say(m.most))
        Left before the limit · 離上限仲有: \(m.left > 0 ? Memory.say(m.left) : "not said · 系統冇講")

        What happened · 做過啲乜
        \(journal.text)
        """
    }
}
