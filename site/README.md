# The landing page

Everything here makes one static site, in `site/dist`. It has no dependencies of its own; `npm ci` in the
top folder is only for the locking code, which the page runs as it is.

```
npm ci
node site/build.mjs            # makes site/dist
node site/check.mjs chromium   # tries it in a real browser, with Playwright
```

| File | What it does |
| --- | --- |
| `src/page.mjs`, `src/live.js` | The page, as pieces that the build and the designs share |
| `src/strings.mjs` | Every word, in English and Cantonese |
| `src/site.js`, `src/try.js`, `src/lock.js` | What moves and answers in the browser |
| `src/releases.js` | Which file of a release is which |
| `src/board.js`, `app-boards.mjs` | Runs the designs in `design/boards` without the design tool |
| `boards.mjs` | The designs of the page itself, made from the same pieces |
| `guides/` | The guides, in Markdown |
| `FEATURES.md` | What the page has and what it does not have yet |

What the page takes from the rest of the repository: `ROADMAP.md` (the list under "Where it stands" and the
label on each box), `design/` (screens, colours, icons), `docs/PLAN.md` and `docs/VAULT-FORMAT.md` (two of the
guides), `core/src` (the first box to try) and `LICENSE`.

## Releases

The page asks GitHub for the releases and fills in the downloads by itself. A tag needs a version in the form
`1.2.3`. Drafts and pre-releases are left out. File names decide what a file is: `…Setup.exe`, `…Online….exe`,
`…Portable.exe`, `.deb`, `.AppImage`, `.tar.gz`, `.apk`, `.ipa`, and `SHA256SUMS`, `SHA256SUMS-linux` and `SHA256SUMS-phone`. Windows, Linux and the phones may
come in releases of their own: the page offers the newest file of each kind.

## Going online

While the file `site/unfinished` exists, the workflow builds and tries the page and stops there.
