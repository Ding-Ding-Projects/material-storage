import XCTest
final class T: XCTestCase {
  func step(_ s: String) { print("PROBE STEP \(s)"); let u = URL(string: "http://127.0.0.1:8899/log?STEP%20" + s.addingPercentEncoding(withAllowedCharacters: .alphanumerics)!)!; let e = expectation(description: s); URLSession.shared.dataTask(with: u) { _, _, _ in e.fulfill() }.resume(); wait(for: [e], timeout: 20) }
  func pic(_ n: String) { let d = XCUIScreen.main.screenshot().pngRepresentation; try? d.write(to: URL(fileURLWithPath: "/tmp/shots/\(n).png")) }
  func testTouches() {
    let a = XCUIApplication(bundleIdentifier: "dev.dingding.materialstorage"); a.launch()
    func at(_ x: CGFloat, _ y: CGFloat) -> XCUICoordinate { a.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)) }
    let end = Date().addingTimeInterval(600); while Date() < end && !((try? String(contentsOfFile: "/tmp/shots/log.txt"))?.contains("READY") ?? false) { sleep(3) }
    sleep(6); pic("1-files")
    step("search 1"); at(130, 94).tap(); sleep(5); pic("2-search")
    if a.keyboards.count > 0 { step("types"); a.typeText("squ"); sleep(3); pic("3-typed"); a.typeText("\n"); sleep(3) } else { step("no keyboard seen") }
    pic("4-after-keyboard"); step("my files at the foot"); at(123, 805).tap(); sleep(4); pic("5-files")
    step("search 2"); at(130, 94).tap(); sleep(4); pic("6-search"); step("bell"); at(326, 94).tap(); sleep(4); pic("7-bell")
    step("my files again"); at(123, 805).tap(); sleep(4)
    let file = a.webViews.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'squares.png'")).firstMatch
    step("picture " + (file.exists ? "\(file.frame)" : "not found")); if file.exists { let c = file.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.4)); c.tap(); sleep(6); pic("8-one-tap"); let log = (try? String(contentsOfFile: "/tmp/shots/log.txt")) ?? ""; if !log.components(separatedBy: "STEP picture").last!.contains(".f-canvas img") { step("two taps"); c.doubleTap(); sleep(8) } }
    pic("9-viewer"); step("top right"); at(330, 88).tap(); sleep(4); pic("10-top-right"); step("pinch"); a.webViews.firstMatch.pinch(withScale: 2.5, velocity: 2); sleep(4); pic("11-pinch")
    step("back"); at(28, 88).tap(); sleep(4); pic("12-back"); step("back again"); at(28, 88).tap(); sleep(4); pic("13-back"); step("end"); sleep(5)
  }
}
