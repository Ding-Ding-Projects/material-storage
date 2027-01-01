import SwiftUI
import UIKit

/// The colours, the type and the symbols, as the person chose them in the app.
public final class Tones: ObservableObject {
    public static let shared = Tones()
    @Published public private(set) var stamp = 0
    private var map: [String: UIColor] = [:]
    public private(set) var dark = true
    /// The plain look: the system's own type and colours, no glass and no symbols of Google.
    public private(set) var plain = false
    public private(set) var still = false
    public private(set) var solid = false
    public private(set) var vibrates = true
    private var scale: CGFloat = 1
    private static let symbols: [String: Int] = {
        guard let u = Bundle.module.url(forResource: "symbols", withExtension: "json"), let d = try? Data(contentsOf: u) else { return [:] }
        return (try? JSONDecoder().decode([String: Int].self, from: d)) ?? [:]
    }()

    private init() {
        for f in ["StorageSans", "StorageSansMore", "StorageSymbols"] {
            if let u = Bundle.module.url(forResource: f, withExtension: "ttf") { CTFontManagerRegisterFontsForURL(u as CFURL, .process, nil) }
        }
        map = Self.first.mapValues { UIColor(hex: $0) }
    }

    /// The app's own dark colours, until the page has said which ones the person wants.
    private static let first = ["bg": "#121318", "on": "#e3e2e9", "on2": "#c6c6d0", "ln": "#45464f", "ln2": "#8f909a", "p": "#b4c5ff", "onp": "#002979", "pc": "#2f4480", "onpc": "#dbe1ff", "sc": "#414659", "onsc": "#dde1f9", "t": "#fdbb00", "tc": "#5c4200", "ontc": "#ffe5b8", "e": "#ffb4ab", "ec": "#8a0008", "onec": "#ffe2de", "g": "#6dd685", "s1": "#1e1f25", "s2": "#292a2f", "s3": "#34343a", "s4": "#414248"]

    public func take(_ o: [String: Any]) {
        if let c = o["colours"] as? [String: String] { for (k, v) in c where v.hasPrefix("#") { map[k] = UIColor(hex: v) } }
        dark = o["dark"] as? Bool ?? dark
        plain = o["plain"] as? Bool ?? plain
        still = o["still"] as? Bool ?? still
        solid = o["solid"] as? Bool ?? solid
        vibrates = o["vibrates"] as? Bool ?? vibrates
        around = max(3, o["around"] as? Double ?? around)
        scale = CGFloat(min(1.6, max(0.8, o["scale"] as? Double ?? 1)))
        stamp += 1
    }

    public func ui(_ name: String) -> UIColor {
        if plain {
            switch name {
            case "bg": return .systemBackground
            case "s1", "s2": return .secondarySystemBackground
            case "s3", "s4": return .tertiarySystemBackground
            case "on", "onsc", "onpc": return .label
            case "on2": return .secondaryLabel
            case "p": return .systemBlue
            case "onp": return .white
            case "sc", "pc": return .systemGray5
            case "e": return .systemRed
            case "ln", "ln2": return .separator
            default: break
            }
        }
        if let c = map[name] { return c }
        let k = Self.kinds[name]
        return k.map { UIColor(hex: self.dark ? $0.0 : $0.2) } ?? .clear
    }
    public subscript(_ name: String) -> Color { Color(uiColor: ui(name)) }

