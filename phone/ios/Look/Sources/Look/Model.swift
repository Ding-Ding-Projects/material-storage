import Foundation

/// What a page says it wants to show. Every press goes back with the id it came with.
public struct Screen: Codable, Equatable {
    public var id: String
    public var title = ""
    public var sub: String?
    /// The name of the page it came from. Without one there is nothing to go back to.
    public var up: String?
    public var tools: [Item]?
    public var search: Search?
    public var sections: [Section]
    public var picking: Picking?
    /// The words for what has no text of its own, for VoiceOver.
    public var words: [String: String]?

    enum CodingKeys: String, CodingKey { case id, title, sub, up, tools, search, sections, picking, words }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
        sub = try c.decodeIfPresent(String.self, forKey: .sub)
        up = try c.decodeIfPresent(String.self, forKey: .up)
        tools = try c.decodeIfPresent([Item].self, forKey: .tools)
        search = try c.decodeIfPresent(Search.self, forKey: .search)
        sections = try c.decodeIfPresent([Section].self, forKey: .sections) ?? []
        picking = try c.decodeIfPresent(Picking.self, forKey: .picking)
        words = try c.decodeIfPresent([String: String].self, forKey: .words)
    }
}

public struct Search: Codable, Equatable {
    public var hint: String
    public var text: String?
    public var regex: Bool?
    public var regexLabel: String
    public var wrong: String?
    /// A bar that only leads to the page for searching does not open a keyboard here.
    public var leads: Bool?
    public var more: String?
    /// The button that opens the builder for patterns, and the flags of a pattern that came from there.
    public var build: String?
    public var flags: String?
}

/// While something is being picked: how many, and what can be done with them.
public struct Picking: Codable, Equatable {
    public var title: String
    public var all: String?
    public var done: String
    public var bar: [Item]
    public var more: String?
}

public struct Section: Codable, Equatable {
    public enum Style: String, Codable { case files, grid, folders, photos, lines, tiles, chips, cards, note, empty, colours, buttons }
    public var id: String
    public var style: Style
    public var title: String?
    public var more: String?
    public var items: [Item]
}

public struct Item: Codable, Equatable {
    public var id: String
    public var title: String
    public var sub: String?
    public var icon: String?
    /// red, blue, green, amber, pink, purple, grey, folder, or the name of a role such as `p` or `tc`.
    public var tone: String?
    /// A picture of it may be asked for under this key.
    public var thumb: String?
    public var star: Bool?
    /// done, wait, here, bad or go: where a file is.
    public var dot: String?
    public var dotLabel: String?
    public var share: Double?
    /// more, next, on, off, check, or the name of a symbol.
    public var after: String?
    public var afterLabel: String?
    public var picked: Bool?
    public var bad: Bool?
    public var faded: Bool?
    public var big: Bool?
    public var badge: String?
    public var lead: Swipe?
    public var trail: [Swipe]?
    public var group: String?
    public var groupIcon: String?
    public var buttons: [Item]?
    public var colour: String?
}

public struct Swipe: Codable, Equatable {
    public var id: String
    public var label: String
    public var icon: String
    public var tone: String
}

public struct Bar: Codable, Equatable {
    public var tabs: [Item]
    public var add: String?
    public var at: String
    public var work: Item?
}

public struct Menu: Codable {
    public var id: String
    public var head: Item?
    public var search: Search
    public var none: String
    public var close: String
    public var items: [Item]
}

/// What a person did, for the pages.
public typealias Tell = (_ what: String, _ o: [String: Any]) -> Void
