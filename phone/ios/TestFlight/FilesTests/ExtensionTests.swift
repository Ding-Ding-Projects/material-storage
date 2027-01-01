import FileProvider
// Not linked, because the app that runs the tests holds it already, and two copies are refused.
import FilesKit
import XCTest

/// Calls the extension's own classes the way the system does, inside the app, which has the shared folder and the keychain.
/// Whether the system itself shows the location is another question, which the log of the run answers.
final class ExtensionTests: XCTestCase {
    private var run = "", part: FilesExtension!
    private let request = NSFileProviderRequest()

    override func setUp() async throws {
        run = UUID().uuidString.lowercased()
        try ExamplePlace.prepare(run)
        part = FilesExtension(domain: Place.domain(run))
    }
    override func tearDown() async throws {
        part.invalidate()
        try RunKey.drop()
        if let f = Place.folder { try FileManager.default.removeItem(at: f) }
        XCTAssertEqual(left(), [], "Something is left in the temporary folder.")
    }

    // MARK: Asking like the system

    private func item(_ id: String) async throws -> NSFileProviderItem {
        try await withCheckedThrowingContinuation { c in _ = part.item(for: FilesItem.identifier(id), request: request) { i, e in if let i { c.resume(returning: i) } else { c.resume(throwing: e!) } } }
    }
    private func open(_ id: String, _ began: @escaping (Progress) -> Void = { _ in }) async throws -> (URL, NSFileProviderItem) {
        try await withCheckedThrowingContinuation { c in
            began(part.fetchContents(for: FilesItem.identifier(id), version: nil, request: request) { u, i, e in if let u, let i { c.resume(returning: (u, i)) } else { c.resume(throwing: e!) } })
        }
    }
    /// The whole of a small file, which is deleted again.
    private func words(_ id: String) async throws -> String {
        let (file, _) = try await open(id)
        defer { try? FileManager.default.removeItem(at: file) }
        return try String(contentsOf: file, encoding: .utf8)
    }
    private func list(_ id: NSFileProviderItemIdentifier) async throws -> [[NSFileProviderItem]] {
        let e = try part.enumerator(for: id, request: request)
        defer { e.invalidate() }
        var pages: [[NSFileProviderItem]] = [], next: NSFileProviderPage? = NSFileProviderPage(NSFileProviderPage.initialPageSortedByName as Data)
        while let page = next {
            let o = Pages()
            e.enumerateItems(for: o, startingAt: page)
            if let w = o.wrong { throw w }
            pages.append(o.items)
            next = o.next
        }
        return pages
    }
    private func anchor() async throws -> NSFileProviderSyncAnchor {
        let e = try part.enumerator(for: .workingSet, request: request), a = await withCheckedContinuation { c in e.currentSyncAnchor!(completionHandler: { c.resume(returning: $0) }) }
        return try XCTUnwrap(a)
    }
    private func changes(_ from: NSFileProviderSyncAnchor) throws -> Changes {
        let o = Changes()
        try part.enumerator(for: .workingSet, request: request).enumerateChanges!(for: o, from: from)
        return o
    }
    private func left() -> [String] { ((try? FileManager.default.contentsOfDirectory(atPath: FileManager.default.temporaryDirectory.path)) ?? []).filter { $0.hasPrefix("MaterialStorage-open-") || $0.hasPrefix("CFNetworkDownload_") } }
    private func fails(_ code: NSFileProviderError.Code, line: UInt = #line, _ work: () async throws -> Void) async {
        do { try await work(); XCTFail("It worked.", line: line) } catch { XCTAssertEqual((error as? NSFileProviderError)?.code, code, "\(error)", line: line) }
    }

    // MARK: The tests

