import XCTest
final class T: XCTestCase {
  func step(_ s: String) { print("PROBE STEP \(s)"); let u = URL(string: "http://127.0.0.1:8899/log?STEP%20" + s.addingPercentEncoding(withAllowedCharacters: .alphanumerics)!)!; let e = expectation(description: s); URLSession.shared.dataTask(with: u) { _, _, _ in e.fulfill() }.resume(); wait(for: [e], timeout: 20) }
  func pic(_ n: String) { let d = XCUIScreen.main.screenshot().pngRepresentation; try? d.write(to: URL(fileURLWithPath: "/tmp/shots/\(n).png")) }
  func testTouches() {
    let a = XCUIApplication(bundleIdentifier: "dev.dingding.materialstorage"); a.launch()
    let w = a.webViews.firstMatch; XCTAssertTrue(w.waitForExistence(timeout: 240))
    let file = a.webViews.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'squares.png'")).firstMatch
    XCTAssertTrue(file.waitForExistence(timeout: 420)); sleep(8); pic("1-files")
    func at(_ x: CGFloat, _ y: CGFloat) -> XCUICoordinate { a.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)) }
    step("tap search"); at(150, 86).tap(); sleep(5); pic("2-search"); step("bell"); at(326, 86).tap(); sleep(4); pic("3-bell")
    step("files again"); a.webViews.links["My files"].firstMatch.tap(); sleep(4); pic("4-files")
    step("open picture"); file.tap(); sleep(8); pic("5-after-tap"); if !a.webViews.buttons["Close"].exists { step("double"); file.doubleTap(); sleep(8); pic("5b-after-double") }
    step("larger"); let z = a.webViews.buttons["Larger"]; if z.exists { print("PROBE larger \(z.frame)"); z.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }; sleep(4); pic("6-larger")
    step("pinch"); w.pinch(withScale: 2.5, velocity: 2); sleep(4); pic("7-pinch")
    step("back"); let b = a.webViews.buttons["Close"].firstMatch; if b.exists { print("PROBE back \(b.frame)"); b.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }; sleep(4); pic("8-back"); step("end")
  }
}
