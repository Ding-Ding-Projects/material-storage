import SwiftUI

/// Where a line stands among its neighbours: the outer corners are round, the inner ones nearly straight.
struct Place: Equatable { var first = true, last = true }

struct Slab: Shape {
    let place: Place; var outer: CGFloat = 26, inner: CGFloat = 8
    func path(in r: CGRect) -> Path {
        let t = Tones.shared.plain ? 0 : place.first ? outer : inner, b = Tones.shared.plain ? 0 : place.last ? outer : inner
        return Path { p in
            p.move(to: CGPoint(x: r.minX + t, y: r.minY))
            p.addLine(to: CGPoint(x: r.maxX - t, y: r.minY)); p.addArc(tangent1End: CGPoint(x: r.maxX, y: r.minY), tangent2End: CGPoint(x: r.maxX, y: r.maxY), radius: t)
            p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - b)); p.addArc(tangent1End: CGPoint(x: r.maxX, y: r.maxY), tangent2End: CGPoint(x: r.minX, y: r.maxY), radius: b)
            p.addLine(to: CGPoint(x: r.minX + b, y: r.maxY)); p.addArc(tangent1End: CGPoint(x: r.minX, y: r.maxY), tangent2End: CGPoint(x: r.minX, y: r.minY), radius: b)
            p.addLine(to: CGPoint(x: r.minX, y: r.minY + t)); p.addArc(tangent1End: CGPoint(x: r.minX, y: r.minY), tangent2End: CGPoint(x: r.maxX, y: r.minY), radius: t)
        }
    }
}

/// Where a file is, beside its size. A part of a circle while it goes up.
struct Dot: View {
    @ObservedObject private var tones = Tones.shared
    let state: String; let label: String?; let share: Double?
    var size: CGFloat = 16
    static let green = Color(red: 0.1, green: 0.56, blue: 0.27), gold = Color(red: 1, green: 0.8, blue: 0.28), amber = Color(red: 0.95, green: 0.61, blue: 0.07), red = Color(red: 0.84, green: 0.19, blue: 0.17), grey = Color(red: 0.45, green: 0.48, blue: 0.56)
    var body: some View {
        Group {
            if state == "go" {
                HStack(spacing: 4) {
                    Ring(share: share ?? 0, width: 2.6).frame(width: size - 1, height: size - 1)
                    if let share { Text(verbatim: "\(Int(share * 100))%").font(tones.font(13, 560)).monospacedDigit() }
                }.foregroundStyle(tones["p"])
            } else {
                // A dot of colour, with a sign in it for whoever cannot tell the colours apart.
                let look: (String?, Color) = ["done": ("check", Self.green), "here": (nil, Self.amber), "bad": ("close", Self.red), "wait": ("more_horiz", Self.grey)][state] ?? (nil, Self.grey)
                Circle().fill(look.1).frame(width: look.0 == nil ? size - 5 : size - 1, height: look.0 == nil ? size - 5 : size - 1).overlay { if let s = look.0 { Symbol(s, size - 4).foregroundStyle(.white) } }.frame(width: size, height: size)
            }
        }
        .accessibilityElement(children: .ignore).accessibilityLabel(label ?? "")
    }
}

struct Ring: View {
    @ObservedObject private var tones = Tones.shared
    let share: Double; var width: CGFloat = 3
    var body: some View {
        ZStack {
            Circle().stroke(tones["s4"], lineWidth: width)
            Circle().trim(from: 0, to: max(0.03, min(1, share))).stroke(tones["p"], style: StrokeStyle(lineWidth: width, lineCap: .round)).rotationEffect(.degrees(-90)).animation(Move.quick, value: share)
        }.padding(width / 2)
    }
}

