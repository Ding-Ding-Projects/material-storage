import SwiftUI
import UIKit

/// The small pictures of files. The page unlocks them, and they stay in memory only.
@MainActor public final class Pictures {
    public static let shared = Pictures()
    private let kept = NSCache<NSString, UIImage>()
    private var none: Set<String> = [], asked: Set<String> = [], next: [String] = [], waiting: [String: [(UIImage?) -> Void]] = [:], timer = false
    var tell: Tell = { _, _ in }
    private init() { kept.totalCostLimit = 48 << 20 }

    func now(_ key: String) -> UIImage? { kept.object(forKey: key as NSString) }

    func ask(_ key: String, _ done: @escaping (UIImage?) -> Void) {
        if let i = now(key) { done(i); return }
        if none.contains(key) { done(nil); return }
        waiting[key, default: []].append(done)
        guard !asked.contains(key) else { return }
        asked.insert(key); next.append(key)
        guard !timer else { return }
        timer = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.03) { self.timer = false; let l = self.next; self.next = []; self.tell("thumbs", ["keys": l]) }
    }

    public func take(_ key: String, _ data: Data?) {
        asked.remove(key)
        guard let data else { none.insert(key); finish(key, nil); return }
        DispatchQueue.global(qos: .userInitiated).async {
            let i = UIImage(data: data)?.preparingForDisplay()
            DispatchQueue.main.async {
                if let i { self.kept.setObject(i, forKey: key as NSString, cost: Int(i.size.width * i.size.height * i.scale * i.scale * 4)) } else { self.none.insert(key) }
                self.finish(key, i)
            }
        }
    }
    private func finish(_ key: String, _ i: UIImage?) { for f in waiting.removeValue(forKey: key) ?? [] { f(i) } }
    /// After signing out nothing of the files stays.
    public func clear() { kept.removeAllObjects(); none = []; asked = []; next = []; waiting = [:] }
}

/// A file's picture, or its kind while there is none.
struct Thumb: View {
    let key: String?; let icon: String; let tone: String?; var size: CGFloat = 48; var round: CGFloat = 15; var fills = false
    @ObservedObject private var tones = Tones.shared
    @State private var image: UIImage?
    var body: some View {
        let folder = icon == "folder"
        ZStack {
            if let image {
                Color.clear.overlay(Image(uiImage: image).resizable().scaledToFill()).clipped().transition(.opacity)
            } else {
                Toned(tone: tone) { on, under in ZStack { under; Symbol(icon, fills ? 34 : size * 0.52, fill: true).foregroundStyle(on) } }
            }
        }
        .frame(width: fills ? nil : size, height: fills ? nil : size)
        .clipShape(RoundedRectangle(cornerRadius: fills ? 0 : image != nil || folder ? round : tones.plain ? 8 : size / 2, style: .continuous))
        .onAppear(perform: load)
        .onChange(of: key) { _ in image = nil; load() }
        .accessibilityHidden(true)
    }
    private func load() {
        guard let key else { return }
        if let i = Pictures.shared.now(key) { image = i; return }
        Pictures.shared.ask(key) { i in if key == self.key, let i { withAnimation(Move.quick) { image = i } } }
    }
}
