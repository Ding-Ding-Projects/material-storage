import SwiftUI

/// What the top of a page knows: how far it was scrolled, and what it shows.
@MainActor final class Top: ObservableObject {
    @Published var folded: CGFloat = 0
    @Published var title = ""; @Published var up: String?; @Published var tools: [Item] = []; @Published var picking: Picking?
    var press: (String) -> Void = { _ in }; var back: () -> Void = {}
    /// The title was held for three seconds, as on the other apps.
    var held: () -> Void = {}
    static let height: CGFloat = 56
}

struct TopBar: View {
    @ObservedObject var top: Top
    @ObservedObject private var tones = Tones.shared
    var body: some View {
        HStack(spacing: 4) {
            if let p = top.picking {
                round("close", p.done, under: "s2") { top.press("@done") }
                Text(verbatim: p.title).font(tones.font(20, 620, wide: true)).lineLimit(1).minimumScaleFactor(0.7).padding(.leading, 8).contentTransition(.numericText()).frame(maxWidth: .infinity, alignment: .leading)
                if let all = p.all {
                    Button { top.press("@all") } label: { HStack(spacing: 8) { Symbol("select_all", 21); Text(verbatim: all).font(tones.font(15, 580)).lineLimit(1) }.padding(.horizontal, 16).frame(height: 44).background(tones["s2"], in: Capsule()) }.buttonStyle(Press())
                }
            } else {
                if let up = top.up {
                    round("arrow_back_ios_new", up, under: top.folded > 0.5 ? "s3" : "s2", size: 20, top.back)
                    ZStack(alignment: .leading) {
                        Text(verbatim: up).font(tones.font(16, 540)).foregroundStyle(tones["on2"]).opacity(Double(1 - top.folded * 2)).accessibilityHidden(true)
                        Text(verbatim: top.title).font(tones.font(18, 610, wide: true)).opacity(Double(top.folded * 2 - 1)).accessibilityHidden(top.folded < 0.5)
                    }.lineLimit(1).padding(.leading, 8).frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle()).onLongPressGesture(minimumDuration: 3) { top.held() }
                } else {
                    Text(verbatim: top.title).font(tones.font(34 - 12 * top.folded, 640, wide: true)).lineLimit(1).minimumScaleFactor(0.6).frame(maxWidth: .infinity, alignment: .leading).accessibilityAddTraits(.isHeader).contentShape(Rectangle()).onLongPressGesture(minimumDuration: 3) { top.held() }
                }
                ForEach(top.tools, id: \.id) { tool($0) }
            }
        }
        .padding(.leading, 16).padding(.trailing, top.picking == nil ? 8 : 16).frame(height: Top.height).foregroundStyle(tones["on"])
        .background(alignment: .bottom) {
            Group { if tones.solid || tones.plain { tones["bg"] } else { Rectangle().fill(.ultraThinMaterial).overlay(tones["bg"].opacity(0.7)) } }
                .environment(\.colorScheme, tones.dark ? .dark : .light).opacity(Double(top.folded)).padding(.top, -80)
        }
        .animation(Move.quick, value: top.picking == nil)
    }
    private func round(_ icon: String, _ label: String, under: String? = nil, size: CGFloat = 24, _ run: @escaping () -> Void) -> some View {
        Button { Tones.shared.knock(.light); run() } label: { Symbol(icon, size).frame(width: 44, height: 44).background(under.map { tones[$0] } ?? .clear, in: Circle()) }.buttonStyle(Press()).accessibilityLabel(label)
    }
    @ViewBuilder private func tool(_ i: Item) -> some View {
        Button { Tones.shared.knock(.light); top.press(i.id) } label: {
            ZStack(alignment: .topTrailing) {
                if i.icon == "@face" { Face(letter: i.badge ?? "", share: i.share) }
                else {
                    Symbol(i.icon ?? "more_vert", 25, fill: i.picked == true).frame(width: 44, height: 44)
                    if let b = i.badge, !b.isEmpty { Circle().fill(tones["e"]).frame(width: 11, height: 11).overlay(Circle().strokeBorder(tones["bg"], lineWidth: 2)).offset(x: -8, y: 7) }
                }
            }.frame(width: 46, height: 46)
        }.buttonStyle(Press()).accessibilityLabel(i.title).accessibilityValue(i.sub ?? "")
    }
}

