import Capacitor
import Look
import UIKit
import WebKit

/// Between the pages and the part of the app that is drawn in Swift.
@objc(LookPlugin)
public class LookPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LookPlugin"
    public let jsName = "Look"
    public let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "say", returnType: CAPPluginReturnPromise)]
    private weak var ground: Frame?

    init(_ ground: Frame) { self.ground = ground; super.init() }

    /// On for every iPhone. `-newLook NO` at the start shows the look from before, to compare.
    static var on: Bool { UIDevice.current.userInterfaceIdiom == .phone && (UserDefaults.standard.object(forKey: "newLook") == nil || UserDefaults.standard.bool(forKey: "newLook")) }

    override public func load() {
        DispatchQueue.main.async { [weak self] in self?.ground?.tell = { [weak self] what, o in if Frame.talks { NSLog("%@", "LOOK > \(what) \(o)") }; self?.notifyListeners("did", data: o.merging(["what": what]) { $1 }) } }
    }

    @objc func say(_ call: CAPPluginCall) {
        var o = call.dictionaryRepresentation as? [String: Any] ?? [:]
        let what = o["what"] as? String ?? ""
        // A picture that the page has unlocked for the viewer lies in the folder that is emptied at every start.
        if let f = o["file"] as? String, f.range(of: "^[A-Za-z0-9-]{8,60}$", options: .regularExpression) != nil { o["path"] = FileManager.default.temporaryDirectory.appendingPathComponent("passing", isDirectory: true).appendingPathComponent(f).absoluteString }
        DispatchQueue.main.async { [weak self] in self?.ground?.take(what, o); call.resolve() }
    }
}

/// The web page as a part of an app: no bar above the keyboard, no previews of links, nothing that looks like a browser.
class PageView: WKWebView {
    override var inputAccessoryView: UIView? { nil }
}
