import CryptoKit
import FileProvider
import FilesKit
import Foundation

/// The files of one location. The key is read again for everything that is asked, so nothing opens any more once the app took it away.
final class Shelf: @unchecked Sendable {
    /// The location is not one that this app made.
    struct Foreign: Error {}
    let run: String?, journal: Journal, meter = Meter()
    private let domain: NSFileProviderDomain, lock = NSLock(), fetcher: Fetcher
    private var held: (key: Data, index: Index)?
    private static let prefix = "MaterialStorage-open-"

    init(_ domain: NSFileProviderDomain) {
        self.domain = domain
        run = Place.run(domain)
        journal = Journal(run ?? "none")
        var rules = Fetcher.Rules()
        rules.folder = Example.folder
        fetcher = Fetcher(rules)
        _ = Shelf.swept
        journal.add("The extension began: \(Memory.say(Memory.read().now))")
    }
    func close() { fetcher.close(); lock.withLock { held = nil } }

    /// Halves of files from a program that was stopped. Done once, before anything is opened.
    private static let swept: Void = {
        let folder = FileManager.default.temporaryDirectory
        for n in (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? [] where n.hasPrefix(prefix) { unlink(folder.appendingPathComponent(n).path) }
    }()

    // MARK: The list

    func index() throws -> Index {
        try lock.withLock {
            guard let run else { throw Foreign() }
            let key: Data
            do { key = try RunKey.read(run) } catch { held = nil; throw error }
            if let held, held.key == key { return held.index }
            held = nil
            guard let file = Place.list(run) else { throw Trouble.otherIndex }
            let i = try Index(file, key: SymmetricKey(data: key), run: run)
            held = (key, i)
            return i
        }
    }
    /// The app was signed without the group, so no list was ever there. Then the report is shown alone, and says so.
    var alone: Bool { Place.folder == nil }

    var report: Item { let v = journal.version; return Item(id: Example.report, name: "report.txt", modified: Int(Date().timeIntervalSince1970 * 1000), version: v) }
    func item(_ id: String) throws -> Item {
        switch id {
        case Item.root: return FilesItem.root
        case Example.report: return report
        default: return try index().item(id)
        }
    }
    /// A list of an earlier run is never compared with this one.
    var anchor: NSFileProviderSyncAnchor { NSFileProviderSyncAnchor(Data("\(run ?? "") \(journal.version)".utf8)) }
    func known(_ a: NSFileProviderSyncAnchor) -> Bool { String(decoding: a.rawValue, as: UTF8.self).hasPrefix("\(run ?? "") ") }

    /// Tells the system that the report has more to say.
    func tell() { NSFileProviderManager(for: domain)?.signalEnumerator(for: .workingSet) { _ in } }

    // MARK: Opening

    /// Opens a file, checks all of it, and says where it is. After an error or a stop, nothing is left.
    func open(_ id: String, _ progress: @escaping (Int) -> Void) async throws -> (URL, Item) {
        let out = FileManager.default.temporaryDirectory.appendingPathComponent(Shelf.prefix + UUID().uuidString)
        if id == Example.report {
            let item = report
            try Data(Report.text(run ?? "none", from: "the extension · 「檔案」App 嗰部分", journal).utf8).write(to: out)
            return (out, item)
        }
        let index = try index(), item = try index.item(id)
        if let free = Room.free, free < item.size + 32 << 20 { throw Trouble.full }
        if id == Example.online {
            let n = try Example.read().network
            try await fetcher.save(n.from ..< n.from + n.size, of: n.url, size: n.whole, to: out)
        } else {
            try await Opener(index, fetcher).open(item, to: out, progress: progress)
        }
        do { guard try Shelf.sum(out) == item.version else { throw Trouble.damaged } } catch { unlink(out.path); throw error }
        progress(item.size)
        return (out, item)
    }
    /// The SHA-256 of a whole file, with little memory.
    static func sum(_ file: URL) throws -> String {
        let fd = Darwin.open(file.path, O_RDONLY | O_CLOEXEC), size = 1 << 18
        guard fd >= 0 else { throw Trouble.disk(errno) }
        defer { Darwin.close(fd) }
        let memory = UnsafeMutableRawBufferPointer.allocate(byteCount: size, alignment: 16)
        defer { memory.deallocate() }
        var h = SHA256()
        while true {
            try Task.checkCancellation()
            let n = Darwin.read(fd, memory.baseAddress, size)
            if n < 0 { if errno == EINTR { continue }; throw Trouble.disk(errno) }
            if n == 0 { return h.finalize().map { String(format: "%02x", $0) }.joined() }
            h.update(bufferPointer: UnsafeRawBufferPointer(rebasing: memory[0 ..< n]))
        }
    }

    // MARK: What the system is told

    /// "It is not there any more" only when the right list was open and really does not have it. Everything else may pass.
    static func said(_ error: Error) -> Error {
        switch error {
        case Trouble.noItem: return NSFileProviderError(.noSuchItem)
        case Trouble.away, Trouble.pause: return NSFileProviderError(.serverUnreachable)
        case Trouble.full: return CocoaError(.fileWriteOutOfSpace)
        case Trouble.notPublic: return CocoaError(.fileReadNoPermission)
        case is CancellationError: return CocoaError(.userCancelled)
        // The app took the key away. A phone that is only locked says something else.
        case let r as RunKey.Refused where r.code == errSecItemNotFound: return NSFileProviderError(.notAuthenticated)
        default: return NSFileProviderError(.cannotSynchronize)
        }
    }
}

/// How much fits on this phone. A file that does not fit is refused before anything is fetched.
enum Room {
    static var free: Int? {
        let r = try? FileManager.default.temporaryDirectory.resourceValues(forKeys: [.volumeAvailableCapacityKey, .volumeAvailableCapacityForImportantUsageKey])
        return [r?.volumeAvailableCapacity, r?.volumeAvailableCapacityForImportantUsage.map { Int($0) }].compactMap { $0 }.max()
    }
}
