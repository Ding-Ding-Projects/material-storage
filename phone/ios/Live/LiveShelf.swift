import Foundation

/// The app's words for the estimate, kept where a button on the lock screen finds them while no page is open.
struct LiveShelf: Codable {
    var words: [String: String] = [:]
    /// Whether codex-reset.com may be read. It is the switch on the page of the meter.
    var read = false

    /// The app and the widgets each have their own: sharing one would need a group that Apple has to be told of first.
    static var store: UserDefaults { .standard }
    static var now: LiveShelf {
        guard let d = store.data(forKey: "live"), let s = try? decoder.decode(LiveShelf.self, from: d) else { return LiveShelf() }
        return s
    }
    static let decoder: JSONDecoder = { let d = JSONDecoder(); d.dateDecodingStrategy = .millisecondsSince1970; return d }()
    static let encoder: JSONEncoder = { let e = JSONEncoder(); e.dateEncodingStrategy = .millisecondsSince1970; return e }()

    /// The app's words, with what stands in for them before the app was opened once.
    func say(_ key: String, _ fill: [String: String] = [:]) -> String {
        let yue = Locale.preferredLanguages.first?.hasPrefix("zh") == true || Locale.preferredLanguages.first?.hasPrefix("yue") == true
        var s = words[key] ?? Self.first[key].map { yue ? $0.1 : $0.0 } ?? key
        for (k, v) in fill { s = s.replacingOccurrences(of: "{\(k)}", with: v) }
        return s
    }
    private static let first: [String: (String, String)] = [
        "estimate": ("A reset for everyone?", "全部人重設？"), "chance": ("Chance in 24 hours, read {t}", "24 個鐘內嘅機會，{t} 讀"), "was": ("Codex was reset", "Codex 重設咗"),
        "said": ("Announced {t}, codex-reset.com", "{t} 公佈，codex-reset.com"), "old": ("Last known, read {t}", "最後知道，{t} 讀"), "again": ("Read again", "再讀過"), "none": ("No estimate right now", "而家冇估計"),
        "last": ("Last reset {t}", "上次重設：{t}"), "codex": ("Codex resets", "Codex 重設"), "open": ("Open the app once to begin.", "打開一次程式就開始。"), "set": ("Hold the widget to put in a time of your own.", "撳住個小工具，寫低你自己嘅時間。"), "mine": ("My own reset", "我自己嘅重設"), "full": ("Should be full again", "應該又滿返"), "guess": ("Estimate", "估計"), "about": ("The chance that Codex limits reset for everyone, from the community tracker codex-reset.com, and a time of your own.", "全部人嘅 Codex 上限幾大機會重設，資料嚟自社群網站 codex-reset.com，仲有你自己嘅時間。")
    ]
}
