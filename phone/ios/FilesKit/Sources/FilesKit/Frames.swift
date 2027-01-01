import Clibsodium
import Foundation

/// Section 3 of docs/VAULT-FORMAT.md: how a stored object is divided.
struct Layout: Equatable {
    static let frame = 262_144, tag = 16, head = 24
    private static let begins: [UInt8] = [0x4d, 0x53, 0x56, 0x31, 1, 0, 0, 0]

    let size: Int, frames: Int
    /// What the object holds when it is unlocked, with its length and the zeros that fill it up.
    let plain: Int

    init(size: Int) throws {
        let body = size - Layout.head, step = Layout.frame + Layout.tag
        guard body > 0, size <= 1 << 30 else { throw Trouble.damaged }
        frames = (body + step - 1) / step
        plain = body - frames * Layout.tag
        // A power of two from 64 KiB to 64 MiB.
        guard plain >= 1 << 16, plain <= 1 << 26, plain & (plain - 1) == 0 else { throw Trouble.damaged }
        self.size = size
    }

    /// The frames that hold these bytes of the content, or an error when the object is not that large.
    func frames(from: Int, count: Int) throws -> ClosedRange<Int> {
        guard from >= 0, count > 0, count <= plain, from <= plain - 8 - count else { throw Trouble.damaged }
        return (from + 8) / Layout.frame ... (from + 8 + count - 1) / Layout.frame
    }
    /// Where these frames are in the stored bytes.
    func stored(_ f: ClosedRange<Int>) -> Range<Int> {
        let step = Layout.frame + Layout.tag
        return Layout.head + f.lowerBound * step ..< min(size, Layout.head + (f.upperBound + 1) * step)
    }

    static func salt(_ head: [UInt8]) throws -> [UInt8] {
        guard head.count == Layout.head, Array(head[0 ..< 8]) == begins else { throw Trouble.damaged }
        return Array(head[8...])
    }
}

/// Unlocks one frame at a time, always into the same memory.
final class FrameOpener {
    private let locked = UnsafeMutableRawPointer.allocate(byteCount: Layout.frame + Layout.tag, alignment: 16)
    private let open = UnsafeMutableRawPointer.allocate(byteCount: Layout.frame, alignment: 16)

    deinit { sodium_memzero(open, Layout.frame); locked.deallocate(); open.deallocate() }

    /// The bytes stay valid until the next call.
    func frame(_ i: Int, of layout: Layout, salt: [UInt8], key: [UInt8], in stored: Stored) throws -> UnsafeRawBufferPointer {
        guard Sodium.ready, key.count == 32, salt.count == 16 else { throw Trouble.damaged }
        let place = layout.stored(i ... i)
        try stored.read(into: locked, place)
        var nonce = salt, number = UInt64(i).littleEndian
        withUnsafeBytes(of: &number) { nonce.append(contentsOf: $0) }
        let mark: [UInt8] = [i == layout.frames - 1 ? 1 : 0]
        var count: UInt64 = 0
        let state = crypto_aead_xchacha20poly1305_ietf_decrypt(
            open.assumingMemoryBound(to: UInt8.self), &count, nil,
            locked.assumingMemoryBound(to: UInt8.self), UInt64(place.count), mark, 1, nonce, key)
        guard state == 0, Int(count) == place.count - Layout.tag else { throw Trouble.damaged }
        return UnsafeRawBufferPointer(start: open, count: Int(count))
    }
}
