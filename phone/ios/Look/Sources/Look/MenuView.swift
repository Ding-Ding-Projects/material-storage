import SwiftUI

/// A menu over everything: what it is about on top, a search bar, and the choices in reach of the thumb.
@MainActor final class MenuModel: ObservableObject {
    @Published var menu: Menu?; @Published var shown = false
    /// The file that is being held, until its menu arrives.
    @Published var held: Item?
    var picked: (String, String?) -> Void = { _, _ in }
    var built: (String, String, Bool) -> Void = { _, _, _ in }
    /// Makes room for the builder. The menu comes back with what was made there.
    func build(_ text: String, _ regex: Bool) {
        guard let m = menu else { return }
        withAnimation(Move.quick) { shown = false }
        menu = nil; held = nil; built(m.id, text, regex)
    }
    func close(_ id: String? = nil) {
        let m = menu; withAnimation(Move.quick) { shown = false }
        if let m { picked(m.id, id) }
        menu = nil; held = nil
    }
}

struct MenuView: View {
    @ObservedObject var model: MenuModel
    @ObservedObject private var tones = Tones.shared
    @State private var text = ""; @State private var regex = false; @State private var open = ""; @State private var pulled: CGFloat = 0; @State private var tall: CGFloat = 0
    var body: some View {
        ZStack(alignment: .bottom) {
            if model.shown {
                Group { if tones.solid || tones.plain { Color.black.opacity(0.6) } else { Rectangle().fill(.ultraThinMaterial).overlay(Color.black.opacity(tones.dark ? 0.45 : 0.16)) } }
                    .environment(\.colorScheme, tones.dark ? .dark : .light).ignoresSafeArea().transition(.opacity)
                    .onTapGesture { model.close() }.accessibilityLabel(model.menu?.close ?? "").accessibilityAddTraits(.isButton)
                GeometryReader { g in
                    VStack(spacing: 12) {
                        Spacer(minLength: 0)
                        if let h = model.held ?? model.menu?.head { preview(h, room: g.size.height) }
                        if let m = model.menu { choices(m, room: g.size.height).transition(.scale(scale: 0.9, anchor: .top).combined(with: .opacity)) }
                    }
                    .padding(.horizontal, 16).padding(.bottom, 12).frame(maxWidth: 520).frame(maxWidth: .infinity)
                    // Anywhere beside the two cards closes them, also in the narrow strip above.
                    .background { Color.clear.contentShape(Rectangle()).ignoresSafeArea().onTapGesture { model.close() }.accessibilityHidden(true) }
                }
                .offset(y: max(0, pulled)).transition(.move(edge: .bottom).combined(with: .opacity))
                .simultaneousGesture(DragGesture(minimumDistance: 24).onChanged { if text.isEmpty { pulled = $0.translation.height } }.onEnded { let far = $0.translation.height > 110; withAnimation(Move.quick) { pulled = 0 }; if far { model.close() } })
            }
        }
        .onChange(of: model.menu?.id) { _ in text = model.menu?.search.text ?? ""; regex = model.menu?.search.regex ?? false; open = "" }
        .accessibilityAddTraits(.isModal).accessibilityAction(.escape) { model.close() }
    }

    private func preview(_ h: Item, room: CGFloat) -> some View {
        let large = h.thumb != nil && room > 620 && text.isEmpty
        return VStack(spacing: 0) {
            if large { Thumb(key: h.thumb, icon: h.icon ?? "draft", tone: h.tone, fills: true).frame(height: min(210, room * 0.25)) }
            HStack(spacing: 12) {
                if !large { Thumb(key: h.thumb, icon: h.icon ?? "draft", tone: h.tone, size: 44) }
                VStack(alignment: .leading, spacing: 2) { Text(verbatim: h.title).font(tones.font(16, 600)).lineLimit(2).truncationMode(.middle); if let s = h.sub { Text(verbatim: s).font(tones.font(13.5)).foregroundStyle(tones["on2"]).lineLimit(2) } }.frame(maxWidth: .infinity, alignment: .leading)
            }.padding(14)
        }.foregroundStyle(tones["on"]).background(tones["s2"]).clipShape(RoundedRectangle(cornerRadius: tones.plain ? 8 : 30, style: .continuous)).accessibilityElement(children: .combine)
    }

