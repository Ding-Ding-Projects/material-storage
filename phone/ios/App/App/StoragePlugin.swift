import Capacitor
import CryptoKit
import LocalAuthentication
import Security
import UIKit
import UniformTypeIdentifiers

/// What the page cannot do itself on an iPhone or iPad: keep the sign-in in the keychain, ask for a face or a
/// finger, talk to places that refuse web pages, take files that other apps hand over, and hand finished files on.
@objc(StoragePlugin)
public class StoragePlugin: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate, URLSessionTaskDelegate {
    public let identifier = "StoragePlugin"
    public let jsName = "Storage"
    public let pluginMethods: [CAPPluginMethod] = ["about", "seal", "open", "ask", "append", "drop", "request", "shared", "share", "save", "keepAppend", "keepMove", "keepRead", "keepList", "keepDrop"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }

    private let queue = DispatchQueue(label: "material-storage", attributes: .concurrent)
    private let guarding = DispatchQueue(label: "material-storage.list")
    private var arrived: [[String: Any]] = []
    private var saving: (call: CAPPluginCall, file: URL)?
    private lazy var session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 120
        c.httpCookieStorage = nil
        c.urlCache = nil
        return URLSession(configuration: c, delegate: self, delegateQueue: nil)
    }()

    private struct Trouble: LocalizedError {
        let errorDescription: String?
        init(_ words: String) { errorDescription = words }
    }

    override public func load() {
        try? FileManager.default.removeItem(at: folder)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.complete])
        try? FileManager.default.removeItem(at: wire)
        try? FileManager.default.createDirectory(at: wire, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        clearHalves()
        NotificationCenter.default.addObserver(self, selector: #selector(opened(_:)), name: .capacitorOpenURL, object: nil)
        if let url = ApplicationDelegateProxy.shared.lastURL { take(url) }
    }

    /// A folder of this app alone. It is emptied at every start.
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("passing", isDirectory: true)

    private func file(_ id: String?) throws -> URL {
        guard let id, id.range(of: "^[A-Za-z0-9-]{8,60}$", options: .regularExpression) != nil else { throw Trouble("That is not a file of this app.") }
        return folder.appendingPathComponent(id)
    }

    /// What goes over the network, and what comes from there. It was locked before it got here, and it has to be read while the
    /// phone is locked as well. Files that are not locked never lie here.
    private let wire = FileManager.default.temporaryDirectory.appendingPathComponent("wire", isDirectory: true)
    private func wired(_ id: String?) throws -> URL { wire.appendingPathComponent(try file(id).lastPathComponent) }

    private func away(_ call: CAPPluginCall, _ work: @escaping () throws -> Void) {
        queue.async {
            do { try work() } catch {
                let e = error as NSError, under = e.userInfo[NSUnderlyingErrorKey] as? NSError
                let full = (e.domain == NSCocoaErrorDomain && e.code == NSFileWriteOutOfSpaceError) || [e, under].contains { $0?.domain == NSPOSIXErrorDomain && $0?.code == Int(ENOSPC) }
                call.reject(full ? "This device has no room left for the app." : error.localizedDescription)
            }
        }
    }

    @objc func about(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["name": UIDevice.current.name, "biometric": LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)])
        }
    }

    // MARK: The sign-in

    /// The key stays in the keychain of this device. It is never part of a backup.
    private func key() throws -> SymmetricKey {
        if let held = guarding.sync(execute: { heldKey }) { return held }
        let k = try keychain()
        guarding.sync { heldKey = k }
        return k
    }
    /// Held while the app runs, as the page holds the keys of the files. The keychain gives nothing out while the phone is locked.
    private var heldKey: SymmetricKey?
    private func keychain() throws -> SymmetricKey {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "material-storage", kSecAttrAccount as String: "box"]
        var found: AnyObject?
        let state = SecItemCopyMatching(query.merging([kSecReturnData as String: true]) { $1 } as CFDictionary, &found)
        if state == errSecSuccess, let data = found as? Data { return SymmetricKey(data: data) }
        guard state == errSecItemNotFound else { throw Trouble("The keychain did not open (\(state)).") }
        let made = SymmetricKey(size: .bits256)
        let data = made.withUnsafeBytes { Data($0) }
        let kept = SecItemAdd(query.merging([kSecValueData as String: data, kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]) { $1 } as CFDictionary, nil)
        guard kept == errSecSuccess else { throw Trouble("The keychain did not open (\(kept)).") }
        return made
    }

    @objc func seal(_ call: CAPPluginCall) {
        away(call) {
            let box = try AES.GCM.seal(Data((call.getString("text") ?? "").utf8), using: self.key())
            guard let all = box.combined else { throw Trouble("The sign-in could not be kept.") }
            call.resolve(["box": all.base64EncodedString()])
        }
    }

    @objc func open(_ call: CAPPluginCall) {
        away(call) {
            guard let all = Data(base64Encoded: call.getString("box") ?? "") else { throw Trouble("Please type the password again.") }
            let text = try AES.GCM.open(AES.GCM.SealedBox(combined: all), using: self.key())
            call.resolve(["text": String(decoding: text, as: UTF8.self)])
        }
    }

    /// The device itself makes sure that its owner is there.
    @objc func ask(_ call: CAPPluginCall) {
        LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: call.getString("why") ?? "Material Storage") { yes, _ in
            call.resolve(["yes": yes])
        }
    }

    // MARK: Bytes between the page and a file

    @objc func append(_ call: CAPPluginCall) {
        away(call) {
            let net = call.getBool("net") == true, to = try net ? self.wired(call.getString("id")) : self.file(call.getString("id"))
            guard let data = Data(base64Encoded: call.getString("data") ?? "") else { throw Trouble("The bytes did not arrive.") }
            if !FileManager.default.fileExists(atPath: to.path) { try Data().write(to: to, options: net ? .completeFileProtectionUntilFirstUserAuthentication : .completeFileProtection) }
            let h = try FileHandle(forWritingTo: to)
            defer { try? h.close() }
            try h.seekToEnd()
            try h.write(contentsOf: data)
            call.resolve()
        }
    }

    @objc func drop(_ call: CAPPluginCall) {
        away(call) {
            try? FileManager.default.removeItem(at: self.file(call.getString("id")))
            try? FileManager.default.removeItem(at: self.wired(call.getString("id")))
            call.resolve()
        }
    }

    // MARK: What the app keeps

    /// The locked files and the app's own data. The system clears neither caches nor web pages here, and a
    /// newly signed copy of the app finds them again.
    private let kept = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("kept", isDirectory: true)

    private func shelf(_ call: CAPPluginCall) throws -> URL {
        guard let dir = call.getString("dir"), dir.range(of: "^[a-z0-9]{1,40}$", options: .regularExpression) != nil else { throw Trouble("That is not a folder of this app.") }
        return kept.appendingPathComponent(dir, isDirectory: true)
    }

    private func spot(_ call: CAPPluginCall, _ key: String = "name") throws -> URL {
        guard let name = call.getString(key), name.range(of: "^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$", options: .regularExpression) != nil else { throw Trouble("That is not a file of this app.") }
        return try shelf(call).appendingPathComponent(name)
    }

    /// Halves of files from a start that was cut short.
    private func clearHalves() {
        let files = FileManager.default
        for dir in (try? files.contentsOfDirectory(at: kept, includingPropertiesForKeys: nil)) ?? [] {
            for f in (try? files.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? [] where f.pathExtension == "part" { try? files.removeItem(at: f) }
        }
    }

    @objc func keepAppend(_ call: CAPPluginCall) {
        away(call) {
            let to = try self.spot(call)
            guard let data = Data(base64Encoded: call.getString("data") ?? "") else { throw Trouble("The bytes did not arrive.") }
            if !FileManager.default.fileExists(atPath: to.path) {
                try FileManager.default.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true)
                try data.write(to: to, options: .completeFileProtectionUntilFirstUserAuthentication)
            } else {
                let h = try FileHandle(forWritingTo: to)
                defer { try? h.close() }
                try h.seekToEnd()
                try h.write(contentsOf: data)
            }
            call.resolve()
        }
    }

    /// Takes the place of a file with that name in one step.
    @objc func keepMove(_ call: CAPPluginCall) {
        away(call) {
            let from = try self.spot(call, "from"), to = try self.spot(call)
            let h = try FileHandle(forWritingTo: from)
            defer { try? h.close() }
            try h.synchronize()
            guard rename(from.path, to.path) == 0 else { throw NSError(domain: NSPOSIXErrorDomain, code: Int(errno)) }
            call.resolve()
        }
    }

    @objc func keepRead(_ call: CAPPluginCall) {
        away(call) {
            let from = try self.spot(call)
            guard FileManager.default.fileExists(atPath: from.path) else { call.resolve(["missing": true]); return }
            let h = try FileHandle(forReadingFrom: from)
            defer { try? h.close() }
            let size = try h.seekToEnd(), at = UInt64(max(0, call.getDouble("at") ?? 0))
            try h.seek(toOffset: min(at, size))
            let data = try h.read(upToCount: max(0, min(4 << 20, call.getInt("length") ?? 0))) ?? Data()
            call.resolve(["size": Int(size), "data": data.base64EncodedString()])
        }
    }

    @objc func keepList(_ call: CAPPluginCall) {
        away(call) {
            let dir = try self.shelf(call)
            let all = FileManager.default.fileExists(atPath: dir.path) ? try FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.fileSizeKey]) : []
            call.resolve(["files": try all.filter { $0.pathExtension != "part" }.map { [$0.lastPathComponent, try $0.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0] as [Any] }])
        }
    }

    @objc func keepDrop(_ call: CAPPluginCall) {
        away(call) {
            let what = call.getString("name") == nil ? try self.shelf(call) : try self.spot(call)
            if FileManager.default.fileExists(atPath: what.path) { try FileManager.default.removeItem(at: what) }
            call.resolve()
        }
    }

    // MARK: The network

    /// Without https only the own network is asked, and a name counts when every address behind it is there.
    private static func ownNetwork(_ host: String) -> Bool {
        var hints = addrinfo(), list: UnsafeMutablePointer<addrinfo>?
        hints.ai_socktype = SOCK_STREAM
        guard getaddrinfo(host.trimmingCharacters(in: CharacterSet(charactersIn: "[]")), nil, &hints, &list) == 0 else { return false }
        defer { freeaddrinfo(list) }
        var found = false, next = list
        while let a = next?.pointee {
            next = a.ai_next
            guard let to = a.ai_addr else { continue }
            let own: Bool
            switch a.ai_family {
            case AF_INET:
                let n = to.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { UInt32(bigEndian: $0.pointee.sin_addr.s_addr) }
                own = n >> 24 == 10 || n >> 24 == 127 || n >> 16 == 0xC0A8 || n >> 16 == 0xA9FE || n >> 20 == 0xAC1
            case AF_INET6:
                let b = to.withMemoryRebound(to: sockaddr_in6.self, capacity: 1) { withUnsafeBytes(of: $0.pointee.sin6_addr) { Array($0) } }
                own = b[0] & 0xFE == 0xFC || (b[0] == 0xFE && b[1] & 0xC0 == 0x80) || (b[15] == 1 && b[..<15].allSatisfy { $0 == 0 })
            default: own = false
            }
            if !own { return false }
            found = true
        }
        return found
    }

    /// Sends a request, with its body from a file, and puts the answer into a file.
    @objc func request(_ call: CAPPluginCall) {
        away(call) {
            guard let url = URL(string: call.getString("url") ?? ""), ["https", "http"].contains(url.scheme ?? "") else { throw Trouble("Unknown address.") }
            if url.scheme == "http", !Self.ownNetwork(url.host ?? "") { throw Trouble("The address leads somewhere unsafe.") }
            var r = URLRequest(url: url)
            r.httpMethod = call.getString("method") ?? "GET"
            for (name, value) in call.getObject("headers") ?? [:] { if let value = value as? String { r.setValue(value, forHTTPHeaderField: name) } }
            r.setValue("material-storage", forHTTPHeaderField: "User-Agent")
            let id = UUID().uuidString
            let to = try self.wired(id)
            let done: (URL?, URLResponse?, Error?) -> Void = { made, answer, error in
                do {
                    if let error { throw error }
                    guard let made, let answer = answer as? HTTPURLResponse else { throw Trouble("No answer came.") }
                    try FileManager.default.moveItem(at: made, to: to)
                    try? FileManager.default.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: to.path)
                    let size = try to.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                    var headers: [String: String] = [:]
                    for (k, v) in answer.allHeaderFields { headers["\(k)".lowercased()] = "\(v)" }
                    call.resolve(["status": answer.statusCode, "headers": headers, "id": id, "path": to.absoluteString, "size": size])
                } catch { call.reject(error.localizedDescription) }
            }
            if let body = call.getString("body") {
                let from = try self.wired(body)
                self.session.uploadTask(with: r, fromFile: from) { data, answer, error in
                    let made = self.wire.appendingPathComponent(UUID().uuidString)
                    do { if let data { try data.write(to: made, options: .completeFileProtectionUntilFirstUserAuthentication) } } catch { call.reject(error.localizedDescription); return }
                    done(data == nil ? nil : made, answer, error)
                }.resume()
            } else {
                self.session.downloadTask(with: r, completionHandler: done).resume()
            }
        }
    }

    /// A key for one place never travels on to another one.
    public func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        guard task.originalRequest?.httpMethod ?? "GET" == "GET" else { completionHandler(nil); return }
        if response.url?.scheme == "https", request.url?.scheme != "https" { completionHandler(nil); return }
        var next = request
        if next.url?.host != response.url?.host || next.url?.port != response.url?.port { next.setValue(nil, forHTTPHeaderField: "Authorization") }
        completionHandler(next)
    }

    // MARK: Files from other apps

    @objc private func opened(_ note: Notification) {
        if let url = (note.object as? [String: Any])?["url"] as? URL { take(url) }
    }

    private func take(_ url: URL) {
        guard url.isFileURL else { return }
        queue.async {
            let ours = url.startAccessingSecurityScopedResource()
            defer { if ours { url.stopAccessingSecurityScopedResource() } }
            let id = UUID().uuidString
            guard let to = try? self.file(id), (try? FileManager.default.copyItem(at: url, to: to)) != nil else { return }
            // The system leaves its own copy in the inbox of the app. Unlocked files do not stay there.
            if url.path.contains("/Documents/Inbox/") { try? FileManager.default.removeItem(at: url) }
            let size = (try? to.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
            self.guarding.sync { self.arrived.append(["id": id, "name": url.lastPathComponent, "type": UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream", "path": to.absoluteString, "size": size]) }
            self.notifyListeners("arrived", data: [:], retainUntilConsumed: true)
        }
    }

    @objc func shared(_ call: CAPPluginCall) {
        let list: [[String: Any]] = guarding.sync { let l = arrived; arrived = []; return l }
        call.resolve(["files": list])
    }

    // MARK: Finished files

    /// Gives the file the name that the other app will see.
    private func named(_ call: CAPPluginCall) throws -> URL {
        let from = try file(call.getString("id"))
        let dir = folder.appendingPathComponent("out-" + from.lastPathComponent, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let name = (call.getString("name") ?? "File").replacingOccurrences(of: "[/:\\p{Cc}]", with: "_", options: .regularExpression)
        let to = dir.appendingPathComponent(name.isEmpty || name == "." || name == ".." ? "File" : name)
        try FileManager.default.moveItem(at: from, to: to)
        return to
    }

    @objc func share(_ call: CAPPluginCall) {
        away(call) {
            let f = try self.named(call)
            DispatchQueue.main.async {
                let sheet = UIActivityViewController(activityItems: [f], applicationActivities: nil)
                sheet.completionWithItemsHandler = { _, completed, _, _ in
                    try? FileManager.default.removeItem(at: f.deletingLastPathComponent())
                    call.resolve(["shared": completed])
                }
                // An iPad shows it beside the middle of the screen.
                if let v = self.bridge?.viewController?.view { sheet.popoverPresentationController?.sourceView = v; sheet.popoverPresentationController?.sourceRect = CGRect(x: v.bounds.midX, y: v.bounds.midY, width: 0, height: 0); sheet.popoverPresentationController?.permittedArrowDirections = [] }
                self.bridge?.viewController?.present(sheet, animated: true)
            }
        }
    }

    @objc func save(_ call: CAPPluginCall) {
        away(call) {
            let f = try self.named(call)
            DispatchQueue.main.async {
                let picker = UIDocumentPickerViewController(forExporting: [f], asCopy: true)
                picker.delegate = self
                self.saving = (call, f)
                self.bridge?.viewController?.present(picker, animated: true)
            }
        }
    }

    private func saved(_ yes: Bool) {
        guard let s = saving else { return }
        saving = nil
        try? FileManager.default.removeItem(at: s.file.deletingLastPathComponent())
        s.call.resolve(["saved": yes])
    }

    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { saved(true) }
    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { saved(false) }
}
