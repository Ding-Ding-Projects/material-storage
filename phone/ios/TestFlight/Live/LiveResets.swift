import ActivityKit
import Foundation
import WidgetKit

/// Reads codex-reset.com, an independent community tracker, as desktop/src/local/resets.mjs does on a computer: two public
/// addresses, nothing about the person, and never more than once a minute. What comes back is checked field by field. The app
/// and the widgets share one memory, so together they ask no more often than one of them would.
enum LiveResets {
    static let source = "https://codex-reset.com/"
    struct Chance: Codable { var in24: Int; var in48: Int; var made: Date; var sure: String }
    struct Event: Codable { var id: String; var at: Date; var kind: String; var hinted: Bool; var words: String; var url: String }
    struct Book: Codable {
        var last: Date?
        var chance: Chance?
        var chanceRead: Date?
        var events: [Event] = []
        var eventsRead: Date?
        var told: [String]?
        var asked: Date?
        var next: Date?
        var fails = 0
        var trouble = ""
        var readAt: Date? { [chanceRead, eventsRead].compactMap { $0 }.max() }
        /// An estimate that nobody renewed for a day is none.
        var fresh: Chance? { chance.flatMap { c in Date().timeIntervalSince(chanceRead ?? .distantPast) < 86_400 && Date().timeIntervalSince(c.made) < 172_800 ? c : nil } }
        var stale: Bool { readAt.map { Date().timeIntervalSince($0) > 900 } ?? true }
    }
    private static let every: TimeInterval = 300, most = 1_500_000
    private actor Gate {
        var going: Task<Book, Never>?
        func run(_ again: Bool) async -> Book {
            if let g = going { return await g.value }
            let t = Task { await LiveResets.look(again) }; going = t
            let b = await t.value; going = nil; return b
        }
    }
    private static let gate = Gate()

    static var book: Book {
        guard let d = LiveShelf.store?.data(forKey: "resets"), let b = try? LiveShelf.decoder.decode(Book.self, from: d) else { return Book() }
        return b
    }
    private static func keep(_ b: Book) { if let d = try? LiveShelf.encoder.encode(b) { LiveShelf.store?.set(d, forKey: "resets") } }

    /// What is known. Without `read` nothing is asked.
    static func now(read: Bool, again: Bool = false) async -> Book { read ? await gate.run(again) : book }

    private static func look(_ again: Bool) async -> Book {
        var b = book; let at = Date()
        if let asked = b.asked, at.timeIntervalSince(asked) < 60, at >= asked { return b }
        if let next = b.next, at < next, !again { return b }
        b.asked = at; b.next = at.addingTimeInterval(every); keep(b)
        async let f = get("forecast"), t = get("timeline")
        let (forecast, timeline) = await (f, t); b.trouble = ""
        if case let .success(d) = forecast, let o = d as? [String: Any] {
            let p = o["probabilities"] as? [String: Any] ?? [:]
            if let a = percent(p["rounded_24h"]), let c = percent(p["rounded_48h"]), let made = past(o["updated_at"], at) {
                let sure = words(o["confidence"], 20).lowercased()
                b.chance = Chance(in24: a, in48: c, made: made, sure: sure.allSatisfy { $0.isLetter || $0 == " " || $0 == "-" } ? sure : "")
            } else { b.chance = nil }
            b.chanceRead = at
            if let l = past(o["last_reset_at"], at), l > b.last ?? .distantPast { b.last = l }
        }
        if case let .success(d) = timeline, let all = (d as? [String: Any])?["events"] as? [Any] {
            b.events = events(all, at); b.eventsRead = at
            if let r = b.events.first(where: { $0.kind == "reset" }), r.at > b.last ?? .distantPast { b.last = r.at }
        }
        for r in [forecast, timeline] { if case let .failure(e) = r { b.trouble = (e as? Wait).map { _ in "The source asks to wait a while." } ?? "The source could not be reached."; if let w = e as? Wait { b.next = max(b.next ?? at, at.addingTimeInterval(w.seconds)) } } }
        b.fails = b.trouble.isEmpty ? 0 : b.fails + 1
        if b.fails > 0 { b.next = max(b.next ?? at, at.addingTimeInterval(min(every * pow(2, Double(b.fails - 1)), 21_600))) }
        keep(b); return b
    }