/// How far some work is: a wave for what is done, a straight line for the rest.
struct Wave: View {
    @ObservedObject private var tones = Tones.shared
    let share: Double?
    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: tones.still || tones.plain)) { at in
            Canvas { c, s in
                let w = s.width * CGFloat(max(0.02, min(1, share ?? 0.35))), mid = s.height / 2, line = StrokeStyle(lineWidth: 4, lineCap: .round)
                let run = CGFloat(at.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1.6) / 1.6) * 36
                var p = Path(), x: CGFloat = 2
                p.move(to: CGPoint(x: x, y: mid + sin((x - run) / 36 * 2 * .pi) * 3))
                while x < w - 2 { x += 2; p.addLine(to: CGPoint(x: x, y: mid + (tones.plain ? 0 : sin((x - run) / 36 * 2 * .pi) * 3))) }
                c.stroke(p, with: .color(tones["p"]), style: line)
                if share != nil, w + 8 < s.width - 2 { var q = Path(); q.move(to: CGPoint(x: w + 8, y: mid)); q.addLine(to: CGPoint(x: s.width - 2, y: mid)); c.stroke(q, with: .color(tones["s4"]), style: line) }
            }
        }.frame(height: 12).accessibilityElement().accessibilityValue(share.map { "\(Int($0 * 100))%" } ?? "")
    }
}

struct After: View {
    @ObservedObject private var tones = Tones.shared
    let item: Item; let press: (String) -> Void
    var body: some View {
        switch item.after {
        case nil: EmptyView()
        case "next": Symbol("chevron_right", 22).foregroundStyle(tones["on2"])
        case "check": Symbol("check", 22).foregroundStyle(tones["p"])
        case "on", "off":
            Toggle("", isOn: Binding(get: { item.after == "on" }, set: { _ in Tones.shared.tick(); press("switch") })).labelsHidden().tint(tones["p"]).accessibilityLabel(item.title)
        case "more": round("more_vert", "more")
        case let other?: round(other, "after")
        }
    }
    private func round(_ icon: String, _ what: String) -> some View {
        Button { press(what) } label: { Symbol(icon, 24, fill: what == "after").frame(width: 46, height: 48) }.buttonStyle(Press()).foregroundStyle(tones[what == "after" ? "on" : "on2"]).accessibilityLabel(item.afterLabel ?? item.title)
    }
}

/// A file in a list.
struct FileRow: View {
    @ObservedObject private var tones = Tones.shared
    let item: Item; let place: Place; let picking: Bool; let raised: String; let press: (String) -> Void
    var body: some View {
        let on = item.picked == true
        HStack(spacing: 14) {
            if picking {
                ZStack { if on { Circle().fill(tones["p"]); Symbol("check", 18).foregroundStyle(tones["onp"]) } else { Circle().strokeBorder(tones["ln2"], lineWidth: 2) } }
                    .frame(width: 26, height: 26).transition(.move(edge: .leading).combined(with: .opacity))
            }
            Thumb(key: item.thumb, icon: item.icon ?? "draft", tone: item.tone)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: item.title).font(tones.font(16, 540)).lineLimit(1).truncationMode(.middle)
                HStack(spacing: 6) {
                    if let s = item.sub { Text(verbatim: s).font(tones.font(13.5)).foregroundStyle(tones[on ? "onpc" : "on2"]).lineLimit(1) }
                    if let d = item.dot { Dot(state: d, label: item.dotLabel, share: item.share) }
                    if item.star == true { Symbol("star", 16, fill: true).foregroundStyle(tones["t"]) }
                }
            }.frame(maxWidth: .infinity, alignment: .leading)
            if !picking { After(item: item, press: press) }
        }
        .padding(.leading, 12).padding(.trailing, picking ? 14 : 4).frame(minHeight: 68)
        .foregroundStyle(tones[on ? "onpc" : "on"])
        .background(Slab(place: place).fill(tones[on ? "pc" : raised]))
        .opacity(item.faded == true ? 0.5 : 1)
        .accessibilityElement(children: .combine).accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
        .animation(Move.quick, value: picking).animation(Move.quick, value: on)
    }
}

