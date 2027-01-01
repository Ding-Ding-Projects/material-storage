import FilesExamples
@testable import FilesKit
import XCTest

/// What the core locked opens here byte for byte, and what it would refuse is refused.
final class ExampleTests: PlaceCase {
    func testEveryExampleOpens() async throws {
        XCTAssertEqual(examples.files.count, 4)
        for f in examples.files { try await open(f.name) { [self.server.file("ok", $0.name)] } }
    }

    func testEveryWrongOneIsRefused() async throws {
        let wrong = try XCTUnwrap(examples.wrong)
        XCTAssertEqual(wrong.count, 16)
        // Node 22 reads over bytes behind a compressed piece and Node 26 does not, so this one is not among the core's examples.
        let p = examples.files[0].chunks[3], c = p.copies[0]
        let longer = Examples.Wrong(why: "something follows a compressed piece", chunk: .init(id: p.id, plain: p.plain, copies: [.init(object: c.object, off: c.off, len: c.len + 500, z: 1)]), key: nil)
        for w in wrong + [longer] {
            let file = Examples.File(name: "wrong", size: w.chunk.plain, sha256: "", chunks: [w.chunk])
            let index = try examples.index([file], in: folder, key: w.key) { [self.server.file("ok", $0.name)] }
            do {
                try await Opener(index, fetcher).open(index.item("0"), to: out)
                XCTFail("It opened, although \(w.why).")
                try FileManager.default.removeItem(at: out)
            } catch { XCTAssertEqual(error as? Trouble, .damaged, w.why) }
            nothingLeft()
        }
    }

    func testTheNextCopyIsUsed() async throws {
        try await open("first copy damaged.bin") { [self.server.file("ok", $0.name)] }
        let paths = Set(try await asked().map(\.path)), object = { (n: Int) in "/ok/\(self.examples.objects[n].name)" }
        let copies = try XCTUnwrap(examples.files.last).chunks[0].copies
        XCTAssertEqual(paths, [object(copies[0].object), object(copies[1].object)])
    }
    /// The same object, damaged at one place and whole at another. The damage is in the second frame, so a part of the piece was
    /// written before it was found out, and had to be taken back.
    func testTheNextAddressIsUsed() async throws {
        let hurt = try XCTUnwrap(examples.objects.indices.first { examples.objects[$0].size == examples.objects[0].size && $0 > 4 })
        try await open { o in o.name == self.examples.objects[0].name ? [self.server.file("ok", self.examples.objects[hurt].name), self.server.file("ok", o.name)] : [self.server.file("ok", o.name)] }
    }
    func testNeighboursAreFetchedTogether() async throws {
        try await open { [self.server.file("ok", $0.name)] }
        let requests = try await asked()
        XCTAssertEqual(requests.map(\.range), ["bytes=0-1048663"])
    }
    func testAPieceThatComesAgainIsNotFetchedAgain() async throws {
        let p = examples.files[0].chunks[1], file = Examples.File(name: "same", size: p.plain * 50, sha256: "", chunks: Array(repeating: p, count: 50))
        let index = try examples.index([file], in: folder) { [self.server.file("ok", $0.name)] }
        try await Opener(index, fetcher).open(index.item("0"), to: out)
        let requests = try await asked()
        XCTAssertEqual(requests.count, 1)
    }
    /// A piece that begins behind the first frame needs the salt, and that is asked for once.
    func testTheSaltIsFetchedOnce() async throws {
        let c = examples.files[0].chunks, file = Examples.File(name: "two", size: c[6].plain * 2 + c[1].plain, sha256: "", chunks: [c[6], c[1], c[6]])
        let index = try examples.index([file], in: folder) { [self.server.file("ok", $0.name)] }
        try await Opener(index, fetcher).open(index.item("0"), to: out)
        let requests = try await asked()
        XCTAssertEqual(requests.map(\.range).filter { $0 == "bytes=0-23" }.count, 1)
    }
    func testAWrongSizeIsNoObject() {
        for n in [0, 23, 24, 25, 65_576 - 1, 65_576 + 1, 65_576 + 4096, 1 << 27, Int.max] { XCTAssertThrowsError(try Layout(size: n)) }
        XCTAssertEqual(try Layout(size: 24 + 65_536 + 16).frames, 1)
        XCTAssertEqual(try Layout(size: 24 + (1 << 26) + 256 * 16).frames, 256)
        for (from, count) in [(-1, 5), (0, 0), (0, 65_529), (65_528, 1), (Int.max, 1), (1, Int.max)] { XCTAssertThrowsError(try Layout(size: 65_576).frames(from: from, count: count)) }
    }
}
