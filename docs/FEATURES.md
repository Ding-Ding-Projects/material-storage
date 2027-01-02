# Features shared by all of our apps

97 done, 9 partly, 0 missing, 4 not needed here, of 110. Each one that is built names the place in the code that holds it in [features-proof.json](features-proof.json), and a test checks that. "Done" means it is in the app and its automatic tests pass. What was tried for real is in the [roadmap](../ROADMAP.md).

| Feature | State | Note |
| --- | --- | --- |
| Job Experience Document default product wording | Not needed here | It is for apps about job applications, and this one has none |
| Language modes | Done |  |
| Funny-level sliders and the dialog emoji switch | Done |  |
| Local personal-vocabulary JSON upload | Done |  |
| Drop a personal-vocabulary JSON onto the application | Done |  |
| Universal School mode | Done |  |
| Spoken narrator and voice pickers | Done |  |
| Polished action sounds with a Settings switch | Done |  |
| Scheduled and external settings sources | Done |  |
| Renaming the application | Done |  |
| ADHD modes | Done |  |
| Dim sum surprise | Done |  |
| Public dim-sum photo source | Done |  |
| Material Design 3 conformance | Done |  |
| Workflow navigation and window chrome | Done |  |
| Material Design 3 motion with a complete reduced-motion path | Done |  |
| Shiny highlight on every important button | Done |  |
| Live charts in the Liveline style | Done | Used where work and traffic are shown over time |
| "Did you clean the mess yet?" every 3 hours | Done |  |
| "Update coming soon" with detailed progress | Done |  |
| Per-element appearance editor | Done |  |
| Infinite colour picker and translator | Done |  |
| Application logo customization | Done |  |
| Overlays and panels | Done |  |
| Collapsible filters and statistics | Done |  |
| Accessibility, sizing, and layout without layout clipping defect | Done |  |
| Functional UI and truthful empty states | Done |  |
| Greyed-out controls explain why and how to ungrey them | Done |  |
| Practical in-app onboarding | Done |  |
| Application extension support | Done |  |
| Browser-style tabbed navigation | Done |  |
| Regex builder on every search surface | Done |  |
| Ctrl+Shift+F command palette | Done |  |
| A context menu on every element | Done |  |
| Context menus show working shortcuts | Done |  |
| Rich controls wherever a value is shown | Done | Copies, places, stars, tags and colours change where they are shown |
| Guided forms | Done | Connecting a place opens the right page and says what to press there |
| Per-control info icon buttons | Done |  |
| Settings that explain themselves | Done |  |
| Quick add beside every Settings pointer | Done | Storage places, the account and the code editor are added where their lack is noticed; a test finds any message without its button |
| Choose the profile folder and save folder; the profile folder is a repository | Done |  |
| A drop helper beside every folder and file path box | Done |  |
| Presets for blank-slate editors | Done |  |
| Confusion: what the application is doing right now | Done |  |
| Two-key super confirmation | Done |  |
| Toy locks on every element | Done |  |
| Support Tickets recovery desk | Done |  |
| The unlock ladder | Done |  |
| Built-in authenticator | Done |  |
| QR pairing for OTP registration | Done |  |
| Free by default, honest when paid, never nagging | Done | Nothing here costs money; the limits of each free place are written at the place |
| The first account created becomes the owner | Done | On a host of your own |
| Private bug or failure log repository | Partly | On Windows it ran up to the sign-in, on GitHub Actions. Writing to a real private repository needs your own GitHub sign-in |
| Local version history | Done |  |
| Export everything, in every format | Done |  |
| Bulk actions everywhere | Done |  |
| Changelog viewer | Done |  |
| Offline documentation browser in every application | Done |  |
| Provider-authored text is rendered | Done |  |
| Non-blocking notifications and their centre | Done |  |
| Workspaces use dockview | Done |  |
| Every rich text box uses TinyMCE | Done | Version 6.8.6, the last one under the MIT licence |
| Universal local file converter | Done | Some formats use programs that are already on the computer, and the list says when one is missing |
| Full local Base64 toolkit | Done |  |
| Universal quicktype type generator and GUI JSON editor | Done |  |
| Full Microsoft Windows virtual disk manager | Done | Made, attached, grown, shrunk, converted, merged, prepared (NTFS, exFAT, FAT32, ReFS, Dev Drive) and packed from a folder, for real on Windows in GitHub Actions. Not built: live mirror, native boot, custom metadata, access filters |
| Quick pack on a public GitHub Actions runner | Partly | The part that runs on the runner ran for real there. Starting it from the app needs your own GitHub sign-in and your yes to one temporary public repository |
| Universal throwaway Windows 11 test virtual machine creator and manager | Partly | Only against stand-ins. It needs VMware Workstation, a Windows disc, your yes to both licences, and a strong computer |
| Universal visual installer builder | Partly | Built, installed and removed for real on Windows: exe, Inno Setup, NSIS, MSI, Squirrel and MSIX. Building at GitHub needs your own sign-in; the 7-Zip kind and the project export were not tried |
| Universal Docker-hosted web app builder studio | Partly | Ran for real in Docker here and on another machine over SSH. Amazon only against a stand-in, because a real one charges your account; a Hugging Face Space needs your account |
| Full Minecraft server creator and manager | Partly | The files, Java, backups and settings ran for real on Windows and Linux. Starting the game needs your own yes to its licence |
| Minecraft whitelist-player Docker-hosted web app | Partly | Built, and it ran. Joining needs a running server and a real player |
| Minecraft world generator in every server tab | Partly | Built, and its plans are checked. Making a world starts the game, so it needs your own yes to its licence |
| Universal local Ollama suite manager | Done | Library, a bag, how well each fits, chats kept locked, programs and settings. Ollama itself was fetched, started and answered on Windows and Linux in GitHub Actions |
| API running machine with Postman parity | Done |  |
| External editor and VS Code hand-off | Done | A file from the drive opens in any program |
| Browser-extension download hand-off surfaces | Done | An extension for Chrome, Edge and Brave, and small windows that ask first and say when it is there. Tried with a real Chromium on Linux in GitHub Actions; on Windows by its tests only |
| Publishing to a forge | Done | The app makes and fills the storage repository at GitHub; only against a stand-in so far |
| Progress where it started, recovery where it broke | Done | In the bar at the foot and on the Right now page; what broke says why |
| Queue it instead of making the user wait | Done | Files coming in, exports, checks and copies run beside each other |
| Drawing and annotation with Drawesome | Done | Any picture in the app can be drawn on from its menu |
| Per-surface completeness inventory and parity | Done | This list for the features and [design-parity.json](design-parity.json) for the screens, each checked by a test |
| Front-screen version and updated-at provenance | Done | From facts written when the build is made |
| Real screenshots wherever a surface is described | Done | The README and every help article have pictures of the running app; tools that need Windows have none, since the pictures are taken on Linux |
| Committed screen recording | Done | In the README, made by scripts/record.mjs from the running app |
| Checked-in design-reference parity | Done | Each of the 34 boards in design/ is tied to its screen in [design-parity.json](design-parity.json), with what differs. GitHub Actions opens them all and keeps every design beside its screen |
| Layout clipping defect matrix for every built surface | Done | GitHub Actions opens every page at 1500, 960, 560 and 390 pixels in English, Cantonese and the plain look |
| Complete, scripted font vendoring | Done |  |
| Private vocabulary only after authentication | Done | The app uses ordinary words; your own words come only from a file you open |
| Status Hub registration and status surface | Partly | The project’s own checks are listed under Updates; the app is not registered on a hub |
| Discord status bridge | Not needed here | It belongs to the status hub, which is another app |
| Verified panic dispatch | Not needed here | It belongs to the status hub, which is another app |
| Tidbyt status frames | Not needed here | It belongs to the status hub, which is another app |
| One-command setup with an interactive TUI for every value | Done | For Windows and Linux; both installed a published release for real, on GitHub Actions |
| Every application bundles its dependencies and prerequisites | Done | What the app needs comes with it or is fetched by it, with a checksum |
| Genuine Squirrel.Windows installers | Done | Built and opened on Windows by GitHub Actions |
| Installing puts the application's command on PATH | Done | Installed for real on Windows by GitHub Actions |
| Chrome-style automatic updates | Done | An installed older version updated itself on Windows, checked by GitHub Actions |
| Original logo and packaged icon | Done |  |
| Dim sum release code names | Done | Chosen for each desktop build, shown in the notes and in the app |
| Drumroll, then reveal, when GitHub Actions is disabled | Done |  |
| Plain look: one switch to a generic look that keeps every feature | Done |  |
| A tiny online installer beside the full one | Done | Run on a fresh Windows Server after each release |
| Exports for the curious under running work | Done |  |
| Questions people ask, in the app and on the site | Done | One file holds them for the app, the site and the README |
| The next step can start while another one runs | Done | Files come in, go out and are copied in the background |
| Codex reset meter with an estimate and updates in colour | Done | The numbers come from codex-reset.com and name it |
| Material Docs: documents (docx, odt, rtf) | Done | Find and replace, count, print, versions and a phone layout |
| Material Docs: sheets (xlsx, ods, csv) | Done | Formulas, sort, filter, charts in xlsx, print, versions and a phone layout; charts in ods files are shown and kept but not changed |
| Material Docs: slides (pptx, odp) | Done | Edit, notes, print and a show with a speaker view; transitions, animations, sound and video are kept in the file but not played |
