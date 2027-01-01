import Compression
import Foundation

/// Raw DEFLATE, which Apple calls ZLIB. It gives its result in small parts and refuses what does not reach its end.
/// Apple's decoder does not tell whether bytes follow behind the end. They change nothing: the piece is checked by its name.
final class Inflater {
    private let stream = UnsafeMutablePointer<compression_stream>.allocate(capacity: 1)
    private let room = 65_536
    private let out: UnsafeMutablePointer<UInt8>
    private var ended = false

    init() throws {
        out = .allocate(capacity: room)
        guard compression_stream_init(stream, COMPRESSION_STREAM_DECODE, COMPRESSION_ZLIB) == COMPRESSION_STATUS_OK else {
            out.deallocate(); stream.deallocate()
            throw Trouble.damaged
        }
    }
    deinit { compression_stream_destroy(stream); out.update(repeating: 0, count: room); out.deallocate(); stream.deallocate() }

    /// `last` is true for the final bytes of the piece.
    func add(_ bytes: UnsafeRawBufferPointer, last: Bool, give: (UnsafeRawBufferPointer) throws -> Void) throws {
        guard !ended, let from = bytes.bindMemory(to: UInt8.self).baseAddress else { throw Trouble.damaged }
        stream.pointee.src_ptr = from
        stream.pointee.src_size = bytes.count
        while true {
            let before = stream.pointee.src_size
            stream.pointee.dst_ptr = out
            stream.pointee.dst_size = room
            let state = compression_stream_process(stream, last ? Int32(COMPRESSION_STREAM_FINALIZE.rawValue) : 0)
            guard state != COMPRESSION_STATUS_ERROR else { throw Trouble.damaged }
            let made = room - stream.pointee.dst_size, left = stream.pointee.src_size
            if made > 0 { try give(UnsafeRawBufferPointer(start: out, count: made)) }
            if state == COMPRESSION_STATUS_END {
                guard last else { throw Trouble.damaged }
                ended = true
                return
            }
            if !last, left == 0, made < room { return }
            // Nothing goes in and nothing comes out: the end is missing.
            if made == 0, left == before { if last || left > 0 { throw Trouble.damaged }; return }
        }
    }
}
