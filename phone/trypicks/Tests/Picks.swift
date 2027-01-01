import XCTest

final class Picks: XCTestCase {
    func line(_ app: XCUIApplication) -> String { let l = app.webViews.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'WORK'")).firstMatch; return l.exists ? l.label : "?" }
    func testPicks() throws {
        continueAfterFailure = true
        let app = XCUIApplication(bundleIdentifier: "dev.dingding.materialstorage")
        app.launch()
        let button = app.webViews.buttons["Pick app"]
        XCTAssertTrue(button.waitForExistence(timeout: 300))
        for round in 0..<3 {
            button.tap()
            let way = app.buttons["Photos and videos"].firstMatch
            guard way.waitForExistence(timeout: 40) else { print("PICKS no question", app.debugDescription.prefix(6000)); return }
            way.tap()
            let photos = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo' OR label CONTAINS 'photo'"))
            guard photos.element(boundBy: 0).waitForExistence(timeout: 90) else { print("PICKS no photo", app.debugDescription.prefix(9000)); return }
            var n = 0
            for i in 0..<12 where photos.element(boundBy: i).exists { let p = photos.element(boundBy: i); if p.isHittable { p.tap() } else { p.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }; n += 1 }
            let add = app.buttons["Add"].firstMatch
            if add.waitForExistence(timeout: 20) { add.tap() } else { print("PICKS no add", app.debugDescription.prefix(9000)); return }
            print("PICKS round", round, "tapped", n)
            for _ in 0..<12 { print("PICKS", line(app)); if line(app).hasPrefix("WORK done") { break }; usleep(700_000) }
            sleep(2)
        }
        // The files of the phone, and calling it off.
        button.tap(); let files = app.buttons["Files"].firstMatch; if files.waitForExistence(timeout: 40) { files.tap(); sleep(8); let c = app.buttons["Cancel"].firstMatch; print("PICKS files shown", c.exists); if c.exists { c.tap() } }
        sleep(2); print("PICKS END", line(app), button.isHittable)
    }
}
