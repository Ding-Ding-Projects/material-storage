import ActivityKit
import Capacitor
import UIKit
import WidgetKit

/// Between the pages and the lock screen. The page says what goes on, in words and numbers; this starts, renews and ends it
/// there, and brings back what was pressed. ui/src/ios/live.ts is the other side.
@objc(LivePlugin)
public class LivePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LivePlugin"
    public let jsName = "Live"
    public let pluginMethods: [CAPPluginMethod] = ["can", "put", "end", "keep", "resets", "estimate"].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }
    /// The part that draws it is inside this app.
    static var there: Bool { Bundle.main.builtInPlugInsURL.map { FileManager.default.fileExists(atPath: $0.appendingPathComponent("Live.appex").path) } ?? false }
    private var hears: [NSObjectProtocol] = []

    override public func load() {
        hears.append(NotificationCenter.default.addObserver(forName: .livePressed, object: nil, queue: .main) { [weak self] n in
            self?.notifyListeners("pressed", data: ["id": n.userInfo?["id"] as? String ?? "", "press": n.userInfo?["press"] as? String ?? ""], retainUntilConsumed: true)
        })
        hears.append(NotificationCenter.default.addObserver(forName: .capacitorOpenURL, object: nil, queue: .main) { [weak self] n in
            guard let u = (n.object as? [String: Any])?["url"] as? URL, u.scheme == "material-storage", u.host == "go" else { return }
            // Only the name of a page, never anything else that a link could carry.
            let route = u.path.trimmingCharacters(in: CharacterSet(charactersIn: "/")); guard ["activity", "places", "shared", "resets", "files", "home"].contains(route) else { return }
            self?.notifyListeners("go", data: ["route": route], retainUntilConsumed: true)
        })
    }
    deinit { hears.forEach(NotificationCenter.default.removeObserver) }

    /// The system may take long to answer about live activities, or never do it until the phone is started anew. Every request of the
    /// page waits in one line, so an answer that never comes would hold up all of them, the one for the files too. That is why this
    /// is only ever asked in a line of its own (`LiveLine`), and never on the main thread.
    @objc func can(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { call.resolve(["can": false, "why": "old", "widgets": true]); return }
        guard !LiveLine.stuck else { call.resolve(["can": false, "why": "silent", "widgets": true]); return }
        LiveLine.ask {
            let on = ActivityAuthorizationInfo().areActivitiesEnabled
            call.resolve(["can": on, "why": on ? "" : "off", "widgets": true, "there": Activity<LiveAttributes>.activities.filter { $0.activityState == .active || $0.activityState == .stale }.map(\.attributes.id)])
        }
    }

    @available(iOS 16.2, *)
    private func state(_ call: CAPPluginCall) -> LiveAttributes.ContentState {
        func date(_ k: String) -> Date? { call.getDouble(k).map { Date(timeIntervalSince1970: $0 / 1000) } }
        func text(_ k: String) -> String { String((call.getString(k) ?? "").prefix(120)) }
        let p = call.getObject("press").flatMap { o -> LiveAttributes.ContentState.Press? in guard let i = o["id"] as? String, let t = o["title"] as? String, let c = o["icon"] as? String else { return nil }; return .init(id: i, title: t, icon: c) }
        return .init(title: text("title"), sub: text("sub"), figure: call.getString("figure"), share: call.getDouble("share"), icon: text("icon"), mood: text("mood"), from: date("from"), ends: date("ends"), press: p, note: call.getString("note"), noteFigure: call.getString("noteFigure"), old: text("old"))
    }
    @available(iOS 16.2, *)
    private func find(_ id: String) -> Activity<LiveAttributes>? { Activity<LiveAttributes>.activities.first { $0.attributes.id == id && ($0.activityState == .active || $0.activityState == .stale) } }

    /// Whether the app is on the screen is known on the main thread alone. What follows happens in the line for live activities.
    @available(iOS 16.2, *)
    private func front(_ then: @escaping (Bool) -> Void) { DispatchQueue.main.async { let on = UIApplication.shared.applicationState != .background; LiveLine.ask { then(on) } } }

    /// Starts it or renews it. `stale` says after how many seconds of silence it no longer counts as news.
    @objc func put(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *), let id = call.getString("id") else { call.resolve(["on": false]); return }
        let content = ActivityContent(state: state(call), staleDate: call.getDouble("stale").map { Date().addingTimeInterval($0) }, relevanceScore: call.getDouble("weight") ?? 50), route = call.getString("route") ?? "home"
        guard !LiveLine.stuck else { call.resolve(["on": false]); return }
        front { front in
            if let a = self.find(id) { Task { await a.update(content); call.resolve(["on": true]) }; return }
            guard front, ActivityAuthorizationInfo().areActivitiesEnabled else { call.resolve(["on": false]); return }
            do { _ = try Activity.request(attributes: LiveAttributes(id: id, route: route), content: content, pushType: nil); call.resolve(["on": true]) } catch { call.resolve(["on": false, "why": error.localizedDescription]) }
        }
    }
    /// Shows how it ended for a while, or takes it away at once.
    @objc func end(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *), let id = call.getString("id") else { call.resolve(); return }
        let last = call.getString("title") == nil ? nil : ActivityContent(state: state(call), staleDate: nil), stay = call.getDouble("seconds") ?? 0
        guard !LiveLine.stuck else { call.resolve(); return }
        Task {
            for a in await LiveLine.all() where a.attributes.id == id { await a.end(last, dismissalPolicy: last == nil || stay <= 0 ? .immediate : .after(Date().addingTimeInterval(stay))) }
            call.resolve()
        }
    }
    /// The words for the estimate, and whether the source may be read. It is needed when the lock screen asks and no page is open.
    @objc func keep(_ call: CAPPluginCall) {
        guard let s = call.getString("json"), let d = s.data(using: .utf8), (try? LiveShelf.decoder.decode(LiveShelf.self, from: d)) != nil else { call.reject("This could not be read."); return }
        LiveShelf.store.set(d, forKey: "live"); call.resolve()
    }
    /// The meter's reading, as a computer gives it.
    @objc func resets(_ call: CAPPluginCall) {
        let read = call.getBool("read") ?? false, again = call.getBool("again") ?? false
        Task { let a = await LiveResets.answer(read: read, again: again); call.resolve(["json": (try? JSONSerialization.data(withJSONObject: a)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"]); if #available(iOS 16.2, *), !LiveLine.stuck { await LiveResets.show(LiveResets.book) } }
    }
    /// The community's estimate on the lock screen, on or off.
    @objc func estimate(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { call.resolve(["on": false]); return }
        let on = call.getBool("on") ?? false
        guard !LiveLine.stuck else { call.resolve(["on": false]); return }
        if !on { Task { for a in await LiveLine.all() where a.attributes.id == "estimate" { await a.end(nil, dismissalPolicy: .immediate) }; call.resolve(["on": false]) }; return }
        front { front in
            let b = LiveResets.book; if self.find("estimate") != nil { Task { await LiveResets.show(b); call.resolve(["on": true]) }; return }
            guard front, ActivityAuthorizationInfo().areActivitiesEnabled else { call.resolve(["on": false]); return }
            LiveShelf.store.set(Date(), forKey: "estimate since")
            let c = ActivityContent(state: LiveResets.state(b), staleDate: (b.readAt ?? Date()).addingTimeInterval(900), relevanceScore: 20)
            do { _ = try Activity.request(attributes: LiveAttributes(id: "estimate", route: "resets"), content: c, pushType: nil); call.resolve(["on": true]) } catch { call.resolve(["on": false, "why": error.localizedDescription]) }
        }
    }
}
