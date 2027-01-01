import FilesExamples
@testable import FilesKit
import XCTest

/// Places that misbehave, and what is sent to them.
final class PlaceTests: PlaceCase {
    private func at(_ ways: String...) -> (Examples.Stored) -> [Address] { { o in ways.map { self.server.file($0, o.name) } } }

    func testAPlaceThatSendsEverything() async throws {
        try await open(at: at("whole"))
        try await open("first copy damaged.bin", at: at("whole"))
    }
    func testNothingThere() async throws {
        await refuses(.missing, at: at("none"))
        try await open(at: at("none", "ok"))
    }
    func testAPauseIsWaitedFor() async throws {
        try await open(at: at("busy"))
        XCTAssertEqual(clock.waited.map { $0.rounded() }, [7])
    }
    func testALongPauseIsToldAndThePlaceIsLeftAlone() async throws {
        await refuses(.pause(until: clock.now + 3600), at: at("full"))
        XCTAssertEqual(clock.waited, [])
        let before = try await asked().count
        await refuses(nil, at: at("ok"))
        let after = try await asked().count
        XCTAssertEqual(before, after, "The place was asked during its pause.")
    }
    func testAPlaceWithATroubleOfItsOwn() async throws { try await open(at: at("broken")); XCTAssertEqual(clock.waited, [0.5, 1]) }
    func testACutConnection() async throws {
        try await open(at: at("cut-once"))
        await refuses(.away, at: at("cut"))
        try await open(at: at("cut", "ok"))
    }
    func testAnswersThatAreNotWhatWasAskedFor() async throws {
        for way in ["short", "elsewhere", "unnamed"] { await refuses(.damaged, at: at(way)); try await open(at: at(way, "ok")) }
    }
    func testNobodyIsThere() async throws { await refuses(.away) { _ in [.file(URL(string: "http://127.0.0.1:1/x")!)] } }

    func testAnotherHostGetsNothingButTheRange() async throws {
        try await open(at: at("away"))
        try await open("first copy damaged.bin", at: at("away"))
        let all = try await asked(), far = all.filter { $0.host.hasPrefix("localhost") }
        XCTAssertFalse(far.isEmpty)
        XCTAssertTrue(all.allSatisfy { $0.method == "GET" && $0.authorization.isEmpty && $0.cookie.isEmpty })
        XCTAssertTrue(far.allSatisfy { $0.range.hasPrefix("bytes=") })
    }
    func testAnObjectOnThisDevice() async throws {
        var r = rules()
        r.folder = folder
        let f = Fetcher(r), here: (Examples.Stored) -> [Address] = { _ in [.here] }
        defer { f.close() }
        await refuses(.missing, with: f, at: here)
        for o in Self.examples.objects {
            let (bytes, _) = try await URLSession.shared.data(from: server.place.appendingPathComponent("ok/\(o.name)"))
            try bytes.write(to: folder.appendingPathComponent(o.name))
        }
        try await open(with: f, at: here)
        try await open("first copy damaged.bin", with: f, at: here)
        await refuses(.missing, at: here)
        for o in Self.examples.objects { try Data("short".utf8).write(to: folder.appendingPathComponent(o.name)) }
        await refuses(.damaged, with: f, at: here)
    }
    func testAPartOfAPublicFile() async throws {
        let o = try XCTUnwrap(examples.objects.first { $0.size > 900_000 }), part = 1234 ..< 800_001
        let (whole, _) = try await URLSession.shared.data(from: server.place.appendingPathComponent("ok/\(o.name)"))
        for way in ["ok", "whole", "away", "cut-once"] {
            try await fetcher.save(part, of: server.place.appendingPathComponent("\(way)/\(o.name)"), size: o.size, to: out)
            XCTAssertEqual(try Data(contentsOf: out), whole[part], way)
            try FileManager.default.removeItem(at: out)
        }
        for (way, why) in [("none", Trouble.missing), ("short", .damaged), ("cut", .away)] {
            do { try await fetcher.save(part, of: server.place.appendingPathComponent("\(way)/\(o.name)"), size: o.size, to: out); XCTFail(way) }
            catch let t as Trouble { XCTAssertEqual(t, why) }
            nothingLeft()
        }
    }
    func testRoundInCircles() async throws { await refuses(.damaged, at: at("round")) }
    func testNoSignInIsEverSent() async throws {
        await refuses(.missing, at: at("sign-in"))
        let requests = try await asked()
        XCTAssertTrue(requests.allSatisfy { $0.authorization.isEmpty })
    }
    func testAnAddressWithoutProtectionIsNotAsked() async throws {
        let strict = Fetcher()
        defer { strict.close() }
        await refuses(.missing, with: strict, at: at("ok"))
        let requests = try await asked()
        XCTAssertEqual(requests.count, 0)
    }
    func testAnAddressWithAPasswordIsNotAsked() async throws {
        await refuses(.missing) { o in [.file(URL(string: "http://me:word@127.0.0.1:\(self.server.place.port!)/ok/\(o.name)")!)] }
        let requests = try await asked()
        XCTAssertEqual(requests.count, 0)
    }