    private struct Wait: Error { var seconds: TimeInterval }
    private struct Odd: Error {}
    private static func get(_ name: String) async -> Result<Any, Error> {
        do {
            var r = URLRequest(url: URL(string: "\(source)api/\(name)")!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
            r.setValue("application/json", forHTTPHeaderField: "Accept")
            let v = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
            r.setValue("material-storage/\(v) (+https://github.com/Ding-Ding-Projects/material-storage)", forHTTPHeaderField: "User-Agent")
            r.httpShouldHandleCookies = false
            let (d, a) = try await URLSession(configuration: .ephemeral).data(for: r)
            guard let h = a as? HTTPURLResponse, h.url?.host == "codex-reset.com" else { throw Odd() }
            if h.statusCode == 429 { throw Wait(seconds: min(86_400, max(60, Double(h.value(forHTTPHeaderField: "Retry-After") ?? "") ?? 600))) }
            guard h.statusCode == 200, d.count <= most else { throw Odd() }
            return .success(try JSONSerialization.jsonObject(with: d))
        } catch { return .failure(error) }
    }

    // MARK: Checking what came

    private static func percent(_ x: Any?) -> Int? { guard let n = x as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() else { return nil }; let v = n.doubleValue; return v.isFinite && v >= 0 && v <= 100 ? Int(v.rounded()) : nil }
    private static func past(_ x: Any?, _ now: Date) -> Date? {
        guard let s = x as? String else { return nil }
        let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let g = ISO8601DateFormatter(); g.formatOptions = [.withInternetDateTime]
        guard let d = f.date(from: s) ?? g.date(from: s), d.timeIntervalSince1970 > 1_735_689_600, d <= now.addingTimeInterval(300) else { return nil }
        return min(d, now)
    }
    private static func words(_ x: Any?, _ most: Int) -> String {
        guard let s = x as? String else { return "" }
        let clean = String(String.UnicodeScalarView(s.unicodeScalars.map { [.control, .format, .lineSeparator, .paragraphSeparator].contains($0.properties.generalCategory) ? " " : $0 }))
        return String(clean.split(separator: " ", omittingEmptySubsequences: true).joined(separator: " ").prefix(most))
    }
    private static func events(_ all: [Any], _ now: Date) -> [Event] {
        var out: [Event] = [], seen = Set<String>()
        for case let e as [String: Any] in all.prefix(2000) {
            let id = words(e["id"], 80); guard !id.isEmpty, !seen.contains(id), let at = past(e["announced_at"], now) else { continue }
            seen.insert(id)
            let group = words(e["group"], 40).lowercased(), said = words(e["announcement_state"], 20), sort = "\(words(e["type"], 40)) \(group) \(words(e["reset_kind"], 40))".lowercased()
            let kind = e["banked_grant"] as? Bool == true || sort.contains("bank") ? "banked" : group == "reset" ? (said == "announced" ? "reset" : "note") : ["boost", "unlock", "credits"].first { sort.contains($0) } ?? "note"
            let url = (e["url"] as? String).flatMap { URL(string: $0) }.flatMap { $0.scheme == "https" ? $0.absoluteString : nil } ?? ""
            out.append(Event(id: id, at: at, kind: kind, hinted: group == "reset" && said == "hinted", words: words(e["summary"], 180), url: url))
        }
        return Array(out.sorted { $0.at > $1.at }.prefix(30))
    }

    // MARK: For the app's page

    /// The same answer that a computer gives to the page of the meter. New events are told once.
    static func answer(read: Bool, again: Bool) async -> [String: Any] {
        var b = await now(read: read, again: again); var fresh: [Event] = []
        if b.eventsRead != nil {
            let ids = b.events.map(\.id)
            if let told = b.told { fresh = b.events.filter { !told.contains($0.id) } ; if !fresh.isEmpty { b.told = Array((ids + told.filter { !ids.contains($0) }).prefix(400)); keep(b) } } else { b.told = ids; keep(b) }
        }
        func ms(_ d: Date?) -> Any? { d.map { ($0.timeIntervalSince1970 * 1000).rounded() } }
        func plain(_ e: Event) -> [String: Any] { ["id": e.id, "at": ms(e.at)!, "kind": e.kind, "hinted": e.hinted, "words": e.words, "url": e.url] }
        var o: [String: Any] = ["source": source, "events": b.events.map(plain), "fresh": fresh.map(plain), "away": read ? b.trouble : "", "stale": b.readAt != nil && b.stale]
        o["last"] = ms(b.last); o["chanceRead"] = ms(b.chanceRead); o["readAt"] = ms(b.readAt); o["next"] = ms(b.next)
        if let c = b.fresh { o["chance"] = ["in24": c.in24, "in48": c.in48, "made": ms(c.made)!, "sure": c.sure] }
        return o
    }

    // MARK: On the lock screen

    static func time(_ d: Date) -> String {
        let f = DateFormatter(); f.timeStyle = .short; f.dateStyle = Calendar.current.isDateInToday(d) ? .none : .short; f.doesRelativeDateFormatting = true; return f.string(from: d)
    }
    /// The estimate as the lock screen shows it, always with the time it was read.
    @available(iOS 16.2, *)
    static func state(_ b: Book, since: Date? = nil) -> LiveAttributes.ContentState {
        let s = LiveShelf.now, read = b.readAt.map(time) ?? "", again = LiveAttributes.ContentState.Press(id: "read-again", title: s.say("again"), icon: "refresh")
        if let l = b.last, let since, l > since { return .init(title: s.say("was"), sub: s.say("said", ["t": time(l)]), icon: "celebration", mood: "done", old: s.say("said", ["t": time(l)])) }
        guard let c = b.fresh, !b.stale else {
            return .init(title: s.say(b.fresh == nil ? "none" : "estimate"), sub: b.readAt == nil ? s.say("last", ["t": b.last.map(time) ?? ""]) : s.say("old", ["t": read]), figure: b.fresh.map { "\($0.in24)%" }, share: b.fresh.map { Double($0.in24) / 100 }, icon: "timelapse", mood: "waiting", press: again, old: s.say("old", ["t": read]))
        }
        return .init(title: s.say("estimate"), sub: s.say("chance", ["t": read]), figure: "\(c.in24)%", share: Double(c.in24) / 100, icon: "timelapse", mood: "guess", press: again, old: s.say("old", ["t": read]))
    }
    /// The button on the lock screen: one read, then everything that shows it is drawn again.
    static func readAgain() async {
        let b = await now(read: LiveShelf.now.read, again: true)
        if #available(iOS 16.2, *) { await show(b) }
        WidgetCenter.shared.reloadTimelines(ofKind: "CodexResets")
    }
    @available(iOS 16.2, *)
    static func show(_ b: Book) async {
        for a in Activity<LiveAttributes>.activities where a.attributes.id == "estimate" {
            await a.update(.init(state: state(b, since: LiveShelf.store?.object(forKey: "estimate since") as? Date), staleDate: (b.readAt ?? Date()).addingTimeInterval(900)))
        }
    }
}
