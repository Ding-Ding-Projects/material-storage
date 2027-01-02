import SwiftUI
import UIKit
import UIKit.UIGestureRecognizerSubclass
import WebKit

/// The ground of the app on an iPhone: the pages of each tab with the swipe back, the bar at the foot, and above them the
/// menus, the sheets and the pictures. One web page does the rest. It stands on whichever screen needs it.
@MainActor public final class Frame: UIViewController, UINavigationControllerDelegate, UIGestureRecognizerDelegate, UIAdaptivePresentationControllerDelegate {
    public var tell: Tell = { _, _ in } { didSet { Pictures.shared.tell = { [weak self] w, o in self?.tell(w, o) } } }
    private let web: UIViewController
    /// For a try: says in the log what goes to and fro. Never on by itself, because file names are in it.
    public static let talks = UserDefaults.standard.bool(forKey: "lookTalks")
    private let park = UIView(), stage = UIView(), lid = UIView(), gate = UIView()
    private var ways: [String: UINavigationController] = [:], at = ""
    private var screens: [String: Screen] = [:]
    private let foot = Foot(), words = Words(), menu = MenuModel()
    private var footHost: UIViewController?, wordHost: UIViewController?, menuHost: UIHostingController<MenuView>?
    private var bar: Bar?
    private var gated = true, over = false, sheets: [(id: String, box: UIViewController, list: ListScreen)] = []
    private weak var viewer: Viewer?
    private var goingBack = false, count = 0

    public init(web: UIViewController) { self.web = web; super.init(nibName: nil, bundle: nil) }
    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

