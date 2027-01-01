# FilesKit

Opens the locked files of a vault for the Files app of the iPhone, where a program gets very little memory.
It is the second step of [the plan](../../../docs/FILES-APP-PLAN.md). Only [the version for TestFlight](../TestFlight/README.md) uses it, and only for an example.

| File | What it does |
| --- | --- |
| `Index.swift`, `Database.swift` | Reads the sealed list of files that the app writes, and writes it |
| `Opener.swift` | Opens one file: joins neighbouring pieces into parts of at most 16 MiB and tries other copies when one is damaged |
| `Fetcher.swift`, `Address.swift` | Downloads from GitHub, Docker Hub and Radicle without a sign-in, straight to disk |
| `Frames.swift`, `Pieces.swift`, `Inflate.swift`, `Sodium.swift` | Unlocks one frame of 256 KiB at a time, inflates it and checks the piece |
| `Stored.swift` | The files on disk: what was downloaded, and the one that is being made |
| `Trouble.swift` | Why something did not open |

On a Mac with Xcode and Node 22 or newer, after `npm ci` in the main folder:

    cd phone/ios/FilesKit
    swift test

The tests start `Tests/stand-in.mjs`, which plays the storage places, and read the examples that the core made
(`core/test/reader-vectors.json`). `FilesProof` opens files of 300 MiB and 4 GiB and measures the memory; the
workflow [Files engine](../../../.github/workflows/files-engine.yml) shows how.

What others made is listed in [LICENCES.md](LICENCES.md).
