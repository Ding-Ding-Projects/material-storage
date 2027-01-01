import CryptoKit
import FileProvider
import Foundation
import Security

/// What the app and its part in the Files app share: a folder, a key, and the name of a run. The app makes a new run, with a
/// new key, each time. The location, the list of files and the key all carry its name, so they cannot be mixed up.
enum Place {
    static let group = "group.dev.dingding.materialstorage"
    static let title = "Material Storage (example)"
    private static let prefix = "example-"

    /// Nil when the app was signed without the group.
    static var folder: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.appendingPathComponent("Files", isDirectory: true)
    }
    static func list(_ run: String) -> URL? { folder?.appendingPathComponent("\(run).index") }

    static func domain(_ run: String) -> NSFileProviderDomain { NSFileProviderDomain(identifier: NSFileProviderDomainIdentifier(prefix + run), displayName: title) }
    static func run(_ domain: NSFileProviderDomain) -> String? {
        let id = domain.identifier.rawValue
        return id.hasPrefix(prefix) ? String(id.dropFirst(prefix.count)) : nil
    }
}

/// The key of a run, in the keychain that both share. It can be read only while the phone is unlocked, and never leaves it.
enum RunKey {
    struct Refused: Error { let code: OSStatus }
    private static let base: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: "material-storage-files", kSecAttrAccessGroup: Place.group]
    private static func of(_ run: String, _ more: [CFString: Any]) -> CFDictionary { base.merging([kSecAttrAccount: run]) { $1 }.merging(more) { $1 } as CFDictionary }

    static func make(_ run: String) throws -> SymmetricKey {
        let key = SymmetricKey(size: .bits256), code = SecItemAdd(of(run, [kSecValueData: key.withUnsafeBytes { Data($0) }, kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]), nil)
        guard code == errSecSuccess else { throw Refused(code: code) }
        return key
    }
    static func read(_ run: String) throws -> Data {
        var found: AnyObject?
        let code = SecItemCopyMatching(of(run, [kSecReturnData: true]), &found)
        guard code == errSecSuccess, let data = found as? Data else { throw Refused(code: code) }
        return data
    }
    /// Whether the key can be read, in words for the report.
    static func state(_ run: String) -> String {
        do { _ = try read(run); return "yes" } catch let r as Refused {
            return "no, \(r.code) \(SecCopyErrorMessageString(r.code, nil).map { $0 as String } ?? "")"
        } catch { return "no" }
    }
    /// Deletes the keys of all runs.
    static func drop() throws {
        let code = SecItemDelete(base as CFDictionary)
        guard code == errSecSuccess || code == errSecItemNotFound else { throw Refused(code: code) }
    }
}
