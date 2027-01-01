import AVFoundation
import Capacitor
import PhotosUI
import UIKit
import UniformTypeIdentifiers

/// Picks photos, videos and files. The page hears at once what was picked, and then gets one after the other. The picker of a
/// page waits until the last of them is ready, and with hundreds of photos nothing happens for minutes.
@objc(PickPlugin)
public class PickPlugin: CAPPlugin, CAPBridgedPlugin, PHPickerViewControllerDelegate, UIDocumentPickerDelegate, UIImagePickerControllerDelegate, UINavigationControllerDelegate, UIAdaptivePresentationControllerDelegate {
    public let identifier = "PickPlugin"
    public let jsName = "Pick"
    public let pluginMethods: [CAPPluginMethod] = ["pick", "open", "read", "close", "done"].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private struct Trouble: LocalizedError {
        let errorDescription: String?
        init(_ words: String) { errorDescription = words }
    }

    /// One thing that was picked. A photo comes from its provider, a file of another app stays where it is and is read there.
    private final class Picked {
        let id = UUID().uuidString
        var name: String
        var path: [String] = []
        var size: Int?
        var provider: NSItemProvider?, type = ""
        var url: URL?, root: URL? // of a file, and the folder that was picked, which the system allowed this app to read
        var made: URL? // a copy in the folder of this app, gone once it was read
        var handle: FileHandle?
        init(_ name: String) { self.name = name }
    }

    private let queue = DispatchQueue(label: "material-storage.pick", attributes: .concurrent)
    private let guarding = DispatchQueue(label: "material-storage.pick.list")
    private var all: [String: Picked] = [:]
    private var asked: CAPPluginCall?
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("picked", isDirectory: true)

