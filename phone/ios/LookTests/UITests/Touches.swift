import XCTest

/// Goes through the iPhone app with a finger. Pictures go into the log as text, because the files of a run cannot be fetched
/// from everywhere. A step that fails is named at the end, and the others still run.
final class Touches: XCTestCase {
    private let app = XCUIApplication(bundleIdentifier: "dev.dingding.materialstorage")
    private var wrong: [String] = []

    private func picture(_ name: String) {
        let i = XCUIScreen.main.screenshot().image, w: CGFloat = 430, s = CGSize(width: w, height: w * i.size.height / i.size.width), f = UIGraphicsImageRendererFormat(); f.scale = 1
        let small = UIGraphicsImageRenderer(size: s, format: f).image { _ in i.draw(in: CGRect(origin: .zero, size: s)) }
        print("PICTURE \(name) \(small.jpegData(compressionQuality: 0.55)!.base64EncodedString())")
    }
    private func rest(_ s: Double = 0.9) { RunLoop.current.run(until: Date().addingTimeInterval(s)) }
    private func at(_ x: CGFloat, _ y: CGFloat) -> XCUICoordinate { app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)) }
    private func any(_ text: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ OR identifier == %@", text, text)).firstMatch }
    @discardableResult private func there(_ text: String, _ s: Double = 8) -> Bool { let yes = any(text).waitForExistence(timeout: s); if !yes { wrong.append("\(text) is not there"); print("TOUCH WRONG \(text) is not there") }; return yes }
    private func tap(_ text: String) { if there(text) { any(text).tap(); rest() } }
    /// The first start offers to open with a face. That is a page over everything, and "Not now" has to lead to the files.
    private func come() -> Bool {
        for _ in 0..<80 { if any("Lake at dawn.jpg").exists { return true }; let no = app.buttons["Not now"]; if no.exists { picture("00-face"); no.tap(); rest(2); picture("00-face-gone") }; rest(4) }; return false
    }
    private func step(_ s: String) { print("TOUCH \(s)") }

    func testLook() {
        app.launchArguments = ["-newLook", "YES", "-lookTalks", "YES"]; app.launch()
        if !come() { picture("00-nothing"); print("TOUCH TREE \(app.debugDescription.prefix(6000))"); XCTFail("The files never came."); return }
        rest(2.5); picture("01-home")
        let size = app.frame.size
        step("the files"); tap("tab-files"); rest(); picture("02-files")
        let row = any("Lake at dawn.jpg"); var y = row.frame.midY
        step("a short swipe"); at(size.width - 60, y).press(forDuration: 0.05, thenDragTo: at(size.width - 250, y), withVelocity: .slow, thenHoldForDuration: 0.1); rest(); picture("03-swipe-left"); at(size.width - 250, y).press(forDuration: 0.05, thenDragTo: at(size.width - 20, y), withVelocity: .slow, thenHoldForDuration: 0.1); rest()
        step("a swipe from the left"); at(40, y).press(forDuration: 0.05, thenDragTo: at(size.width - 20, y), withVelocity: .fast, thenHoldForDuration: 0); rest(1.4); picture("04-starred")
        step("holding"); row.press(forDuration: 1); rest(); picture("05-hold")
        let field = app.textFields.firstMatch; if app.keyboards.count > 0 { wrong.append("the menu opened the keyboard") }
        if field.waitForExistence(timeout: 3) { field.tap(); field.typeText("ren"); rest(); picture("06-hold-search") } else { wrong.append("the menu has no search bar") }
        at(size.width / 2, 76).tap(); rest(); if app.keyboards.count > 0 { at(size.width / 2, 76).tap(); rest() }
        step("the three dots"); let dots = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'More for Lake'")).firstMatch
        if dots.waitForExistence(timeout: 4) { dots.tap() } else { at(size.width - 40, y).tap() }; rest(1.2); picture("07-dots"); at(size.width / 2, size.height * 0.45).press(forDuration: 0.05, thenDragTo: at(size.width / 2, size.height - 10), withVelocity: .fast, thenHoldForDuration: 0); rest(1.2)
        if app.otherElements["PopoverDismissRegion"].exists { at(size.width / 2, 40).tap(); rest() }
        step("picking with a drag"); tap("Select"); y = any("Budget 2027.xlsx").frame.midY
        at(40, y).press(forDuration: 0.05, thenDragTo: at(44, y + 215), withVelocity: .slow, thenHoldForDuration: 0.2); rest(); picture("08-picked"); tap("Pick nothing"); rest()
        step("holding and moving on"); at(size.width / 2, y).press(forDuration: 0.8, thenDragTo: at(size.width / 2, y + 150), withVelocity: .slow, thenHoldForDuration: 0.2); rest(); picture("09-hold-drag"); tap("Pick nothing"); rest()
        step("a folder and the way back"); let f = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Holidays'")).firstMatch; if f.waitForExistence(timeout: 4) { f.tap() } else { wrong.append("the folder is not there") }; rest(); picture("10-folder")
        at(3, size.height / 2).press(forDuration: 0.05, thenDragTo: at(size.width - 30, size.height / 2), withVelocity: .fast, thenHoldForDuration: 0); rest(1.2); picture("11-back"); if !there("tab-files") || !any("Budget 2027.xlsx").exists { wrong.append("the swipe back did not go back") }
        step("photos"); tap("tab-photos"); rest(1.2); picture("12-photos"); at(70, size.height * 0.36).tap(); rest(1.6); picture("13-picture")
        at(size.width / 2, size.height / 2).doubleTap(); rest(1.2); picture("14-closer"); at(size.width / 2, size.height / 2).doubleTap(); rest(1)
        at(size.width - 40, size.height / 2).press(forDuration: 0.05, thenDragTo: at(40, size.height / 2), withVelocity: .fast, thenHoldForDuration: 0); rest(1.2); picture("15-next")
        at(size.width / 2, size.height / 2).press(forDuration: 0.05, thenDragTo: at(size.width / 2, size.height - 60), withVelocity: .fast, thenHoldForDuration: 0); rest(1.2); picture("16-closed")
        step("more"); tap("tab-more"); rest(); picture("17-more"); tap("Storage places"); rest(1.6); picture("18-page")
        at(3, size.height / 2).press(forDuration: 0.05, thenDragTo: at(size.width - 30, size.height / 2), withVelocity: .fast, thenHoldForDuration: 0); rest(1.4); picture("19-page-back")
        step("adding"); app.buttons["add"].tap(); rest(1.2); picture("20-add"); tap("New folder"); rest(1.6); picture("21-dialog")
        at(size.width / 2, 60).tap(); rest(1.2); picture("22-dialog-closed")
        step("the person"); tap("tab-home"); rest(); tap("Account:"); rest(1.2); picture("23-person"); tap("Settings"); rest(1.8); picture("24-settings")
        step("searching"); tap("tab-home"); rest(); tap("tab-home"); rest(); tap("Search your files"); rest(1.6); if app.keyboards.count == 0 { wrong.append("the search page did not open the keyboard") }; app.typeText("lake"); rest(1.2); picture("25-search")
        step("lying on its side"); XCUIDevice.shared.orientation = .landscapeLeft; rest(2); picture("26-side"); XCUIDevice.shared.orientation = .portrait; rest(1.5)
        for w in wrong { print("TOUCH WRONG \(w)") }
        print("TOUCH DONE \(wrong.count) wrong"); XCTAssert(wrong.isEmpty, wrong.joined(separator: "; "))
    }

    /// Photos and files come in through the iPhone's own pickers, which open over whatever the phone draws.
    func testAdding() {
        app.launchArguments = ["-newLook", "YES", "-lookTalks", "YES"]; app.launch()
        if !come() { picture("60-nothing"); XCTFail("The files never came."); return }
        rest(6); let size = app.frame.size
        step("adding photos"); app.buttons["add"].tap(); rest(1.4); at(size.width / 2, size.height * 0.38).tap(); rest(4); picture("61-photos")
        // They lie in a program of the system, so a press goes to their place and not to them.
        let shot = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo,'")); _ = shot.firstMatch.waitForExistence(timeout: 20); rest(3)
        for n in 0..<2 where shot.count > n { let f = shot.element(boundBy: n).frame; at(f.midX, f.midY).tap(); rest(0.8) }
        picture("62-photos-picked"); let add = app.buttons.matching(NSPredicate(format: "label == 'Add' OR label == 'Done'")).firstMatch; if add.waitForExistence(timeout: 5) { let f = add.frame; at(f.midX, f.midY).tap() } else { wrong.append("the photo picker has no button to add") }
        rest(6); tap("tab-files"); rest(2); picture("63-photos-in"); if !any("IMG_").waitForExistence(timeout: 20) { wrong.append("the photos did not come in") }
        step("the picker for files"); app.buttons["add"].tap(); rest(1.4); at(size.width * 0.82, size.height * 0.38).tap(); rest(5); picture("64-files")
        let off = app.buttons.matching(NSPredicate(format: "label == 'Cancel' OR label == 'Close' OR label == 'close'")).firstMatch; if off.waitForExistence(timeout: 20) { let f = off.frame; at(f.midX, f.midY).tap(); rest(1.5) } else { wrong.append("the picker for files did not open") }; picture("65-files-closed"); if !any("tab-files").isHittable { wrong.append("the picker for files did not close") }
        for w in wrong { print("TOUCH WRONG \(w)") }; print("TOUCH DONE adding, \(wrong.count) wrong"); XCTAssert(wrong.isEmpty, wrong.joined(separator: "; "))
    }

    /// Colours with a finger, the sheet about a file, the bin and the way out of it, squares instead of lines, and the dark look.
    func testMore() {
        app.launchArguments = ["-newLook", "YES", "-lookTalks", "YES"]; app.launch(); if !any("tab-files").waitForExistence(timeout: 420) { picture("40-nothing"); XCTFail("The app did not open."); return }; rest(8)
        let size = app.frame.size
        step("about a file"); tap("tab-files"); rest(); let y = any("Budget 2027.xlsx").frame.midY; app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'More for Budget'")).firstMatch.tap(); rest(1.2); tap("More info"); rest(1.6); picture("40-about"); at(size.width / 2, 140).press(forDuration: 0.05, thenDragTo: at(size.width / 2, size.height - 10), withVelocity: .fast, thenHoldForDuration: 0); rest(1.2)
        step("a long swipe into the bin"); at(size.width - 40, y).press(forDuration: 0.05, thenDragTo: at(6, y), withVelocity: .fast, thenHoldForDuration: 0); rest(1.5); picture("41-binned"); if app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'More for Budget'")).firstMatch.exists { wrong.append("the long swipe did not put the file into the bin") }; tap("Undo"); rest(1.5); picture("42-undone"); if !any("Budget 2027.xlsx").exists { wrong.append("Undo did not bring the file back") }
        step("squares"); tap("Grid"); rest(1.2); picture("43-grid"); tap("List"); rest()
        step("picking photos"); tap("tab-photos"); rest(1.2); tap("Select"); let p = size.height * 0.56; at(60, p).press(forDuration: 0.05, thenDragTo: at(size.width - 60, p), withVelocity: .slow, thenHoldForDuration: 0.2); rest(); picture("44-photos-picked"); tap("Pick nothing"); rest()
        step("colours"); tap("tab-more"); rest(); tap("Colours"); rest(1.4); picture("45-colours"); tap("Any other colour"); rest(2); picture("46-picker"); at(size.width / 2, 92).tap(); rest(1.4); picture("46-picker-shut"); if any("Type any notation").exists { wrong.append("a touch beside the picker did not close it"); tap("Close") }; if !any("Any other colour").exists { tap("tab-more"); tap("Colours"); rest(1.2) }
        step("the rainbow"); tap("Rainbow"); rest(3); picture("46-rainbow"); at(size.width / 2, 76).tap(); rest(1.2); tap("tab-home"); tap("tab-files"); rest(); tap("Account:"); rest(1.2); picture("46-rainbow-person"); if !there("Settings") { wrong.append("a press was lost while the rainbow moved") }; at(size.width / 2, 84).tap(); rest(1.2); if any("Look for changes now").exists { wrong.append("a touch beside the person's sheet did not close it"); at(size.width / 2, 170).press(forDuration: 0.05, thenDragTo: at(size.width / 2, size.height - 10), withVelocity: .fast, thenHoldForDuration: 0); rest(1.2) }; tap("tab-more"); tap("Colours"); rest(1.2)
        tap("Dark"); rest(1.4); picture("47-dark"); at(size.width / 2, 76).tap(); rest(1.2); tap("tab-home"); rest(); picture("48-dark-home"); tap("tab-files"); rest(); any("Lake at dawn.jpg").press(forDuration: 1); rest(); picture("49-dark-hold"); at(size.width / 2, 88).tap(); rest(1.5); picture("49-dark-shut"); if any("Search this menu").exists && any("Search this menu").isHittable { wrong.append("a touch beside the menu did not close it"); at(size.width / 2, 120).press(forDuration: 0.05, thenDragTo: at(size.width / 2, size.height - 10), withVelocity: .fast, thenHoldForDuration: 0); rest(1.2) }
        step("the pages"); tap("tab-more"); rest(); tap("Tools"); rest(2); picture("50-tools"); at(3, size.height / 2).press(forDuration: 0.05, thenDragTo: at(size.width - 30, size.height / 2), withVelocity: .fast, thenHoldForDuration: 0); rest(1.2)
        tap("Account:"); rest(1.2); tap("Settings"); rest(1.4); picture("51-settings"); tap("Appearance"); rest(2); picture("52-settings-page")
        for w in wrong { print("TOUCH WRONG \(w)") }; print("TOUCH DONE more, \(wrong.count) wrong"); XCTAssert(wrong.isEmpty, wrong.joined(separator: "; "))
    }

    /// The files come back after every start, also when the system never answers about live activities. When the phone itself does
    /// not answer, the page says so.
    func testStarting() {
        let on = ["-newLook", "YES"]; app.launchArguments = on; app.launch(); if !come() { picture("80-nothing"); XCTFail("The files never came."); return }
        step("closed in the middle and opened again"); app.buttons["add"].tap(); rest(0.5); app.terminate(); app.launch(); if !any("Lake at dawn.jpg").waitForExistence(timeout: 40) { wrong.append("the files did not come back") }; picture("81-again")
        step("no answer about live activities"); app.terminate(); app.launchArguments = on + ["-liveSilent", "YES"]; app.launch(); if !any("Lake at dawn.jpg").waitForExistence(timeout: 40) { wrong.append("without live activities the files did not come") }; picture("82-no-live")
        tap("tab-files"); tap("tab-photos"); XCUIDevice.shared.press(.home); rest(12); app.activate(); rest(2); tap("tab-files"); if !any("Budget 2027.xlsx").waitForExistence(timeout: 10) { wrong.append("after being away the files are gone") }; picture("83-away")
        step("no answer at all"); app.terminate(); app.launchArguments = on + ["-phoneSilent", "YES"]; app.launch(); if !any("Try again").waitForExistence(timeout: 40) { wrong.append("the page stays empty when the phone does not answer") }; picture("84-silent")
        step("all well again"); app.terminate(); app.launchArguments = on; app.launch(); if !any("Lake at dawn.jpg").waitForExistence(timeout: 40) { wrong.append("the files did not come back in the end") }; picture("85-well")
        for w in wrong { print("TOUCH WRONG \(w)") }; print("TOUCH DONE starting, \(wrong.count) wrong"); XCTAssert(wrong.isEmpty, wrong.joined(separator: "; "))
    }

    /// The builder for patterns from the bar of a page, of a menu and of a sheet, and the last button of a long page.
    func testBuilder() {
        app.launchArguments = ["-newLook", "YES", "-lookTalks", "YES"]; app.launch(); if !come() { picture("70-nothing"); XCTFail("The files never came."); return }; rest(4)
        let size = app.frame.size, build = { self.app.buttons.matching(NSPredicate(format: "label == 'Regex builder'")) }
        /// Presses the button in the bar that is in front, writes a pattern and searches with it.
        func made(_ from: String, _ pattern: String, _ name: String) {
            step("the builder from \(from)"); let l = build(), b = (0..<l.count).map { l.element(boundBy: $0) }.last { $0.isHittable }
            guard let b else { wrong.append("no builder on \(from)"); picture(name); return }; b.tap(); rest(1.6); if app.keyboards.count > 0 { wrong.append("the builder from \(from) opened the keyboard") }; picture(name)
            let web = app.webViews.firstMatch, f = web.descendants(matching: .any).matching(NSPredicate(format: "elementType == %d OR elementType == %d", XCUIElement.ElementType.searchField.rawValue, XCUIElement.ElementType.textField.rawValue)).firstMatch
            if f.waitForExistence(timeout: 5) { f.tap(); rest(0.6); f.typeText(pattern + "\n") } else { wrong.append("the builder from \(from) has no field") }; rest(0.8); tap("Search with it"); rest(1.6); picture("\(name)-found")
        }
        tap("tab-files"); rest(); made("a folder", "^lake", "71-builder"); if !any("Lake at dawn.jpg").exists || any("Budget 2027.xlsx").exists { wrong.append("the pattern of the builder was not used on the page") }
        tap("tab-files"); rest(); tap("tab-files"); rest(); any("Lake at dawn.jpg").press(forDuration: 1); rest(); made("a menu", "^rena", "72-menu"); if !any("Rename").exists || any("Pick several").exists { wrong.append("the menu did not come back with the pattern") }; at(size.width / 2, 76).tap(); rest(1.2)
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'More for Lake'")).firstMatch.tap(); rest(1.2); made("a sheet", "^rena", "73-sheet"); if !any("Rename").exists || any("More info").exists { wrong.append("the sheet did not come back with the pattern") }; at(size.width / 2, 170).press(forDuration: 0.05, thenDragTo: at(size.width / 2, size.height - 10), withVelocity: .fast, thenHoldForDuration: 0); rest(1.2)
        step("the end of the vault's page"); tap("tab-more"); rest(); for _ in 0..<5 where !any("Private vault").isHittable { app.swipeUp(); rest(0.5) }; tap("Private vault"); rest(2); picture("74-vault")
        for _ in 0..<4 { app.swipeUp(); rest(0.5) }; picture("75-vault-end"); let next = app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS 'your way back in'")).firstMatch, bar = any("tab-files").frame
        if !next.exists || next.frame.maxY > bar.minY { wrong.append("the bar covers Next: \(next.frame) under \(bar)") }
        let pins = app.webViews.secureTextFields; if pins.count > 1 { for n in 0..<2 { pins.element(boundBy: n).tap(); rest(0.6); pins.element(boundBy: n).typeText("482915"); rest(0.5) }; picture("76-vault-typed"); app.swipeUp(); rest(0.6) } else { wrong.append("the vault has no fields for a PIN") }
        if next.isHittable { next.tap() } else { app.swipeUp(); rest(); next.tap() }; rest(3); picture("77-vault-next"); if !any("Keep this code").exists { wrong.append("Next did not lead on") }
        for w in wrong { print("TOUCH WRONG \(w)") }; print("TOUCH DONE the builder, \(wrong.count) wrong"); XCTAssert(wrong.isEmpty, wrong.joined(separator: "; "))
    }

    /// The live activities and the widgets, as the system itself draws them.
    func testTheLockScreen() {
        let home = XCUIApplication(bundleIdentifier: "com.apple.springboard"), lock = NSSelectorFromString("pressLockButton")
        app.launchArguments = ["-newLook", "YES", "-lookTalks", "YES"]; app.launch(); rest(6)
        step("the lock screen's switches"); tap("Account:"); rest(1.2); tap("Settings"); rest(1.6)
        for _ in 0..<6 where !any("On the lock screen").isHittable { app.swipeUp(); rest(0.5) }
        tap("On the lock screen"); rest(1.2); picture("30-switches"); tap("Codex reset, estimate"); rest(5); picture("31-switched")
        step("the island"); XCUIDevice.shared.press(.home); rest(6); picture("32-island")
        let i = home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.03)); i.press(forDuration: 1.2); rest(1.5); picture("33-island-large"); XCUIDevice.shared.press(.home); rest(1.5)
        step("locked"); XCUIDevice.shared.perform(lock); rest(2); XCUIDevice.shared.perform(lock); rest(2.5); picture("34-locked")
        let allow = home.buttons["Allow"]; if allow.exists { allow.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap(); rest(2); picture("35-allowed") }
        home.swipeUp(); rest(1.5); XCUIDevice.shared.press(.home); rest(1.5)
        step("the widgets"); home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.72)).press(forDuration: 2.2); rest(1.5)
        let edit = home.buttons["Edit"]; if edit.waitForExistence(timeout: 3) { edit.tap(); rest() }; let plus = home.buttons["Add Widget"]; if plus.waitForExistence(timeout: 3) { plus.tap(); rest(2) }
        let f = home.searchFields.firstMatch; if f.waitForExistence(timeout: 4) { f.tap(); f.typeText("Material"); rest(2); picture("36-found"); home.coordinate(withNormalizedOffset: CGVector(dx: 0.35, dy: 0.292)).tap(); rest(2) }
        picture("37-widget"); home.swipeLeft(); rest(1.5); picture("38-widget-wide")
        XCUIDevice.shared.press(.home); rest(); XCUIDevice.shared.press(.home)
        for w in wrong { print("TOUCH WRONG \(w)") }; print("TOUCH DONE the lock screen, \(wrong.count) wrong"); XCTAssert(wrong.isEmpty, wrong.joined(separator: "; "))
    }
}
