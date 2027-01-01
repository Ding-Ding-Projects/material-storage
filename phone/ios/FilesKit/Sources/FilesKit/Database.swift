import Foundation
import SQLite3

/// As much of SQLite as the index needs. Used from one thread at a time, or several: SQLite itself takes care of that.
final class Database {
    enum Way { case reading, making }
    enum Value { case text(String), number(Int), blob(Data) }
    struct Failed: Error { let code: Int32 }
    /// A found row. It is valid only while it is looked at.
    struct Row {
        fileprivate let s: OpaquePointer
        func text(_ i: Int32) -> String { sqlite3_column_text(s, i).map { String(cString: $0) } ?? "" }
        func number(_ i: Int32) -> Int { Int(sqlite3_column_int64(s, i)) }
        func blob(_ i: Int32) -> Data { sqlite3_column_blob(s, i).map { Data(bytes: $0, count: Int(sqlite3_column_bytes(s, i))) } ?? Data() }
    }
    private var db: OpaquePointer?

    init(_ file: URL, _ way: Way) throws {
        let code: Int32
        switch way {
        case .reading:
            guard var u = URLComponents(url: file, resolvingAgainstBaseURL: true) else { throw Failed(code: SQLITE_CANTOPEN) }
            u.queryItems = [URLQueryItem(name: "immutable", value: "1")]
            code = sqlite3_open_v2(u.string, &db, SQLITE_OPEN_READONLY | SQLITE_OPEN_URI | SQLITE_OPEN_FULLMUTEX, nil)
        case .making:
            code = sqlite3_open_v2(file.path, &db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX, nil)
        }
        guard code == SQLITE_OK else { close(); throw Failed(code: code) }
        // At most 256 KiB are kept in memory, and nothing is mapped.
        do { try run("PRAGMA cache_size = -256; PRAGMA mmap_size = 0; PRAGMA temp_store = MEMORY") } catch { close(); throw error }
    }
    deinit { close() }
    func close() { sqlite3_close_v2(db); db = nil }

    func run(_ sql: String) throws {
        let code = sqlite3_exec(db, sql, nil, nil, nil)
        guard code == SQLITE_OK else { throw Failed(code: code) }
    }
    func all<T>(_ sql: String, _ values: [Value], _ read: (Row) throws -> T) throws -> [T] {
        var s: OpaquePointer?
        let made = sqlite3_prepare_v2(db, sql, -1, &s, nil)
        guard made == SQLITE_OK, let s else { throw Failed(code: made) }
        defer { sqlite3_finalize(s) }
        let copied = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        for (i, v) in values.enumerated() {
            let n = Int32(i + 1), code: Int32
            switch v {
            case let .text(t): code = sqlite3_bind_text(s, n, t, -1, copied)
            case let .number(x): code = sqlite3_bind_int64(s, n, Int64(x))
            case let .blob(b): code = b.withUnsafeBytes { sqlite3_bind_blob(s, n, $0.baseAddress, Int32($0.count), copied) }
            }
            guard code == SQLITE_OK else { throw Failed(code: code) }
        }
        var out: [T] = []
        while true {
            switch sqlite3_step(s) {
            case SQLITE_ROW: out.append(try read(Row(s: s)))
            case SQLITE_DONE: return out
            case let code: throw Failed(code: code)
            }
        }
    }
    func one<T>(_ sql: String, _ values: [Value], _ read: (Row) throws -> T) throws -> T? { try all(sql, values, read).first }
    func one(_ sql: String, _ values: [Value]) throws { _ = try all(sql, values) { _ in () } }
}