    override public func load() {
        try? FileManager.default.removeItem(at: folder)
        // A photo that is being written goes on when the phone is locked in the middle, and nobody can open it then.
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUnlessOpen])
    }

    // MARK: Asking

    /// `what`: photos, files, folder, camera, or ask, which lets the person choose between them. `words` are the lines of that question.
    @objc func pick(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.end([])
            self.asked = call
            self.show(call.getString("what") ?? "ask", call)
        }
    }

    private func present(_ v: UIViewController) {
        guard let over = bridge?.viewController else { end([]); return }
        var top = over
        while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
        if let p = v.popoverPresentationController { p.sourceView = top.view; p.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.maxY - 40, width: 0, height: 0); p.permittedArrowDirections = [] }
        top.present(v, animated: true)
        // A sheet that is pulled down tells nobody else.
        v.presentationController?.delegate = self
    }

    private func show(_ what: String, _ call: CAPPluginCall) {
        switch what {
        case "photos":
            var c = PHPickerConfiguration()
            c.selectionLimit = 0
            c.filter = .any(of: [.images, .videos])
            c.selection = .ordered
            c.preferredAssetRepresentationMode = .current // as it is, not turned into another format first
            let v = PHPickerViewController(configuration: c)
            v.delegate = self
            present(v)
        case "files", "folder":
            let v = UIDocumentPickerViewController(forOpeningContentTypes: what == "folder" ? [.folder] : [.item], asCopy: false)
            v.allowsMultipleSelection = what == "files"
            v.delegate = self
            present(v)
        case "camera" where UIImagePickerController.isSourceTypeAvailable(.camera):
            let v = UIImagePickerController()
            v.sourceType = .camera
            v.mediaTypes = UIImagePickerController.availableMediaTypes(for: .camera) ?? [UTType.image.identifier]
            v.videoQuality = .typeHigh
            v.videoExportPreset = AVAssetExportPresetPassthrough
            v.delegate = self
            present(v)
        default:
            let words = call.getObject("words") ?? [:], sheet = UIAlertController(title: nil, message: nil, preferredStyle: .actionSheet)
            let ways = [("photos", "Photos and videos"), ("camera", "Take a photo or video"), ("files", "Files")]
            for (id, usual) in ways where id != "camera" || UIImagePickerController.isSourceTypeAvailable(.camera) {
                sheet.addAction(UIAlertAction(title: words[id] as? String ?? usual, style: .default) { _ in self.show(id, call) })
            }
            sheet.addAction(UIAlertAction(title: words["cancel"] as? String ?? "Cancel", style: .cancel) { _ in self.end([]) })
            present(sheet)
        }
    }

    public func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        // Choosing a way closes the question as well, and then the next one is on its way.
        if presentationController.presentedViewController is UIAlertController { return }
        end([])
    }

    /// Answers the question once. Calling it off is an answer too.
    private func end(_ list: [Picked]) {
        guard let call = asked else { return }
        asked = nil
        guarding.sync { for p in list { all[p.id] = p } }
        call.resolve(["items": list.map { p -> [String: Any] in
            var o: [String: Any] = ["id": p.id, "name": p.name, "path": p.path]
            if let s = p.size { o["size"] = s }
            return o
        }])
    }

    private static func clean(_ name: String) -> String {
        let n = name.replacingOccurrences(of: "[/:\\p{Cc}]", with: "_", options: .regularExpression)
        return n.isEmpty || n == "." || n == ".." ? "File" : n
    }

    public func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        end(results.map { r in
            let have = r.itemProvider.registeredTypeIdentifiers.compactMap { UTType($0) }
            // A live photo is a picture with a film; the picture is what is meant.
            let type = have.first { $0.conforms(to: .movie) } ?? have.first { $0.conforms(to: .image) } ?? have.first ?? .data
            var name = Self.clean(r.itemProvider.suggestedName ?? "Photo")
            if let ext = type.preferredFilenameExtension, UTType(filenameExtension: (name as NSString).pathExtension)?.conforms(to: type) != true { name += ".\(ext)" }
            let p = Picked(name)
            p.provider = r.itemProvider
            p.type = type.identifier
            return p
        })
    }

    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        queue.async {
            var list: [Picked] = []
            for url in urls {
                let allowed = url.startAccessingSecurityScopedResource()
                defer { if allowed { url.stopAccessingSecurityScopedResource() } }
                if (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true, (try? url.resourceValues(forKeys: [.isPackageKey]).isPackage) != true {
                    let top = url.standardizedFileURL.pathComponents.count
                    let inside = FileManager.default.enumerator(at: url, includingPropertiesForKeys: [.isRegularFileKey, .fileSizeKey])
                    while let f = inside?.nextObject() as? URL {
                        guard let v = try? f.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]), v.isRegularFile == true else { continue }
                        let p = Picked(Self.clean(f.lastPathComponent))
                        p.path = [url.lastPathComponent] + f.standardizedFileURL.pathComponents.dropFirst(top).dropLast()
                        p.size = v.fileSize; p.url = f; p.root = url
                        list.append(p)
                    }
                } else {
                    let p = Picked(Self.clean(url.lastPathComponent))
                    p.size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize; p.url = url; p.root = url
                    list.append(p)
                }
            }
            DispatchQueue.main.async { self.end(list) }
        }
    }
    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { end([]) }

    public func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { picker.dismiss(animated: true); end([]) }
    public func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        picker.dismiss(animated: true)
        queue.async {
            let f = DateFormatter()
            f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd HH.mm.ss"
            let film = info[.mediaURL] as? URL, p = Picked("\(film == nil ? "Photo" : "Video") \(f.string(from: Date())).\(film?.pathExtension.lowercased() ?? "jpg")"), to = self.folder.appendingPathComponent(p.id)
            do {
                if let film { try FileManager.default.moveItem(at: film, to: to) } else if let d = (info[.originalImage] as? UIImage)?.jpegData(compressionQuality: 0.95) { try d.write(to: to, options: .completeFileProtectionUnlessOpen) } else { throw Trouble("The camera gave no picture.") }
                p.made = to
                DispatchQueue.main.async { self.end([p]) }
            } catch { DispatchQueue.main.async { self.asked?.reject(error.localizedDescription); self.asked = nil } }
        }
    }

    // MARK: Reading

    private func picked(_ call: CAPPluginCall) throws -> Picked {
        guard let id = call.getString("id"), let p = guarding.sync(execute: { all[id] }) else { throw Trouble("This file can't be read any more. Pick it again.") }
        return p
    }

    /// Gets it ready and says how large it is and when it was changed. A photo that is only in iCloud is fetched first.
    @objc func open(_ call: CAPPluginCall) {
        queue.async {
            do {
                let p = try self.picked(call)
                if let url = p.made { try self.opened(p, url, call); return }
                if let provider = p.provider {
                    provider.loadFileRepresentation(forTypeIdentifier: p.type) { given, error in
                        do {
                            guard let given else { throw error ?? Trouble("This photo could not be read.") }
                            let to = self.folder.appendingPathComponent(p.id)
                            try? FileManager.default.removeItem(at: to)
                            // What was given is gone as soon as this ends.
                            do { try FileManager.default.moveItem(at: given, to: to) } catch { try FileManager.default.copyItem(at: given, to: to) }
                            p.made = to
                            // Opened first: then it can be read to its end when the phone is locked in the middle.
                            try self.opened(p, to, call)
                            try? FileManager.default.setAttributes([.protectionKey: FileProtectionType.completeUnlessOpen], ofItemAtPath: to.path)
                        } catch { call.reject(error.localizedDescription) }
                    }
                    return
                }
                guard let url = p.url, let root = p.root else { throw Trouble("This file can't be read any more. Pick it again.") }
                let allowed = root.startAccessingSecurityScopedResource()
                var trouble: NSError?, thrown: Error?
                // Asks the app it belongs to, which may have to fetch it first.
                NSFileCoordinator().coordinate(readingItemAt: url, options: .withoutChanges, error: &trouble) { now in do { try self.opened(p, now, call) } catch { thrown = error } }
                if let e = trouble ?? thrown { if allowed { root.stopAccessingSecurityScopedResource() }; throw e }
            } catch { call.reject(error.localizedDescription) }
        }
    }

    private func opened(_ p: Picked, _ url: URL, _ call: CAPPluginCall) throws {
        let v = try url.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
        try? p.handle?.close()
        p.handle = try FileHandle(forReadingFrom: url)
        call.resolve(["size": v.fileSize ?? 0, "mtime": ((v.contentModificationDate ?? Date()).timeIntervalSince1970 * 1000).rounded()])
    }

    @objc func read(_ call: CAPPluginCall) {
        queue.async {
            do {
                guard let h = try self.picked(call).handle else { throw Trouble("This file is not open.") }
                let data: Data = try self.guarding.sync { try h.seek(toOffset: UInt64(max(0, call.getDouble("at") ?? 0))); return try h.read(upToCount: max(0, min(4 << 20, call.getInt("length") ?? 0))) ?? Data() }
                call.resolve(["data": data.base64EncodedString()])
            } catch { call.reject(error.localizedDescription) }
        }
    }

    private func shut(_ p: Picked) {
        try? p.handle?.close()
        if p.handle != nil, p.provider == nil, p.made == nil { p.root?.stopAccessingSecurityScopedResource() }
        p.handle = nil
        // A photo can be asked for again. One from the camera exists only here, so it stays until all is done.
        if p.provider != nil, let made = p.made { try? FileManager.default.removeItem(at: made); p.made = nil }
    }

    @objc func close(_ call: CAPPluginCall) {
        queue.async { if let p = try? self.picked(call) { self.shut(p) }; call.resolve() }
    }

    /// Forgets these. Nothing of them stays in the folder of this app.
    @objc func done(_ call: CAPPluginCall) {
        queue.async {
            let ids = call.getArray("ids", String.self) ?? [], gone = self.guarding.sync { ids.compactMap { self.all.removeValue(forKey: $0) } }
            for p in gone { self.shut(p); if let made = p.made { try? FileManager.default.removeItem(at: made) } }
            call.resolve()
        }
    }
}
