import XCTest

final class Picks: XCTestCase {
    func testPicks() throws {
        continueAfterFailure = true
        let app = XCUIApplication(bundleIdentifier: "dev.dingding.materialstorage")
        app.launch()
        XCTAssertTrue(app.webViews.buttons["Pick new"].waitForExistence(timeout: 240))
        let waits: [UInt32] = [1, 3, 6, 10, 2]
        var rounds = 0, missed = 0
        let end = Date().addingTimeInterval(42 * 60)
        for i in 0..<100 where Date() < end {
            let which = i % 2 == 0 ? "Pick old" : "Pick new"
            let button = app.webViews.buttons[which]
            guard button.waitForExistence(timeout: 60) else { print("PICKS no button"); missed += 1; continue }
            button.tap()
            if which == "Pick old" {
                let library = app.buttons["Photo Library"].firstMatch
                if !library.waitForExistence(timeout: 30) { print("PICKS no menu", app.debugDescription.prefix(3000)); missed += 1; continue }
                library.tap()
            }
            let photo = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo' OR label CONTAINS 'photo'")).element(boundBy: 0)
            if !photo.waitForExistence(timeout: 60) { print("PICKS no photo", app.debugDescription.prefix(9000)); missed += 1; if app.buttons["Cancel"].exists { app.buttons["Cancel"].tap() }; continue }
            sleep(waits[(i / 2) % waits.count])
            if photo.isHittable { photo.tap() } else { photo.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }
            let add = app.buttons["Add"].firstMatch
            if add.waitForExistence(timeout: 20) { add.tap() } else { let done = app.navigationBars.buttons["Done"].firstMatch; if done.exists { done.tap() } else { print("PICKS no add", app.debugDescription.prefix(9000)) } }
            sleep(4)
            rounds += 1
            let line = app.webViews.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'OLD'")).firstMatch
            print("PICKS", i, which, line.exists ? line.label : "?")
        }
        sleep(5)
        let line = app.webViews.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'OLD'")).firstMatch
        print("PICKS END rounds", rounds, "missed", missed, line.exists ? line.label : "?")
    }
}
