import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

/// Files on their way, an open link or the time until a reset, on the lock screen and in the Dynamic Island.
@available(iOS 16.2, *)
struct LiveCard: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: LiveAttributes.self) { c in
            Card(id: c.attributes.id, s: c.state, old: c.isStale).activityBackgroundTint(Ink.ground.opacity(0.9)).activitySystemActionForegroundColor(Ink.on).widgetURL(page(c.attributes.route))
        } dynamicIsland: { c in
            let s = c.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { Mark(icon: s.icon, size: 46).padding(.leading, 4) }
                DynamicIslandExpandedRegion(.trailing) { Figure(s: s, size: 28, old: c.isStale).padding(.trailing, 4).frame(maxHeight: .infinity) }
                DynamicIslandExpandedRegion(.center) { Words(s: s, old: c.isStale).frame(maxWidth: .infinity, alignment: .leading) }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 11) {
                        Filling(s: s)
                        if let n = s.note { HStack { Text(n).font(Ink.face(14)).foregroundStyle(Ink.on2); Spacer(); Text(s.noteFigure ?? "").font(Ink.face(15, 680)).foregroundStyle(Ink.amber) } }
                        if #available(iOS 17.0, *), let p = s.press { Button(intent: LivePress(id: c.attributes.id, press: p.id)) { Label { Text(p.title).font(Ink.face(15, 580)) } icon: { Ink.symbol(p.icon, 21) }.frame(maxWidth: .infinity, minHeight: 42) }.buttonStyle(.plain).foregroundStyle(Ink.onButton).background(Ink.button, in: Capsule()) }
                    }.padding(.top, 6)
                }
            } compactLeading: { Ink.symbol(s.icon, 22).foregroundStyle(Ink.line(s.mood)).padding(.leading, 2)
            } compactTrailing: { Small(s: s, old: c.isStale)
            } minimal: { Ring(s: s) }
            .keylineTint(Ink.line(s.mood)).widgetURL(page(c.attributes.route))
        }
    }
    private func page(_ route: String) -> URL? { URL(string: "material-storage://go/\(route)") }
}

@available(iOS 16.2, *)
private struct Card: View {
    let id: String, s: LiveAttributes.ContentState, old: Bool
    var body: some View {
        VStack(spacing: 12) {
            HStack(spacing: 12) {
                Mark(icon: s.icon); Words(s: s, old: old).frame(maxWidth: .infinity, alignment: .leading).layoutPriority(1); Figure(s: s, size: 27, old: old)
                if #available(iOS 17.0, *), let p = s.press { Button(intent: LivePress(id: id, press: p.id)) { Ink.symbol(p.icon, 25).frame(width: 44, height: 44) }.buttonStyle(.plain).foregroundStyle(Ink.onButton).background(Ink.button, in: Circle()).accessibilityLabel(p.title) }
            }
            Filling(s: s)
        }.padding(.horizontal, 16).padding(.top, 15).padding(.bottom, 17)
    }
}
@available(iOS 16.2, *)
private struct Words: View {
    let s: LiveAttributes.ContentState, old: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(s.title).font(Ink.face(16.5, 620)).foregroundStyle(Ink.on).lineLimit(2).fixedSize(horizontal: false, vertical: true)
            Text(old ? s.old : s.sub).font(Ink.face(13.5)).foregroundStyle(old ? Ink.cream : Ink.words(s.mood)).lineLimit(2).minimumScaleFactor(0.85)
        }.accessibilityElement(children: .combine)
    }
}
@available(iOS 16.2, *)
private extension LiveAttributes.ContentState {
    /// The time it counts to, as long as that is still to come.
    var span: ClosedRange<Date>? { ends.flatMap { e in let f = min(from ?? Date(), e); return e > Date() ? f...e : nil } }
}
@available(iOS 16.2, *)
private struct Figure: View {
    let s: LiveAttributes.ContentState, size: CGFloat, old: Bool
    var body: some View {
        if let r = s.span { Text(timerInterval: r, countsDown: true).font(Ink.face(size, 680, wide: 110)).monospacedDigit().foregroundStyle(Ink.on).multilineTextAlignment(.trailing).lineLimit(1).minimumScaleFactor(0.7).frame(width: size * 4.2, alignment: .trailing) }
        else if let f = s.figure { Text(f).font(Ink.face(size, 680, wide: 110)).monospacedDigit().foregroundStyle(old ? Ink.grey : Ink.on).lineLimit(1).fixedSize() }
    }
}
/// A countdown fills by itself; everything else stands at what the app said last.
@available(iOS 16.2, *)
private struct Filling: View {
    let s: LiveAttributes.ContentState
    var body: some View {
        if let r = s.span { ProgressView(timerInterval: r, countsDown: true) { EmptyView() } currentValueLabel: { EmptyView() }.progressViewStyle(.linear).tint(Ink.line(s.mood)).scaleEffect(y: 1.5) }
        else if let p = s.share { Wave(share: p, colour: Ink.line(s.mood)) }
    }
}
@available(iOS 16.2, *)
private struct Small: View {
    let s: LiveAttributes.ContentState, old: Bool
    var body: some View {
        if let r = s.span { Text(timerInterval: r, countsDown: true, showsHours: true).font(Ink.face(14.5, 640)).monospacedDigit().foregroundStyle(Ink.on).multilineTextAlignment(.trailing).frame(maxWidth: 58) }
        else if s.share != nil { Ring(s: s).padding(.trailing, 2) }
        else { Ink.symbol(["trouble": "error", "done": "check", "paused": "pause"][s.mood] ?? "more_horiz", 20).foregroundStyle(Ink.line(s.mood)) }
    }
}
@available(iOS 16.2, *)
private struct Ring: View {
    let s: LiveAttributes.ContentState
    var body: some View {
        if let p = s.share {
            ZStack { Circle().stroke(Color.white.opacity(0.2), lineWidth: 3.6); Circle().trim(from: 0, to: min(1, max(0.03, p))).stroke(Ink.line(s.mood), style: StrokeStyle(lineWidth: 3.6, lineCap: .round)).rotationEffect(.degrees(-90)) }.padding(2).frame(width: 24, height: 24)
        } else { Ink.symbol(s.icon, 20).foregroundStyle(Ink.line(s.mood)) }
    }
}
