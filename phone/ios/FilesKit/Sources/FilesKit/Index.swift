import CryptoKit
import Foundation
import SQLite3

/// A file or a folder as the index knows it.
public struct Item: Equatable {
    public static let root = "root"
    public let id: String, parent: String
    /// The number of the change that wrote this row last.
    public let change: Int
    public let name: String, folder: Bool, size: Int
    /// Milliseconds since 1970.
    public let modified: Int
    public let version: String
    /// How many pieces the file has.
    public let pieces: Int
    /// Whether every piece is at a public place.
    public let opens: Bool

    public init(id: String, parent: String = Item.root, change: Int = 1, name: String, folder: Bool = false, size: Int = 0, modified: Int = 0, version: String = "", pieces: Int = 0, opens: Bool = true) {
        self.id = id; self.parent = parent; self.change = change; self.name = name; self.folder = folder; self.size = size
        self.modified = modified; self.version = version; self.pieces = pieces; self.opens = opens
    }
}

/// The sealed list of everything that the Files app may show. The app writes a complete new file and puts it in the place of
/// the old one, so this side opens it as one that never changes, and no lock on it is ever held.
///
/// Every row is sealed with AES-GCM under the key of this run, together with its own place: the run, the table, and the numbers
/// that are not hidden. So a row cannot be put where another one was. Not hidden are random ids, which item lies in which
/// folder, how many rows there are and how long they are.
public final class Index {
    /// So many pieces are in one row.
    public static let block = 256
    static let version = 1

    /// The key that names of pieces are checked with.
    public let nameKey: [UInt8]
    private let db: Database, seal: Seal

    /// Every trouble here is `otherIndex`: a file that is being replaced, or a key of another run, says nothing about what was deleted.
    public init(_ file: URL, key: SymmetricKey, run: String) throws {
        do {
            db = try Database(file, .reading)
            seal = Seal(key, run)
            guard let box = try db.one("SELECT box FROM about WHERE id = 1", [], { $0.blob(0) }) else { throw Trouble.otherIndex }
            let about = try JSONDecoder().decode(About.self, from: seal.open(box, "about"))
            guard about.v == Index.version, about.nameKey.count == 32 else { throw Trouble.otherIndex }
            nameKey = [UInt8](about.nameKey)
        } catch { throw Trouble.otherIndex }
    }

    /// The item, or `noItem` when this index really does not have it.
    public func item(_ id: String) throws -> Item {
        try trusted {
            guard let i = try db.one("SELECT id, parent, change, box FROM items WHERE id = ?", [.text(id)], item) else { throw Trouble.noItem }
            return i
        }
    }
    /// What lies in a folder, in pages: `after` is the id of the last one of the page before.
    public func children(of parent: String, after: String = "", most: Int = 200) throws -> [Item] {
        try trusted { try db.all("SELECT id, parent, change, box FROM items WHERE parent = ? AND id > ? ORDER BY id LIMIT ?", [.text(parent), .text(after), .number(most)], item) }
    }
    func pieces(of item: String, block: Int) throws -> [Piece] {
        try trusted {
            guard let box = try db.one("SELECT box FROM pieces WHERE item = ? AND block = ?", [.text(item), .number(block)], { $0.blob(0) }) else { throw Trouble.otherIndex }
            return try Pack.open(seal.open(box, Index.place(item, block)))
        }
    }
    func object(_ n: Int) throws -> StoredObject {
        try trusted {
            guard let box = try db.one("SELECT box FROM objects WHERE n = ?", [.number(n)], { $0.blob(0) }) else { throw Trouble.otherIndex }
            let o = try JSONDecoder().decode(ObjectRow.self, from: seal.open(box, "object \(n)"))
            return StoredObject(name: o.n, key: [UInt8](o.k), size: o.s, at: o.a)
        }
    }

    private func item(_ r: Database.Row) throws -> Item {
        let id = r.text(0), parent = r.text(1), change = r.number(2)
        let o = try JSONDecoder().decode(ItemRow.self, from: seal.open(r.blob(3), Index.place(id, parent, change)))
        return Item(id: id, parent: parent, change: change, name: o.n, folder: o.f, size: o.s, modified: o.m, version: o.v, pieces: o.p, opens: o.o)
    }
    private func trusted<T>(_ work: () throws -> T) throws -> T {
        // A long file asks many times within one task, and what Foundation made in between has to go at once.
        try autoreleasepool { do { return try work() } catch Trouble.noItem { throw Trouble.noItem } catch { throw Trouble.otherIndex } }
    }

    // MARK: How rows are written

