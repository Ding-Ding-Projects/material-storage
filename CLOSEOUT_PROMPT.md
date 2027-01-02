# Release and storage handoff

The iOS archive for 0.1.211 was submitted successfully in TestFlight run 53242576473. Check Apple processing separately. The editor integration landed in 1eefb2d. The network privacy fixture was fixed in a494f1b. This revision repairs scan-time safety reporting and save timing. Check the combined workflow for this source, confirm the release manifest and checksums, and apply the upgrade only after pending transfers are complete. Track live verification under issues 1, 3, 4 and 5. Preserve the separate Sheets checkout with its merge in progress and keep experimental test branches out of production.

## Windows drive startup

Continue from 913d290 and the bounded status read change in this revision. The startup and lock tests passed with simulated native replies. Verify the packaged Windows drive under a slow startup, check retry and confirm that uploads continue. Keep existing user data intact. Issue #4 tracks the installed check. The original cause is unconfirmed.

## Release verification follow-up

The Linux package checks on 913d290 caught a missing retry button in the expected inventory and a non-array response for shared storage places. The picker now discards malformed rows and obsolete responses. All 61 tests in the modern interface, file information and drive picker suites passed locally. Check the new desktop workflow before installing. The startup and status read changes are on main at aeb7c81. Keep the original native stall open for verification under #4.

## Sheet data tools

The Data toolbar now supports removing duplicate plain rows, splitting delimited text and selecting current numeric values by threshold. Check the packaged UI, keyboard and phone layouts. See ui/test/docs-sheets-cleanup.test.ts for data preservation and undo checks.

Cell fonts now use the style model, grid, format brush, printing and XLSX and ODS readers and writers. All 552 Sheets tests passed. Verify packaged rendering and external office interoperability separately.

## Account host setup

The server supports a one-time first code, host title, startup port log and offline usage facts. All 11 account-host tests and Compose validation passed. Packaging, deployment automation, hardware and live access checks remain separate. Preserve the data volume on upgrades.

## iPhone startup recovery

This change integrates the startup portion of 90e22e2, keeps native Live Activities work off the storage request queue, bounds optional capability reads, and shows progress without waiting for the job list. The biometric offer still waits for known jobs. The shared TypeScript and iOS target checks passed, along with 132 focused tests. Confirm a signed TestFlight upload and physical phone startup under #5. The exact cause on the reporting phone is unknown.

## Host launcher

The Windows host launcher includes a keyboard menu, detached and log modes and explicit SSH selection. Check host/test/setup.ps1 for simulated lifecycle verification. Local preflight correctly stops on an unresponsive local Docker Desktop engine. The original loopback test against a remote context was removed, including its empty volume and network. Recheck the corrected launcher on a responsive local engine and dedicated LAN target. The full portable host wizard and migration workflow remain open.

## Slides

Existing slides can switch to another layout in the same PowerPoint or OpenDocument file. PowerPoint pictures support a reversible crop. All 319 slide tests and the interface type check passed. Verify on installed clients and in external presentation editors. Do not infer that other planned editing tools are complete.

## Document reading

The editor can read selected text or the document using installed speech voices. The spelling toggle uses device suggestions. All 1,028 tests in the focused document suites and the shared type check passed. Actual voice availability and dictionary behavior depend on the device.

## Host identity and phone release

Only a host owner can change the public title. The host tests cover authorisation and restart persistence. The iPhone simulator passed on e1edc0f and TestFlight run 53268120547 started from 4829e0a. Check its upload result and Apple processing separately. The installed Windows drive was verified at 0.1.222. See issues 4 and 5 for native verification.

## Document history

Earlier versions now have an on-demand paragraph comparison with the current document. The editor, undo protection and bounded comparison tests passed. Check packaged rendering separately. The comparison excludes formatting and pictures.

## Version labels and signed build

The signed TestFlight upload 222.17 succeeded in run 53268120547 from 4829e0a. Verify Apple processing and an in-place phone update separately. Version labels follow the exact stored revision in normal drives. Fourteen storage tests and sixteen editor tests passed. Verify the native drive build and all-platform publication from this revision. Keep the unresolved Sheets merge and experimental branches separate. Hardware, external accounts and remaining roadmap work are still open.

## Phone transfer display

The optional foreground display switch and both native handlers are present. The focused transfer, startup, settings and biometric suites passed 99 tests. Verify built iPhone and Android behavior, including lock, pause and stale progress, on physical devices. Track remaining editor and deployment work under #6.

## Phone recovery and release checks

The production web bundle in the 0.1.227 iOS package recovered after a simulated stalled read. Bilingual controls exceeded the 320 pixel screen. With the sizing fix, both the loading and sign-in screens fit at 320 (both languages), 360 (Cantonese) and 390 (English) by 844 CSS pixels. Screenshots in docs/pictures/phone-recovery were made with the new interface, dark theme, reduced motion, an isolated browser and no account. The two release test failures were fixed by adding version-name translations and selecting a test account by id after restart. Verify the replacement release and TestFlight separately.
