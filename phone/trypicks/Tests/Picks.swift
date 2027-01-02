import XCTest

/// 25 picks the old way and 25 the new way. The photos lie in a program of the system, so a press goes to their place and not to them.
final class Picks: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "dev.dingding.materialstorage"), born = Date()
    func say(_ s: String) { print("PICKS \(Int(Date().timeIntervalSince(born))) s: \(s)"); fflush(stdout) }
    func press(_ e: XCUIElement) { let f = e.frame; app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: f.midX, dy: f.midY)).tap() }
    func line() -> String { let l = app.webViews.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'OLD'")).firstMatch; return l.exists ? l.label : "?" }
    func testPicks() throws {
        continueAfterFailure = true; app.launch(); say("launched")
        let old = app.webViews.buttons["Pick old"], new = app.webViews.buttons["Pick new"]
        XCTAssertTrue(new.waitForExistence(timeout: 240)); say("the page is there")
        let waits: [UInt32] = [1, 3, 6, 10, 2], places = [old.frame, new.frame]; var missed = [0, 0], done = [0, 0]
        for i in 0..<50 where Date().timeIntervalSince(born) < 30 * 60 {
            let w = i % 2, f = places[w]
            app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: f.midX, dy: f.midY)).tap()
            if w == 0 { let l = app.buttons["Photo Library"].firstMatch; if !l.waitForExistence(timeout: 15) { say("\(i) no menu"); missed[0] += 1; continue }; press(l) }
            let photo = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo,'")).firstMatch
            if !photo.waitForExistence(timeout: 25) { say("\(i) no photo"); missed[w] += 1; let c = app.buttons.matching(NSPredicate(format: "label == 'Cancel' OR label == 'Close'")).firstMatch; if c.exists { press(c) }; sleep(2); continue }
            sleep(waits[(i / 2) % waits.count] + 1); press(photo); sleep(1)
            let add = app.buttons.matching(NSPredicate(format: "label == 'Add' OR label == 'Done'")).firstMatch
            if add.waitForExistence(timeout: 8) { press(add) }
            sleep(4); done[w] += 1; say("\(i) \(w == 0 ? "old" : "new") picked \(done) missed \(missed) \(line())")
        }
        sleep(8); say("END picked \(done) missed \(missed) \(line())")
    }
}
