# Release and storage handoff

The iOS archive for 0.1.211 was submitted successfully in TestFlight run 53242576473. Check Apple processing separately. The editor integration landed in 1eefb2d. The network privacy fixture was fixed in a494f1b. This revision repairs scan-time safety reporting and save timing. Check the combined workflow for this source, confirm the release manifest and checksums, and apply the upgrade only after pending transfers are complete. Track live verification under issues 1, 3, 4 and 5. Preserve the separate Sheets checkout with its merge in progress and keep experimental test branches out of production.

## Windows drive startup

Continue from 913d290 and the bounded status read change in this revision. The startup and lock tests passed with simulated native replies. Verify the packaged Windows drive under a slow startup, check retry and confirm that uploads continue. Keep existing user data intact. Issue #4 tracks the installed check. The original cause is unconfirmed.
