import ActivityKit
import AppIntents
import Foundation

/// One thing on the lock screen: files that go in or out, a link that is open, or the time until Codex resets. The app says
/// every word of it. Names of files are only among them when the person switched that on.
@available(iOS 16.2, *)
struct LiveAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        struct Press: Codable, Hashable { var id: String; var title: String; var icon: String }
        var title: String
        var sub: String
        /// The large number, such as 35%. Where there is a time to count to, that is shown instead.
        var figure: String?
        var share: Double?
        var icon: String
        /// going, paused, waiting, trouble, done or guess. It gives the colour.
        var mood: String
        var from: Date?
        var ends: Date?
        var press: Press?
        /// A second line for the large form in the island.
        var note: String?
        var noteFigure: String?
        /// What stands there instead of `sub` once nobody has said anything new for too long.
        var old: String
    }
    var id: String
    /// The page of the app that opens when it is pressed.
    var route: String
}

extension Notification.Name { static let livePressed = Notification.Name("LivePressed") }

/// A button on the lock screen. The system runs this in the app, without showing it.
@available(iOS 17.0, *)
struct LivePress: LiveActivityIntent {
    static var title: LocalizedStringResource = "Material Storage"
    static var isDiscoverable = false
    @Parameter(title: "What") var id: String
    @Parameter(title: "Button") var press: String
    init() {}
    init(id: String, press: String) { self.id = id; self.press = press }
    func perform() async throws -> some IntentResult {
        if press == "read-again" { await LiveResets.readAgain() } else {
            await MainActor.run { NotificationCenter.default.post(name: .livePressed, object: nil, userInfo: ["id": id, "press": press]) }
            // The page needs a moment to do it and to say how it stands now.
            try? await Task.sleep(nanoseconds: 1_500_000_000)
        }
        return .result()
    }
}
