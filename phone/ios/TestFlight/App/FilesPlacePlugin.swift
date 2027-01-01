import Capacitor
import FileProvider
import UIKit

/// The example location for the Files app, only in the version for TestFlight. Holding three fingers on the app for two seconds
/// opens its menu. Nothing of the vault is used.
@objc(FilesPlacePlugin)
public class FilesPlacePlugin: CAPPlugin, CAPBridgedPlugin, UIGestureRecognizerDelegate {
    public let identifier = "FilesPlacePlugin"
    public let jsName = "FilesPlace"
    public let pluginMethods: [CAPPluginMethod] = []

    override public func load() {
        let hold = UILongPressGestureRecognizer(target: self, action: #selector(held(_:)))
        hold.numberOfTouchesRequired = 3
        hold.minimumPressDuration = 2
        hold.allowableMovement = 40
        hold.cancelsTouchesInView = false
        hold.delegate = self
        bridge?.webView?.addGestureRecognizer(hold)
        #if DEBUG
        if let what = ProcessInfo.processInfo.environment["FILES_PLACE"] { Task { await tryOut(what) } }
        #endif
    }
    public func gestureRecognizer(_: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith _: UIGestureRecognizer) -> Bool { true }
    @objc private func held(_ g: UIGestureRecognizer) { if g.state == .began { menu() } }

    private func show(_ vc: UIViewController) {
        guard var on = bridge?.viewController else { return }
        while let over = on.presentedViewController, !over.isBeingDismissed { on = over }
        on.present(vc, animated: true)
    }
    private func say(_ words: String) {
        let a = UIAlertController(title: nil, message: words, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default))
        show(a)
    }
    private func menu() {
        let m = UIAlertController(title: "Example for the Files app\n「檔案」App 示範", message: "Adds a location with made-up files, to test on this iPhone. Nothing of yours is in it.\n加一個放住示範檔案嘅位置，用嚟喺呢部 iPhone 試。入面冇你嘅嘢。", preferredStyle: .alert)
        func choice(_ title: String, _ style: UIAlertAction.Style = .default, _ work: @escaping () async throws -> String?) {
            m.addAction(UIAlertAction(title: title, style: style) { _ in
                Task { @MainActor in
                    do { if let words = try await work() { self.say(words) } } catch { self.say("That did not work. · 搞唔掂。\n\(error.localizedDescription)") }
                }
            })
        }
        choice("Add it · 加入") {
            _ = try await ExamplePlace.add()
            if await ExamplePlace.on() == true { return "Added. Look in Files, Browse.\n加咗。去「檔案」嘅「瀏覽」睇下。" }
            return "Added, but iOS left it off. Open Files, Browse, tap the three dots, Edit, and switch on Material Storage.\n加咗，但係 iOS 未開佢。去「檔案」嘅「瀏覽」，撳三點，再撳「編輯」，開返 Material Storage。"
        }
        choice("Take its key away · 收返條鎖匙") { try ExamplePlace.takeKey(); return "The key is gone. Files that were not opened yet must not open now.\n鎖匙冇咗。未開過嘅檔案而家應該開唔到。" }
        choice("Send the report · 傳送報告") { self.share(try await ExamplePlace.report()); return nil }
        choice("Remove it · 移除", .destructive) { try await ExamplePlace.remove(); return "Removed, with all its copies.\n移除咗，連埋所有副本。" }
        m.addAction(UIAlertAction(title: "Cancel · 取消", style: .cancel))
        show(m)
    }
    private func share(_ file: URL) {
        let s = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        if let v = bridge?.viewController?.view { s.popoverPresentationController?.sourceView = v; s.popoverPresentationController?.sourceRect = CGRect(x: v.bounds.midX, y: v.bounds.midY, width: 1, height: 1) }
        show(s)
    }

    #if DEBUG
    private nonisolated static func tell(_ s: String) { print("PLACE \(s)"); fflush(stdout) }
    /// For a pretend iPhone, which has no fingers: shows the menu, or adds the location and reads it like another app would.
    @MainActor private func tryOut(_ what: String) async {
        try? await Task.sleep(nanoseconds: 4_000_000_000)
        if what == "menu" { menu(); return Self.tell("MENU SHOWN") }
        do {
            let first = try await ExamplePlace.add()
            Self.tell("iOS has it switched on: \(await ExamplePlace.on() == true)")
            // Nobody can switch it on here, so a trial with the right to do so asks for it.
            let domain = what == "add" ? first : try await ExamplePlace.add { $0.testingModes = .alwaysEnabled }
            Self.tell("the location was added")
            guard let m = NSFileProviderManager(for: domain) else { return Self.tell("FAILED there is no manager for it") }
            let root = try await m.getUserVisibleURL(for: .rootContainer)
            Self.tell("it is at \(root.path)")
            try await Task.detached {
                let open = root.startAccessingSecurityScopedResource()
                defer { if open { root.stopAccessingSecurityScopedResource() } }
                func read<T>(_ url: URL, _ work: (URL) throws -> T) throws -> T {
                    var wrong: NSError?, out: Result<T, Error>?
                    NSFileCoordinator().coordinate(readingItemAt: url, error: &wrong) { u in out = Result { try work(u) } }
                    if let wrong { throw wrong }
                    guard let out else { throw CocoaError(.fileReadUnknown) }
                    return try out.get()
                }
                let list = { (u: URL) in try FileManager.default.contentsOfDirectory(atPath: u.path).sorted() }
                // The system asks the extension on its own time.
                var n = 0, names = try read(root, list)
                while !names.contains("hello.txt"), n < 40 { Thread.sleep(forTimeInterval: 1); n += 1; names = try read(root, list) }
                Self.tell("after \(n) s it lists \(names.joined(separator: ", "))")
                Self.tell("hello.txt says \(try read(root.appendingPathComponent("hello.txt")) { try String(contentsOf: $0, encoding: .utf8) })")
                Self.tell("the large folder has \(try read(root.appendingPathComponent("5,000 entries"), list).count) entries")
                for n in ["big.bin", "from-the-internet.bin"] { Self.tell("\(n) has \(try read(root.appendingPathComponent(n)) { try FileManager.default.attributesOfItem(atPath: $0.path)[.size] as? Int ?? 0 }) bytes") }
                for l in try read(root.appendingPathComponent("report.txt"), { try String(contentsOf: $0, encoding: .utf8) }).split(separator: "\n") { Self.tell("| \(l)") }
            }.value
            try ExamplePlace.takeKey()
            try await ExamplePlace.remove()
            Self.tell("DONE")
        } catch { Self.tell("FAILED \(error)") }
    }
    #endif
}