    // MARK: Docker Hub and Radicle

    func testDockerHubWithThePassForAnybody() async throws {
        let digests = try objectDigests()
        try await open { [.docker(registry: self.server.place, repo: "sam/files", digest: digests[$0.name]!)] }
        try await open("first copy damaged.bin") { [.docker(registry: self.server.place, repo: "sam/files", digest: digests[$0.name]!)] }
        let all = try await asked()
        XCTAssertEqual(all.filter { $0.path == "/pass" }.count, 1, "The pass is kept.")
        XCTAssertTrue(all.filter { $0.path == "/pass" || $0.host.hasPrefix("localhost") }.allSatisfy { $0.authorization.isEmpty }, "The pass went to another host.")
        XCTAssertTrue(all.contains { $0.path.hasPrefix("/v2/") && $0.authorization == "Bearer for-anybody" })
        XCTAssertTrue(all.allSatisfy { $0.method == "GET" && $0.cookie.isEmpty })
        await refuses(.missing) { _ in [.docker(registry: self.server.place, repo: "sam/files", digest: String(repeating: "0", count: 64))] }
    }
    func testRadicleHandsOutPieces() async throws {
        let nobody = URL(string: "http://127.0.0.1:1")!
        try await open { _ in [.radicle(servers: [nobody, self.server.place], repo: "rad:zExample")] }
        let requests = try await asked()
        XCTAssertEqual(requests.map(\.path), (0 ... 3).map { "/raw/rad:zExample/head/parts/\(examples.objects[0].name)/\($0)" })
        XCTAssertTrue(requests.allSatisfy { $0.range.isEmpty })
    }
    private func objectDigests() throws -> [String: String] {
        struct Raw: Decodable { struct One: Decodable { let name: String, b64: String?, hurt: Hurt? }; struct Hurt: Decodable { let flip: Int? }; let objects: [One] }
        let all = try JSONDecoder().decode(Raw.self, from: Data(contentsOf: Examples.folder.appendingPathComponent("../../../../core/test/reader-vectors.json").standardized))
        var out: [String: String] = [:]
        for o in all.objects {
            guard let text = o.b64, var d = Data(base64Encoded: text) else { continue }
            if let n = o.hurt?.flip { d[n] ^= 1 }
            let f = folder.appendingPathComponent("digest")
            try d.write(to: f)
            out[o.name] = try sha256(f)
        }
        return out.merging(all.objects.map { ($0.name, "0") }) { a, _ in a }
    }

    // MARK: Stopping

