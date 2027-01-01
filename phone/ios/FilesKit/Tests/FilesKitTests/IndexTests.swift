import CryptoKit
@testable import FilesKit
import SQLite3
import XCTest

final class IndexTests: XCTestCase {
    private var folder: URL!, file: URL!
    private let key = SymmetricKey(size: .bits256), nameKey = [UInt8](repeating: 3, count: 32)

    override func setUpWithError() throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("FilesKit index \(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        file = folder.appendingPathComponent("files #1?.index")
    }
    override func tearDownWithError() throws { try? FileManager.default.removeItem(at: folder) }

    private func write(run: String = "one", key: SymmetricKey? = nil, _ fill: (IndexWriter) throws -> Void = { _ in }) throws {
        let w = try IndexWriter(folder.appendingPathComponent(UUID().uuidString), key: key ?? self.key, run: run, nameKey: nameKey)
        try fill(w)
        try w.publish(to: file)
    }
    private func open(run: String = "one", key: SymmetricKey? = nil) throws -> Index { try Index(file, key: key ?? self.key, run: run) }
    private func expect<T>(_ t: Trouble, line: UInt = #line, _ work: () throws -> T) { XCTAssertThrowsError(try work(), line: line) { XCTAssertEqual($0 as? Trouble, t, line: line) } }

    func testWhatGoesInComesOut() throws {
        let a = Item(id: "a", name: "封信.txt", size: 5_000_000_000, modified: 1_798_600_000_123, version: "v1", pieces: 300, opens: false), b = Item(id: "b", parent: "c", change: 7, name: "Trips", folder: true)
        let pieces = (0 ..< 300).map { i in Piece(name: [UInt8](repeating: UInt8(i & 255), count: 16), size: 4_177_920, copies: (0 ..< i % 3).map { Copy(object: i, offset: 67_000_000 + $0, length: 4_000_000, squeezed: $0 == 1) }) }
        let object = StoredObject(name: "pabc", key: [UInt8](repeating: 9, count: 32), size: 65_576, at: [.file(URL(string: "https://example.com/a")!), .docker(registry: URL(string: "https://registry-1.docker.io")!, repo: "sam/files", digest: "00ff"), .radicle(servers: [URL(string: "https://iris.radicle.network")!], repo: "rad:z3")])
        try write { try $0.add(a); try $0.add(b); try $0.add(pieces, of: "a"); try $0.add(object, number: 4_000_000) }
        let i = try open()
        XCTAssertEqual(i.nameKey, nameKey)
        XCTAssertEqual(try i.item("a"), a)
        XCTAssertEqual(try i.item("b"), b)
        XCTAssertEqual(try i.pieces(of: "a", block: 0) + i.pieces(of: "a", block: 1), pieces)
        XCTAssertEqual(try i.object(4_000_000), object)
    }
    /// The same text that `publicAt` of the core's places gives for GitHub and Docker Hub.
    func testAddressesAreReadAsTheCoreWritesThem() throws {
        let text = #"[{"url":"https://github.com/sam/files/releases/download/parts-1/p.bin"},{"registry":"https://registry-1.docker.io","repo":"sam/files","digest":"00ff"},{"servers":["https://iris.radicle.network"],"rid":"rad:z3"}]"#
        XCTAssertEqual(try JSONDecoder().decode([Address].self, from: Data(text.utf8)), [.file(URL(string: "https://github.com/sam/files/releases/download/parts-1/p.bin")!), .docker(registry: URL(string: "https://registry-1.docker.io")!, repo: "sam/files", digest: "00ff"), .radicle(servers: [URL(string: "https://iris.radicle.network")!], repo: "rad:z3")])
    }
    func testAFolderComesInPages() throws {
        try write { w in for n in 0 ..< 450 { try w.add(Item(id: String(format: "%03d", n), parent: "f", name: "n\(n)")) }; try w.add(Item(id: "x", name: "elsewhere")) }
        let i = try open()
        var all: [Item] = [], pages = 0
        while true { let p = try i.children(of: "f", after: all.last?.id ?? ""); if p.isEmpty { break }; XCTAssertLessThanOrEqual(p.count, 200); all += p; pages += 1 }
        XCTAssertEqual(all.map(\.name), (0 ..< 450).map { "n\($0)" })
        XCTAssertEqual(pages, 3)
        XCTAssertEqual(try i.children(of: "empty"), [])
    }
    /// Only an index that opened may say that something is not there.
    func testNotThereIsSaidOnlyByAnIndexThatOpened() throws {
        expect(.otherIndex) { try open() }
        try write { try $0.add(Item(id: "a", name: "A")) }
        expect(.noItem) { try open().item("b") }
        expect(.otherIndex) { try open(run: "two") }
        expect(.otherIndex) { try open(key: SymmetricKey(size: .bits256)) }
        expect(.otherIndex) { try open().pieces(of: "a", block: 0) }
        expect(.otherIndex) { try open().object(1) }
        try Data("not a database at all, but long enough to look at".utf8).write(to: file)
        expect(.otherIndex) { try open() }
        try Data().write(to: file)
        expect(.otherIndex) { try open() }
    }
    func testNoRowFitsInAnotherPlace() throws {
        for change in [
            "UPDATE items SET box = (SELECT box FROM items WHERE id = 'b') WHERE id = 'a'", "UPDATE items SET parent = 'other' WHERE id = 'a'", "UPDATE items SET change = 2 WHERE id = 'a'",
            "UPDATE pieces SET block = 1", "UPDATE pieces SET item = 'b'", "UPDATE objects SET n = 2"
        ] {
            try write {
                try $0.add(Item(id: "a", name: "A")); try $0.add(Item(id: "b", name: "B"))
                try $0.add([Piece(name: [UInt8](repeating: 1, count: 16), size: 1, copies: [])], of: "a")
                try $0.add(StoredObject(name: "p", key: [1], size: 1, at: []), number: 1)
            }
            var db: OpaquePointer?
            XCTAssertEqual(sqlite3_open(file.path, &db), SQLITE_OK)
            XCTAssertEqual(sqlite3_exec(db, change, nil, nil, nil), SQLITE_OK, change)
            sqlite3_close(db)
            let i = try open(), right = [(try? i.item("a")) != nil, (try? i.pieces(of: "a", block: 0)) != nil || (try? i.pieces(of: "a", block: 1)) != nil || (try? i.pieces(of: "b", block: 0)) != nil, (try? i.object(1)) != nil || (try? i.object(2)) != nil]
            XCTAssertEqual(right.filter { !$0 }.count, 1, change)
        }
    }
    func testNothingInTheFileCanBeRead() throws {
        try write { try $0.add(Item(id: "a", name: "A very secret name")); try $0.add(StoredObject(name: "pobjectname", key: [UInt8]("the key of an object".utf8), size: 1, at: [.file(URL(string: "https://example.com/place")!)]), number: 1) }
        let all = try Data(contentsOf: file)
        for text in ["secret", "pobjectname", "the key of", "example.com", Data("the key of an object".utf8).base64EncodedString()] { XCTAssertNil(all.range(of: Data(text.utf8)), text) }
    }
    /// The old index stays readable for whoever has it open, and nothing lies beside it.
    func testANewIndexTakesThePlaceOfTheOldOne() throws {
        try write { try $0.add(Item(id: "a", name: "old")) }
        let old = try open()
        try write(run: "two") { try $0.add(Item(id: "a", name: "new")) }
        XCTAssertEqual(try old.item("a").name, "old")
        XCTAssertEqual(try open(run: "two").item("a").name, "new")
        expect(.otherIndex) { try open() }
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: folder.path), [file.lastPathComponent])
    }
    func testTheCopyThatIsReadGoesAway() throws {
        func copies() throws -> [String] { try FileManager.default.contentsOfDirectory(atPath: NSTemporaryDirectory()).filter { $0.hasPrefix("MaterialStorage-index-") } }
        let left = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("MaterialStorage-index-0-left")
        try Data().write(to: left)
        try write { try $0.add(Item(id: "a", name: "A")) }
        do { let i = try open(); XCTAssertEqual(try i.item("a").name, "A"); XCTAssertEqual(try copies().count, 1) }
        expect(.otherIndex) { try open(run: "two") }
        XCTAssertEqual(try copies(), [])
    }
    func testAnUnfinishedIndexChangesNothing() throws {
        try write { try $0.add(Item(id: "a", name: "old")) }
        do { let w = try IndexWriter(folder.appendingPathComponent("half"), key: key, run: "one", nameKey: nameKey); try w.add(Item(id: "a", name: "new")) }
        XCTAssertEqual(try open().item("a").name, "old")
    }
    func testAFolderAndAFileWithoutAPlaceDoNotOpen() async throws {
        try write { try $0.add(Item(id: "a", name: "A", folder: true)); try $0.add(Item(id: "b", name: "B", opens: false)) }
        let i = try open(), f = Fetcher(), out = folder.appendingPathComponent("out")
        defer { f.close() }
        for id in ["a", "b"] { do { try await Opener(i, f).open(i.item(id), to: out); XCTFail("It opened.") } catch { XCTAssertEqual(error as? Trouble, .notPublic) } }
        XCTAssertFalse(FileManager.default.fileExists(atPath: out.path))
    }
}
