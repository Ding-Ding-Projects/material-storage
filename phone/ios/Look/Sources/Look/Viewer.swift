import SwiftUI
import UIKit

/// A picture over the whole screen: pinch or tap twice to come closer, swipe for the next one, pull down to close.
@MainActor final class Viewer: UIViewController, UIPageViewControllerDataSource, UIPageViewControllerDelegate, UIGestureRecognizerDelegate {
    struct Look { var items: [Item]; var at: Int; var bar: [Item]; var close: String; var more: String }
    var look: Look
    var tell: Tell
    var left: () -> Void = {}
    private let pages = UIPageViewController(transitionStyle: .scroll, navigationOrientation: .horizontal, options: [.interPageSpacing: 16])
    private let over = Over()
    private var full: [String: URL] = [:]
    private var gone = false

    @MainActor final class Over: ObservableObject { @Published var item: Item?; @Published var count = ""; @Published var bar: [Item] = []; @Published var hidden = false; @Published var close = ""; @Published var more = ""; var press: (String) -> Void = { _ in } }

    init(_ look: Look, tell: @escaping Tell) { self.look = look; self.tell = tell; super.init(nibName: nil, bundle: nil); modalPresentationStyle = .overFullScreen; modalTransitionStyle = .crossDissolve }
    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        addChild(pages); pages.view.frame = view.bounds; pages.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]; view.addSubview(pages.view); pages.didMove(toParent: self)
        pages.dataSource = self; pages.delegate = self
        host(ViewerHead(over: over), low: false); host(ViewerFoot(over: over), low: true)
        over.press = { [weak self] id in self?.press(id) }
        let pan = UIPanGestureRecognizer(target: self, action: #selector(pulled)); pan.delegate = self; view.addGestureRecognizer(pan)
        if let p = page(look.at) { pages.setViewControllers([p], direction: .forward, animated: false) }
        say()
    }
    override var prefersStatusBarHidden: Bool { over.hidden }
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    func take(_ id: String, _ file: URL?) { guard let file else { return }; full[id] = file; for p in (pages.viewControllers ?? []) { if let p = p as? PicturePage, p.item.id == id { p.take(file) } } }
    func update(_ items: [Item], _ bar: [Item]) {
        let now = look.at < look.items.count ? look.items[look.at].id : ""; look.items = items; look.bar = bar
        guard !items.isEmpty else { leave(); return }
        if let i = items.firstIndex(where: { $0.id == now }) { look.at = i } else { look.at = min(look.at, items.count - 1); if let p = page(look.at) { pages.setViewControllers([p], direction: .forward, animated: true) } }
        say()
    }
    private func say() {
        guard look.at < look.items.count else { return }
        let i = look.items[look.at]; over.item = i; over.count = look.items.count > 1 ? "\(look.at + 1) / \(look.items.count)" : ""; over.close = look.close; over.more = look.more
        over.bar = look.bar.map { b in var b = b; if b.id == "star" { b.picked = i.star }; return b }
        for n in [look.at, look.at + 1, look.at - 1] where n >= 0 && n < look.items.count && full[look.items[n].id] == nil { tell("full", ["id": look.items[n].id]) }
    }
    private func press(_ id: String) {
        guard look.at < look.items.count else { return }
        if id == "close" { leave(); return }
        tell("viewer", ["id": look.items[look.at].id, "act": id])
    }
    func leave(_ then: (() -> Void)? = nil) { guard !gone else { then?(); return }; gone = true; dismiss(animated: true) { self.left(); then?() }; tell("viewer", ["id": "", "act": "closed"]) }

    private func page(_ n: Int) -> PicturePage? {
        guard n >= 0, n < look.items.count else { return nil }
        let p = PicturePage(look.items[n]); p.tapped = { [weak self] in guard let self else { return }; withAnimation(Move.quick) { self.over.hidden.toggle() }; self.setNeedsStatusBarAppearanceUpdate() }
        if let f = full[look.items[n].id] { p.take(f) }; return p
    }
    private func index(_ v: UIViewController) -> Int? { (v as? PicturePage).flatMap { p in look.items.firstIndex { $0.id == p.item.id } } }
    func pageViewController(_ c: UIPageViewController, viewControllerBefore v: UIViewController) -> UIViewController? { index(v).flatMap { page($0 - 1) } }
    func pageViewController(_ c: UIPageViewController, viewControllerAfter v: UIViewController) -> UIViewController? { index(v).flatMap { page($0 + 1) } }
    func pageViewController(_ c: UIPageViewController, didFinishAnimating f: Bool, previousViewControllers: [UIViewController], transitionCompleted done: Bool) { if done, let v = c.viewControllers?.first, let n = index(v) { look.at = n; Tones.shared.tick(); say() } }

    private var current: PicturePage? { pages.viewControllers?.first as? PicturePage }
    func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool { guard let p = g as? UIPanGestureRecognizer else { return true }; let v = p.velocity(in: view); return v.y > 0 && v.y > abs(v.x) * 1.4 && !(current?.close ?? false) }
    @objc private func pulled(_ g: UIPanGestureRecognizer) {
        let t = g.translation(in: view), f = min(1, max(0, t.y / 320))
        switch g.state {
        case .changed: pages.view.transform = CGAffineTransform(translationX: t.x, y: t.y).scaledBy(x: 1 - f * 0.3, y: 1 - f * 0.3); view.backgroundColor = UIColor.black.withAlphaComponent(1 - f * 0.9); over.hidden = true
        default:
            if t.y > 110 || g.velocity(in: view).y > 900, g.state == .ended { Tones.shared.knock(.light); leave() }
            else { over.hidden = false; UIView.animate(withDuration: 0.35, delay: 0, usingSpringWithDamping: 0.8, initialSpringVelocity: 0) { self.pages.view.transform = .identity; self.view.backgroundColor = .black } }
        }
    }
}

