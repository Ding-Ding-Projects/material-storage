import XCTest
final class T: XCTestCase {
  func go(_ args: [String]) -> String {
    let a = XCUIApplication(); a.launchArguments = args; a.launch()
    let f = a.webViews.textFields.firstMatch; XCTAssertTrue(f.waitForExistence(timeout: 120)); f.tap(); sleep(3); f.typeText("ab"); sleep(1)
    let t = a.webViews.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'scale'")).firstMatch; XCTAssertTrue(t.waitForExistence(timeout: 30))
    let s = t.label; print("PROBE \(args) focused: \(s)"); a.webViews.buttons["done"].tap(); sleep(1); a.webViews.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.32)).doubleTap(); sleep(2); let d = t.label; print("PROBE \(args) after a double tap: \(d)"); return s + " | " + d
  }
  func testBefore() { let s = go([]); XCTAssertFalse(s.hasPrefix("scale 1.00"), s) }
  func testFixed() { let s = go(["fixed"]); XCTAssertTrue(s.hasPrefix("scale 1.00"), s); XCTAssertTrue(s.contains("| scale 1.00"), s); XCTAssertTrue(s.contains("apple true"), s) }
}