    /// A file's own colours, by its kind: what is drawn, and what it is drawn on.
    private static let kinds: [String: (String, String, String, String)] = [
        "red": ("#ffb4ab", "#8a0008", "#a3171a", "#ffdeda"), "blue": ("#b4c5ff", "#2f4480", "#2155cd", "#dbe1ff"), "green": ("#9be3ae", "#0b4d25", "#00682e", "#c4f2cf"),
        "amber": ("#ffd76a", "#5c4200", "#6e5000", "#ffe9b3"), "orange": ("#ffb787", "#6c3200", "#8f4400", "#ffdcc5"), "pink": ("#ffb0d5", "#6e1e4c", "#9b2f6c", "#ffd8e9"), "purple": ("#d3bcff", "#4a3180", "#5b3fa8", "#e9ddff"),
        "teal": ("#7fdbd6", "#00504d", "#006a66", "#b5f0ec"), "grey": ("#c6c6d0", "#3a3b42", "#45464f", "#e3e2e9")
    ]
    public func kind(_ tone: String?) -> (on: Color, under: Color) {
        guard let tone else { return (self["onsc"], self["sc"]) }
        // A folder can have any colour. Its own two are made from that one, light enough or dark enough to be read.
        if tone.hasPrefix("#") || tone == "rainbow" { return own(UIColor(hex: tone == "rainbow" ? "#e5484d" : tone)) }
        if let k = Self.kinds[tone] { return dark ? (Color(uiColor: UIColor(hex: k.0)), Color(uiColor: UIColor(hex: k.1))) : (Color(uiColor: UIColor(hex: k.2)), Color(uiColor: UIColor(hex: k.3))) }
        switch tone {
        case "p": return (self["onp"], self["p"])
        case "pc": return (self["onpc"], self["pc"])
        case "tc": return (self["ontc"], self["tc"])
        case "ec", "bad": return (self["onec"], self["ec"])
        case "s2", "s3": return (self["on"], self[tone])
        default: return (self["onsc"], self["sc"])
        }
    }

    private func own(_ c: UIColor) -> (on: Color, under: Color) {
        var h: CGFloat = 0, s: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0; c.getHue(&h, saturation: &s, brightness: &b, alpha: &a)
        func made(_ s: CGFloat, _ b: CGFloat) -> Color { Color(hue: h, saturation: min(1, s), brightness: b) }
        return dark ? (made(s * 0.55, 1), made(s * 0.75, 0.36)) : (made(s * 1.05, 0.55), made(s * 0.24, 1))
    }
    /// Where the moving rainbow of a folder is now. `seconds` is how long once around takes.
    public private(set) var around: Double = 12
    func rainbow(_ at: Date) -> (on: Color, under: Color) {
        own(UIColor(hue: CGFloat(at.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: around) / around), saturation: 0.8, brightness: 0.9, alpha: 1))
    }
    /// It stands still when things should not move, and when the iPhone saves its battery.
    var rests: Bool { still || plain || UIAccessibility.isReduceMotionEnabled || ProcessInfo.processInfo.isLowPowerModeEnabled }

    // MARK: Type

    private func axis(_ t: String) -> Int { t.utf8.reduce(0) { $0 << 8 | Int($1) } }
    /// Google Sans Flex with round ends. What it lacks, such as Chinese, comes from the system.
    public func face(_ size: CGFloat, _ weight: CGFloat = 450, wide: Bool = false) -> UIFont {
        let s = UIFontMetrics.default.scaledValue(for: size * scale)
        let most = min(s, size * scale * 1.5)
        if plain { return .systemFont(ofSize: most, weight: weight > 620 ? .bold : weight > 520 ? .semibold : .regular) }
        let turn: [Int: CGFloat] = [axis("wght"): min(800, weight + (UIAccessibility.isBoldTextEnabled ? 120 : 0)), axis("wdth"): wide ? 112 : 100, axis("opsz"): min(40, max(12, most))]
        let var_ = UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String)
        let more = UIFontDescriptor(fontAttributes: [.family: "Storage Sans More", var_: turn])
        let d = UIFontDescriptor(fontAttributes: [.family: "Storage Sans", var_: turn, .cascadeList: [more]])
        return UIFont(descriptor: d, size: most)
    }
    public func font(_ size: CGFloat, _ weight: CGFloat = 450, wide: Bool = false) -> Font { Font(face(size, weight, wide: wide)) }

    // MARK: Symbols

    public static func has(_ name: String) -> Bool { symbols[name] != nil }
    public func glyph(_ name: String) -> String { Self.symbols[name].flatMap { Unicode.Scalar($0) }.map { String(Character($0)) } ?? "" }
    public func symbolFont(_ size: CGFloat, fill: Bool, weight: CGFloat = 450) -> UIFont {
        let var_ = UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String)
        return UIFont(descriptor: UIFontDescriptor(fontAttributes: [.family: "Storage Symbols", var_: [axis("FILL"): fill ? 1 : 0, axis("wght"): weight]]), size: size)
    }
    /// A symbol as a picture, where the system wants one.
    public func picture(_ name: String, _ size: CGFloat, fill: Bool = true, colour: UIColor) -> UIImage {
        let text = NSAttributedString(string: glyph(name), attributes: [.font: symbolFont(size, fill: fill), .foregroundColor: colour])
        return UIGraphicsImageRenderer(size: CGSize(width: size, height: size)).image { _ in
            let b = text.size(); text.draw(at: CGPoint(x: (size - b.width) / 2, y: (size - b.height) / 2))
        }.withRenderingMode(.alwaysOriginal)
    }

    /// A small knock of the phone, when the person wants them.
    public func knock(_ how: UIImpactFeedbackGenerator.FeedbackStyle = .light) { if vibrates { UIImpactFeedbackGenerator(style: how).impactOccurred() } }
    public func tick() { if vibrates { UISelectionFeedbackGenerator().selectionChanged() } }
    public func cheer(_ good: Bool) { if vibrates { UINotificationFeedbackGenerator().notificationOccurred(good ? .success : .error) } }
}

