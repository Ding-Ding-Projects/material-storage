import FilesKit
import Foundation

/// The example that comes with the extension: example.json and the locked objects beside it, made by make-example.mjs.
struct Example: Decodable {
    struct Stored: Decodable { let name: String, key: String, size: Int }
    struct Row: Decodable {
        let id: String, plain: Int, object: Int, off: Int, len: Int, z: Int
        var piece: Piece { Piece(name: Example.bytes(id), size: plain, copies: [Copy(object: object, offset: off, length: len, squeezed: z == 1)]) }
    }
    struct Large: Decodable {
        let name: String, size: Int, times: Int, end: Row, sha256: String
        private enum CodingKeys: String, CodingKey { case name, size, times = "repeat", end, sha256 }
    }
    struct One: Decodable { let name: String, piece: Row, sha256: String }
    struct Many: Decodable { let name: String, count: Int, piece: Row, sha256: String }
    /// A part of a public file as it is.
    struct Network: Decodable { let name: String, url: URL, whole: Int, from: Int, size: Int, sha256: String }
    let idKey: String, objects: [Stored], pool: [Row], large: [Large], hello: One, many: Many, network: Network

    static let report = "report", online = "online"

    /// It lies in the extension, where the app finds it too.
    static var folder: URL {
        let main = Bundle.main
        let part = main.bundleURL.pathExtension == "appex" ? main.bundleURL : (main.builtInPlugInsURL ?? main.bundleURL).appendingPathComponent("Files.appex")
        return part.appendingPathComponent("Example", isDirectory: true)
    }
    static func read() throws -> Example { try JSONDecoder().decode(Example.self, from: Data(contentsOf: folder.appendingPathComponent("example.json"))) }
    static func bytes(_ s: String) -> [UInt8] {
        let t = s.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        return [UInt8](Data(base64Encoded: t + String(repeating: "=", count: (4 - t.count % 4) % 4)) ?? Data())
    }
}
