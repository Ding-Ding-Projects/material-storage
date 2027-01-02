import BackgroundTasks
import Capacitor
import UIKit
import WebKit

/// How far the work of the app is: files going in, being locked, sent, fetched. One place for everything that shows it outside
/// of the page. It stays right while the page sleeps, because then it says so itself.
public struct StorageProgress: Codable, Equatable {
    public enum State: String, Codable { case waiting, going, paused, trouble, done }
    public var state: State
    public var title: String, line: String
    public var filesIn: Int, filesLeft: Int
    /// 0 to 1.
    public var share: Double
    public var at: Date
}

/// Keeps the work going when another app is open or the phone is locked.
///
/// From iOS 26 on the system lets work that a person began run on, for as long as it moves, and shows it with a way to stop it.
/// Before that an app gets about half a minute. Either way nothing is lost: what is left goes on when the app is open again.
public final class StorageWork: NSObject {
    public static let shared = StorageWork()
    /// Posted on the main queue whenever `progress` changed.
    public static let changed = Notification.Name("StorageWorkChanged")
    public private(set) var progress: StorageProgress? { didSet { if progress != oldValue { NotificationCenter.default.post(name: Self.changed, object: self) } } }

    weak var web: WKWebView?
    /// Called when the system ends the time in the background.
    var ended: ((String) -> Void)?

    private var grace = UIBackgroundTaskIdentifier.invalid
    private var away: (since: Date, last: Date, from: Int, long: Bool, cut: Bool)?
    private var began: Date?
    private var words = (paused: "Goes on when you open the app", done: "Done")

    /// Whether the system of this phone lets work run on for longer than a moment. It is known once it was asked.
    private(set) var long = false