    private func choices(_ m: Menu, room: CGFloat) -> some View {
        let found = Sift.find(m.items, text, regex, m.search.flags ?? "i"), most = room - (m.head ?? model.held == nil ? 150 : room > 620 && (model.held ?? m.head)?.thumb != nil && text.isEmpty ? min(210, room * 0.25) + 222 : 240)
        return VStack(spacing: 4) {
            SearchField(search: Search(hint: m.search.hint, text: text, regex: regex, regexLabel: m.search.regexLabel, wrong: found.wrong ? m.search.wrong : nil, build: m.search.build), raised: "s3", typed: { text = $0; regex = $1 }, build: { model.build(text, regex) }).padding([.horizontal, .top], 8)
            ScrollView {
                VStack(spacing: 0) {
                    if found.items.isEmpty { Text(verbatim: m.none).font(tones.font(15)).foregroundStyle(tones["on2"]).padding(20) }
                    ForEach(lines(found.items), id: \.id) { l in
                        switch l.what {
                        case .item(let i): entry(i, inside: l.inside)
                        case .fold(let name, let icon): fold(name, icon)
                        }
                    }
                }.padding(.bottom, 8).background(GeometryReader { g in Color.clear.onAppear { tall = g.size.height }.onChange(of: g.size.height) { tall = $0 } })
            }
            .frame(height: min(max(60, tall), max(160, most))).scrollDisabled(tall <= max(160, most))
        }
        .glass(30).clipShape(RoundedRectangle(cornerRadius: 30, style: .continuous)).animation(Move.quick, value: open)
    }

    private enum What { case item(Item), fold(String, String?) }
    private struct Row { let id: String; let what: What; var inside = false }
    /// Without a search each group is one line that opens in place. A search looks through everything.
    private func lines(_ l: [Item]) -> [Row] {
        var out: [Row] = [], done: Set<String> = []
        for i in l {
            guard text.isEmpty, let g = i.group, l.filter({ $0.group == g }).count > 1 else { out.append(Row(id: i.id, what: .item(i))); continue }
            guard done.insert(g).inserted else { continue }
            out.append(Row(id: "group \(g)", what: .fold(g, i.groupIcon)))
            if open == g { out += l.filter { $0.group == g }.map { Row(id: $0.id, what: .item($0), inside: true) } }
        }
        return out
    }
    private func entry(_ i: Item, inside: Bool) -> some View {
        Button { tones.tick(); model.close(i.id) } label: {
            HStack(spacing: 16) {
                if let n = i.icon { if Tones.has(n) { Symbol(n, 24) } else { Text(verbatim: n).frame(width: 24) } }
                Text(verbatim: i.title).font(tones.font(16, 520)).multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
                if i.picked == true { Symbol("check", 22).foregroundStyle(tones["p"]) }
            }.padding(.leading, inside ? 40 : 20).padding(.trailing, 20).frame(minHeight: 50).foregroundStyle(tones[i.bad == true ? "e" : "on"]).contentShape(Rectangle())
        }.buttonStyle(Press()).disabled(i.faded == true).opacity(i.faded == true ? 0.45 : 1)
    }
    private func fold(_ name: String, _ icon: String?) -> some View {
        Button { tones.tick(); open = open == name ? "" : name } label: {
            HStack(spacing: 16) { Symbol(icon ?? "more_horiz", 24); Text(verbatim: name).font(tones.font(16, 520)).frame(maxWidth: .infinity, alignment: .leading); Symbol("expand_more", 22).rotationEffect(.degrees(open == name ? 180 : 0)).foregroundStyle(tones["on2"]) }
                .padding(.horizontal, 20).frame(minHeight: 50).foregroundStyle(tones["on"]).contentShape(Rectangle())
        }.buttonStyle(Press()).accessibilityValue(open == name ? "-" : "+")
    }
}
