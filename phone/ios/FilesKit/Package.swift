// swift-tools-version: 5.9
import PackageDescription

// Reads locked files from public storage places with very little memory, for the Files app of the iPhone.
let package = Package(
    name: "FilesKit",
    platforms: [.iOS(.v16), .macOS(.v13)],
    // Static, because Xcode makes one framework of it when an app and its tests both use it, and forgets libsodium then.
    products: [.library(name: "FilesKit", type: .static, targets: ["FilesKit"])],
    dependencies: [
        // Version 0.12.0. Only libsodium itself is used, not the Swift code around it.
        .package(url: "https://github.com/jedisct1/swift-sodium", revision: "19d6edbb70bce36891993518cd399a043153007a")
    ],
    targets: [
        .target(name: "FilesKit", dependencies: [.product(name: "Clibsodium", package: "swift-sodium")]),
        .target(name: "FilesExamples", dependencies: ["FilesKit"], path: "Tests/Support"),
        // Measures memory in a program of its own, because a test runner has a memory life of its own.
        .executableTarget(name: "FilesProof", dependencies: ["FilesKit", "FilesExamples"]),
        .testTarget(name: "FilesKitTests", dependencies: ["FilesKit", "FilesExamples"])
    ]
)
