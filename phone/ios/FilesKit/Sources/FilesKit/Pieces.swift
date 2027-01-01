import Foundation

/// Where one copy of a piece lies: in which object of the index, and where in its content.
public struct Copy: Equatable {
    public let object: Int, offset: Int, length: Int, squeezed: Bool
    public init(object: Int, offset: Int, length: Int, squeezed: Bool) { self.object = object; self.offset = offset; self.length = length; self.squeezed = squeezed }
}
/// A piece of a file, with every copy of it.
public struct Piece: Equatable {
    public let name: [UInt8], size: Int, copies: [Copy]
    public init(name: [UInt8], size: Int, copies: [Copy]) { self.name = name; self.size = size; self.copies = copies }
}
/// A locked object at public places. The key opens this one object and nothing else.
public struct StoredObject: Equatable {
    public let name: String, key: [UInt8], size: Int, at: [Address]
    public init(name: String, key: [UInt8], size: Int, at: [Address]) { self.name = name; self.key = key; self.size = size; self.at = at }
    func only(_ a: Address) -> StoredObject { StoredObject(name: name, key: key, size: size, at: [a]) }
}

/// Turns one stored copy into the bytes of the file, a frame at a time.
final class PieceOpener {
    private let frames = FrameOpener()
    private let nameKey: [UInt8]
    init(nameKey: [UInt8]) { self.nameKey = nameKey }

    func open(_ piece: Piece, _ copy: Copy, of object: StoredObject, salt: [UInt8], in stored: Stored, to out: Output) throws {
        let layout = try Layout(size: object.size), range = try layout.frames(from: copy.offset, count: copy.length)
        let name = PieceName(key: nameKey), inflater = copy.squeezed ? try Inflater() : nil
        let from = copy.offset + 8, to = from + copy.length
        var made = 0
        let give = { (b: UnsafeRawBufferPointer) throws in
            made += b.count
            guard made <= piece.size else { throw Trouble.damaged }
            name.add(b)
            try out.add(b)
        }
        for i in range {
            try Task.checkCancellation()
            let frame = try frames.frame(i, of: layout, salt: salt, key: object.key, in: stored), start = i * Layout.frame
            let part = UnsafeRawBufferPointer(rebasing: frame[max(from, start) - start ..< min(to, start + frame.count) - start])
            if let inflater { try inflater.add(part, last: i == range.upperBound, give: give) } else { try give(part) }
        }
        guard made == piece.size, name.finish() == piece.name else { throw Trouble.damaged }
    }
}