    public override func viewDidLoad() {
        super.viewDidLoad()
        for v in [park, stage] { v.frame = view.bounds; v.autoresizingMask = [.flexibleWidth, .flexibleHeight]; view.addSubview(v) }
        // Nothing that waits under the other screens is read out or pressed.
        park.accessibilityElementsHidden = true; park.isUserInteractionEnabled = false
        footHost = host(FootBar(foot: foot), low: true); wordHost = host(WordBar(words: words), low: true)
        for v in [lid, gate] { v.frame = view.bounds; v.autoresizingMask = [.flexibleWidth, .flexibleHeight]; view.addSubview(v); v.isHidden = true }
        let m = UIHostingController(rootView: MenuView(model: menu)); m.view.backgroundColor = .clear; m.view.isHidden = true; addChild(m); m.view.frame = view.bounds; m.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]; view.addSubview(m.view); m.didMove(toParent: self); menuHost = m
        let rest: () -> Void = { [weak self] in DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { guard let self, !self.menu.shown else { return }; self.menuHost?.view.isHidden = true } }
        menu.picked = { [weak self] id, pick in self?.tell("menu", ["id": id, "pick": pick ?? ""]); rest() }
        menu.built = { [weak self] id, text, regex in self?.tell("menuBuild", ["id": id, "text": text, "regex": regex]); rest() }
        foot.tab = { [weak self] id in self?.tab(id) }
        foot.press = { [weak self] id in guard let self else { return }; self.tell("press", ["screen": self.screen?.route ?? "", "section": "@bar", "id": id, "act": ""]) }
        words.press = { [weak self] id in self?.tell("word", ["id": id]); self?.words.now = nil }
        words.shut = { [weak self] in self?.words.now = nil }
        gate.isHidden = false; stand(web, in: gate); paint()
        NotificationCenter.default.addObserver(forName: UIAccessibility.reduceTransparencyStatusDidChangeNotification, object: nil, queue: .main) { _ in Task { @MainActor in Tones.shared.take([:]) } }
    }

    private let fingers = Fingers()
    public override func viewDidAppear(_ animated: Bool) { super.viewDidAppear(animated); if fingers.view == nil { view.window?.addGestureRecognizer(fingers) } }
    private func paint() {
        view.backgroundColor = Tones.shared.ui("bg"); gate.backgroundColor = Tones.shared.ui("bg")
        let style: UIUserInterfaceStyle = Tones.shared.dark ? .dark : .light; if overrideUserInterfaceStyle != style { overrideUserInterfaceStyle = style; setNeedsStatusBarAppearanceUpdate() }
        for n in ways.values { for v in n.viewControllers { (v as? ListScreen)?.paint(); (v as? WebScreen)?.paint() } }
        for s in sheets { s.list.paint(); s.box.view.backgroundColor = Tones.shared.ui("s1") }
    }
    public override var childForStatusBarStyle: UIViewController? { nil }
    public override var preferredStatusBarStyle: UIStatusBarStyle { Tones.shared.dark ? .lightContent : .darkContent }

    public override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        // Words stand above the bar, never on it.
        wordHost?.view.transform = CGAffineTransform(translationX: 0, y: gated || foot.hidden || over ? -12 : foot.bar?.work != nil ? -138 : -84)
    }

    // MARK: The web page

    /// Puts the web page on a screen. It keeps its size, so nothing in it moves.
    private func stand(_ v: UIViewController, in box: UIView, of parent: UIViewController? = nil) {
        let parent = parent ?? self; guard v.view.superview !== box else { return }
        if v.parent !== parent { v.willMove(toParent: nil); v.view.removeFromSuperview(); v.removeFromParent(); parent.addChild(v); box.insertSubview(v.view, at: 0); v.didMove(toParent: parent) } else { box.insertSubview(v.view, at: 0) }
        v.view.frame = box.bounds; v.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    }
    private func settle() {
        if gated { stand(web, in: gate); return }
        if over { stand(web, in: lid); return }
        if let s = top as? WebScreen { stand(web, in: s.view, of: s); s.ready() } else { stand(web, in: park) }
    }
    private var nav: UINavigationController? { ways[at] }
    private var top: UIViewController? { nav?.topViewController }
    private var screen: Routed? { top as? Routed }

    // MARK: What the page says

    public func take(_ what: String, _ o: [String: Any]) {
        if Self.talks { NSLog("%@", "LOOK < \(what) \(String(((o["text"] ?? o["route"] ?? o["id"] ?? o["json"]) as? String ?? "").prefix(300)))") }
        func decoded<T: Decodable>(_ t: T.Type) -> T? {
            guard let j = o["json"] as? String else { return nil }
            do { return try JSONDecoder().decode(t, from: Data(j.utf8)) } catch { NSLog("LOOK could not read %@: %@", what, "\(error)"); return nil }
        }
        switch what {
        case "tones": fingers.after { [weak self] in Tones.shared.take(o); self?.paint() }
        case "gate":
            let on = o["on"] as? Bool ?? false; guard on != gated else { return }
            gated = on; if on { closeAll(); Pictures.shared.clear(); screens = [:]; for n in ways.values { n.willMove(toParent: nil); n.view.removeFromSuperview(); n.removeFromParent() }; ways = [:]; at = "" }
            settle(); hide()
            if !on { UIView.transition(with: view, duration: 0.25, options: .transitionCrossDissolve) { self.gate.isHidden = true } } else { gate.isHidden = false }
        case "bar": if let b = decoded(Bar.self) { bar = b; var b = b; b.at = at.isEmpty ? b.at : at; foot.bar = b; view.setNeedsLayout() }
        case "screen":
            guard let s = decoded(Screen.self) else { return }
            screens[s.id] = s
            for n in ways.values { for v in n.viewControllers { if let v = v as? ListScreen, v.route == s.id { v.show(s) } } }
            if screen?.route == s.id { foot.picking = s.picking }
        case "leaving": (top as? WebScreen)?.freeze()
        case "at": go(o["route"] as? String ?? "", native: o["native"] as? Bool ?? false, title: o["title"] as? String ?? "", tab: o["tab"] as? String, focus: o["focus"] as? Bool ?? false)
        case "drawn": (top as? WebScreen)?.thaw()
        case "title": for n in ways.values { for v in n.viewControllers { if let v = v as? WebScreen, v.route == o["route"] as? String { v.rename(o["title"] as? String ?? "") } } }
        case "over":
            let on = o["on"] as? Bool ?? false; guard on != over else { return }
            if on { (top as? WebScreen)?.freeze() }
            over = on; lid.isHidden = !on; settle(); view.setNeedsLayout()
            if !on { DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) { [weak self] in (self?.top as? WebScreen)?.thaw() } }
        case "menu":
            guard let m = decoded(Menu.self) else { return }
            if menu.shown, menu.menu != nil { menu.close() }
            view.endEditing(true); menuHost?.view.isHidden = false; view.bringSubviewToFront(menuHost!.view)
            withAnimation(Move.lively) { menu.menu = m; menu.shown = true }
            lift()
        case "word":
            guard let t = o["text"] as? String, !t.isEmpty else { words.now = nil; return }
            count += 1; let id = o["id"] as? Int ?? count; words.now = Word(id: id, text: t, action: o["action"] as? String, bad: o["bad"] as? Bool ?? false)
            if o["bad"] as? Bool == true { Tones.shared.cheer(false) }
            UIAccessibility.post(notification: .announcement, argument: t); view.bringSubviewToFront(wordHost!.view)
            DispatchQueue.main.asyncAfter(deadline: .now() + (o["seconds"] as? Double ?? 5)) { [weak self] in if self?.words.now?.id == id { self?.words.now = nil } }
        case "sheet": if let s = decoded(Screen.self) { sheet(s, tall: o["tall"] as? Bool ?? false) }
        case "shutSheet": shut(o["id"] as? String ?? "")
        case "thumb": Pictures.shared.take(o["key"] as? String ?? "", (o["data"] as? String).flatMap { Data(base64Encoded: $0) })
        case "viewer":
            guard let s = decoded(Screen.self) else { return }
            let l = s.sections.first?.items ?? [], b = s.picking?.bar ?? []
            if let v = viewer { v.update(l, b); return }
            guard !l.isEmpty else { return }
            let v = Viewer(.init(items: l, at: max(0, l.firstIndex { $0.id == s.sub } ?? 0), bar: b, close: s.words?["close"] ?? "", more: s.words?["more"] ?? "")) { [weak self] w, o in self?.tell(w, o) }
            viewer = v; highest.present(v, animated: true)
        case "full": viewer?.take(o["id"] as? String ?? "", (o["path"] as? String).flatMap { URL(string: $0) })
        case "shutViewer": viewer?.leave()
        case "knock": Tones.shared.knock(o["how"] as? String == "medium" ? .medium : .light)
        // The private vault has closed: no picture of it stays behind a page or in a viewer.
        case "wipe": viewer?.leave(); Pictures.shared.clear(); for n in ways.values { for v in n.viewControllers { (v as? WebScreen)?.forget() } }
        case "log": break
        case "cheer": Tones.shared.cheer(o["good"] as? Bool ?? true)
        default: NSLog("LOOK does not know %@", what)
        }
    }

    /// A menu lies above a picture or a sheet too.
    private func lift() {
        guard let m = menuHost else { return }
        let to = highest; if m.parent !== to { m.willMove(toParent: nil); m.view.removeFromSuperview(); m.removeFromParent(); to.addChild(m); m.view.frame = to.view.bounds; to.view.addSubview(m.view); m.didMove(toParent: to) } else { to.view.bringSubviewToFront(m.view) }
    }
    /// What is on top of everything that the app has shown.
    public var highest: UIViewController { var v: UIViewController = self; while let p = v.presentedViewController, !p.isBeingDismissed { v = p }; return v }

    // MARK: Going from page to page

    private func way(_ tab: String) -> UINavigationController {
        if let n = ways[tab] { return n }
        let n = UINavigationController(); n.setNavigationBarHidden(true, animated: false); n.delegate = self; n.view.backgroundColor = Tones.shared.ui("bg")
        ways[tab] = n; return n
    }
    private func made(_ route: String, native: Bool, title: String, up: String?, focus: Bool) -> UIViewController {
        if native {
            let v = ListScreen(route: route); v.tell = { [weak self] w, o in self?.tell(w, o) }; v.top.up = up; v.top.title = title; v.focusSearch = focus; v.top.back = { [weak self] in self?.back() }; v.top.held = { [weak self] in self?.tell("heldTitle", [:]) }
            v.hold = { [weak self] i, from, _ in self?.held(i, from) }; v.letGo = { [weak self] in self?.menu.close() }
            if let s = screens[route] { v.show(s, moving: false) }
            return v
        }
        let v = WebScreen(route: route, title: title, up: up); v.back = { [weak self] in self?.back() }; v.held = { [weak self] in self?.tell("heldTitle", [:]) }; return v
    }
    private func held(_ i: Item, _ from: CGRect) { menuHost?.view.isHidden = false; lift(); withAnimation(Move.lively) { menu.held = i; menu.shown = true } }

    private func go(_ route: String, native: Bool, title: String, tab: String?, focus: Bool) {
        // The first page of a tab belongs to it, everything else to the tab that is open.
        let root = tab.map { _ in true } ?? false, to = tab ?? (at.isEmpty ? "home" : at)
        let was = nav, n = way(to)
        if n.viewControllers.isEmpty {
            if root { n.setViewControllers([made(route, native: native, title: title, up: nil, focus: focus)], animated: false) }
            else { n.setViewControllers([made(to, native: screens[to] != nil, title: bar?.tabs.first { $0.id == to }?.title ?? "", up: nil, focus: false), made(route, native: native, title: title, up: bar?.tabs.first { $0.id == to }?.title, focus: focus)], animated: false) }
        }
        if was !== n { show(n, tab: to) }
        if let there = n.viewControllers.last(where: { ($0 as? Routed)?.route == route }) {
            if there !== n.topViewController { let t = (there as? Routed)?.route; goingBack = true; n.popToViewController(there, animated: was === n && !Tones.shared.still); _ = t }
        } else if root { n.setViewControllers([made(route, native: native, title: title, up: nil, focus: focus)], animated: false) }
        else { let tabs = bar?.tabs.first { $0.id == (n.topViewController as? Routed)?.route }?.title, up = tabs ?? (n.topViewController as? Routed)?.name ?? ""; n.pushViewController(made(route, native: native, title: title, up: up, focus: focus), animated: was === n && !Tones.shared.still) }
        settle(); hide()
    }
    private func show(_ n: UINavigationController, tab: String) {
        let old = nav; at = tab; if var b = bar { b.at = tab; foot.bar = b }
        addChild(n); n.view.frame = stage.bounds; n.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]; stage.addSubview(n.view); n.didMove(toParent: self)
        n.interactivePopGestureRecognizer?.delegate = self; n.interactivePopGestureRecognizer?.isEnabled = true
        if let old, old !== n {
            old.willMove(toParent: nil)
            if Tones.shared.still { old.view.removeFromSuperview(); old.removeFromParent() }
            else { n.view.alpha = 0; n.view.transform = CGAffineTransform(scaleX: 0.985, y: 0.985); UIView.animate(withDuration: 0.2, delay: 0, options: [.curveEaseOut, .allowUserInteraction]) { n.view.alpha = 1; n.view.transform = .identity } completion: { _ in if self.nav !== old { old.view.removeFromSuperview(); old.removeFromParent() } } }
        }
    }
    private func tab(_ id: String) {
        let pick = foot.picking; if pick != nil { return }
        if id == at { if let n = nav, n.viewControllers.count > 1 { back(all: true) } else if let l = top as? ListScreen { l.isAtTop ? tell("again", ["tab": id]) : l.toTop() } else { tell("top", [:]) }; return }
        // Each tab is as it was left.
        if let n = ways[id], let r = (n.topViewController as? Routed)?.route { (top as? WebScreen)?.freeze(); show(n, tab: id); settle(); hide(); tell("went", ["route": r, "tab": id]) } else { (top as? WebScreen)?.freeze(); tell("tab", ["tab": id]) }
    }
    private func back(all: Bool = false) {
        guard let n = nav, n.viewControllers.count > 1 else { return }
        view.endEditing(true); if all { n.popToRootViewController(animated: !Tones.shared.still) } else { n.popViewController(animated: !Tones.shared.still) }
    }
    /// The bar hides under the keyboard and where a page needs the room.
    private func hide() {
        foot.picking = (top as? ListScreen)?.screen?.picking; let h = gated; foot.hidden = h
        UIView.animate(withDuration: 0.2) { self.footHost?.view.alpha = h ? 0 : 1 }; footHost?.view.isUserInteractionEnabled = !h; view.setNeedsLayout()
    }

    public func navigationController(_ n: UINavigationController, didShow v: UIViewController, animated: Bool) {
        guard n === nav else { return }
        if !gated { settle(); hide() }
        if goingBack { goingBack = false; return }
        if let r = (v as? Routed)?.route, r != told { tell("went", ["route": r, "tab": at]) }
        told = (v as? Routed)?.route
    }
    private var told: String?
    public func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool { (nav?.viewControllers.count ?? 0) > 1 && foot.picking == nil && nav?.transitionCoordinator == nil }
    public func gestureRecognizer(_ g: UIGestureRecognizer, shouldBeRequiredToFailBy o: UIGestureRecognizer) -> Bool { true }

    // MARK: Sheets

    private func sheet(_ s: Screen, tall: Bool) {
        if let open = sheets.first(where: { $0.id == s.id }) { open.list.show(s); return }
        let l = ListScreen(route: s.id, inSheet: true); l.tell = { [weak self] w, o in self?.tell(w, o) }
        l.shut = { [weak self] then in self?.shut(s.id, then) }
        l.show(s, moving: false); l.view.frame = view.bounds
        l.modalPresentationStyle = .pageSheet; l.presentationController?.delegate = self
        if let p = l.sheetPresentationController {
            let all = view.bounds.height
            p.prefersGrabberVisible = true; p.preferredCornerRadius = Tones.shared.plain ? 12 : 34; p.prefersScrollingExpandsWhenScrolledToEdge = true
            p.detents = tall ? [.large()] : [.custom(identifier: .init("fit")) { [weak l] c in min(c.maximumDetentValue - 48, max(220, l?.wanted ?? all / 2)) }] + [.large()]
        }
        sheets.append((s.id, l, l)); highest.present(l, animated: true)
    }
    private func shut(_ id: String, _ then: (() -> Void)? = nil) {
        guard let i = sheets.firstIndex(where: { $0.id == id }) else { then?(); return }
        let s = sheets.remove(at: i); s.box.dismiss(animated: true) { then?() }; tell("sheetShut", ["id": id])
    }
    private func closeAll() { for s in sheets { s.box.dismiss(animated: false) }; sheets = []; viewer?.leave(); if menu.shown { menu.close() } }
    public func presentationControllerDidDismiss(_ p: UIPresentationController) {
        guard let i = sheets.firstIndex(where: { $0.box === p.presentedViewController }) else { return }
        tell("sheetShut", ["id": sheets.remove(at: i).id])
    }
}

