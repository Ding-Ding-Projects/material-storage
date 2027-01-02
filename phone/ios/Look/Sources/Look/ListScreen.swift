import SwiftUI
import UIKit

/// One page of lines, files, pictures and cards. Everything on it comes from the pages; only how it moves is decided here.
@MainActor final class ListScreen: UIViewController, UICollectionViewDelegate, UIGestureRecognizerDelegate {
    let route: String
    private(set) var screen: Screen?
    /// Inside a sheet the ground is lighter, and there is no bar at the foot.
    let inSheet: Bool
    var tell: Tell = { _, _ in }
    var hold: (_ item: Item, _ from: CGRect, _ screen: ListScreen) -> Void = { _, _, _ in }
    var letGo: () -> Void = {}
    /// Runs before a press in a sheet is told.
    var shut: ((@escaping () -> Void) -> Void)?
    let top = Top()
    var focusSearch = false
    private var list: UICollectionView!
    private var source: UICollectionViewDiffableDataSource<String, String>!
    private var items: [String: (item: Item, section: Section, at: Int)] = [:]
    private var bar: UIHostingController<TopBar>?
    private var pulling = UIRefreshControl()
    private var sweep: (start: Int, base: Set<String>, add: Bool)?
    private var picks: Set<String> = []
    private var link: CADisplayLink?, finger = CGPoint.zero, held: (at: CGPoint, id: String)?
    private var raised: String { inSheet ? "s2" : "s1" }
    private var tones: Tones { .shared }

