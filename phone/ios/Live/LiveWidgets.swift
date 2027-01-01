import AppIntents
import SwiftUI
import WidgetKit

/// Each iOS gets what it can draw. A bundle cannot choose between two widgets, so there is one bundle for each.
@main enum LiveStart {
    static func main() {
        if #available(iOS 17.0, *) { Live17.main() } else if #available(iOS 16.2, *) { Live162.main() } else { Live16.main() }
    }
}
@available(iOS 17.0, *) struct Live17: WidgetBundle { var body: some Widget { CodexWidget(); LiveCard() } }
@available(iOS 16.2, *) struct Live162: WidgetBundle { var body: some Widget { CodexWidgetBefore(); LiveCard() } }
struct Live16: WidgetBundle { var body: some Widget { CodexWidgetBefore() } }

// MARK: Codex resets

/// A time of one's own, as Codex showed it. The widget asks for it itself, because it cannot look into the app.
struct OwnTime { var name: String; var ends: Date }
struct CodexEntry: TimelineEntry { var date: Date; var book: LiveResets.Book; var mine: OwnTime?
    /// The person's own, as long as it is still to come.
    var own: OwnTime? { mine.flatMap { $0.ends > date ? $0 : nil } }
}
/// A widget refreshes while the phone sleeps and needs nobody to send it anything, so a reset that is days away fits here
/// better than on a live activity, which the system ends after eight hours. Whoever adds it wants the source to be read: the
/// text beside it says which one.
enum CodexTimes {
    static func line(_ mine: OwnTime?) async -> Timeline<CodexEntry> {
        let b = await LiveResets.now(read: true), now = Date()
        // One picture for each half hour, so that "2 d 4 h" stays true, and one right after the time has come.
        var at = (0..<16).map { now.addingTimeInterval(Double($0) * 1800) }
        if let e = mine?.ends, e > now, e < at.last! { at.append(e.addingTimeInterval(1)) }
        return Timeline(entries: at.sorted().map { CodexEntry(date: $0, book: b, mine: mine) }, policy: .after(now.addingTimeInterval(2700)))
    }
}
struct CodexTimesBefore: TimelineProvider {
    func placeholder(in _: Context) -> CodexEntry { CodexEntry(date: Date(), book: .init()) }
    func getSnapshot(in _: Context, completion: @escaping (CodexEntry) -> Void) { completion(CodexEntry(date: Date(), book: LiveResets.book)) }
    func getTimeline(in _: Context, completion: @escaping (Timeline<CodexEntry>) -> Void) { Task { completion(await CodexTimes.line(nil)) } }
}
@available(iOS 17.0, *)
struct CodexChoice: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Codex resets"
    static var description = IntentDescription("The community's estimate from codex-reset.com, and a time of your own.")
    @Parameter(title: "My own reset") var mine: Date?
}
@available(iOS 17.0, *)
struct CodexTimesNow: AppIntentTimelineProvider {
    private func own(_ c: CodexChoice) -> OwnTime? { c.mine.map { OwnTime(name: LiveShelf.now.say("mine"), ends: $0) } }
    func placeholder(in _: Context) -> CodexEntry { CodexEntry(date: Date(), book: .init()) }
    func snapshot(for c: CodexChoice, in _: Context) async -> CodexEntry { CodexEntry(date: Date(), book: LiveResets.book, mine: own(c)) }
    func timeline(for c: CodexChoice, in _: Context) async -> Timeline<CodexEntry> { await CodexTimes.line(own(c)) }
}
private let sizes: [WidgetFamily] = [.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular, .accessoryInline]
@available(iOS 17.0, *)
struct CodexWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "CodexResets", intent: CodexChoice.self, provider: CodexTimesNow()) { CodexFace(e: $0).widgetURL(URL(string: "material-storage://go/resets")) }
            .configurationDisplayName(LiveShelf.now.say("codex")).description(LiveShelf.now.say("about")).supportedFamilies(sizes)
    }
}
struct CodexWidgetBefore: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "CodexResets", provider: CodexTimesBefore()) { CodexFace(e: $0).widgetURL(URL(string: "material-storage://go/resets")) }
            .configurationDisplayName(LiveShelf.now.say("codex")).description(LiveShelf.now.say("about")).supportedFamilies(sizes)
    }
}
private struct CodexFace: View {
    @Environment(\.widgetFamily) private var family
    let e: CodexEntry
    private let s = LiveShelf()
    /// "2 d 4 h", or a clock that runs by itself in the last hours.
    @ViewBuilder private func until(_ d: Date, _ size: CGFloat) -> some View {
        let left = d.timeIntervalSince(e.date)
        if left < 28_800, e.date < d { Text(timerInterval: e.date...d, countsDown: true).font(Ink.face(size, 690, wide: 112)).monospacedDigit() }
        else { Text(Self.span.string(from: left) ?? "").font(Ink.face(size, 690, wide: 112)) }
    }
    private static let span: DateComponentsFormatter = { let f = DateComponentsFormatter(); f.allowedUnits = [.day, .hour, .minute]; f.maximumUnitCount = 2; f.unitsStyle = .abbreviated; return f }()
    private var chance: LiveResets.Chance? { e.book.fresh.flatMap { _ in e.date.timeIntervalSince(e.book.chanceRead ?? .distantPast) < 86_400 ? e.book.chance : nil } }
    /// Always with the time it was read, and plainly called old once it is.
    private var readAt: String { guard let r = e.book.readAt else { return s.say("none") }; let t = ["t": LiveResets.time(r)]; return e.date.timeIntervalSince(r) > 7200 ? s.say("old", t) : s.say("chance", t) }

