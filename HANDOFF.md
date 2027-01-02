# Windows drive connections

See [tracking issue 1](https://github.com/Ding-Ding-Projects/material-storage/issues/1). The native engine now handles both requests and restores both kinds of destination. Local tests cover cross-client reads, signed requests and optional-copy safety. Verify the combined release and installed version before testing with dedicated live accounts. Preserve pending transfers.

## Telegram bot
The native drive uses a dedicated bot, a private Start challenge and a pinned encrypted index. See [setup and recovery](drive/README.md#telegram-bot-on-windows). Local simulated tests verify pairing and restore. Record the released build, installed version and live recovery in [#3](https://github.com/Ding-Ding-Projects/material-storage/issues/3) without including private identifiers or credentials. Quay.io uploads were observed on 0.1.185. Live per-provider recovery and Hugging Face remain unverified.

## Bulk import and storage maintenance
See [issue 4](https://github.com/Ding-Ding-Projects/material-storage/issues/4) and the [drive guide](drive/README.md#bulk-uploads-and-tag-counts). The native scan change and tray were merged in 2dda1aa. The later consolidation change requires a subsequent build. Test with an idle, dedicated registry and verify recovery before and after expiry. Do not remove original objects by hand. Registry deletion can be refused even when uploads work.

## Cross-device follow-up

The C++ drive now participates in the same account reservation as the JavaScript clients from 1e89dc7. Verify the native build that includes this change before testing simultaneous compaction. Never infer that a running scan has replicated its files from the count of local placeholders.

## Integration and iOS
Release 0.1.208 is published from 4427401. The unsigned IPA passed checksum and bundle inspection. [TestFlight](https://github.com/Ding-Ding-Projects/material-storage/actions/runs/53233631172) built that exact source. Check the separate upload status and Apple processing before claiming availability.

This merge includes bb4bf29, the slide and sheet editors and multiple storage repositories. The isolated integration resolved storage and retention conflicts without modifying the active merge in another checkout. TypeScript and focused local suites passed, including 2,220 interface tests. Six registry-dependent tests were skipped locally. Verify the combined build on the hosted platforms, keep active imports running, and track installed verification under issues 3 and 4. Experimental probes remain separate.

## Release follow-up

[0.1.211](https://github.com/Ding-Ding-Projects/material-storage/releases/tag/desktop-v0.1.211-211-dde314bdb03e) is a normal release. [TestFlight 211.13](https://github.com/Ding-Ding-Projects/material-storage/actions/runs/53242576473) selected source dde314b and reported successful upload. Apple processing and tester installation remain separate. This version predates the editor integration.

The subsequent integration preserves file safety counts during scans, clears pending sync timers when a round starts and waits for final import saves when closing. Local storage, retry and restart tests passed with one platform skip. Verify the combined release and use an idle installation boundary. Do not interrupt a running import.

## Drive startup recovery

The title-only window was reported on a computer with 0.1.214 installed. The underlying native stall has not been reproduced. The startup view, delayed reply handling and desktop job-list independence landed in 913d290. The bridge also bounds unanswered status reads. Six drive tests and 96 related interface tests passed across these changes. Verify the packaged executable with a disposable test account, including delayed state, stalled drive details, lock and retry. Preserve pending transfers. Track under #4.

## Release and editor progress

Signed TestFlight 0.1.222 (222.17) uploaded successfully from 4829e0a in run 53268120547. It includes iPhone startup recovery. The unsigned download for 0.1.222 predates that fix. The installed Windows drive reported 0.1.222 after the upgrade. Keep issues 4 and 5 open for existing-profile and physical-device checks. The editor supports version labels in encrypted drive metadata, with the separate private vault excluded. Check the native drive tests and release built from the label change.

## Verified signed phone update

TestFlight 235.18 was uploaded from release 0.1.235 (fc53d6d) in run 53275521189, attempt 2. The iOS simulator completed its startup recovery, picker and lock tests on 9f7b812, a test-only change. The Windows desktop and Drive installations both reported 0.1.235. The 0.1.235 Android and unsigned iOS downloads matched both the release metadata and SHA256SUMS-phone.txt. See issues 4, 5 and 6 for physical-device, installer and remaining roadmap work.