    init(route: String, inSheet: Bool = false) { self.route = route; self.inSheet = inSheet; super.init(nibName: nil, bundle: nil) }
    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        list = UICollectionView(frame: view.bounds, collectionViewLayout: layout())
        list.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        list.delegate = self; list.alwaysBounceVertical = true; list.keyboardDismissMode = .interactive; list.contentInsetAdjustmentBehavior = .never
        list.delaysContentTouches = false; list.accessibilityIdentifier = "screen-\(route)"
        view.addSubview(list)
        make()
        let long = UILongPressGestureRecognizer(target: self, action: #selector(longPress)); long.minimumPressDuration = 0.38; long.delegate = self; list.addGestureRecognizer(long)
        let pan = UIPanGestureRecognizer(target: self, action: #selector(swept)); pan.maximumNumberOfTouches = 1; pan.delegate = self; list.addGestureRecognizer(pan); sweeping = pan
        if !inSheet {
            pulling.addTarget(self, action: #selector(pulled), for: .valueChanged); list.refreshControl = pulling
            let h = UIHostingController(rootView: TopBar(top: top)); h.view.backgroundColor = .clear; h.safeAreaRegions_none()
            addChild(h); view.addSubview(h.view); h.didMove(toParent: self); bar = h
            top.press = { [weak self] id in self?.tool(id) }
        }
        paint()
        if let s = screen { show(s, moving: false) }
    }
    private weak var sweeping: UIPanGestureRecognizer?

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let safe = view.safeAreaInsets, h = inSheet ? 22 : safe.top + Top.height
        bar?.view.frame = CGRect(x: 0, y: safe.top, width: view.bounds.width, height: Top.height)
        let was = list.contentInset.top, atTop = list.contentOffset.y <= -was + 1
        list.contentInset = UIEdgeInsets(top: h, left: 0, bottom: safe.bottom + (inSheet ? 16 : 150), right: 0)
        list.verticalScrollIndicatorInsets = UIEdgeInsets(top: h - safe.top, left: 0, bottom: inSheet ? 0 : 84, right: 0)
        if atTop, was != h { list.contentOffset.y = -h }
    }

    func paint() {
        view.backgroundColor = tones.ui(inSheet ? "s1" : "bg"); list?.backgroundColor = .clear; pulling.tintColor = tones.ui("p")
        list?.indicatorStyle = tones.dark ? .white : .black
    }

    // MARK: What is shown

    func show(_ s: Screen, moving: Bool = true) {
        let old = screen; screen = s
        top.title = s.title; top.tools = s.tools ?? []; top.picking = s.picking
        guard isViewLoaded, source != nil, old != s || source.snapshot().numberOfItems == 0 else { return }
        var n = NSDiffableDataSourceSnapshot<String, String>(), now: [String: (item: Item, section: Section, at: Int)] = [:], changed: [String] = []
        func add(_ sec: Section) {
            let key = "\(sec.style.rawValue) \(sec.id)"; guard !n.sectionIdentifiers.contains(key), !sec.items.isEmpty else { return }
            n.appendSections([key]); var ids: [String] = []
            for (i, x) in sec.items.enumerated() {
                let id = "\(sec.id)/\(x.id)"; guard now[id] == nil else { continue }
                now[id] = (x, sec, i); ids.append(id)
                if let o = items[id], o.item != x || o.section.style != sec.style || (o.at == 0) != (i == 0) || (o.at == o.section.items.count - 1) != (i == sec.items.count - 1) { changed.append(id) }
            }
            n.appendItems(ids, toSection: key)
        }
        let hasHead = inSheet || s.up != nil || top.up != nil || s.sub != nil
        if hasHead { n.appendSections(["@head"]); n.appendItems(["@head"], toSection: "@head") }
        if s.search != nil { n.appendSections(["@search"]); n.appendItems(["@search"], toSection: "@search") }
        for sec in s.sections { add(sec) }
        if old?.picking == nil ? s.picking != nil : s.picking == nil { changed = now.keys.filter { items[$0] != nil } }
        if let o = old { if hasHead, source.snapshot().indexOfItem("@head") != nil, o.title != s.title || o.sub != s.sub { changed.append("@head") }; if s.search != nil, o.search != nil, o.search != s.search { changed.append("@search") } }
        let heads = old.map { o in o.sections.map { "\($0.id)\($0.title ?? "")\($0.more ?? "")" } != s.sections.map { "\($0.id)\($0.title ?? "")\($0.more ?? "")" } } ?? false
        items = now; picks = Set(now.filter { $0.value.item.picked == true }.keys)
        n.reconfigureItems(changed.filter { n.indexOfItem($0) != nil })
        let few = n.numberOfItems < 400 && !tones.still && view.window != nil && moving
        source.apply(n, animatingDifferences: few)
        if heads { for p in list.indexPathsForVisibleSupplementaryElements(ofKind: UICollectionView.elementKindSectionHeader) { if let c = list.supplementaryView(forElementKind: UICollectionView.elementKindSectionHeader, at: p) as? UICollectionViewListCell { head(c, p) } } }
        if pulling.isRefreshing { pulling.endRefreshing() }
    }

    private func make() {
        let cell = UICollectionView.CellRegistration<UICollectionViewListCell, String> { [weak self] c, _, id in self?.fill(c, id) }
        source = UICollectionViewDiffableDataSource(collectionView: list) { l, p, id in l.dequeueConfiguredReusableCell(using: cell, for: p, item: id) }
        let h = UICollectionView.SupplementaryRegistration<UICollectionViewListCell>(elementKind: UICollectionView.elementKindSectionHeader) { [weak self] c, _, p in self?.head(c, p) }
        source.supplementaryViewProvider = { l, _, p in l.dequeueConfiguredReusableSupplementary(using: h, for: p) }
    }

    private func head(_ c: UICollectionViewListCell, _ p: IndexPath) {
        guard let s = section(p.section) else { return }
        c.backgroundConfiguration = .clear()
        c.contentConfiguration = UIHostingConfiguration { Worn { tones in
            HStack { Text(verbatim: s.title ?? "").font(tones.font(20, 620, wide: true)).accessibilityAddTraits(.isHeader); Spacer(); if let m = s.more { Button { [weak self] in self?.press("@more \(s.id)", "", waits: false) } label: { Text(verbatim: m).font(Tones.shared.font(15, 600)).padding(8) }.buttonStyle(Press()).foregroundStyle(tones["p"]) } }
                .foregroundStyle(tones["on"]).padding(.leading, 20).padding(.trailing, 12).frame(minHeight: 40)
        } }.margins(.all, 0)
    }

    private func section(_ n: Int) -> Section? {
        let ids = source.snapshot().sectionIdentifiers; guard n < ids.count else { return nil }
        return screen?.sections.first { "\($0.style.rawValue) \($0.id)" == ids[n] }
    }

    private func fill(_ c: UICollectionViewListCell, _ id: String) {
        c.backgroundConfiguration = .clear(); c.accessories = []
        if id == "@head" {
            let s = screen, inSheet = self.inSheet, whole = inSheet || top.up != nil
            c.contentConfiguration = UIHostingConfiguration { Worn { tones in
                VStack(alignment: .leading, spacing: 4) {
                    if whole { Text(verbatim: s?.title ?? "").font(tones.font(inSheet ? 24 : 32, 640, wide: true)).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader) }
                    if let sub = s?.sub { Text(verbatim: sub).font(tones.font(15)).foregroundStyle(tones["on2"]).fixedSize(horizontal: false, vertical: true) }
                }.frame(maxWidth: .infinity, alignment: .leading).foregroundStyle(tones["on"]).padding(.top, inSheet ? 8 : 2)
            } }.margins(.all, 0)
            return
        }
        if id == "@search", let q = screen?.search {
            let focus = focusSearch; focusSearch = false
            c.contentConfiguration = UIHostingConfiguration {
                SearchField(search: q, raised: inSheet ? "s3" : "s2", focus: focus, typed: { [weak self] t, r in guard let self else { return }; self.tell("search", ["screen": self.route, "text": t, "regex": r]) }, lead: { [weak self] in guard let self else { return }; self.press("@search", "", waits: false) }, more: { [weak self] in self?.press("@tune", "", waits: false) }, build: { [weak self] in self?.press("@build", "", waits: false) })
            }.margins(.all, 0)
            return
        }
        guard let e = items[id] else { return }
        let x = e.item, place = Place(first: e.at == 0, last: e.at == e.section.items.count - 1), picking = screen?.picking != nil, raised = self.raised
        let press: (String) -> Void = { [weak self] what in self?.press(x.id, what, waits: false, in: e.section.id) }
        func host<V: View>(@ViewBuilder _ v: () -> V) { c.contentConfiguration = UIHostingConfiguration(content: v).margins(.all, 0) }
        switch e.section.style {
        case .files: host { FileRow(item: x, place: place, picking: picking, raised: raised, press: press) }
        case .grid: host { FileTile(item: x, picking: picking, press: press) }
        case .folders: host { FolderTile(item: x, picking: picking) }
        case .photos: host { Photo(item: x, picking: picking) }
        case .lines: host { Line(item: x, place: place, raised: raised, press: press) }
        case .tiles: host { BigTile(item: x) }
        case .chips: host { Chip(item: x) }
        case .cards: host { Card(item: x, raised: raised, press: press) }
        case .buttons: host { Wide(item: x) }
        case .empty: host { Nothing(item: x, press: press) }
        case .note: host { Worn { tones in Text(verbatim: x.title).font(tones.font(14)).foregroundStyle(tones["on2"]).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4).fixedSize(horizontal: false, vertical: true) } }
        case .colours: host { Dye(item: x) }
        }
        c.accessibilityIdentifier = "item-\(x.id)"
    }

    // MARK: Where it stands

    private func layout() -> UICollectionViewLayout {
        let all = UICollectionViewCompositionalLayoutConfiguration(); all.interSectionSpacing = 16
        return UICollectionViewCompositionalLayout(sectionProvider: { [weak self] n, env in
            let wide = env.container.effectiveContentSize.width
            func size(_ w: NSCollectionLayoutDimension, _ h: NSCollectionLayoutDimension) -> NSCollectionLayoutSize { NSCollectionLayoutSize(widthDimension: w, heightDimension: h) }
            func rows(_ h: CGFloat) -> NSCollectionLayoutSection { let i = NSCollectionLayoutItem(layoutSize: size(.fractionalWidth(1), .estimated(h))); return NSCollectionLayoutSection(group: .vertical(layoutSize: size(.fractionalWidth(1), .estimated(h)), subitems: [i])) }
            func grid(_ count: Int, _ h: NSCollectionLayoutDimension, _ gap: CGFloat) -> NSCollectionLayoutSection {
                let i = NSCollectionLayoutItem(layoutSize: size(.fractionalWidth(1 / CGFloat(count)), h)), g = NSCollectionLayoutGroup.horizontal(layoutSize: size(.fractionalWidth(1), h), repeatingSubitem: i, count: count)
                g.interItemSpacing = .fixed(gap); let s = NSCollectionLayoutSection(group: g); s.interGroupSpacing = gap; return s
            }
            let sec: NSCollectionLayoutSection, s = self?.section(n)
            switch s?.style {
            case .files, .lines:
                var c = UICollectionLayoutListConfiguration(appearance: .plain); c.showsSeparators = false; c.backgroundColor = .clear
                c.leadingSwipeActionsConfigurationProvider = { [weak self] p in self?.swipes(p, lead: true) }; c.trailingSwipeActionsConfigurationProvider = { [weak self] p in self?.swipes(p, lead: false) }
                sec = NSCollectionLayoutSection.list(using: c, layoutEnvironment: env); sec.interGroupSpacing = 3
            case .grid: sec = grid(max(2, Int(wide / 190)), .estimated(200), 10)
            case .folders: sec = grid(max(2, Int(wide / 200)), .estimated(72), 10)
            case .photos: let k = max(3, Int(wide / 125)); sec = grid(k, .absolute((wide - 32 - CGFloat(k - 1) * 3) / CGFloat(k)), 3)
            case .tiles: let big = s?.items.first?.big == true; sec = grid(big ? max(2, Int(wide / 190)) : min(3, max(1, s?.items.count ?? 3)), .absolute(big ? 148 : 112), 10)
            case .chips:
                let i = NSCollectionLayoutItem(layoutSize: size(.estimated(110), .absolute(44))); sec = NSCollectionLayoutSection(group: .horizontal(layoutSize: size(.estimated(110), .absolute(44)), subitems: [i])); sec.interGroupSpacing = 8; sec.orthogonalScrollingBehavior = .continuous
            case .colours: sec = grid(max(5, Int(wide / 66)), .absolute(60), 8)
            case .buttons: sec = rows(54); sec.interGroupSpacing = 10
            default: sec = rows(60); sec.interGroupSpacing = 10
            }
            sec.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16)
            sec.supplementaryContentInsetsReference = .none
            if s?.title != nil { sec.boundarySupplementaryItems = [NSCollectionLayoutBoundarySupplementaryItem(layoutSize: size(.fractionalWidth(1), .estimated(44)), elementKind: UICollectionView.elementKindSectionHeader, alignment: .top)] }
            return sec
        }, configuration: all)
    }

    // MARK: Swipes

    private func swipes(_ p: IndexPath, lead: Bool) -> UISwipeActionsConfiguration? {
        guard screen?.picking == nil, let id = source.itemIdentifier(for: p), let e = items[id] else { return nil }
        let l = lead ? [e.item.lead].compactMap { $0 } : (e.item.trail ?? []); guard !l.isEmpty else { return nil }
        let made = l.map { s -> UIContextualAction in
            let k = tones.kind(s.tone), a = UIContextualAction(style: .normal, title: nil) { [weak self] _, _, done in Tones.shared.knock(.medium); done(true); self?.tell("swipe", ["screen": self?.route ?? "", "section": e.section.id, "id": e.item.id, "act": s.id]) }
            a.backgroundColor = UIColor(k.under); a.image = tones.picture(s.icon, 26, colour: UIColor(k.on)); a.accessibilityLabel = s.label; a.title = nil
            return a
        }
        // The system lays them out from the edge inwards, so the one that a full swipe does comes first.
        let c = UISwipeActionsConfiguration(actions: lead ? made : made.reversed()); c.performsFirstActionWithFullSwipe = true; return c
    }

    // MARK: Presses

    private func press(_ id: String, _ what: String, waits: Bool, in section: String = "") {
        let say = { [weak self] in guard let self else { return }; self.tell("press", ["screen": self.route, "section": section, "id": id, "act": what]) }
        if let shut, !id.hasPrefix("@search"), !["switch", "stay"].contains(what) { shut(say) } else { say() }
    }
    private func tool(_ id: String) { tell("press", ["screen": route, "section": "@tools", "id": id, "act": ""]) }

    func collectionView(_ c: UICollectionView, didSelectItemAt p: IndexPath) {
        c.deselectItem(at: p, animated: false)
        guard let id = source.itemIdentifier(for: p), let e = items[id], ![.note, .empty].contains(e.section.style) else { return }
        view.endEditing(true)
        if screen?.picking != nil, pickable(e.section.style) { tones.tick(); pick(id, picks.contains(id) == false); tellPicks(); return }
        if [.chips, .buttons, .tiles].contains(e.section.style) { tones.tick() }
        if [.lines].contains(e.section.style), ["on", "off"].contains(e.item.after ?? "") { press(e.item.id, "switch", waits: false, in: e.section.id); return }
        press(e.item.id, "", waits: true, in: e.section.id)
    }
    func collectionView(_ c: UICollectionView, shouldHighlightItemAt p: IndexPath) -> Bool { true }
    func collectionView(_ c: UICollectionView, didHighlightItemAt p: IndexPath) { sink(p, true) }
    func collectionView(_ c: UICollectionView, didUnhighlightItemAt p: IndexPath) { sink(p, false) }
    private func sink(_ p: IndexPath, _ down: Bool) {
        guard let c = list.cellForItem(at: p), let id = source.itemIdentifier(for: p), !id.hasPrefix("@"), let s = items[id]?.section.style, ![.note, .empty].contains(s) else { return }
        let small: CGFloat = [.files, .lines, .cards, .buttons].contains(s) ? 0.985 : 0.96
        UIView.animate(withDuration: down ? 0.12 : 0.3, delay: 0, usingSpringWithDamping: 0.8, initialSpringVelocity: 0, options: [.allowUserInteraction, .beginFromCurrentState]) { c.contentView.transform = down && !Tones.shared.still ? CGAffineTransform(scaleX: small, y: small) : .identity; c.contentView.alpha = down ? 0.85 : 1 }
    }

    // MARK: Picking several

    private func pickable(_ s: Section.Style) -> Bool { [.files, .grid, .folders, .photos].contains(s) }
    /// Every file on the page in the order it is shown.
    private var order: [String] { source.snapshot().itemIdentifiers.filter { items[$0].map { pickable($0.section.style) } ?? false } }
    private func pick(_ id: String, _ on: Bool) {
        guard var e = items[id], (e.item.picked == true) != on else { return }
        e.item.picked = on; items[id] = e; if on { picks.insert(id) } else { picks.remove(id) }
        if let p = source.indexPath(for: id), let c = list.cellForItem(at: p) as? UICollectionViewListCell { fill(c, id) }
    }
    private func tellPicks() { tell("picked", ["screen": route, "ids": order.filter { picks.contains($0) }.compactMap { items[$0]?.item.id }]) }

    @objc private func longPress(_ g: UILongPressGestureRecognizer) {
        let at = g.location(in: list)
        switch g.state {
        case .began:
            guard let p = list.indexPathForItem(at: at), let id = source.itemIdentifier(for: p), let e = items[id], let c = list.cellForItem(at: p), pickable(e.section.style) else { g.isEnabled = false; g.isEnabled = true; return }
            tones.knock(.medium); held = (g.location(in: view), id)
            if screen?.picking != nil { begin(id) } else { hold(e.item, c.convert(c.contentView.frame, to: nil), self); tell("hold", ["screen": route, "section": e.section.id, "id": e.item.id]) }
        case .changed:
            guard let h = held else { return }
            let now = g.location(in: view)
            // Moving on after the press picks: the menu makes way.
            if sweep == nil, hypot(now.x - h.at.x, now.y - h.at.y) > 16 { letGo(); tell("pickFrom", ["screen": route]); begin(h.id) }
            if sweep != nil { finger = now; go() }
        default: held = nil; end()
        }
    }
    @objc private func swept(_ g: UIPanGestureRecognizer) {
        switch g.state {
        case .began: if let p = list.indexPathForItem(at: g.location(in: list)), let id = source.itemIdentifier(for: p) { begin(id) }
        case .changed: finger = g.location(in: view); go()
        default: end()
        }
    }
    private func begin(_ id: String) {
        guard let i = order.firstIndex(of: id) else { return }
        sweep = (i, picks, !picks.contains(id)); tones.tick(); pick(id, sweep!.add)
        list.panGestureRecognizer.isEnabled = false; list.panGestureRecognizer.isEnabled = true
        list.isScrollEnabled = false
        link = CADisplayLink(target: self, selector: #selector(edge)); link?.add(to: .main, forMode: .common)
    }
    /// Everything between the first file and the finger.
    private func go() {
        guard let s = sweep else { return }
        let at = view.convert(finger, to: list); guard let p = near(at), let id = source.itemIdentifier(for: p) else { return }
        let all = order; guard let n = all.firstIndex(of: id), s.start < all.count else { return }
        let range = Set(all[min(n, s.start)...max(n, s.start)]), want = s.add ? s.base.union(range) : s.base.subtracting(range)
        guard want != picks else { return }
        tones.tick(); for x in picks.symmetricDifference(want) { pick(x, want.contains(x)) }
        top.picking?.title = counted(picks.count)
    }
    private func counted(_ n: Int) -> String { (screen?.words?["picked"] ?? "%").replacingOccurrences(of: "%", with: "\(n)") }
    private func near(_ at: CGPoint) -> IndexPath? {
        if let p = list.indexPathForItem(at: at) { return p }
        for d in stride(from: CGFloat(4), through: 24, by: 5) { for o in [CGPoint(x: 0, y: -d), CGPoint(x: 0, y: d), CGPoint(x: -d, y: 0), CGPoint(x: d, y: 0)] { if let p = list.indexPathForItem(at: CGPoint(x: at.x + o.x, y: at.y + o.y)) { return p } } }
        return nil
    }
    private func end() { guard sweep != nil else { return }; sweep = nil; link?.invalidate(); link = nil; list.isScrollEnabled = true; tellPicks() }
    /// The list moves on by itself while the finger is near its end.
    @objc private func edge() {
        guard sweep != nil else { return }
        let up = list.contentInset.top + 44, low = view.bounds.height - list.contentInset.bottom - 20
        let by = finger.y < up ? -(up - finger.y) / 7 : finger.y > low ? (finger.y - low) / 7 : 0; guard by != 0, finger != .zero else { return }
        let least = -list.contentInset.top, most = max(least, list.contentSize.height + list.contentInset.bottom - list.bounds.height)
        let y = min(most, max(least, list.contentOffset.y + max(-16, min(16, by)))); if y != list.contentOffset.y { list.contentOffset.y = y; go() }
    }
    func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
        guard g === sweeping else { return true }
        guard screen?.picking != nil, let p = list.indexPathForItem(at: g.location(in: list)), let id = source.itemIdentifier(for: p), let e = items[id], pickable(e.section.style) else { return false }
        let v = (g as! UIPanGestureRecognizer).velocity(in: list), x = g.location(in: view).x
        // From the edge of the screen it is the way back.
        return x > 24 && (abs(v.x) > abs(v.y) || (e.section.style == .files && x < 64))
    }
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith o: UIGestureRecognizer) -> Bool { false }
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldBeRequiredToFailBy o: UIGestureRecognizer) -> Bool { g === sweeping && o === list.panGestureRecognizer }

    // MARK: Scrolling

    func scrollViewDidScroll(_ s: UIScrollView) {
        let gone = s.contentOffset.y + s.contentInset.top, f = min(1, max(0, (gone - 4) / 44)), r = (f * 20).rounded() / 20
        if r != top.folded { top.folded = r }
    }
    func toTop() { guard isViewLoaded else { return }; list.setContentOffset(CGPoint(x: 0, y: -list.contentInset.top), animated: !tones.still) }
    var isAtTop: Bool { !isViewLoaded || list.contentOffset.y <= -list.contentInset.top + 2 }
    @objc private func pulled() { tones.knock(.light); tell("refresh", ["screen": route]); DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in self?.pulling.endRefreshing() } }
    /// How tall a sheet with this in it wants to be.
    var wanted: CGFloat { view.layoutIfNeeded(); list.layoutIfNeeded(); return list.collectionViewLayout.collectionViewContentSize.height + list.contentInset.top + list.contentInset.bottom }
    override var preferredStatusBarStyle: UIStatusBarStyle { tones.dark ? .lightContent : .darkContent }
    override func viewWillTransition(to size: CGSize, with c: UIViewControllerTransitionCoordinator) { super.viewWillTransition(to: size, with: c); c.animate { _ in self.list.collectionViewLayout.invalidateLayout() } }
}