public extension UIColor {
    convenience init(hex: String) {
        var s = hex.dropFirst(hex.hasPrefix("#") ? 1 : 0).description
        if s.count == 3 { s = s.map { "\($0)\($0)" }.joined() }
        let n = UInt64(s.prefix(6), radix: 16) ?? 0
        let a = s.count >= 8 ? CGFloat(UInt64(s.suffix(2), radix: 16) ?? 255) / 255 : 1
        self.init(red: CGFloat(n >> 16 & 255) / 255, green: CGFloat(n >> 8 & 255) / 255, blue: CGFloat(n & 255) / 255, alpha: a)
    }
}

/// One of Google's symbols.
struct Symbol: View {
    @ObservedObject private var tones = Tones.shared
    let name: String; var size: CGFloat = 24; var fill = false
    init(_ name: String, _ size: CGFloat = 24, fill: Bool = false) { self.name = name; self.size = size; self.fill = fill }
    var body: some View {
        Text(verbatim: tones.glyph(name)).font(Font(tones.symbolFont(size, fill: fill))).frame(width: size, height: size).accessibilityHidden(true)
    }
}

/// Draws with a tone. The moving rainbow changes four times in a second and only where it can be seen, which costs next to
/// nothing; a row that is scrolled away or an app that is left has no clock at all.
struct Toned<V: View>: View {
    @ObservedObject private var tones = Tones.shared
    let tone: String?; @ViewBuilder let draw: (_ on: Color, _ under: Color) -> V
    var body: some View {
        if tone == "rainbow", !tones.rests { TimelineView(.periodic(from: .now, by: 0.25)) { at in let k = tones.rainbow(at.date); draw(k.on, k.under) } }
        else { let k = tones.kind(tone); draw(k.on, k.under) }
    }
}

/// A little glass under what floats over the files. Without glass it is one plain colour.
struct Glass: ViewModifier {
    @ObservedObject private var tones = Tones.shared
    let round: CGFloat
    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: tones.plain ? 10 : round, style: .continuous)
        content.background {
            if tones.solid || tones.plain || UIAccessibility.isReduceTransparencyEnabled { shape.fill(tones["s2"]) }
            else { shape.fill(.ultraThinMaterial).overlay(shape.fill(tones["s1"].opacity(tones.dark ? 0.72 : 0.66))) }
        }
        .overlay(shape.strokeBorder(Color(white: tones.dark ? 1 : 0, opacity: 0.09), lineWidth: 1))
        .environment(\.colorScheme, tones.dark ? .dark : .light)
    }
}
extension View { func glass(_ round: CGFloat) -> some View { modifier(Glass(round: round)) } }

/// How things move: a spring that settles at once, or nothing at all.
enum Move {
    static var quick: Animation? { Tones.shared.still || UIAccessibility.isReduceMotionEnabled ? nil : .spring(response: 0.32, dampingFraction: 0.86) }
    static var lively: Animation? { Tones.shared.still || UIAccessibility.isReduceMotionEnabled ? nil : .spring(response: 0.4, dampingFraction: 0.72) }
}

/// A button that gives way a little under the finger.
struct Press: ButtonStyle {
    func makeBody(configuration c: Configuration) -> some View {
        c.label.scaleEffect(c.isPressed ? 0.96 : 1).opacity(c.isPressed ? 0.82 : 1).animation(Move.quick, value: c.isPressed).contentShape(Rectangle())
    }
}