@MainActor final class PicturePage: UIViewController, UIScrollViewDelegate {
    let item: Item
    var tapped: () -> Void = {}
    private let scroll = UIScrollView(), image = UIImageView(), wait = UIActivityIndicatorView(style: .large)
    init(_ i: Item) { item = i; super.init(nibName: nil, bundle: nil) }
    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }
    var close: Bool { scroll.zoomScale > scroll.minimumZoomScale * 1.02 }
    override func viewDidLoad() {
        super.viewDidLoad()
        scroll.frame = view.bounds; scroll.autoresizingMask = [.flexibleWidth, .flexibleHeight]; scroll.delegate = self; scroll.maximumZoomScale = 6; scroll.contentInsetAdjustmentBehavior = .never
        scroll.showsHorizontalScrollIndicator = false; scroll.showsVerticalScrollIndicator = false; scroll.decelerationRate = .fast
        image.contentMode = .scaleAspectFit; image.isUserInteractionEnabled = true; image.accessibilityLabel = item.title; image.isAccessibilityElement = true; image.accessibilityTraits = .image
        view.addSubview(scroll); scroll.addSubview(image); wait.color = .white; view.addSubview(wait); wait.startAnimating()
        let two = UITapGestureRecognizer(target: self, action: #selector(twice)); two.numberOfTapsRequired = 2; scroll.addGestureRecognizer(two)
        let one = UITapGestureRecognizer(target: self, action: #selector(once)); one.require(toFail: two); scroll.addGestureRecognizer(one)
        if image.image == nil, let k = item.thumb { Pictures.shared.ask(k) { [weak self] i in if let self, self.image.image == nil { self.image.image = i; self.fit() } } }
    }
    func take(_ f: URL) {
        loadViewIfNeeded()
        DispatchQueue.global(qos: .userInitiated).async {
            let i = UIImage(contentsOfFile: f.path)?.preparingForDisplay()
            DispatchQueue.main.async { self.wait.stopAnimating(); if let i { self.image.image = i; self.fit() } }
        }
    }
    override func viewDidLayoutSubviews() { super.viewDidLayoutSubviews(); wait.center = CGPoint(x: view.bounds.midX, y: view.bounds.midY); if !close { fit() } }
    private func fit() {
        guard let s = image.image?.size, s.width > 0, view.bounds.width > 0 else { return }
        scroll.zoomScale = 1; let k = min(view.bounds.width / s.width, view.bounds.height / s.height)
        image.frame = CGRect(x: 0, y: 0, width: s.width * k, height: s.height * k); scroll.contentSize = image.frame.size; middle()
    }
    private func middle() { let b = scroll.bounds.size, c = scroll.contentSize; scroll.contentInset = UIEdgeInsets(top: max(0, (b.height - c.height) / 2), left: max(0, (b.width - c.width) / 2), bottom: 0, right: 0) }
    func viewForZooming(in s: UIScrollView) -> UIView? { image }
    func scrollViewDidZoom(_ s: UIScrollView) { middle() }
    @objc private func once() { tapped() }
    @objc private func twice(_ g: UITapGestureRecognizer) {
        Tones.shared.knock(.light)
        if close { scroll.setZoomScale(1, animated: true); return }
        let p = g.location(in: image), w = scroll.bounds.width / 3, h = scroll.bounds.height / 3; scroll.zoom(to: CGRect(x: p.x - w / 2, y: p.y - h / 2, width: w, height: h), animated: true)
    }
}

struct ViewerHead: View {
    @ObservedObject var over: Viewer.Over
    @ObservedObject private var tones = Tones.shared
    var body: some View {
        HStack(spacing: 10) {
            round("keyboard_arrow_down", over.close, "close")
            VStack(spacing: 2) { Text(verbatim: over.item?.title ?? "").font(tones.font(16, 600)).lineLimit(1).truncationMode(.middle); Text(verbatim: [over.count, over.item?.sub ?? ""].filter { !$0.isEmpty }.joined(separator: ", ")).font(tones.font(13)).opacity(0.8).lineLimit(1) }.frame(maxWidth: .infinity)
            round("more_horiz", over.more, "more")
        }.padding(.horizontal, 12).padding(.top, 4).foregroundStyle(.white)
            // Over a light picture the name has to stay readable.
            .background(alignment: .top) { LinearGradient(colors: [.black.opacity(0.62), .black.opacity(0.34), .clear], startPoint: .top, endPoint: .bottom).padding(.top, -90).padding(.bottom, -44).allowsHitTesting(false) }
            .opacity(over.hidden ? 0 : 1).offset(y: over.hidden ? -30 : 0)
    }
    private func round(_ icon: String, _ label: String, _ id: String) -> some View {
        Button { tones.knock(.light); over.press(id) } label: { Symbol(icon, 26).frame(width: 46, height: 46).background { Circle().fill(.ultraThinMaterial).environment(\.colorScheme, .dark) } }.buttonStyle(Press()).accessibilityLabel(label)
    }
}
struct ViewerFoot: View {
    @ObservedObject var over: Viewer.Over
    @ObservedObject private var tones = Tones.shared
    var body: some View {
        HStack(spacing: 0) {
            ForEach(over.bar, id: \.id) { i in
                Button { tones.tick(); over.press(i.id) } label: { VStack(spacing: 2) { Symbol(i.icon ?? "info", 25, fill: i.picked == true || i.id == "bin"); Text(verbatim: i.title).font(tones.font(11, 560)).lineLimit(1).minimumScaleFactor(0.7) }.frame(maxWidth: .infinity).frame(height: 56).foregroundStyle(i.picked == true ? Dot.gold : .white).contentShape(Rectangle()) }.buttonStyle(Press())
            }
        }.padding(5).background { RoundedRectangle(cornerRadius: 33, style: .continuous).fill(.ultraThinMaterial).environment(\.colorScheme, .dark) }.padding(.horizontal, 12).padding(.bottom, 4)
            .foregroundStyle(.white).opacity(over.hidden ? 0 : 1).offset(y: over.hidden ? 40 : 0).dynamicTypeSize(...DynamicTypeSize.xLarge)
    }
}

extension UIViewController {
    /// A part in SwiftUI that is only as tall as what it shows, so that touches beside it reach what lies under it.
    @discardableResult func host<V: View>(_ v: V, low: Bool, in box: UIView? = nil) -> UIHostingController<V> {
        let h = UIHostingController(rootView: v), into: UIView = box ?? view
        h.view.backgroundColor = .clear; h.sizingOptions = .intrinsicContentSize; h.safeAreaRegions_none(); h.view.translatesAutoresizingMaskIntoConstraints = false
        addChild(h); into.addSubview(h.view); h.didMove(toParent: self)
        let edge = low ? h.view.bottomAnchor.constraint(equalTo: into.safeAreaLayoutGuide.bottomAnchor) : h.view.topAnchor.constraint(equalTo: into.safeAreaLayoutGuide.topAnchor)
        NSLayoutConstraint.activate([h.view.leadingAnchor.constraint(equalTo: into.leadingAnchor), h.view.trailingAnchor.constraint(equalTo: into.trailingAnchor), edge])
        return h
    }
}