    static func place(_ id: String, _ parent: String, _ change: Int) -> String { "item \(id) \(parent) \(change)" }
    static func place(_ item: String, _ block: Int) -> String { "pieces \(item) \(block)" }
    struct About: Codable { let v: Int, nameKey: Data }
    struct ItemRow: Codable { let n: String, f: Bool, s: Int, m: Int, v: String, p: Int, o: Bool }
    struct ObjectRow: Codable { let n: String, k: Data, s: Int, a: [Address] }
    static let tables = """
        CREATE TABLE about (id INTEGER PRIMARY KEY, box BLOB NOT NULL);
        CREATE TABLE items (id TEXT PRIMARY KEY, parent TEXT NOT NULL, change INTEGER NOT NULL, box BLOB NOT NULL) WITHOUT ROWID;
        CREATE INDEX inside ON items (parent, id);
        CREATE TABLE pieces (item TEXT NOT NULL, block INTEGER NOT NULL, box BLOB NOT NULL, PRIMARY KEY (item, block)) WITHOUT ROWID;
        CREATE TABLE objects (n INTEGER PRIMARY KEY, box BLOB NOT NULL);
        """
}

/// Writes a complete index. It is not at its place before `publish`.
public final class IndexWriter {
    private let db: Database, seal: Seal, file: URL

    public init(_ file: URL, key: SymmetricKey, run: String, nameKey: [UInt8]) throws {
        self.file = file
        db = try Database(file, .making)
        seal = Seal(key, run)
        try db.run(Index.tables)
        try db.run("BEGIN")
        try db.one("INSERT INTO about VALUES (1, ?)", [.blob(seal.close(JSONEncoder().encode(Index.About(v: Index.version, nameKey: Data(nameKey))), "about"))])
    }
    public func add(_ i: Item) throws {
        let row = try JSONEncoder().encode(Index.ItemRow(n: i.name, f: i.folder, s: i.size, m: i.modified, v: i.version, p: i.pieces, o: i.opens))
        try db.one("INSERT INTO items VALUES (?, ?, ?, ?)", [.text(i.id), .text(i.parent), .number(i.change), .blob(seal.close(row, Index.place(i.id, i.parent, i.change)))])
    }
    /// All pieces of one file, in order.
    public func add(_ pieces: [Piece], of item: String) throws {
        for (n, from) in stride(from: 0, to: pieces.count, by: Index.block).enumerated() {
            let row = try Pack.close(pieces[from ..< min(pieces.count, from + Index.block)])
            try db.one("INSERT INTO pieces VALUES (?, ?, ?)", [.text(item), .number(n), .blob(seal.close(row, Index.place(item, n)))])
        }
    }
    public func add(_ o: StoredObject, number n: Int) throws {
        let row = try JSONEncoder().encode(Index.ObjectRow(n: o.name, k: Data(o.key), s: o.size, a: o.at))
        try db.one("INSERT INTO objects VALUES (?, ?)", [.number(n), .blob(seal.close(row, "object \(n)"))])
    }
    /// Finishes the file and puts it in the place of the old one, in one step.
    public func publish(to place: URL) throws {
        try db.run("COMMIT")
        db.close()
        guard rename(file.path, place.path) == 0 else { throw Trouble.writing(errno) }
    }
}

/// Seals a row together with the place it belongs to.
struct Seal {
    private let key: SymmetricKey, run: String
    init(_ key: SymmetricKey, _ run: String) { self.key = key; self.run = run }
    private func place(_ p: String) -> Data { Data("material storage files 1 \(run) \(p)".utf8) }
    func close(_ row: Data, _ at: String) throws -> Data {
        guard let all = try AES.GCM.seal(row, using: key, authenticating: place(at)).combined else { throw Trouble.otherIndex }
        return all
    }
    func open(_ box: Data, _ at: String) throws -> Data { try AES.GCM.open(AES.GCM.SealedBox(combined: box), using: key, authenticating: place(at)) }
}

/// Pieces as bytes, because a large file has thousands of them: name 16, size 4, copies 1, and for each copy object 4, offset 4,
/// length 4, squeezed 1. Numbers are little-endian.
enum Pack {
    static func close(_ pieces: ArraySlice<Piece>) throws -> Data {
        var d = Data(capacity: pieces.count * 34)
        func number(_ n: Int) throws { guard let x = UInt32(exactly: n) else { throw Trouble.damaged }; withUnsafeBytes(of: x.littleEndian) { d.append(contentsOf: $0) } }
        for p in pieces {
            guard p.name.count == 16, let copies = UInt8(exactly: p.copies.count) else { throw Trouble.damaged }
            d.append(contentsOf: p.name)
            try number(p.size)
            d.append(copies)
            for c in p.copies { try number(c.object); try number(c.offset); try number(c.length); d.append(c.squeezed ? 1 : 0) }
        }
        return d
    }
    static func open(_ d: Data) throws -> [Piece] {
        let b = [UInt8](d)
        var at = 0, out: [Piece] = []
        func take(_ n: Int) throws -> ArraySlice<UInt8> { guard n <= b.count - at else { throw Trouble.damaged }; defer { at += n }; return b[at ..< at + n] }
        func number() throws -> Int { Int(try take(4).reversed().reduce(UInt32(0)) { $0 << 8 | UInt32($1) }) }
        while at < b.count {
            let name = [UInt8](try take(16)), size = try number(), copies = Int(try take(1).first!)
            out.append(Piece(name: name, size: size, copies: try (0 ..< copies).map { _ in
                Copy(object: try number(), offset: try number(), length: try number(), squeezed: try take(1).first! == 1)
            }))
        }
        return out
    }
}
