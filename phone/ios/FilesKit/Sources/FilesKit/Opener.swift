import Foundation

/// Opens whole files: fetches their locked parts, unlocks them and checks every piece. Little memory is used however large the file is.
public final class Opener {
    private let index: Index, fetcher: Fetcher
    public init(_ index: Index, _ fetcher: Fetcher) { self.index = index; self.fetcher = fetcher }

    /// Writes the file to `url`, where nothing may be yet. After an error or a stop, nothing is there.
    public func open(_ item: Item, to url: URL, progress: @escaping (Int) -> Void = { _ in }) async throws {
        guard !item.folder, item.opens else { throw Trouble.notPublic }
        let out = try Output(url)
        do {
            try await Opening(index, fetcher, out, progress).run(item)
            try Task.checkCancellation()
            try out.finish()
        } catch { out.abandon(); throw error }
    }
}

/// One file while it is opened.
private final class Opening {
    /// The most that is fetched at once.
    static let most = 16 << 20
    private struct Held { let object: Int, stored: Stored, salt: [UInt8] }

    private let index: Index, fetcher: Fetcher, out: Output, progress: (Int) -> Void, pieces: PieceOpener
    private var held: Held?, objects: [Int: StoredObject] = [:], salts: [Int: [UInt8]] = [:]

    init(_ index: Index, _ fetcher: Fetcher, _ out: Output, _ progress: @escaping (Int) -> Void) {
        self.index = index; self.fetcher = fetcher; self.out = out; self.progress = progress
        pieces = PieceOpener(nameKey: index.nameKey)
    }

    func run(_ item: Item) async throws {
        var done = 0
        while done < item.pieces {
            let block = try index.pieces(of: item.id, block: done / Index.block)
            guard block.count == min(Index.block, item.pieces - done) else { throw Trouble.otherIndex }
            for i in block.indices {
                try await one(i, in: block)
                progress(out.count)
            }
            done += block.count
        }
        guard out.count == item.size else { throw Trouble.damaged }
    }

    private func object(_ n: Int) throws -> StoredObject {
        if let o = objects[n] { return o }
        let o = try index.object(n)
        if objects.count >= 8 { objects.removeAll() }
        objects[n] = o
        return o
    }
    private func place(_ c: Copy, in o: StoredObject) throws -> Range<Int> {
        let l = try Layout(size: o.size)
        return l.stored(try l.frames(from: c.offset, count: c.length))
    }

    /// The piece from what is already here, else from its first copy together with the pieces behind it, else from any other copy.
    private func one(_ i: Int, in block: [Piece]) async throws {
        let piece = block[i], start = out.count
        guard let first = piece.copies.first else { throw Trouble.missing }
        do {
            if let h = held, let c = try piece.copies.first(where: { try $0.object == h.object && h.stored.holds(place($0, in: object($0.object))) }) {
                return try unlock(piece, c, h, start)
            }
            held = nil
            let o = try object(first.object)
            var all = try place(first, in: o), end = first.offset + first.length
            for next in block[(i + 1)...] {
                guard let c = next.copies.first(where: { $0.object == first.object && $0.offset == end }), let p = try? place(c, in: o), p.upperBound - all.lowerBound <= Opening.most else { break }
                all = all.lowerBound ..< max(all.upperBound, p.upperBound)
                end = c.offset + c.length
            }
            // When the first frame is wanted, the salt in front of it comes along.
            if all.lowerBound == Layout.head { all = 0 ..< all.upperBound }
            let stored = try await fetcher.get(o, all), h = Held(object: first.object, stored: stored, salt: try await salt(o, stored, salts[first.object]))
            held = h
            try unlock(piece, first, h, start)
            salts[first.object] = h.salt
        } catch let t as Trouble {
            switch t { case .damaged, .missing, .away, .pause: break; default: throw t }
            held = nil
            salts[first.object] = nil
            try await others(piece, start, t)
        }
    }

    /// Every copy at every address by itself, until one is right.
    private func others(_ piece: Piece, _ start: Int, _ first: Trouble) async throws {
        var last = first
        for c in piece.copies {
            let whole = try object(c.object)
            for a in whole.at {
                do {
                    let o = whole.only(a), stored = try await fetcher.get(o, try place(c, in: o))
                    let h = Held(object: c.object, stored: stored, salt: try await salt(o, stored, nil))
                    return try unlock(piece, c, h, start)
                } catch let t as Trouble {
                    switch t {
                    // What may pass is worth telling more than what will not: trying again later helps.
                    case .away, .pause: last = t
                    case .damaged, .missing: if last == .missing { last = t }
                    default: throw t
                    }
                }
            }
        }
        throw last
    }

    private func salt(_ o: StoredObject, _ stored: Stored, _ known: [UInt8]?) async throws -> [UInt8] {
        let head = 0 ..< Layout.head
        if !stored.holds(head), let known { return known }
        let from = stored.holds(head) ? stored : try await fetcher.get(o, head)
        var b = [UInt8](repeating: 0, count: Layout.head)
        try b.withUnsafeMutableBytes { try from.read(into: $0.baseAddress!, head) }
        return try Layout.salt(b)
    }
    private func unlock(_ piece: Piece, _ c: Copy, _ h: Held, _ start: Int) throws {
        do { try pieces.open(piece, c, of: try object(c.object), salt: h.salt, in: h.stored, to: out) } catch {
            if out.count != start { try out.back(to: start) }
            throw error
        }
    }
}
