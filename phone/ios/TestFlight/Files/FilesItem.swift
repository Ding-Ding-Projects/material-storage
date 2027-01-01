import FileProvider
import FilesKit
import UniformTypeIdentifiers

/// One file or folder, in the words of the system. Everything can only be read.
final class FilesItem: NSObject, NSFileProviderItem {
    private let item: Item
    init(_ item: Item) { self.item = item }

    static let root = Item(id: Item.root, name: Place.title, folder: true)
    static func id(_ i: NSFileProviderItemIdentifier) -> String { i == .rootContainer ? Item.root : i.rawValue }
    static func identifier(_ id: String) -> NSFileProviderItemIdentifier { id == Item.root ? .rootContainer : NSFileProviderItemIdentifier(id) }

    var itemIdentifier: NSFileProviderItemIdentifier { FilesItem.identifier(item.id) }
    var parentItemIdentifier: NSFileProviderItemIdentifier { item.id == Item.root ? .rootContainer : FilesItem.identifier(item.parent) }
    var filename: String { item.name }
    var contentType: UTType { item.folder ? .folder : UTType(filenameExtension: (item.name as NSString).pathExtension) ?? .data }
    var capabilities: NSFileProviderItemCapabilities {
        if item.folder { return [.allowsReading, .allowsContentEnumerating] }
        return item.opens ? [.allowsReading, .allowsEvicting] : []
    }
    /// The report is as long as it gets when it is opened.
    var documentSize: NSNumber? { item.folder || item.id == Example.report ? nil : NSNumber(value: item.size) }
    var contentModificationDate: Date? { item.modified > 0 ? Date(timeIntervalSince1970: Double(item.modified) / 1000) : nil }
    var creationDate: Date? { contentModificationDate }
    var itemVersion: NSFileProviderItemVersion { NSFileProviderItemVersion(contentVersion: Data(item.version.utf8), metadataVersion: Data("\(item.change) \(item.version)".utf8)) }
}