/// Anything with an address of its own.
@MainActor protocol Routed: AnyObject { var route: String { get }; var name: String { get } }
extension ListScreen: Routed { var name: String { screen?.title ?? top.title } }

/// A page that the web draws, with the same top as the others. Only one of them has the page at a time; the others
/// show the picture of it from when it left.
@MainActor final class WebScreen: UIViewController, Routed {
    let route: String
    private let top = Top()
    var name: String { top.title }
    var back: () -> Void = {} { didSet { top.back = back } }
    var held: () -> Void = {} { didSet { top.held = held } }
    private var still: UIView?
    init(route: String, title: String, up: String?) { self.route = route; super.init(nibName: nil, bundle: nil); top.title = title; top.up = up; top.folded = up == nil ? 0 : 1 }
    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }
    override func viewDidLoad() {
        super.viewDidLoad(); paint()
        host(TopBar(top: top), low: false)
    }
    func paint() { view.backgroundColor = Tones.shared.ui("bg") }
    func rename(_ t: String) { if !t.isEmpty { top.title = t } }
    func freeze() {
        guard still == nil, let w = view.subviews.first(where: { $0 is WKWebView }), let s = w.snapshotView(afterScreenUpdates: false) else { return }
        s.frame = w.frame; view.insertSubview(s, aboveSubview: w); still = s
    }
    func ready() {}
    func forget() { guard still != nil else { return }; still?.removeFromSuperview(); let v = UIView(frame: view.bounds); v.backgroundColor = Tones.shared.ui("bg"); v.autoresizingMask = [.flexibleWidth, .flexibleHeight]; if let w = view.subviews.first { view.insertSubview(v, aboveSubview: w) } else { view.addSubview(v) }; still = v }
    func thaw() { guard let s = still else { return }; still = nil; UIView.animate(withDuration: 0.12) { s.alpha = 0 } completion: { _ in s.removeFromSuperview() } }
    override var preferredStatusBarStyle: UIStatusBarStyle { Tones.shared.dark ? .lightContent : .darkContent }
}

