import Foundation

/// What the app leaves for the widgets: a few words, a few numbers and two times. Never a name of a file, never a key.
struct LiveShelf: Codable {
    struct Files: Codable { var title: String; var sub: String; var figure: String?; var share: Double?; var mood: String; var at: Date }
    /// The times the person typed, as Codex showed them.
    struct Own: Codable { var name: String; var ends: Date; var long: Double; var said: String }
    var words: [String: String] = [:]
    var own: [Own] = []
    var files: Files?
    /// Whether codex-reset.com may be read. It is the switch on the page of the meter.
    var read = false

    static let group = "group.dev.dingding.materialstorage"
    static var store: UserDefaults? { UserDefaults(suiteName: group) }
    static var now: LiveShelf {
        guard let d = store?.data(forKey: "live"), let s = try? decoder.decode(LiveShelf.self, from: d) else { return LiveShelf() }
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
        "last": ("Last reset {t}", "上次重設：{t}"), "codex": ("Codex resets", "Codex 重設"), "files": ("Files", "檔案"), "open": ("Open the app once to begin.", "打開一次程式就開始。"), "full": ("Should be full again", "應該又滿返"), "guess": ("Estimate", "估計"), "about": ("When Codex limits reset: your own times and the community's estimate from codex-reset.com.", "Codex 上限幾時重設：你自己嘅時間，同 codex-reset.com 社群嘅估計。"), "aboutFiles": ("How far your files are. Never their names.", "你啲檔案去到邊。唔會有檔名。")
    ]
}
