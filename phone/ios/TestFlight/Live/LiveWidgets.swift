import SwiftUI
import WidgetKit

@main
struct LiveBundle: WidgetBundle {
    var body: some Widget {
        CodexWidget()
        FilesWidget()
        if #available(iOS 16.2, *) { LiveCard() }
    }
}

// MARK: Codex resets

struct CodexEntry: TimelineEntry { var date: Date; var shelf: LiveShelf; var book: LiveResets.Book
    /// The time of the person's own that comes next.
    var own: LiveShelf.Own? { shelf.own.filter { $0.ends > date }.min { $0.ends < $1.ends } }
}
/// A widget refreshes while the phone sleeps and needs nobody to send it anything, so a reset that is days away fits here
/// better than on a live activity, which the system ends after eight hours.
struct CodexTimes: TimelineProvider {
    func placeholder(in _: Context) -> CodexEntry { CodexEntry(date: Date(), shelf: LiveShelf(), book: .init()) }
    func getSnapshot(in _: Context, completion: @escaping (CodexEntry) -> Void) { completion(CodexEntry(date: Date(), shelf: .now, book: LiveResets.book)) }
    func getTimeline(in _: Context, completion: @escaping (Timeline<CodexEntry>) -> Void) {
        Task {
            let s = LiveShelf.now, b = await LiveResets.now(read: s.read), now = Date()
            // One picture for each half hour, so that "2 d 4 h" stays true, and one right after each time has come.
            var at = (0..<16).map { now.addingTimeInterval(Double($0) * 1800) }
            at += s.own.map { $0.ends.addingTimeInterval(1) }.filter { $0 > now && $0 < at.last! }
            completion(Timeline(entries: at.sorted().map { CodexEntry(date: $0, shelf: s, book: b) }, policy: .after(now.addingTimeInterval(s.read ? 2700 : 14_400))))
        }
    }
}
struct CodexWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "CodexResets", provider: CodexTimes()) { CodexFace(e: $0).widgetURL(URL(string: "material-storage://go/resets")) }
            .configurationDisplayName(LiveShelf.now.say("codex")).description(LiveShelf.now.say("about"))
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular, .accessoryInline])
    }
}
private struct CodexFace: View {
    @Environment(\.widgetFamily) private var family
    let e: CodexEntry
    private var s: LiveShelf { e.shelf }
    /// "2 d 4 h", or a clock that runs by itself in the last hours.
    @ViewBuilder private func until(_ d: Date, _ size: CGFloat) -> some View {
        let left = d.timeIntervalSince(e.date)
        if left < 28_800, e.date < d { Text(timerInterval: e.date...d, countsDown: true).font(Ink.face(size, 690, wide: 112)).monospacedDigit() }
        else { Text(Self.span.string(from: left) ?? "").font(Ink.face(size, 690, wide: 112)) }
    }
    private static let span: DateComponentsFormatter = { let f = DateComponentsFormatter(); f.allowedUnits = [.day, .hour, .minute]; f.maximumUnitCount = 2; f.unitsStyle = .abbreviated; return f }()
    private var chance: LiveResets.Chance? { e.book.fresh.flatMap { _ in e.date.timeIntervalSince(e.book.chanceRead ?? .distantPast) < 86_400 ? e.book.chance : nil } }
    /// Always with the time it was read, and plainly called old once it is.
    private var readAt: String { guard let r = e.book.readAt else { return s.say(s.read ? "none" : "open") }; let t = ["t": LiveResets.time(r)]; return e.date.timeIntervalSince(r) > 7200 ? s.say("old", t) : s.say("chance", t) }

    var body: some View {
        switch family {
        case .accessoryInline: if let o = e.own { Text("\(o.name) \(Self.span.string(from: o.ends.timeIntervalSince(e.date)) ?? "")") } else { Text("\(s.say("codex")): \(chance.map { "\($0.in24)%" } ?? "–")") }
        case .accessoryCircular:
            Gauge(value: e.own.map { 1 - min(1, $0.ends.timeIntervalSince(e.date) / $0.long) } ?? Double(chance?.in24 ?? 0) / 100) { Text("Codex") } currentValueLabel: { Text(e.own.map { Self.span.string(from: $0.ends.timeIntervalSince(e.date))?.split(separator: " ").first.map(String.init) ?? "" } ?? chance.map { "\($0.in24)%" } ?? "–") }
                .gaugeStyle(.accessoryCircular).widgetGround(.clear, lock: true)
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Text(e.own?.name ?? s.say("estimate")).font(.headline).lineLimit(1)
                if let o = e.own { until(o.ends, 21); Text(o.said).font(.caption2).lineLimit(1) } else { Text(chance.map { "\($0.in24)%" } ?? s.say("none")).font(.title3.bold()); Text(readAt).font(.caption2).lineLimit(1).minimumScaleFactor(0.7) }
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
                Text(o.said).font(Ink.face(12.5)).foregroundStyle(Ink.on2).lineLimit(2); Wave(share: 1 - min(1, max(0, o.ends.timeIntervalSince(e.date) / o.long)), colour: Ink.amber, height: 10)
            } else { head(s.say("codex")); Spacer(minLength: 0); Text(s.own.isEmpty ? (s.words.isEmpty ? s.say("open") : e.book.last.map { s.say("last", ["t": LiveResets.time($0)]) } ?? s.say("none")) : s.say("full")).font(Ink.face(17, 600)).lineLimit(4) }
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

// MARK: Files

struct FilesEntry: TimelineEntry { var date: Date; var shelf: LiveShelf }
struct FilesTimes: TimelineProvider {
    func placeholder(in _: Context) -> FilesEntry { FilesEntry(date: Date(), shelf: LiveShelf()) }
    func getSnapshot(in _: Context, completion: @escaping (FilesEntry) -> Void) { completion(FilesEntry(date: Date(), shelf: .now)) }
    func getTimeline(in _: Context, completion: @escaping (Timeline<FilesEntry>) -> Void) { completion(Timeline(entries: [FilesEntry(date: Date(), shelf: .now)], policy: .never)) }
}
/// How the files stand, with the time that the app last said so. It draws again when the app has something new to say.
struct FilesWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "FilesNow", provider: FilesTimes()) { FilesFace(s: $0.shelf).widgetURL(URL(string: "material-storage://go/activity")) }
            .configurationDisplayName(LiveShelf.now.say("files")).description(LiveShelf.now.say("aboutFiles")).supportedFamilies([.systemSmall])
    }
}
private struct FilesFace: View {
    let s: LiveShelf
    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 8) { Mark(icon: "cloud_upload", size: 28); Text(s.say("files")).font(Ink.face(14, 590)) }
            Spacer(minLength: 0)
            if let f = s.files {
                if let n = f.figure { Text(n).font(Ink.face(31, 690, wide: 112)).lineLimit(1).minimumScaleFactor(0.5) }
                Text(f.title).font(Ink.face(f.figure == nil ? 17 : 13, 600)).lineLimit(3).minimumScaleFactor(0.8)
                Text("\(f.sub.isEmpty ? "" : "\(f.sub), ")\(LiveResets.time(f.at))").font(Ink.face(12.5)).foregroundStyle(Ink.words(f.mood)).lineLimit(2)
                if let p = f.share { Wave(share: p, colour: Ink.line(f.mood), height: 10) }
            } else { Text(s.say("open")).font(Ink.face(16, 600)) }
        }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading).foregroundStyle(Ink.on).widgetGround(Ink.card)
    }
}
