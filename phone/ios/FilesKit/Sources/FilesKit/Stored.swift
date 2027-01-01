import Foundation

/// A file for what is downloaded. Its name is taken away at once, so it is gone when nobody holds it any more, also when this
/// program is stopped in the middle.
final class OpenFile {
    static let prefix = "MaterialStorage-part-"
    let fd: Int32
    private(set) var size = 0

    init() throws {
        var name = Array((NSTemporaryDirectory() as NSString).appendingPathComponent(OpenFile.prefix + "XXXXXX").utf8CString)
        fd = mkostemp(&name, O_CLOEXEC)
        guard fd >= 0 else { throw Trouble.writing(errno) }
        unlink(name)
    }
    func add(_ b: UnsafeRawBufferPointer) throws { try writeAll(b, to: fd); size += b.count }
    deinit { close(fd) }
}

private func writeAll(_ b: UnsafeRawBufferPointer, to fd: Int32) throws {
    var done = 0
    while done < b.count, let from = b.baseAddress {
        let n = write(fd, from + done, b.count - done)
        if n < 0 { if errno == EINTR { continue }; throw Trouble.writing(errno) }
        done += n
    }
}

/// A part of a locked object that lies on this device.
final class Stored {
    struct Part {
        let file: OpenFile
        /// Which bytes of the object, and where they begin in the file.
        let bytes: Range<Int>, at: Int
    }
    private let parts: [Part]
    let bytes: Range<Int>

    /// The parts follow each other without a gap.
    init(_ parts: [Part]) {
        self.parts = parts
        bytes = (parts.first?.bytes.lowerBound ?? 0) ..< (parts.last?.bytes.upperBound ?? 0)
    }

    func holds(_ r: Range<Int>) -> Bool { r.lowerBound >= bytes.lowerBound && r.upperBound <= bytes.upperBound }

    func read(into memory: UnsafeMutableRawPointer, _ r: Range<Int>) throws {
        guard holds(r) else { throw Trouble.damaged }
        for p in parts {
            let both = r.clamped(to: p.bytes)
            var done = 0
            while done < both.count {
                let n = pread(p.file.fd, memory + (both.lowerBound - r.lowerBound) + done, both.count - done, off_t(p.at + both.lowerBound - p.bytes.lowerBound + done))
                if n < 0 { if errno == EINTR { continue }; throw Trouble.disk(errno) }
                if n == 0 { throw Trouble.damaged }
                done += n
            }
        }
    }
}

/// The opened file while it is made. It is whole when `finish` returns, and gone after `abandon`.
final class Output {
    private let path: String
    private var fd: Int32
    private(set) var count = 0

    init(_ url: URL) throws {
        path = url.path
        fd = Darwin.open(path, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, 0o600)
        guard fd >= 0 else { throw Trouble.writing(errno) }
    }
    deinit { if fd >= 0 { abandon() } }

    func add(_ b: UnsafeRawBufferPointer) throws {
        try writeAll(b, to: fd)
        count += b.count
    }
    /// Takes back what a damaged copy wrote.
    func back(to length: Int) throws {
        guard ftruncate(fd, off_t(length)) == 0, lseek(fd, off_t(length), SEEK_SET) >= 0 else { throw Trouble.disk(errno) }
        count = length
    }
    func finish() throws {
        let state = close(fd), code = errno
        fd = -1
        if state != 0 { unlink(path); throw Trouble.writing(code) }
    }
    func abandon() {
        if fd >= 0 { close(fd); fd = -1 }
        unlink(path)
    }
}
