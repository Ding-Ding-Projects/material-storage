# Windows Drive handoff

The Telegram bot landed in 0ecd434 and the tray and bulk scan update in 2dda1aa. This revision adds idle consolidation. Find the first normal release containing all three, verify its manifest and checksum and upgrade only at an idle point. Review [issue 3](https://github.com/Ding-Ding-Projects/material-storage/issues/3) for live bot pairing and [issue 4](https://github.com/Ding-Ding-Projects/material-storage/issues/4) for the tray and registry. Local tests use simulated accounts, a temporary folder and accelerated expiry. Verify live recovery independently. Preserve existing transfers, storage data and other work.

Follow-up after 1e89dc7: verify the drive respects the shared joining reservation, in addition to the existing Telegram, bulk progress and restore checks. Verify the release by build manifest, installer digest and installed version. If a large import is still running, preserve it and defer installation.