    func testAStopLeavesNothing() async throws {
        let file = examples.files[0], index = try examples.index([file], in: folder, at: at("slow")), out = out, fetcher = fetcher!
        let work = Task { try await Opener(index, fetcher).open(index.item("0"), to: out) }
        try await Task.sleep(nanoseconds: 700_000_000)
        XCTAssertTrue(FileManager.default.fileExists(atPath: out.path), "It had not begun.")
        work.cancel()
        let began = Date()
        do { try await work.value; XCTFail("It opened.") } catch { XCTAssertTrue(error is CancellationError, "\(error)") }
        XCTAssertLessThan(Date().timeIntervalSince(began), 2)
        nothingLeft()
    }
    /// What a program left that was stopped by the system goes when the next one begins, but never while something is fetched.
    func testWhatWasLeftBeforeGoesAway() async throws {
        let left = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent(Leftovers.prefix + "left.tmp")
        try Data("old".utf8).write(to: left)
        Fetcher().close()
        XCTAssertFalse(FileManager.default.fileExists(atPath: left.path))
        let file = examples.files[0], index = try examples.index([file], in: folder, at: at("slow")), good = try examples.index([file], in: folder, at: at("ok")), out = out, fetcher = fetcher!
        let slow = Task { try await Opener(index, fetcher).open(index.item("0"), to: out.appendingPathExtension("slow")) }
        try await Task.sleep(nanoseconds: 300_000_000)
        try Data("old".utf8).write(to: left)
        Fetcher().close()
        XCTAssertTrue(FileManager.default.fileExists(atPath: left.path), "It was swept during a download.")
        try await Opener(good, fetcher).open(good.item("0"), to: out)
        slow.cancel()
        _ = try? await slow.value
        XCTAssertFalse(FileManager.default.fileExists(atPath: left.path))
        try FileManager.default.removeItem(at: out)
        nothingLeft()
    }
    /// Stops at many moments, also before the first request and after the last one.
    func testAStopAtAnyMoment() async throws {
        let file = examples.files[0], index = try examples.index([file], in: folder, at: at("ok")), out = out, fetcher = fetcher!
        var stopped = 0
        for i in 0 ..< 60 {
            let work = Task { try await Opener(index, fetcher).open(index.item("0"), to: out) }
            try await Task.sleep(nanoseconds: UInt64(i) * 300_000)
            work.cancel()
            do { try await work.value; try FileManager.default.removeItem(at: out) } catch { XCTAssertTrue(error is CancellationError, "\(error)"); stopped += 1; nothingLeft() }
        }
        XCTAssertGreaterThan(stopped, 0)
    }
    func testAFileThatIsThereIsNotTouched() async throws {
        try Data("mine".utf8).write(to: out)
        let index = try examples.index([examples.files[0]], in: folder, at: at("ok"))
        do { try await Opener(index, fetcher).open(index.item("0"), to: out); XCTFail("It opened.") } catch { XCTAssertEqual(error as? Trouble, .disk(EEXIST)) }
        XCTAssertEqual(try String(contentsOf: out, encoding: .utf8), "mine")
    }
    func testAFullDisk() async throws {
        let image = folder.appendingPathComponent("small.dmg").path, disk = folder.appendingPathComponent("disk")
        try tool("hdiutil", "create", "-quiet", "-size", "4m", "-fs", "HFS+", "-layout", "NONE", "-volname", "small", image)
        try tool("hdiutil", "attach", "-quiet", "-nobrowse", "-mountpoint", disk.path, image)
        defer { try? tool("hdiutil", "detach", "-quiet", "-force", disk.path) }
        let c = examples.files[0].chunks[1], file = Examples.File(name: "large", size: c.plain * 40, sha256: "", chunks: Array(repeating: c, count: 40))
        let index = try examples.index([file], in: folder, at: at("ok")), target = disk.appendingPathComponent("opened")
        do { try await Opener(index, fetcher).open(index.item("0"), to: target); XCTFail("It opened.") } catch { XCTAssertEqual(error as? Trouble, .full) }
        XCTAssertFalse(FileManager.default.fileExists(atPath: target.path), "A part of the file is left.")
        nothingLeft()
    }
    private func tool(_ args: String...) throws {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        p.arguments = args
        try p.run()
        p.waitUntilExit()
        XCTAssertEqual(p.terminationStatus, 0, args.joined(separator: " "))
    }
}
