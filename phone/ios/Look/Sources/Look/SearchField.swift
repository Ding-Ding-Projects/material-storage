import SwiftUI

/// The search bar of a page, a menu or a sheet. It never opens the keyboard by itself.
struct SearchField: View {
    @ObservedObject private var tones = Tones.shared
    let search: Search; var raised = "s2"; var focus = false
    let typed: (String, Bool) -> Void; var lead: () -> Void = {}; var more: () -> Void = {}; var build: () -> Void = {}
    @State private var text = ""
    @State private var regex = false
    @FocusState private var writing: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 2) {
                Symbol("search", 22).foregroundStyle(tones["on2"]).padding(.trailing, 10)
                if search.leads == true {
                    Button(action: lead) { Text(verbatim: search.hint).foregroundStyle(tones["on2"]).lineLimit(1).frame(maxWidth: .infinity, minHeight: 50, alignment: .leading).contentShape(Rectangle()) }.buttonStyle(.plain).accessibilityAddTraits(.isSearchField)
                } else {
                    TextField("", text: $text, prompt: Text(verbatim: search.hint).foregroundColor(tones["on2"])).focused($writing).frame(minHeight: 50)
                        .autocorrectionDisabled().textInputAutocapitalization(.never).submitLabel(.search).tint(tones["p"]).accessibilityLabel(search.hint)
                        .onChange(of: text) { v in if v != (search.text ?? "") { typed(v, regex) } }
                    if !text.isEmpty { Button { text = ""; typed("", regex) } label: { Symbol("close", 20).frame(width: 38, height: 44) }.buttonStyle(Press()).foregroundStyle(tones["on2"]).accessibilityLabel("×") }
                }
                Button { regex.toggle(); tones.tick(); typed(text, regex) } label: {
                    Symbol("regular_expression", 22).frame(width: 40, height: 40).foregroundStyle(tones[regex ? "onsc" : "on2"]).background(regex ? tones["sc"] : .clear, in: Circle())
                }.buttonStyle(Press()).accessibilityLabel(search.regexLabel).accessibilityAddTraits(regex ? .isSelected : [])
                if let b = search.build { Button { writing = false; tones.tick(); build() } label: { Symbol("build", 21).frame(width: 40, height: 40) }.buttonStyle(Press()).foregroundStyle(tones["on2"]).accessibilityLabel(b) }
                if let m = search.more { Button(action: more) { Symbol("tune", 22).frame(width: 40, height: 40) }.buttonStyle(Press()).foregroundStyle(tones["on2"]).accessibilityLabel(m) }
            }
            .font(tones.font(16)).padding(.leading, 16).padding(.trailing, 6).foregroundStyle(tones["on"])
            .background(tones[raised], in: RoundedRectangle(cornerRadius: tones.plain ? 8 : 26, style: .continuous))
            if let w = search.wrong { Text(verbatim: w).font(tones.font(13)).foregroundStyle(tones["e"]).padding(.horizontal, 16) }
        }
        .onAppear { text = search.text ?? ""; regex = search.regex ?? false; if focus { DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { writing = true } } }
        .onChange(of: search) { s in if !writing, let t = s.text, t != text { text = t }; if let r = s.regex, r != regex { regex = r } }
    }
}

/// What a menu's own search finds.
enum Sift {
    private static func options(_ f: String) -> NSRegularExpression.Options { var o: NSRegularExpression.Options = []; if f.contains("i") { o.insert(.caseInsensitive) }; if f.contains("m") { o.insert(.anchorsMatchLines) }; if f.contains("s") { o.insert(.dotMatchesLineSeparators) }; return o }
    static func find(_ items: [Item], _ text: String, _ regex: Bool, _ flags: String = "i") -> (items: [Item], wrong: Bool) {
        guard !text.isEmpty else { return (items, false) }
        if regex {
            guard let r = try? NSRegularExpression(pattern: text, options: options(flags)) else { return (items, true) }
            return (items.filter { let s = "\($0.title) \($0.sub ?? "") \($0.group ?? "")"; return r.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil }, false)
        }
        return (items.filter { "\($0.title) \($0.sub ?? "") \($0.group ?? "")".localizedStandardContains(text) }, false)
    }
}
