import SwiftUI
import UIKit
import WidgetKit

/// The colours and the type of what stands on the lock screen. It is always dark there, as the system's own are.
enum Ink {
    static let ground = Color(rgb: 0x121318), card = Color(rgb: 0x1E1F25), on = Color(rgb: 0xF2F1F7), on2 = Color(rgb: 0xC6C6D0), blue = Color(rgb: 0xB4C5FF), deep = Color(rgb: 0x002979), amber = Color(rgb: 0xFDBB00), cream = Color(rgb: 0xFFE5B8), red = Color(rgb: 0xFFB4AB), green = Color(rgb: 0x6DD685), grey = Color(rgb: 0x8F909A), button = Color(rgb: 0x414659), onButton = Color(rgb: 0xDDE1F9)

    /// Of the line that fills, and of the words under the title.
    static func line(_ mood: String) -> Color { ["paused": grey, "waiting": amber, "guess": amber, "trouble": red, "done": green][mood] ?? blue }
    static func words(_ mood: String) -> Color { ["waiting": cream, "trouble": red, "done": green][mood] ?? on2 }

    private static func axis(_ t: String) -> Int { t.utf8.reduce(0) { $0 << 8 | Int($1) } }
    private static let variation = UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String)
    static func face(_ size: CGFloat, _ weight: CGFloat = 450, wide: CGFloat = 100) -> Font {
        Font(UIFont(descriptor: UIFontDescriptor(fontAttributes: [.family: "Storage Sans", variation: [axis("wght"): weight, axis("wdth"): wide, axis("opsz"): min(40, max(12, size))]]), size: size))
    }
    private static let symbols: [String: Int] = Bundle.main.url(forResource: "symbols", withExtension: "json").flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode([String: Int].self, from: $0) } ?? [:]
    /// Google's symbols as pictures, because what the system draws later cannot turn the axes of the type.
    static func symbol(_ name: String, _ size: CGFloat) -> Image {
        guard let n = symbols[name], let u = Unicode.Scalar(n) else { return Image(systemName: "lock.fill") }
        let font = UIFont(descriptor: UIFontDescriptor(fontAttributes: [.family: "Storage Symbols", variation: [axis("FILL"): 1, axis("wght"): 500]]), size: size)
        let t = NSAttributedString(string: String(Character(u)), attributes: [.font: font, .foregroundColor: UIColor.white]), b = t.size()
        return Image(uiImage: UIGraphicsImageRenderer(size: CGSize(width: size, height: size)).image { _ in t.draw(at: CGPoint(x: (size - b.width) / 2, y: (size - b.height) / 2)) }.withRenderingMode(.alwaysTemplate))
    }
}
extension Color { init(rgb: UInt32) { self.init(red: Double(rgb >> 16 & 255) / 255, green: Double(rgb >> 8 & 255) / 255, blue: Double(rgb & 255) / 255) } }

/// The app's mark with what goes on in it.
struct Mark: View {
    var icon: String, size: CGFloat = 40
    var body: some View {
        Ink.symbol(icon, size * 0.6).foregroundStyle(Ink.deep).frame(width: size, height: size).background(Ink.blue, in: RoundedRectangle(cornerRadius: size * 0.34, style: .continuous)).accessibilityHidden(true)
    }
}

/// The wave of Google's progress, standing still: on the lock screen nothing may move by itself but the clock.
struct Wave: View {
    var share: Double, colour: Color, height: CGFloat = 12
    private struct Line: Shape {
        var from: CGFloat, to: CGFloat, high: CGFloat
        func path(in r: CGRect) -> Path {
            var p = Path(); let a = r.width * from, b = r.width * to; guard b > a else { return p }
            p.move(to: CGPoint(x: a, y: r.midY + high * sin(a / 5.7)))
            for x in stride(from: a, through: b, by: 1.5) { p.addLine(to: CGPoint(x: x, y: r.midY + high * sin(x / 5.7))) }
            return p
        }
    }
    var body: some View {
        let s = min(1, max(0.02, share))
        ZStack {
            if s < 0.97 { Line(from: min(0.99, s + 0.03), to: 1, high: 0).stroke(Color.white.opacity(0.22), style: StrokeStyle(lineWidth: 4, lineCap: .round)) }
            Line(from: 0, to: s, high: height * 0.3).stroke(colour, style: StrokeStyle(lineWidth: 4.5, lineCap: .round))
        }
        .padding(.horizontal, 3).frame(height: height)
        .accessibilityElement().accessibilityLabel("\(Int((s * 100).rounded()))%")
    }
}

extension View {
    /// The ground of a widget, in the way each version of iOS wants it.
    @ViewBuilder func widgetGround(_ c: Color, lock: Bool = false) -> some View {
        if #available(iOS 17.0, *) { containerBackground(for: .widget) { if !lock { c } } } else if lock { self } else { padding(15).frame(maxWidth: .infinity, maxHeight: .infinity).background(c) }
    }
}