/// A few words that are drawn anew when the colours change.
struct Worn<V: View>: View {
    @ObservedObject private var tones = Tones.shared
    private let make: (Tones) -> V
    init(@ViewBuilder _ make: @escaping (Tones) -> V) { self.make = make }
    var body: some View { make(tones) }
}

extension UIHostingController {
    /// The place for the clock is counted by the page itself.
    func safeAreaRegions_none() { if #available(iOS 16.4, *) { safeAreaRegions = [] } }
}

/// One colour to choose. The one in use has a ring.
struct Dye: View {
    @ObservedObject private var tones = Tones.shared
    let item: Item
    var body: some View {
        ZStack {
            if item.colour == "rainbow" { Circle().fill(AngularGradient(colors: [.red, .orange, .yellow, .green, .cyan, .blue, .purple, .pink, .red], center: .center)) }
            else if let c = item.colour { Circle().fill(Color(uiColor: UIColor(hex: c))) }
            else { Circle().fill(tones["s3"]); Symbol(item.icon ?? "colorize", 24).foregroundStyle(tones["on"]) }
            if item.picked == true { Circle().strokeBorder(tones["on"], lineWidth: 3); Symbol("check", 24).foregroundStyle(.white).shadow(radius: 2) }
        }.frame(width: 52, height: 52).frame(maxWidth: .infinity, maxHeight: .infinity).contentShape(Rectangle())
            .accessibilityElement().accessibilityLabel(item.title).accessibilityAddTraits(item.picked == true ? [.isButton, .isSelected] : .isButton)
    }
}