/// A file with a large picture.
struct FileTile: View {
    @ObservedObject private var tones = Tones.shared
    let item: Item; let picking: Bool; let press: (String) -> Void
    var body: some View {
        let on = item.picked == true
        VStack(spacing: 0) {
            Thumb(key: item.thumb, icon: item.icon ?? "draft", tone: item.tone, fills: true).aspectRatio(1.25, contentMode: .fit)
                .overlay(alignment: .topLeading) { if picking { Mark(on: on).padding(10) } }
            HStack(spacing: 4) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: item.title).font(tones.font(14.5, 540)).lineLimit(1).truncationMode(.middle)
                    HStack(spacing: 5) {
                        if let s = item.sub { Text(verbatim: s).font(tones.font(12.5)).foregroundStyle(tones[on ? "onpc" : "on2"]).lineLimit(1) }
                        if let d = item.dot { Dot(state: d, label: item.dotLabel, share: item.share, size: 14) }
                        if item.star == true { Symbol("star", 14, fill: true).foregroundStyle(tones["t"]) }
                    }
                }.frame(maxWidth: .infinity, alignment: .leading)
                if !picking { After(item: item, press: press).frame(width: 36) }
            }.padding(.leading, 12).padding(.trailing, 2).frame(minHeight: 56)
        }
        .foregroundStyle(tones[on ? "onpc" : "on"]).background(tones[on ? "pc" : "s2"])
        .clipShape(RoundedRectangle(cornerRadius: tones.plain ? 4 : 22, style: .continuous))
        .accessibilityElement(children: .combine).accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
    }
}

struct Mark: View {
    @ObservedObject private var tones = Tones.shared
    let on: Bool
    var body: some View {
        ZStack { if on { Circle().fill(tones["p"]); Symbol("check", 18).foregroundStyle(tones["onp"]) } else { Circle().fill(.black.opacity(0.28)); Circle().strokeBorder(.white, lineWidth: 2) } }.frame(width: 26, height: 26)
    }
}

struct Photo: View {
    @ObservedObject private var tones = Tones.shared
    let item: Item; let picking: Bool
    var body: some View {
        let on = item.picked == true
        Thumb(key: item.thumb, icon: item.icon ?? "image", tone: item.tone, fills: true)
            .clipShape(RoundedRectangle(cornerRadius: on ? 18 : 5, style: .continuous)).padding(on ? 9 : 0)
            .background(tones[on ? "pc" : "bg"])
            .overlay(alignment: .topLeading) { if picking { Mark(on: on).padding(7) } }
            .overlay(alignment: .topTrailing) { if item.star == true { Symbol("star", 18, fill: true).foregroundStyle(Dot.gold).shadow(radius: 2).padding(6) } }
            .overlay(alignment: .bottomTrailing) { HStack(spacing: 4) { if let b = item.badge { Symbol(b, 20, fill: true).foregroundStyle(.white).shadow(color: .black.opacity(0.6), radius: 3) }; if let d = item.dot, d != "done" { Dot(state: d, label: item.dotLabel, share: nil, size: 15).padding(3).background(.black.opacity(0.45), in: Capsule()) } }.padding(6) }
            .clipShape(RoundedRectangle(cornerRadius: tones.plain ? 0 : 6, style: .continuous))
            .accessibilityElement().accessibilityLabel(item.title).accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
            .animation(Move.quick, value: on).animation(Move.quick, value: picking)
    }
}

struct FolderTile: View {
    @ObservedObject private var tones = Tones.shared
    let item: Item; let picking: Bool
    var body: some View {
        let on = item.picked == true
        HStack(spacing: 12) {
            if picking { Mark(on: on) }
            Toned(tone: item.tone) { on, _ in Symbol(item.icon ?? "folder", 30, fill: true).foregroundStyle(item.tone == "folder" ? tones["p"] : on) }
            VStack(alignment: .leading, spacing: 1) {
                Text(verbatim: item.title).font(tones.font(15, 550)).lineLimit(1)
                HStack(spacing: 5) {
                    if let s = item.sub { Text(verbatim: s).font(tones.font(13)).foregroundStyle(tones[on ? "onpc" : "on2"]).lineLimit(1) }
                    if let d = item.dot, d != "done" { Dot(state: d, label: item.dotLabel, share: nil, size: 14) }
                    if item.star == true { Symbol("star", 14, fill: true).foregroundStyle(tones["t"]) }
                }
            }.frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, 14).frame(minHeight: 72).foregroundStyle(tones[on ? "onpc" : "on"])
        .background(tones[on ? "pc" : "s1"], in: RoundedRectangle(cornerRadius: tones.plain ? 4 : 22, style: .continuous))
        .accessibilityElement(children: .combine).accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
    }
}

