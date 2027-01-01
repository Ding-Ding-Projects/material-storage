import Foundation

/// Why a file did not open. Only `noItem` may ever be told to the system as "it is not there any more".
public enum Trouble: Error, Equatable {
    /// Bytes came, but they are not what this vault stored.
    case damaged
    /// No public place has this part.
    case missing
    /// A place asked for a pause.
    case pause(until: Date)
    /// No connection, or a place has a problem of its own.
    case away
    /// There is no room on this device.
    case full
    /// Writing failed for another reason.
    case disk(Int32)
    /// The index and its key do not belong together, or the index is not there. Trying again later helps.
    case otherIndex
    /// The index opened, and the item is really not in it.
    case noItem
    /// The file is only on a device or at a place that needs a sign-in.
    case notPublic

    static func writing(_ code: Int32) -> Trouble { code == ENOSPC || code == EDQUOT ? .full : .disk(code) }
}
