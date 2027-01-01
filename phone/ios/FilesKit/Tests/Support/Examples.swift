import CryptoKit
import FilesKit
import Foundation

/// The examples that the core made: core/test/reader-vectors.json, and the plan of the large ones.
public struct Examples: Decodable {
    public struct Stored: Decodable { public let name: String, key: String, size: Int }
    public struct Lies: Decodable {
        public let object: Int, off: Int, len: Int, z: Int
        public init(object: Int, off: Int, len: Int, z: Int) { self.object = object; self.off = off; self.len = len; self.z = z }
    }
    public struct Part: Decodable {
        public let id: String, plain: Int, copies: [Lies]
        public init(id: String, plain: Int, copies: [Lies]) { self.id = id; self.plain = plain; self.copies = copies }
    }
    public struct File: Decodable {
        public let name: String, size: Int, sha256: String, chunks: [Part]
        public init(name: String, size: Int, sha256: String, chunks: [Part]) { self.name = name; self.size = size; self.sha256 = sha256; self.chunks = chunks }
    }
    public struct Wrong: Decodable {
        public let why: String, chunk: Part, key: String?
        public init(why: String, chunk: Part, key: String?) { self.why = why; self.chunk = chunk; self.key = key }
    }
    public let idKey: String, objects: [Stored], files: [File], wrong: [Wrong]?

    public static func read(_ file: URL) throws -> Examples { try JSONDecoder().decode(Examples.self, from: Data(contentsOf: file)) }
    public static let folder = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    public static func small() throws -> Examples { try read(folder.appendingPathComponent("../../../../core/test/reader-vectors.json").standardized) }

    public static func bytes(_ s: String) -> [UInt8] {
        let t = s.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        return [UInt8](Data(base64Encoded: t + String(repeating: "=", count: (4 - t.count % 4) % 4))!)
    }
    public static func pieces(_ parts: [Part]) -> [Piece] {
        parts.map { Piece(name: bytes($0.id), size: $0.plain, copies: $0.copies.map { Copy(object: $0.object, offset: $0.off, length: $0.len, squeezed: $0.z == 1) }) }
    }

    /// Writes an index with these files. Their ids are "0", "1" and so on.
    public func index(_ files: [File], in folder: URL, key: String? = nil, at address: (Stored) -> [Address]) throws -> Index {
        let file = folder.appendingPathComponent("\(UUID().uuidString).index"), secret = SymmetricKey(size: .bits256)
        let w = try IndexWriter(file.appendingPathExtension("new"), key: secret, run: "run", nameKey: Examples.bytes(idKey))
        for (n, o) in objects.enumerated() { try w.add(StoredObject(name: o.name, key: Examples.bytes(key ?? o.key), size: o.size, at: address(o)), number: n) }
        for (n, f) in files.enumerated() {
            try w.add(Item(id: String(n), name: f.name, size: f.size, modified: 1_798_600_000_000, version: "v", pieces: f.chunks.count))
            try w.add(Examples.pieces(f.chunks), of: String(n))
        }
        try w.publish(to: file)
        return try Index(file, key: secret, run: "run")
    }
}

public func sha256(_ file: URL) throws -> String {
    let h = try FileHandle(forReadingFrom: file)
    defer { try? h.close() }
    var sum = SHA256()
    while try autoreleasepool(invoking: { () throws -> Bool in
        guard let d = try h.read(upToCount: 1 << 20), !d.isEmpty else { return false }
        sum.update(data: d)
        return true
    }) {}
    return sum.finalize().map { String(format: "%02x", $0) }.joined()
}

#if os(macOS)
/// The program that plays the storage places, Tests/stand-in.mjs.
public final class StandIn {
    public let place: URL, other: URL
    private let program = Process(), stop = Pipe()

    public init(folder: URL? = nil, piece: Int? = nil) throws {
        let out = Pipe()
        program.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        program.arguments = ["node", Examples.folder.appendingPathComponent("stand-in.mjs").path, "serve"] + (folder.map { [$0.path] } ?? [])
        if let piece { program.environment = ProcessInfo.processInfo.environment.merging(["PIECE": String(piece)]) { $1 } }
        program.standardOutput = out
        program.standardInput = stop
        try program.run()
        var line = Data()
        while !line.contains(10) { let d = out.fileHandleForReading.availableData; if d.isEmpty { throw CocoaError(.executableLoad) }; line += d }
        struct Ports: Decodable { let port: Int, other: Int }
        let p = try JSONDecoder().decode(Ports.self, from: line)
        place = URL(string: "http://127.0.0.1:\(p.port)")!
        other = URL(string: "http://localhost:\(p.other)")!
    }
    deinit { program.terminate() }

    public func file(_ way: String, _ name: String) -> Address { .file(place.appendingPathComponent("\(way)/\(name)")) }

    public struct Asked: Decodable { public let host: String, method: String, path: String, range: String, authorization: String, cookie: String }
    public func asked() async throws -> [Asked] { try JSONDecoder().decode([Asked].self, from: await URLSession.shared.data(from: place.appendingPathComponent("seen")).0) }
    public func forget() async throws { _ = try await URLSession.shared.data(from: place.appendingPathComponent("forget")) }
}
#endif
