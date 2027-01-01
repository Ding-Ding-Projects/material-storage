import Capacitor
import Look
import SwiftUI
import WebKit

/// The page of the app, with the part of the app that belongs to the phone.
class StorageViewController: CAPBridgeViewController {
    /// The frame that is drawn in Swift, when the new look is on.
    weak var ground: Frame?

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(StoragePlugin())
        bridge?.registerPluginInstance(PickPlugin())
        bridge?.registerPluginInstance(WorkPlugin())
        if let ground {
            bridge?.registerPluginInstance(LookPlugin(ground))
            webView?.allowsLinkPreview = false
            webView?.isOpaque = false
            webView?.backgroundColor = .clear
            webView?.scrollView.backgroundColor = .clear
            webView?.scrollView.showsVerticalScrollIndicator = false
            webView?.scrollView.showsHorizontalScrollIndicator = false
        }
        bridge?.registerPluginInstance(ProxmoxPlugin())
        bridge?.registerPluginInstance(VaultPlugin())
        #if FILES_PLACE
        bridge?.registerPluginInstance(FilesPlacePlugin())
        #endif
        // The file for a signing tool is put together without the part for the lock screen. It comes with the new look.
        if LivePlugin.there, LookPlugin.on { bridge?.registerPluginInstance(LivePlugin()) }
    }

    override func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        ground == nil ? super.webView(with: frame, configuration: configuration) : PageView(frame: frame, configuration: configuration)
    }

    /// Share sheets and pickers come from whatever is on top.
    override func present(_ v: UIViewController, animated: Bool, completion: (() -> Void)? = nil) {
        if let top = ground?.highest { top.present(v, animated: animated, completion: completion) } else { super.present(v, animated: animated, completion: completion) }
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> UIViewController {
        let page = StorageViewController()
        guard LookPlugin.on else { return page }
        let ground = Frame(web: page)
        page.ground = ground
        return ground
    }

    public func updateUIViewController(_ vc: UIViewController, context: Context) {}
}