    func testItListsEverything() async throws {
        let root = try await list(.rootContainer).flatMap { $0 }
        XCTAssertEqual(root.map(\.filename).sorted(), ["5,000 entries", "big-2.bin", "big.bin", "from-the-internet.bin", "hello.txt", "report.txt"])
        XCTAssertTrue(root.allSatisfy { $0.parentItemIdentifier == .rootContainer })
        let big = try XCTUnwrap(root.first { $0.filename == "big.bin" })
        XCTAssertEqual(big.documentSize??.intValue, 1 << 30)
        XCTAssertEqual(big.capabilities, [.allowsReading, .allowsEvicting])

        let began = Date(), pages = try await list(NSFileProviderItemIdentifier("many")), all = pages.flatMap { $0 }
        print("MEASURED 5,000 entries in \(pages.count) pages, \(Date().timeIntervalSince(began)) s")
        XCTAssertEqual(all.count, 5000)
        XCTAssertEqual(Set(all.map(\.itemIdentifier)).count, 5000)
        XCTAssertTrue(pages.allSatisfy { $0.count <= 200 })
        XCTAssertTrue(all.allSatisfy { $0.parentItemIdentifier.rawValue == "many" })
        let one = try await words("many-4321")
        XCTAssertTrue(one.hasPrefix("One of many."))
        let same = try await item("many-4321")
        XCTAssertEqual(same.filename, "Entry 4321.txt")
    }
    func testASmallFileOpens() async throws {
        let said = try await words("hello")
        XCTAssertTrue(said.hasPrefix("Hello from Material Storage."), said)
    }
    func testTwoLargeFilesAtOnce() async throws {
        let before = Memory.read(), x = try Example.read()
        async let one = open("large-0"), two = open("large-1")
        let files = try await [one, two]
        for (n, f) in files.enumerated() {
            XCTAssertEqual(try Shelf.sum(f.0), x.large[n].sha256)
            XCTAssertEqual(try f.0.resourceValues(forKeys: [.fileSizeKey]).fileSize, x.large[n].size)
            try FileManager.default.removeItem(at: f.0)
        }
        print("MEASURED two large files: \(Memory.say(before.now)) before, \(Memory.say(Memory.read().now)) after")
        for l in Journal(run).text.split(separator: "\n") { print("JOURNAL \(l)") }
    }
    /// From the real GitHub. Without a network it says that it has none, which is right too.
    func testAPartOfARealRelease() async throws {
        do {
            let (file, item) = try await open(Example.online)
            XCTAssertEqual(item.documentSize??.intValue, 16 << 20)
            XCTAssertEqual(try Shelf.sum(file), try Example.read().network.sha256)
            try FileManager.default.removeItem(at: file)
            print("MEASURED \(Journal(run).text.split(separator: "\n").last ?? "")")
        } catch let e as NSFileProviderError where e.code == .serverUnreachable { throw XCTSkip("GitHub was not reached from here.") }
    }
    func testWithoutTheKeyNothingOpens() async throws {
        _ = try await words("hello")
        try ExamplePlace.takeKey()
        await fails(.notAuthenticated) { _ = try await self.words("hello") }
        await fails(.notAuthenticated) { _ = try await self.list(.rootContainer) }
        await fails(.notAuthenticated) { _ = try await self.item("hello") }
        let said = try await words(Example.report)
        XCTAssertTrue(said.contains("讀到共用鎖匙: no, -25300"), said)
    }
    func testNothingIsCalledDeletedThatMayOnlyBeLate() async throws {
        await fails(.noSuchItem) { _ = try await self.item("never was") }
        // The list of another run, the list missing, and a location that this app did not make.
        let list = try XCTUnwrap(Place.list(run)), other = UUID().uuidString.lowercased()
        try ExamplePlace.prepare(other)
        try FileManager.default.removeItem(at: list)
        part = FilesExtension(domain: Place.domain(run))
        await fails(.cannotSynchronize) { _ = try await self.item("hello") }
        try FileManager.default.copyItem(at: try XCTUnwrap(Place.list(other)), to: list)
        await fails(.cannotSynchronize) { _ = try await self.item("hello") }
        part = FilesExtension(domain: NSFileProviderDomain(identifier: NSFileProviderDomainIdentifier("else"), displayName: "Else"))
        await fails(.cannotSynchronize) { _ = try await self.item("hello") }
    }
    func testTheReportGrowsAndIsToldAsAChange() async throws {
        let first = try await anchor()
        XCTAssertEqual(try changes(first).items.count, 0)
        _ = try await words("hello")
        let seen = try changes(first)
        XCTAssertEqual(seen.items.map(\.filename), ["report.txt"])
        XCTAssertNotEqual(seen.next, first)
        XCTAssertEqual((try changes(NSFileProviderSyncAnchor(Data("another 12".utf8))).wrong as? NSFileProviderError)?.code, .syncAnchorExpired)
        let said = try await words(Example.report), before = Journal(run).version
        for want in ["讀到共用資料夾: yes", "讀到共用鎖匙: yes", "Opened hello.txt: right", "at most"] { XCTAssertTrue(said.contains(want), said) }
        XCTAssertEqual(Journal(run).version, before, "The report wrote about itself.")
        for l in said.split(separator: "\n") { print("REPORT \(l)") }
    }
    func testAStopLeavesNothing() async throws {
        for wait in [0.0, 0.05, 0.4] {
            do {
                _ = try await open("large-0") { p in DispatchQueue.global().asyncAfter(deadline: .now() + wait) { p.cancel() } }
                XCTFail("It was not stopped.")
            } catch { XCTAssertEqual((error as? CocoaError)?.code, .userCancelled, "\(error)") }
            XCTAssertEqual(left(), [])
        }
    }
    func testNothingCanBeChanged() async throws {
        let hello = try await item("hello"), v = try XCTUnwrap(hello.itemVersion ?? nil)
        let made: Error? = await withCheckedContinuation { c in _ = part.createItem(basedOn: hello, fields: .filename, contents: nil, request: request) { _, _, _, e in c.resume(returning: e) } }
        let changed: Error? = await withCheckedContinuation { c in _ = part.modifyItem(hello, baseVersion: v, changedFields: .filename, contents: nil, request: request) { _, _, _, e in c.resume(returning: e) } }
        let gone: Error? = await withCheckedContinuation { c in _ = part.deleteItem(identifier: hello.itemIdentifier, baseVersion: v, request: request) { c.resume(returning: $0) } }
        for e in [made, changed, gone] { XCTAssertEqual((e as? CocoaError)?.code, .fileWriteNoPermission) }
    }
    /// The finished app holds the extension with everything that the system looks for.
    func testTheAppHoldsTheExtension() throws {
        let part = try XCTUnwrap(Bundle(url: Example.folder.deletingLastPathComponent())), of = part.infoDictionary?["NSExtension"] as? [String: Any]
        XCTAssertEqual(part.bundleIdentifier, "dev.dingding.materialstorage.files")
        XCTAssertEqual(of?["NSExtensionPointIdentifier"] as? String, "com.apple.fileprovider-nonui")
        XCTAssertEqual(of?["NSExtensionPrincipalClass"] as? String, "Files.FilesExtension")
        XCTAssertEqual(of?["NSExtensionFileProviderDocumentGroup"] as? String, Place.group)
        for k in ["CFBundleShortVersionString", "CFBundleVersion"] { XCTAssertEqual(part.infoDictionary?[k] as? String, Bundle.main.infoDictionary?[k] as? String) }
        for b in [part, Bundle.main] { XCTAssertNotNil(b.url(forResource: "PrivacyInfo", withExtension: "xcprivacy")) }
    }
}

private final class Pages: NSObject, NSFileProviderEnumerationObserver {
    var items: [NSFileProviderItem] = [], next: NSFileProviderPage?, wrong: Error?
    func didEnumerate(_ some: [NSFileProviderItem]) { items += some }
    func finishEnumerating(upTo page: NSFileProviderPage?) { next = page }
    func finishEnumeratingWithError(_ error: Error) { wrong = error }
}
private final class Changes: NSObject, NSFileProviderChangeObserver {
    var items: [NSFileProviderItem] = [], next: NSFileProviderSyncAnchor?, wrong: Error?
    func didUpdate(_ some: [NSFileProviderItem]) { items += some }
    func didDeleteItems(withIdentifiers _: [NSFileProviderItemIdentifier]) {}
    func finishEnumeratingChanges(upTo anchor: NSFileProviderSyncAnchor, moreComing _: Bool) { next = anchor }
    func finishEnumeratingWithError(_ error: Error) { wrong = error }
}