/// A line that leads somewhere or does something.
struct Line: View {
    @ObservedObject private var tones = Tones.shared
    let item: Item; let place: Place; let raised: String; let press: (String) -> Void
    var body: some View {
        let k = tones.kind(item.bad == true ? "ec" : item.tone)
        HStack(spacing: 14) {
            if let i = item.icon {
                Group { if Tones.has(i) { Symbol(i, 23, fill: true) } else { Text(verbatim: i).font(.system(size: 21)) } }
                    .frame(width: 42, height: 42).foregroundStyle(k.on).background(k.under, in: RoundedRectangle(cornerRadius: tones.plain ? 8 : 15, style: .continuous))
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: item.title).font(tones.font(16, 540)).fixedSize(horizontal: false, vertical: true)
                if let s = item.sub { Text(verbatim: s).font(tones.font(13.5)).foregroundStyle(tones["on2"]).fixedSize(horizontal: false, vertical: true) }
                if let s = item.share { Wave(share: s).padding(.top, 4) }
            }.frame(maxWidth: .infinity, alignment: .leading)
            if let b = item.badge { Text(verbatim: b).font(tones.font(13, 620)).padding(.horizontal, 9).frame(minWidth: 26, minHeight: 26).foregroundStyle(tones["onec"]).background(tones["ec"], in: Capsule()) }
            After(item: item, press: press)
        }
        .padding(.leading, 12).padding(.trailing, ["more", nil].contains(item.after) || !["next", "check", "on", "off"].contains(item.after ?? "") ? 6 : 16).padding(.vertical, 10).frame(minHeight: 64)
        .foregroundStyle(tones["on"]).background(Slab(place: place).fill(tones[raised]))
        .opacity(item.faded == true ? 0.5 : 1)
        .accessibilityElement(children: .combine).accessibilityAddTraits(.isButton)
    }
}

/// A large, coloured way to something.
struct BigTile: View {
    @ObservedObject private var tones = Tones.shared
    let item: Item
    var body: some View {
        let k = tones.kind(item.tone)
        VStack(alignment: item.big == true ? .leading : .center, spacing: 8) {
            if let i = item.icon { Group { if Tones.has(i) { Symbol(i, 30, fill: true) } else { Text(verbatim: i).font(.system(size: 28)) } } }
            if item.big == true { Spacer(minLength: 2) }
            // A name that is only a picture is as large as the signs beside it.
            Text(verbatim: item.title).font(item.icon == nil && item.title.count == 1 ? .system(size: 38) : tones.font(15, 590)).multilineTextAlignment(item.big == true ? .leading : .center).lineLimit(2).minimumScaleFactor(0.8)
            if let s = item.sub { Text(verbatim: s).font(tones.font(13)).opacity(0.85).lineLimit(3).multilineTextAlignment(item.big == true ? .leading : .center) }
        }
        .padding(item.big == true ? 16 : 10).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: item.big == true ? .topLeading : .center)
        .foregroundStyle(k.on).background(k.under, in: RoundedRectangle(cornerRadius: tones.plain ? 6 : 26, style: .continuous))
        .accessibilityElement(children: .combine).accessibilityAddTraits(.isButton)
    }
}

