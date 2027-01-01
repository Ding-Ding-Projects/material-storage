import XCTest
final class T: XCTestCase {
  func step(_ s: String) { print("PROBE STEP \(s)"); let u = URL(string: "http://127.0.0.1:8899/log?STEP%20" + s.addingPercentEncoding(withAllowedCharacters: .alphanumerics)!)!; let e = expectation(description: s); URLSession.shared.dataTask(with: u) { _, _, _ in e.fulfill() }.resume(); wait(for: [e], timeout: 20) }
  func pic(_ n: String) { let d = XCUIScreen.main.screenshot().pngRepresentation; try? d.write(to: URL(fileURLWithPath: "/tmp/shots/\(n).png")) }
  func testTouches() {
    let a = XCUIApplication(bundleIdentifier: "dev.dingding.materialstorage"); a.launch()
    func at(_ x: CGFloat, _ y: CGFloat) -> XCUICoordinate { a.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)) }
    let end = Date().addingTimeInterval(600); while Date() < end && !((try? String(contentsOfFile: "/tmp/shots/log.txt"))?.contains("READY") ?? false) { sleep(3) }
    sleep(6); pic("1-files")
    func open(_ n: String) { let c = at(305, 430); step("picture"); c.tap(); sleep(7); pic(n + "-open") }
    open("2"); step("back"); at(24, 88).tap(); sleep(4); pic("3-back")
    open("4"); step("pinch"); a.webViews.firstMatch.pinch(withScale: 2.5, velocity: 2); sleep(4); pic("5-pinch"); step("double tap"); at(200, 450).doubleTap(); sleep(4); pic("6-double")
    for (i, x) in [60, 110, 160, 210, 260, 310, 360, 385].enumerated() { step("top at \(x)"); at(CGFloat(x), 88).tap(); sleep(3); pic("7-top-\(i)"); at(200, 860).tap(); sleep(1) }
    step("back 2"); at(24, 88).tap(); sleep(4); pic("8-back"); step("end"); sleep(5)
  }
}
