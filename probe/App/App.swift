import SwiftUI
import WebKit
final class NoPinch: NSObject, UIScrollViewDelegate { func scrollViewWillBeginZooming(_ s: UIScrollView, with v: UIView?) { s.pinchGestureRecognizer?.isEnabled = false } }
let guardPinch = NoPinch()
struct Page: UIViewRepresentable {
  func makeUIView(context: Context) -> WKWebView {
    let w = WKWebView(); w.scrollView.delegate = guardPinch; w.scrollView.contentInsetAdjustmentBehavior = .never
    let args = ProcessInfo.processInfo.arguments, more = args.contains("fixed") ? ", maximum-scale=1" : "", touch = args.contains("fixed") ? "html{touch-action:manipulation}" : ""
    w.loadHTMLString("""
    <!doctype html><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover\(more)"><style>\(touch)html,body{margin:0;height:100%;overflow:hidden}body{padding-top:90px;font:14px sans-serif}input{font-size:13.8px;height:44px;width:200px;margin:20px}</style>
    <input aria-label="field" type="text"><button onclick="document.activeElement.blur();say()" style="height:44px">done</button><p id="o">wait</p><div style="width:45%;padding:20px;background:#ddd"><p aria-label="words">Some words to press twice, in a narrow column of the page.</p></div>
    <script>const say=()=>{const v=visualViewport;o.textContent='scale '+v.scale.toFixed(2)+' top '+Math.round(v.offsetTop)+' apple '+CSS.supports('-webkit-touch-callout','none')};setInterval(say,300)</script>
    """, baseURL: nil); return w }
  func updateUIView(_ w: WKWebView, context: Context) {}
}
@main struct Probe: App { var body: some Scene { WindowGroup { Page().ignoresSafeArea() } } }
