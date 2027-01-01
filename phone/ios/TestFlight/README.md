# The iPhone app with a part for the Files app

`TestFlight.xcodeproj` builds the same app as `../App/App.xcodeproj`, from the same files, and adds an extension that
shows a location in the Files app. That needs an App Group, which only a paid Apple account can give, so the free app
stays without it. The steps are in [the plan](../../../docs/FILES-APP-PLAN.md). For now it shows only an example.

| Here | What it is |
| --- | --- |
| `App/` | What only this version of the app has: the hidden menu, and making the example |
| `Files/` | The extension. `FilesExtension.swift` talks to the system, `Shelf.swift` opens files, `Report.swift` measures |
| `Files/Example/` | Four locked objects and `example.json`, made by `make-example.mjs` |
| `FilesTests/` | Calls the extension in a pretend iPhone |

Holding three fingers on the app for two seconds opens the menu of the example. Nothing of a vault is used.

A new source file or setting of the app belongs in both projects. `node scripts/check-ios-targets.mjs` says what is
missing, and the workflow [Files engine](../../../.github/workflows/files-engine.yml) builds and tries both.

`phone/scripts/testflight-files.sh` puts this version together for Apple and looks at the finished file. How it gets to an
iPhone is in [docs/TESTFLIGHT.md](../../../docs/TESTFLIGHT.md).