/// Work that goes on, or how the copies stand.
struct Card: View {
    @ObservedObject private var tones = Tones.shared
    let item: Item; let raised: String; let press: (String) -> Void
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                if let i = item.icon, item.share == nil { let k = tones.kind(item.tone); Symbol(i, 25, fill: true).frame(width: 46, height: 46).foregroundStyle(k.on).background(k.under, in: Circle()) }
                VStack(alignment: .leading, spacing: 3) {
                    Text(verbatim: item.title).font(tones.font(17, 610)).fixedSize(horizontal: false, vertical: true)
                    if let s = item.sub { Text(verbatim: s).font(tones.font(13.5)).foregroundStyle(tones["on2"]).fixedSize(horizontal: false, vertical: true) }
                }.frame(maxWidth: .infinity, alignment: .leading)
                ForEach(item.buttons ?? [], id: \.id) { b in
                    Button { press(b.id) } label: { Symbol(b.icon ?? "pause", 24, fill: true).frame(width: 46, height: 46).background(tones["sc"], in: Circle()) }.buttonStyle(Press()).foregroundStyle(tones["onsc"]).accessibilityLabel(b.title)
                }
                if item.after == "next" { Symbol("chevron_right", 22).foregroundStyle(tones["on2"]) }
            }
            if let s = item.share { Wave(share: s) }
        }
        .padding(16).foregroundStyle(tones["on"]).background(tones[raised], in: RoundedRectangle(cornerRadius: tones.plain ? 6 : 26, style: .continuous))
        .accessibilityElement(children: .contain)
    }
}

struct Chip: View {
    @ObservedObject private var tones = Tones.shared
    let item: Item
    var body: some View {
        let on = item.picked == true
        HStack(spacing: 7) {
            if let i = item.icon { Symbol(i, 19, fill: on) }
            Text(verbatim: item.title).font(tones.font(14.5, 550)).lineLimit(1)
            if item.after == "more" { Symbol("expand_more", 19) }
        }
        .padding(.horizontal, 15).frame(height: 40).foregroundStyle(tones[on ? "onsc" : "on"])
        .background(tones[on ? "sc" : "s2"], in: RoundedRectangle(cornerRadius: tones.plain ? 4 : on ? 20 : 13, style: .continuous))
        .padding(.vertical, 2).contentShape(Rectangle())
        .accessibilityElement(children: .combine).accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
    }
}

/// A full button, such as the one that says yes in a sheet.
struct Wide: View {
    @ObservedObject private var tones = Tones.shared
    let item: Item
    var body: some View {
        let k = tones.kind(item.bad == true ? "ec" : item.tone ?? "p")
        HStack(spacing: 10) { if let i = item.icon { Symbol(i, 23, fill: true) }; Text(verbatim: item.title).font(tones.font(16, 600)).multilineTextAlignment(.center) }
            .padding(.horizontal, 20).frame(maxWidth: .infinity, minHeight: 54).foregroundStyle(k.on).background(k.under, in: RoundedRectangle(cornerRadius: tones.plain ? 8 : 27, style: .continuous))
            .accessibilityElement(children: .combine).accessibilityAddTraits(.isButton)
    }
}

struct Nothing: View {
    @ObservedObject private var tones = Tones.shared
    let item: Item; let press: (String) -> Void
    var body: some View {
        let k = tones.kind(item.tone)
        VStack(spacing: 14) {
            if let i = item.icon { Symbol(i, 42, fill: true).frame(width: 92, height: 92).foregroundStyle(k.on).background(k.under, in: RoundedRectangle(cornerRadius: tones.plain ? 8 : 34, style: .continuous)) }
            else { ProgressView().controlSize(.large).tint(tones["p"]) }
            Text(verbatim: item.title).font(tones.font(20, 620, wide: true)).multilineTextAlignment(.center)
            if let s = item.sub { Text(verbatim: s).font(tones.font(15)).foregroundStyle(tones["on2"]).multilineTextAlignment(.center) }
            ForEach(item.buttons ?? [], id: \.id) { b in Button { press(b.id) } label: { Wide(item: b).fixedSize() }.buttonStyle(Press()) }
        }.padding(.horizontal, 24).padding(.vertical, 44).frame(maxWidth: .infinity).foregroundStyle(tones["on"])
    }
}