/// The person, with a wavy ring while files go up.
struct Face: View {
    @ObservedObject private var tones = Tones.shared
    let letter: String; let share: Double?
    var body: some View {
        ZStack {
            if let share {
                Circle().stroke(tones["s3"], lineWidth: 3).padding(3)
                Wavy(share: max(0.02, min(1, share))).stroke(tones["p"], style: StrokeStyle(lineWidth: 3.2, lineCap: .round, lineJoin: .round)).animation(Move.quick, value: share)
            }
            Text(verbatim: letter).font(tones.font(share == nil ? 18 : 14, 640)).frame(width: share == nil ? 38 : 29, height: share == nil ? 38 : 29).foregroundStyle(tones["onpc"]).background(tones["pc"], in: Circle())
        }.frame(width: 44, height: 44)
    }
}
struct Wavy: Shape {
    var share: Double
    var animatableData: Double { get { share } set { share = newValue } }
    func path(in r: CGRect) -> Path {
        let R = r.width / 2 - 3, turn = share * 2 * .pi
        return Path { p in
            for i in 0...160 {
                let t = Double(i) / 160 * turn, q = R + (Tones.shared.plain ? 0 : 1.5 * sin(13 * t)), at = CGPoint(x: r.midX + q * sin(t), y: r.midY - q * cos(t))
                if i == 0 { p.move(to: at) } else { p.addLine(to: at) }
            }
        }
    }
}

