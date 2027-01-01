import FileProvider
import FilesKit
import Foundation

/// The app's side of the example: makes its list and its key, and adds and removes the location.
enum ExamplePlace {
    struct NoGroup: LocalizedError { var errorDescription: String? { "This version was signed without the shared folder. · 呢個版本簽名嗰陣冇咗共用資料夾。" } }

    /// Takes the old example away and adds a new one, with a new key. `change` is for trials only.
    static func add(_ change: (NSFileProviderDomain) -> Void = { _ in }) async throws -> NSFileProviderDomain {
        try await remove()
        let run = UUID().uuidString.lowercased()
        try prepare(run)
        let domain = Place.domain(run)
        change(domain)
        try await NSFileProviderManager.add(domain)
        return domain
    }

    /// Writes the key and the list of a run.
    static func prepare(_ run: String) throws {
        guard let folder = Place.folder, let list = Place.list(run) else { throw NoGroup() }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let half = list.appendingPathExtension("new"), x = try Example.read()
        defer { try? FileManager.default.removeItem(at: half) }
        let w = try IndexWriter(half, key: RunKey.make(run), run: run, nameKey: Example.bytes(x.idKey)), now = Int(Date().timeIntervalSince1970 * 1000)
        for (n, o) in x.objects.enumerated() { try w.add(StoredObject(name: o.name, key: Example.bytes(o.key), size: o.size, at: [.here]), number: n) }
        func file(_ id: String, _ name: String, in parent: String = Item.root, _ size: Int, _ sha: String, _ pieces: [Piece]) throws {
            try w.add(Item(id: id, parent: parent, name: name, size: size, modified: now, version: sha, pieces: pieces.count))
            try w.add(pieces, of: id)
        }
        try file("hello", x.hello.name, x.hello.piece.plain, x.hello.sha256, [x.hello.piece.piece])
        let pool = x.pool.map(\.piece)
        for (n, f) in x.large.enumerated() { try file("large-\(n)", f.name, f.size, f.sha256, (0 ..< f.times).map { pool[$0 % pool.count] } + [f.end.piece]) }
        try file(Example.online, x.network.name, x.network.size, x.network.sha256, [])
        try w.add(Item(id: "many", name: x.many.name, folder: true, modified: now, version: "1"))
        for n in 1 ... x.many.count { try file(String(format: "many-%04d", n), String(format: "Entry %04d.txt", n), in: "many", x.many.piece.plain, x.many.sha256, [x.many.piece.piece]) }
        try w.publish(to: list)
        try FileManager.default.setAttributes([.protectionKey: FileProtectionType.complete], ofItemAtPath: list.path)
    }

    /// Without the key nothing new opens, and the location stays to show that.
    static func takeKey() throws { try RunKey.drop() }

    /// The key first, then the list, then the location with every copy that the system keeps of it.
    static func remove() async throws {
        // Without the group there is no such key, and the location still has to go.
        try? RunKey.drop()
        if let folder = Place.folder { for n in (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? [] { try? FileManager.default.removeItem(at: folder.appendingPathComponent(n)) } }
        for d in try await NSFileProviderManager.domains() where Place.run(d) != nil { _ = try await NSFileProviderManager.remove(d, mode: .removeAll) }
    }

    /// Whether the person has switched the location on in the Files app. iOS may leave a new one off. Nil without a location.
    static func on() async -> Bool? { ((try? await NSFileProviderManager.domains()) ?? []).last { Place.run($0) != nil }?.userEnabled }

    /// The report with what the app itself sees, as a file that can be sent.
    static func report() async throws -> URL {
        let run = ((try? await NSFileProviderManager.domains()) ?? []).compactMap(Place.run).last ?? "none"
        let to = FileManager.default.temporaryDirectory.appendingPathComponent("report.txt")
        let on = await on().map { $0 ? "yes" : "no" } ?? "there is no location · 冇加到位置"
        try Data(Report.text(run, from: "the app · App 自己\nSwitched on in Files · 喺「檔案」開咗: \(on)", Journal(run)).utf8).write(to: to)
        return to
    }
}