    var body: some View {
        switch family {
        case .accessoryInline: if let o = e.own { Text("\(o.name) \(Self.span.string(from: o.ends.timeIntervalSince(e.date)) ?? "")") } else { Text("\(s.say("codex")): \(chance.map { "\($0.in24)%" } ?? "–")") }
        case .accessoryCircular:
            Gauge(value: e.own.map { 1 - min(1, $0.ends.timeIntervalSince(e.date) / 604_800) } ?? Double(chance?.in24 ?? 0) / 100) { Text("Codex") } currentValueLabel: { Text(e.own.map { Self.span.string(from: $0.ends.timeIntervalSince(e.date))?.split(separator: " ").first.map(String.init) ?? "" } ?? chance.map { "\($0.in24)%" } ?? "–") }
                .gaugeStyle(.accessoryCircular).widgetGround(.clear, lock: true)
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Text(e.own?.name ?? s.say("estimate")).font(.headline).lineLimit(1)
                if let o = e.own { until(o.ends, 21); Text(LiveResets.time(o.ends)).font(.caption2).lineLimit(1) } else { Text(chance.map { "\($0.in24)%" } ?? s.say("none")).font(.title3.bold()); Text(readAt).font(.caption2).lineLimit(1).minimumScaleFactor(0.7) }
            }.frame(maxWidth: .infinity, alignment: .leading).widgetGround(.clear, lock: true)
        case .systemMedium:
            HStack(spacing: 18) { own.frame(maxWidth: .infinity, alignment: .leading); guess.frame(maxWidth: .infinity, alignment: .leading) }.foregroundStyle(Ink.on).widgetGround(Ink.card)
        default:
            (e.own == nil ? AnyView(guess) : AnyView(own)).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading).foregroundStyle(Ink.on).widgetGround(Ink.card)
        }
    }
    private func head(_ t: String) -> some View { HStack(spacing: 8) { Mark(icon: "timelapse", size: 28); Text(t).font(Ink.face(14, 590)).lineLimit(2).minimumScaleFactor(0.8) } }
    @ViewBuilder private var own: some View {
        VStack(alignment: .leading, spacing: 5) {
            if let o = e.own {
                head(o.name); Spacer(minLength: 0); until(o.ends, 33).lineLimit(1).minimumScaleFactor(0.6)
                Text(LiveResets.time(o.ends)).font(Ink.face(12.5)).foregroundStyle(Ink.on2).lineLimit(2); Wave(share: 1 - min(1, max(0, o.ends.timeIntervalSince(e.date) / 604_800)), colour: Ink.amber, height: 10)
            } else { head(s.say("codex")); Spacer(minLength: 0); Text(e.mine != nil ? s.say("full") : e.book.last.map { s.say("last", ["t": LiveResets.time($0)]) } ?? s.say("none")).font(Ink.face(17, 600)).lineLimit(4) }
        }
    }
    private var guess: some View {
        VStack(alignment: .leading, spacing: 5) {
            head(s.say("estimate")); Spacer(minLength: 0)
            if let c = chance { Text("\(c.in24)%").font(Ink.face(33, 690, wide: 112)) }
            Text(readAt).font(Ink.face(12.5)).foregroundStyle(Ink.on2).lineLimit(3).minimumScaleFactor(0.8)
            if let c = chance { Wave(share: Double(c.in24) / 100, colour: Ink.amber, height: 10) }
            Text("codex-reset.com").font(Ink.face(10.5)).foregroundStyle(Ink.grey)
        }
    }
}