/// The bar at the foot: the pages, or what can be done with what is picked, and the one button for anything new.
@MainActor final class Foot: ObservableObject {
    @Published var bar: Bar?; @Published var picking: Picking?; @Published var hidden = false
    var tab: (String) -> Void = { _ in }; var press: (String) -> Void = { _ in }
}
struct FootBar: View {
    @ObservedObject var foot: Foot
    @ObservedObject private var tones = Tones.shared
    @Namespace private var space
    var body: some View {
        VStack(spacing: 8) {
            if let p = foot.picking {
                HStack(spacing: 10) {
                    HStack(spacing: 0) { ForEach(p.bar, id: \.id) { i in button(i, on: false) { foot.press(i.id) } } }.padding(5).frame(maxWidth: .infinity).glass(33)
                    if let more = p.more { square("more_horiz", more, "sc", "onsc") { foot.press("@more") } }
                }.transition(.move(edge: .bottom).combined(with: .opacity))
            } else if let b = foot.bar {
                if let w = b.work { work(w) }
                HStack(spacing: 10) {
                    HStack(spacing: 0) {
                        ForEach(b.tabs, id: \.id) { i in button(i, on: i.id == b.at) { foot.tab(i.id) } }
                    }.padding(5).frame(maxWidth: .infinity).glass(33)
                    if let add = b.add { square("add", add, "p", "onp") { foot.press("@add") } }
                }.transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .padding(.horizontal, 12).padding(.bottom, 2).animation(Move.lively, value: foot.picking == nil).animation(Move.quick, value: foot.bar)
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }
    private func button(_ i: Item, on: Bool, _ run: @escaping () -> Void) -> some View {
        Button { Tones.shared.tick(); run() } label: {
            VStack(spacing: 2) { Symbol(i.icon ?? "circle", 25, fill: on || foot.picking != nil); Text(verbatim: i.title).font(Font(tones.face(11, 560).withSize(min(13, tones.face(11, 560).pointSize)))).lineLimit(1).minimumScaleFactor(0.7) }
                .frame(maxWidth: .infinity).frame(height: 56).foregroundStyle(i.bad == true ? tones["e"] : tones[on ? "onsc" : foot.picking != nil ? "on" : "on2"])
                .background { if on { RoundedRectangle(cornerRadius: tones.plain ? 8 : 28, style: .continuous).fill(tones["sc"]).matchedGeometryEffect(id: "tab", in: space) } }
                .contentShape(Rectangle())
        }.buttonStyle(Press()).accessibilityAddTraits(on ? .isSelected : []).accessibilityIdentifier("tab-\(i.id)")
    }
    private func square(_ icon: String, _ label: String, _ under: String, _ onTop: String, _ run: @escaping () -> Void) -> some View {
        Button { Tones.shared.knock(.medium); run() } label: {
            Symbol(icon, 31).frame(width: 66, height: 66).foregroundStyle(tones[onTop]).background(tones[under], in: RoundedRectangle(cornerRadius: tones.plain ? 10 : 24, style: .continuous)).shadow(color: .black.opacity(tones.plain ? 0 : 0.28), radius: 14, y: 6)
        }.buttonStyle(Press()).accessibilityLabel(label).accessibilityIdentifier(icon)
    }
    /// What goes on, in one line above the bar. It opens the sheet with all of it.
    private func work(_ w: Item) -> some View {
        Button { foot.press("@work") } label: {
            HStack(spacing: 12) {
                Ring(share: w.share ?? 0.3, width: 3.5).frame(width: 24, height: 24)
                Text(verbatim: w.title).font(tones.font(14, 580)).lineLimit(1)
                if let s = w.sub { Text(verbatim: s).font(tones.font(13)).foregroundStyle(tones["on2"]).lineLimit(1) }
                Spacer(minLength: 0); Symbol("expand_less", 20).foregroundStyle(tones["on2"])
            }.padding(.horizontal, 16).frame(height: 46).foregroundStyle(tones["on"]).glass(23)
        }.buttonStyle(Press()).transition(.move(edge: .bottom).combined(with: .opacity))
    }
}

/// A short word about what happened, with a way to take it back.
struct Word: Equatable { let id: Int; let text: String; let action: String?; let bad: Bool }
@MainActor final class Words: ObservableObject { @Published var now: Word?; var press: (Int) -> Void = { _ in }; var shut: () -> Void = {} }
struct WordBar: View {
    @ObservedObject var words: Words
    @ObservedObject private var tones = Tones.shared
    @State private var pulled: CGFloat = 0
    var body: some View {
        ZStack {
            if let w = words.now {
                HStack(spacing: 12) {
                    Text(verbatim: w.text).font(tones.font(15, 500)).lineLimit(4).frame(maxWidth: .infinity, alignment: .leading)
                    if let a = w.action { Button { tones.knock(.light); words.press(w.id) } label: { Text(verbatim: a).font(tones.font(15, 640)).padding(.horizontal, 14).frame(minHeight: 40).background(tones["sc"], in: Capsule()) }.buttonStyle(Press()).foregroundStyle(tones["onsc"]) }
                }
                .padding(.leading, 18).padding(.trailing, w.action == nil ? 18 : 8).padding(.vertical, 8).frame(minHeight: 54)
                .foregroundStyle(tones[w.bad ? "onec" : "on"])
                .background { if w.bad { RoundedRectangle(cornerRadius: 27, style: .continuous).fill(tones["ec"]) } }
                .modifier(Glass(round: 27))
                .offset(y: max(0, pulled)).gesture(DragGesture().onChanged { pulled = $0.translation.height }.onEnded { if $0.translation.height > 24 { words.shut() }; withAnimation(Move.quick) { pulled = 0 } })
                .transition(.move(edge: .bottom).combined(with: .opacity)).id(w.id)
                .accessibilityElement(children: .contain)
            }
        }.padding(.horizontal, 12).animation(Move.lively, value: words.now)
    }
}