/// Knows whether a finger is down, and takes nothing away from anyone. New colours wait for it: a moving rainbow draws every
/// button anew, and a press that is going on would be lost by that.
final class Fingers: UIGestureRecognizer, UIGestureRecognizerDelegate {
    private var down: Set<UITouch> = [], later: (() -> Void)?
    init() { super.init(target: nil, action: nil); cancelsTouchesInView = false; delaysTouchesBegan = false; delaysTouchesEnded = false; delegate = self }
    func after(_ run: @escaping () -> Void) { down = down.filter { $0.phase != .ended && $0.phase != .cancelled }; if down.isEmpty && later == nil { run() } else { later = run } }
    override func touchesBegan(_ t: Set<UITouch>, with e: UIEvent) { down.formUnion(t) }
    override func touchesEnded(_ t: Set<UITouch>, with e: UIEvent) { up(t) }
    override func touchesCancelled(_ t: Set<UITouch>, with e: UIEvent) { up(t) }
    override func reset() { super.reset(); down.removeAll() }
    private func up(_ t: Set<UITouch>) {
        down.subtract(t); guard down.isEmpty else { return }; state = .failed
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { [weak self] in guard let self, self.down.isEmpty, let run = self.later else { return }; self.later = nil; run() }
    }
    func gestureRecognizer(_ a: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith b: UIGestureRecognizer) -> Bool { true }
    override func canPrevent(_ other: UIGestureRecognizer) -> Bool { false }
    override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }
}
