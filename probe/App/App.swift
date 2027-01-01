import SwiftUI
import WebKit
final class NoPinch: NSObject, UIScrollViewDelegate { func scrollViewWillBeginZooming(_ s: UIScrollView, with v: UIView?) { s.pinchGestureRecognizer?.isEnabled = false } }
let guardPinch = NoPinch()
struct Page: UIViewRepresentable {
  func makeUIView(context: Context) -> WKWebView {
    let w = WKWebView(); w.scrollView.delegate = guardPinch; w.scrollView.contentInsetAdjustmentBehavior = .never
    let more = ProcessInfo.processInfo.arguments.contains("fixed") ? ", maximum-scale=1" : ""
    w.loadHTMLString("""
    <!doctype html><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover\(more)"><style>html,body{margin:0;height:100%;overflow:hidden}body{padding-top:90px;font:14px sans-serif}input{font-size:13.8px;height:44px;width:200px;margin:20px}</style>
    <input aria-label="field" type="text"><button onclick="document.activeElement.blur();say()" style="height:44px">done</button><p id="o">wait</p>
    <script>const say=()=>{const v=visualViewport;o.textContent='scale '+v.scale.toFixed(2)+' top '+Math.round(v.offsetTop)+' apple '+CSS.supports('-webkit-touch-callout','none')};setInterval(say,300)</script>
    """, baseURL: nil); return w }
  func updateUIView(_ w: WKWebView, context: Context) {}
}
@main struct Probe: App { var body: some Scene { WindowGroup { Page().ignoresSafeArea() } } }
