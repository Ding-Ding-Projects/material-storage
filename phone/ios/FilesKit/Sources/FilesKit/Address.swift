import Foundation

/// Where anybody can fetch an object without a sign-in. It is written like `publicAt` of the core's places gives it.
public enum Address: Equatable, Codable {
    /// A file of a GitHub release.
    case file(URL)
    /// A layer at Docker Hub. It wants a pass, which it gives to anybody who asks.
    case docker(registry: URL, repo: String, digest: String)
    /// A Radicle repository, which hands out pieces of 3 MiB and knows no ranges.
    case radicle(servers: [URL], repo: String)
    /// A file with the name of the object, in a folder of this device that the `Fetcher` was told. The example for the phone uses it.
    case here

    private enum Keys: String, CodingKey { case url, registry, repo, digest, servers, rid, here }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        if let url = try c.decodeIfPresent(URL.self, forKey: .url) { self = .file(url) }
        else if let rid = try c.decodeIfPresent(String.self, forKey: .rid) { self = .radicle(servers: try c.decode([URL].self, forKey: .servers), repo: rid) }
        else if c.contains(.here) { self = .here }
        else { self = .docker(registry: try c.decode(URL.self, forKey: .registry), repo: try c.decode(String.self, forKey: .repo), digest: try c.decode(String.self, forKey: .digest)) }
    }
    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Keys.self)
        switch self {
        case let .file(url): try c.encode(url, forKey: .url)
        case let .docker(registry, repo, digest): try c.encode(registry, forKey: .registry); try c.encode(repo, forKey: .repo); try c.encode(digest, forKey: .digest)
        case let .radicle(servers, repo): try c.encode(servers, forKey: .servers); try c.encode(repo, forKey: .rid)
        case .here: try c.encode(true, forKey: .here)
        }
    }
}