    private override init() {
        super.init()
        let c = NotificationCenter.default
        c.addObserver(self, selector: #selector(leaving), name: UIApplication.willResignActiveNotification, object: nil)
        c.addObserver(self, selector: #selector(left), name: UIApplication.didEnterBackgroundNotification, object: nil)
        c.addObserver(self, selector: #selector(back), name: UIApplication.willEnterForegroundNotification, object: nil)
    }

    private var going: Bool { progress?.state == .going || progress?.state == .waiting }

    func tell(_ p: StorageProgress?, paused: String?, done: String?) {
        if let paused { words.paused = paused }
        if let done { words.done = done }
        let was = going
        var p = p
        // The system has ended the time already. What the page still says only brings the numbers up to date.
        if away?.cut == true, p?.state == .going || p?.state == .waiting { p?.state = .paused; p?.line = words.paused; progress = p; return }
        progress = p
        if going {
            if !was { began = Date() }
            away?.last = Date()
            // What is over in a moment needs no sign of its own from the system.
            if away == nil, let b = began, Date().timeIntervalSince(b) > 3, UIApplication.shared.applicationState == .active { ask() }
            show()
        } else if was || p == nil { began = nil; finish(p?.state != .trouble) }
    }

    /// What happened while the app was not on the screen, told once.
    func whileAway() -> [String: Any]? {
        guard let a = told else { return nil }
        told = nil
        return a
    }
    private var told: [String: Any]?

    private var displayTimer: Timer?
    private var ownsDisplay = false
    // Release even if the web view stops sending progress while the app is foregrounded.
    func keepDisplay(_ enabled: Bool) {
        displayTimer?.invalidate()
        displayTimer = nil
        if enabled && UIApplication.shared.applicationState == .active {
            if !UIApplication.shared.isIdleTimerDisabled {
                UIApplication.shared.isIdleTimerDisabled = true
                ownsDisplay = true
            }
            if ownsDisplay {
                displayTimer = Timer.scheduledTimer(withTimeInterval: 35, repeats: false) { [weak self] _ in self?.keepDisplay(false) }
            }
        } else if ownsDisplay {
            UIApplication.shared.isIdleTimerDisabled = false
            ownsDisplay = false
        }
    }

    @objc private func leaving() { keepDisplay(false); if going { ask() } }

    @objc private func left() {
        guard going else { return }
        away = (Date(), Date(), progress?.filesIn ?? 0, long, false)
        stayAwake()
        if grace == .invalid {
            grace = UIApplication.shared.beginBackgroundTask(withName: "Files") { [weak self] in
                guard let self else { return }
                if !self.running { self.sleep() }
                self.letGo()
            }
        }
    }

    @objc private func back() {
        letGo()
        guard let a = away else { return }
        told = ["seconds": Int(a.last.timeIntervalSince(a.since)), "away": Int(Date().timeIntervalSince(a.since)), "files": max(0, (progress?.filesIn ?? a.from) - a.from), "long": a.long, "cut": a.cut]
        away = nil
        if progress?.state == .paused { progress?.state = .going }
    }

    private func letGo() {
        guard grace != .invalid else { return }
        let g = grace
        grace = .invalid
        UIApplication.shared.endBackgroundTask(g)
    }

    /// The page goes on as long as it owes an answer. It gives it when the work is over.
    private func stayAwake() {
        web?.callAsyncJavaScript("await (globalThis.storageWorkEnds?.() ?? 0); return 1;", arguments: [:], in: nil, in: .page) { [weak self] _ in
            guard let self, self.away != nil, self.going else { self?.letGo(); return }
        }
    }

    /// From here on the page stands still until the app is opened again, so that is what is shown.
    private func sleep() {
        guard going else { return }
        away?.cut = true
        progress?.state = .paused
        progress?.line = words.paused
        ended?("paused")
    }

    // MARK: The longer time of iOS 26

    #if compiler(>=6.2)
    private var task: Any?
    private var asked: String?
    private var refused = false // the person stopped it in the system's own view
    private var missing = false // this device does not offer it at all
    #endif

    private var running: Bool {
        #if compiler(>=6.2)
        return task != nil
        #else
        return false
        #endif
    }

    private func ask() {
        #if compiler(>=6.2)
        guard #available(iOS 26.0, *), task == nil, asked == nil, !refused, !missing, let p = progress, let app = Bundle.main.bundleIdentifier else { return }
        let id = "\(app).work.\(UUID().uuidString)"
        asked = id
        BGTaskScheduler.shared.register(forTaskWithIdentifier: id, using: .main) { [weak self] t in
            guard let self, let t = t as? BGContinuedProcessingTask, self.asked == id else { t.setTaskCompleted(success: true); return }
            guard self.going else { self.asked = nil; t.setTaskCompleted(success: true); return }
            self.task = t
            self.long = true
            self.away?.long = true
            t.progress.totalUnitCount = 1000
            t.expirationHandler = { [weak self] in
                DispatchQueue.main.async {
                    guard let self, self.task != nil else { return }
                    self.task = nil; self.asked = nil; self.refused = true
                    if UIApplication.shared.applicationState != .active { self.sleep() }
                    t.setTaskCompleted(success: false)
                }
            }
            self.show()
        }
        let r = BGContinuedProcessingTaskRequest(identifier: id, title: p.title, subtitle: p.line)
        r.strategy = .queue
        do { try BGTaskScheduler.shared.submit(r) } catch { asked = nil; missing = (error as NSError).code == BGTaskScheduler.Error.Code.unavailable.rawValue; NSLog("StorageWork: no longer time here: %@", "\(error)") }
        #endif
    }

    private func show() {
        #if compiler(>=6.2)
        guard #available(iOS 26.0, *), let t = task as? BGContinuedProcessingTask, let p = progress else { return }
        // Work that does not seem to move is ended first, so it never goes back when more is added.
        t.progress.completedUnitCount = max(t.progress.completedUnitCount, min(999, Int64(p.share * 1000)))
        if t.title != p.title || t.subtitle != p.line { t.updateTitle(p.title, subtitle: p.line) }
        #endif
    }

    private func finish(_ well: Bool) {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            if let t = task as? BGContinuedProcessingTask { if well { t.progress.completedUnitCount = t.progress.totalUnitCount }; t.setTaskCompleted(success: well) }
            else if let asked { BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: asked) }
        }
        task = nil; asked = nil; refused = false
        #endif
        letGo()
    }
}

/// The page says here how far its work is.
@objc(WorkPlugin)
public class WorkPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WorkPlugin"
    public let jsName = "Work"
    public let pluginMethods: [CAPPluginMethod] = ["tell", "away"].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    override public func load() {
        DispatchQueue.main.async { StorageWork.shared.web = self.bridge?.webView }
        StorageWork.shared.ended = { [weak self] why in self?.notifyListeners("ended", data: ["why": why]) }
    }

    @objc func tell(_ call: CAPPluginCall) {
        let state = StorageProgress.State(rawValue: call.getString("state") ?? "")
        let p = state.map { StorageProgress(state: $0, title: call.getString("title") ?? "Material Storage", line: call.getString("line") ?? "", filesIn: call.getInt("in") ?? 0, filesLeft: call.getInt("left") ?? 0, share: min(1, max(0, call.getDouble("share") ?? 0)), at: Date()) }
        DispatchQueue.main.async {
            StorageWork.shared.keepDisplay(state == .going && call.getBool("screen") == true)
            StorageWork.shared.tell(p, paused: call.getString("paused"), done: call.getString("done"))
            call.resolve(["long": StorageWork.shared.long])
        }
    }

    /// What went on while the app was not on the screen. Empty when nothing did.
    @objc func away(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(StorageWork.shared.whileAway() ?? [:]) }
    }
}
