import FileProvider
import FilesKit
import Foundation

/// What the Files app talks to. It lists and opens. Nothing can be changed here.
final class FilesExtension: NSObject, NSFileProviderReplicatedExtension {
    private let shelf: Shelf
    required init(domain: NSFileProviderDomain) { shelf = Shelf(domain); super.init() }
    func invalidate() { shelf.close() }

    func item(for identifier: NSFileProviderItemIdentifier, request _: NSFileProviderRequest, completionHandler: @escaping (NSFileProviderItem?, Error?) -> Void) -> Progress {
        do { completionHandler(FilesItem(try shelf.item(FilesItem.id(identifier))), nil) } catch { completionHandler(nil, Shelf.said(error)) }
        return Progress()
    }

    func fetchContents(for identifier: NSFileProviderItemIdentifier, version _: NSFileProviderItemVersion?, request _: NSFileProviderRequest, completionHandler: @escaping (URL?, NSFileProviderItem?, Error?) -> Void) -> Progress {
        let id = FilesItem.id(identifier), progress = Progress(totalUnitCount: 100), shelf = shelf
        if let size = try? shelf.item(id).size, size > 0 { progress.totalUnitCount = Int64(size) }
        let task = Task {
            let work = shelf.meter.begin(), done: (URL?, NSFileProviderItem?, Error?), said: String
            do {
                let (file, item) = try await shelf.open(id) { progress.completedUnitCount = Int64($0) }
                done = (file, FilesItem(item), nil)
                said = "Opened \(item.name): right"
            } catch {
                done = (nil, nil, Shelf.said(error))
                said = "Did not open \(id): \(error)"
            }
            let how = shelf.meter.end(work)
            // The report does not write about itself, because then it would never be finished.
            if id != Example.report { shelf.journal.add("\(said), \(how)"); shelf.tell() }
            completionHandler(done.0, done.1, done.2)
        }
        progress.cancellationHandler = { task.cancel() }
        return progress
    }

    func enumerator(for identifier: NSFileProviderItemIdentifier, request _: NSFileProviderRequest) throws -> NSFileProviderEnumerator {
        if identifier == .trashContainer { throw CocoaError(.featureUnsupported) }
        return Lister(shelf, identifier == .workingSet ? nil : FilesItem.id(identifier))
    }

    // MARK: Changes are refused

    func createItem(basedOn _: NSFileProviderItem, fields _: NSFileProviderItemFields, contents _: URL?, options _: NSFileProviderCreateItemOptions = [], request _: NSFileProviderRequest, completionHandler: @escaping (NSFileProviderItem?, NSFileProviderItemFields, Bool, Error?) -> Void) -> Progress {
        completionHandler(nil, [], false, CocoaError(.fileWriteNoPermission))
        return Progress()
    }
    func modifyItem(_: NSFileProviderItem, baseVersion _: NSFileProviderItemVersion, changedFields _: NSFileProviderItemFields, contents _: URL?, options _: NSFileProviderModifyItemOptions = [], request _: NSFileProviderRequest, completionHandler: @escaping (NSFileProviderItem?, NSFileProviderItemFields, Bool, Error?) -> Void) -> Progress {
        completionHandler(nil, [], false, CocoaError(.fileWriteNoPermission))
        return Progress()
    }
    func deleteItem(identifier _: NSFileProviderItemIdentifier, baseVersion _: NSFileProviderItemVersion, options _: NSFileProviderDeleteItemOptions = [], request _: NSFileProviderRequest, completionHandler: @escaping (Error?) -> Void) -> Progress {
        completionHandler(CocoaError(.fileWriteNoPermission))
        return Progress()
    }
}

/// Lists one folder in pages, or what changed in the whole location.
final class Lister: NSObject, NSFileProviderEnumerator {
    private static let next = "after "
    private let shelf: Shelf, folder: String?
    private var work: Meter.Work?, count = 0

    init(_ shelf: Shelf, _ folder: String?) { self.shelf = shelf; self.folder = folder }
    func invalidate() {}

    func enumerateItems(for observer: NSFileProviderEnumerationObserver, startingAt page: NSFileProviderPage) {
        let from = String(decoding: page.rawValue, as: UTF8.self), first = !from.hasPrefix(Lister.next)
        guard let folder else {
            observer.didEnumerate([FilesItem(shelf.report)])
            return observer.finishEnumerating(upTo: nil)
        }
        if first { count = 0; if let w = work { _ = shelf.meter.end(w) }; work = shelf.meter.begin() }
        func over(_ said: String) { if let w = work { shelf.journal.add("\(said), \(shelf.meter.end(w))") }; work = nil }
        if first, folder == Item.root { observer.didEnumerate([FilesItem(shelf.report)]) }
        if folder == Item.root, shelf.alone { over("Listed the report alone, because the shared folder is missing"); return observer.finishEnumerating(upTo: nil) }
        do {
            let index = try shelf.index(), most = min(200, max(1, observer.suggestedPageSize ?? 200))
            if folder != Item.root { guard try index.item(folder).folder else { throw Trouble.noItem } }
            let all = try autoreleasepool { () -> [Item] in
                let some = try index.children(of: folder, after: first ? "" : String(from.dropFirst(Lister.next.count)), most: most)
                observer.didEnumerate(some.map(FilesItem.init))
                return some
            }
            count += all.count
            if all.count == most, let last = all.last { return observer.finishEnumerating(upTo: NSFileProviderPage(Data((Lister.next + last.id).utf8))) }
            over("Listed \(folder): \(count) entries")
            observer.finishEnumerating(upTo: nil)
        } catch {
            over("Did not list \(folder): \(error)")
            observer.finishEnumeratingWithError(Shelf.said(error))
        }
    }

    /// Only the report ever changes.
    func enumerateChanges(for observer: NSFileProviderChangeObserver, from anchor: NSFileProviderSyncAnchor) {
        guard shelf.known(anchor) else { return observer.finishEnumeratingWithError(NSFileProviderError(.syncAnchorExpired)) }
        let now = shelf.anchor
        if now != anchor, folder == nil || folder == Item.root { observer.didUpdate([FilesItem(shelf.report)]) }
        observer.finishEnumeratingChanges(upTo: now, moreComing: false)
    }
    func currentSyncAnchor(completionHandler: @escaping (NSFileProviderSyncAnchor?) -> Void) { completionHandler(shelf.anchor) }
}
