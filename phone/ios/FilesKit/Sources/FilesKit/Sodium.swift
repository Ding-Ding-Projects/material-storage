import Clibsodium
import Foundation

/// The two things that libsodium does here: it unlocks a frame, and it names a piece by its content.
enum Sodium {
    static let ready = sodium_init() >= 0
}

/// BLAKE2b with 16 bytes and a key, over bytes that come in parts.
final class PieceName {
    private let state: UnsafeMutableRawPointer
    private var hash: UnsafeMutablePointer<crypto_generichash_state> { state.assumingMemoryBound(to: crypto_generichash_state.self) }

    init(key: [UInt8]) {
        precondition(Sodium.ready)
        state = .allocate(byteCount: crypto_generichash_statebytes(), alignment: 64)
        state.initializeMemory(as: UInt8.self, repeating: 0, count: crypto_generichash_statebytes())
        crypto_generichash_init(hash, key, key.count, 16)
    }
    deinit { sodium_memzero(state, crypto_generichash_statebytes()); state.deallocate() }

    func add(_ bytes: UnsafeRawBufferPointer) {
        crypto_generichash_update(hash, bytes.bindMemory(to: UInt8.self).baseAddress, UInt64(bytes.count))
    }
    func finish() -> [UInt8] {
        var out = [UInt8](repeating: 0, count: 16)
        crypto_generichash_final(hash, &out, 16)
        return out
    }
}
