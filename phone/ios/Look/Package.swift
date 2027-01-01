// swift-tools-version: 5.9
import PackageDescription

// What a person touches on an iPhone: the bar, the lists, the photos, the menus and the sheets, in Google's Material 3.
// It knows nothing of files or keys. The pages tell it what to show, and it tells them what was pressed.
let package = Package(
    name: "Look",
    defaultLocalization: "en",
    platforms: [.iOS(.v16)],
    products: [.library(name: "Look", type: .static, targets: ["Look"])],
    targets: [.target(name: "Look", resources: [.process("Resources")])]
)
