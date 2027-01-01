import FilesExamples
@testable import FilesKit
import XCTest

/// A clock that runs only when somebody waits for it.
final class Clock: @unchecked Sendable {
    private let lock = NSLock()
    private var at = Date(timeIntervalSince1970: 1_800_000_000), all: [TimeInterval] = []
    var now: Date { lock.withLock { at } }
    var waited: [TimeInterval] { lock.withLock { all } }
    func wait(_ s: TimeInterval) { lock.withLock { at += s; all.append(s) } }
}

/// A folder of its own, the examples, and the program that plays the places.
class PlaceCase: XCTestCase {
    static var server: StandIn!
    static var examples: Examples!
    var folder: URL!, clock = Clock(), fetcher: Fetcher!

    override class func setUp() {
        super.setUp()
        server = try! StandIn(piece: 300_000)
        examples = try! Examples.small()
    }
    override class func tearDown() { server = nil; super.tearDown() }

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("FilesKit \(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        clock = Clock()
        fetcher = Fetcher(rules())
        try await server.forget()
    }
    override func tearDown() async throws { fetcher.close(); try? FileManager.default.removeItem(at: folder) }

    var server: StandIn { Self.server }
    var examples: Examples { Self.examples }
    var out: URL { folder.appendingPathComponent("opened") }

    func rules() -> Fetcher.Rules {
        var r = Fetcher.Rules()
        let clock = clock
        r.plainAddresses = true
        r.radiclePiece = 300_000
        r.now = { clock.now }
        r.wait = { clock.wait($0) }
        return r
    }
    /// Opens one of the examples from these addresses and compares it.
    func open(_ name: String = "pieces.bin", with f: Fetcher? = nil, at address: @escaping (Examples.Stored) -> [Address]) async throws {
        let file = try XCTUnwrap(examples.files.first { $0.name == name }), index = try examples.index([file], in: folder, at: address)
        try await Opener(index, f ?? fetcher).open(index.item("0"), to: out)
        XCTAssertEqual(try sha256(out), file.sha256)
        XCTAssertEqual(try FileManager.default.attributesOfItem(atPath: out.path)[.size] as? Int, file.size)
        try FileManager.default.removeItem(at: out)
    }
    /// Expects that it does not open, that this is why, and that nothing is left.
    func refuses(_ why: Trouble?, _ name: String = "pieces.bin", with f: Fetcher? = nil, file: StaticString = #filePath, line: UInt = #line, at address: @escaping (Examples.Stored) -> [Address]) async {
        do { try await open(name, with: f, at: address); XCTFail("It opened.", file: file, line: line) }
        catch let t as Trouble { if let why { XCTAssertEqual(t, why, file: file, line: line) } }
        catch { XCTFail("\(error)", file: file, line: line) }
        nothingLeft(file: file, line: line)
    }
    func nothingLeft(file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertFalse(FileManager.default.fileExists(atPath: out.path), "A part of the file is left.", file: file, line: line)
        XCTAssertEqual(downloads(), [], "A download is left.", file: file, line: line)
    }
    func downloads() -> [String] { (try? FileManager.default.contentsOfDirectory(atPath: NSTemporaryDirectory()))?.filter { $0.hasPrefix("CFNetworkDownload") || $0.hasPrefix(OpenFile.prefix) } ?? [] }
    func asked() async throws -> [StandIn.Asked] { try await server.asked() }
}
